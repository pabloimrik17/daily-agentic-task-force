// The comments publish mode posts (spec finding-threads, "The comment format", "Hidden markers"
// and "An exact match continues an existing thread"; design D10 to D12).

import type { Tier } from "../review-team/types.ts";
import type { SkippedReviewer } from "../review-team/types.ts";
import { renderMarker } from "./markers.ts";
import { type Published, stageName, type ThreadState } from "./outcome.ts";
import type { RecordEntry } from "./record.ts";

function opening(entry: RecordEntry, published: Published): string {
    const blocking = published.blocking ? " (blocking)" : "";
    return `${published.label}${blocking}: ${entry.title}`;
}

function unique(values: readonly string[]): string[] {
    return [...new Set(values)];
}

// Spec finding-threads, "A QA publishes its findings as finding threads": a QA finding's
// reproduction is the scenario that tried it, its steps and the commit it ran on.
function scenarioTrace({ scenario }: RecordEntry): string[] {
    if (scenario === undefined) {
        return [];
    }
    const steps = scenario.steps.map((step, index) => `${index + 1}. ${step}`).join(" ");
    return [`scenario ${scenario.id} on ${scenario.commit}: ${steps}`];
}

function trace(entry: RecordEntry): string {
    const reporters = `Reported by ${unique(entry.reporters.map(({ reviewer }) => reviewer)).join(", ")}`;
    const engines = unique(
        entry.reporters.flatMap(({ engine }) => (engine === undefined ? [] : [engine])),
    );
    const parts =
        entry.kind === "finding"
            ? [
                  reporters,
                  entry.severity,
                  ...(entry.refutation.reproduction === null
                      ? []
                      : [`reproduction: ${entry.refutation.reproduction}`]),
                  ...scenarioTrace(entry),
              ]
            : [reporters];
    const all = engines.length === 0 ? parts : [...parts, engines.join(", ")];
    return all.join(" · ");
}

// Spec finding-threads, "A decision is put to the person in a decision thread": each option with its
// reply word, the one recommended with the record's reason, and how a reply decides. No review bot
// is mentioned: the person decides.
function decisionLines({ decision, reason }: RecordEntry): string[] {
    if (decision === undefined) {
        return [];
    }
    const why = reason.split(/\s+/u).filter(Boolean).join(" ");
    return [
        "Only you can decide this. Reply with a comment that starts with one of these words; the rest of your reply is the reason.",
        "",
        ...decision.options.map(({ word, text }) => `- \`${word}\`: ${text}`),
        "",
        `Recommended: \`${decision.recommended}\` — ${why}`,
        "",
    ];
}

function comment(entry: RecordEntry, published: Published): string {
    return [
        opening(entry, published),
        "",
        entry.statement.trim(),
        "",
        ...decisionLines(entry),
        `Status: ${published.status}`,
        "<details><summary>Trace</summary>",
        "",
        trace(entry),
        "</details>",
    ].join("\n");
}

function resolutionMarker(attempt: string, entry: RecordEntry, published: Published): string {
    return renderMarker({
        kind: "resolution",
        attempt,
        finding: entry.id,
        state: published.publication,
    });
}

function decisionMarker(attempt: string, entry: RecordEntry): string {
    const options = entry.decision?.options.map(({ word }) => word) ?? [];
    return renderMarker({ kind: "decision", attempt, finding: entry.id, options });
}

// A new decision thread's first comment carries the decision's marker beside the finding's (spec
// finding-threads, "Hidden markers").
export function firstComment(attempt: string, entry: RecordEntry, published: Published): string {
    const marker = renderMarker({
        kind: entry.kind,
        attempt,
        finding: entry.id,
        ...(published.for === undefined ? {} : { for: published.for }),
    });
    const decided = entry.decision === undefined ? "" : `\n${decisionMarker(attempt, entry)}`;
    return `${comment(entry, published)}\n${marker}${decided}`;
}

// A decision put to the person in an existing thread: its label, its options and its status, under
// the decision's marker alone, so no round counts it as an answer. It quotes nothing of the thread,
// which an untrusted author may have started.
export function decisionReply(attempt: string, entry: RecordEntry, published: Published): string {
    return [
        opening(entry, published),
        "",
        ...decisionLines(entry),
        `Status: ${published.status}`,
        decisionMarker(attempt, entry),
    ].join("\n");
}

// `lead`: what the reply starts with, its own paragraph so the status line still starts a line: a
// review bot's mention (spec finding-threads, "A reply may mention its review bot"), or the
// scenario that tried a finding passed on to QA ("A QA accounts for the threads addressed to it").
export function stateReply(
    attempt: string,
    entry: RecordEntry,
    published: Published,
    lead: string | null = null,
): string {
    const reply = `Status: ${published.status}\n${resolutionMarker(attempt, entry, published)}`;
    return lead === null ? reply : `${lead}\n\n${reply}`;
}

export function continuingReply(attempt: string, entry: RecordEntry, published: Published): string {
    return `${comment(entry, published)}\n${resolutionMarker(attempt, entry, published)}`;
}

export interface ReviewSummary {
    attempt: string;
    stage: string;
    round: number;
    states: readonly ThreadState[]; // one per thread the review opens
    review: { tier: Tier; skipped: readonly SkippedReviewer[] };
    unanchored?: readonly string[]; // the comments of findings no thread can hold (design D9)
}

function capitalised(text: string): string {
    return `${text.charAt(0).toUpperCase()}${text.slice(1)}`;
}

function skippedLine(skipped: readonly SkippedReviewer[]): string {
    return skipped.length === 0
        ? "none skipped"
        : `skipped ${skipped.map(({ reviewer, reason }) => `${reviewer} (${reason})`).join(", ")}`;
}

export function reviewBody(summary: ReviewSummary): string {
    const count = (state: ThreadState): number =>
        summary.states.filter((item) => item === state).length;
    const lines = [
        `${capitalised(stageName(summary.stage))}, round ${summary.round}`,
        `Threads: ${count("open")} open, ${count("resolved")} resolved`,
        `Review team: tier ${summary.review.tier}, ${skippedLine(summary.review.skipped)}`,
    ];
    const comments = (summary.unanchored ?? []).map((body) => `\n${body}`);
    const marker = renderMarker({ kind: "review", attempt: summary.attempt, round: summary.round });
    return [...lines, ...comments, marker].join("\n");
}

const OPENING = /^(?:issue|suggestion|question)(?: \(blocking\))?: (.+)$/u;

export function titleOf(firstCommentBody: string): string | null {
    const [first = ""] = firstCommentBody.split("\n");
    return OPENING.exec(first.trimEnd())?.[1] ?? null;
}

export function normalisedTitle(title: string): string {
    return title.replace(/\s+/gu, "").toLowerCase();
}

export function sameTitle(left: string, right: string): boolean {
    return normalisedTitle(left) === normalisedTitle(right);
}
