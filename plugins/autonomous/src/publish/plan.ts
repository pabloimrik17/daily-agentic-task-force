// What publish mode does with each published entry of the record, and with each unpublished entry
// linked to a thread (spec finding-threads, "Existing threads are answered, never duplicated",
// "Publishing is idempotent within an attempt", "An exact match continues an existing thread" and
// "Only the stage's own threads are touched"; design D10; spec finding-threads, "An external review
// holds the threads it answers open", design D12 of add-external-review-stage; spec finding-threads,
// "A QA resolves the threads addressed to it that it accounts for").
// The plan is read from the pull request's threads alone, so a run cut short is completed by the
// next one.

import { parseAttemptId } from "../attempts/record.ts";
import type { ReviewThread, ThreadAnchor, ThreadComment } from "../pull-request/port.ts";
import type { Result } from "../result.ts";
import { botOf, type RoundStage, roundStage } from "../review-bots/identify.ts";
import type { ReviewBot } from "../review-bots/types.ts";
import { anchorFor, type DiffFile } from "./anchor.ts";
import { carriedOut } from "./decided.ts";
import { sameTitle, titleOf } from "./format.ts";
import { type Marker, parseMarkers, threadMarker } from "./markers.ts";
import { outcomeOf, type Published } from "./outcome.ts";
import { answeredForQa } from "./qa.ts";
import type { RecordEntry } from "./record.ts";

const STAGE = "code-review";

// `match`: an exact match this run continues with the full comment.
type Target =
    | { kind: "thread"; thread: ReviewThread; match: boolean }
    | { kind: "new"; anchor: ThreadAnchor | null }; // null: no thread can hold it (design D9)

export interface Planned {
    entry: RecordEntry;
    published: Published;
    target: Target;
    // A thread a round answers but leaves to the quiet round, never resolved or unresolved, since its
    // reviewer may still contest the answer: for an external review, any thread no stage of the
    // runner published; for a wrap-up, a review bot's (spec finding-threads, "A wrap-up answers the
    // threads it accounts for"; design D1 of add-wrap-up-stage).
    held: boolean;
}

export interface PlanInput {
    attempt: string;
    entries: readonly RecordEntry[];
    threads: readonly ReviewThread[];
    files: readonly DiffFile[];
    changeDir: string; // the branch's change, under the archive once archived
    bots: readonly ReviewBot[]; // review.external.bots
}

// A thread a code review published, whichever attempt.
function publishedByCodeReview(thread: ReviewThread): boolean {
    const marker = threadMarker(thread.comments[0]?.body ?? "");
    return marker !== null && parseAttemptId(marker.attempt)?.stage === STAGE;
}

function namesEntry(marker: Marker, attempt: string, finding: string): boolean {
    return marker.kind !== "review" && marker.attempt === attempt && marker.finding === finding;
}

// The thread this attempt already posted the finding in: opened for it, or answered for it.
function postedIn(
    threads: readonly ReviewThread[],
    attempt: string,
    finding: string,
): ReviewThread | undefined {
    return threads.find(({ comments }) =>
        comments.some(({ body }) =>
            parseMarkers(body).some((marker) => namesEntry(marker, attempt, finding)),
        ),
    );
}

function sameAnchor(thread: ReviewThread, anchor: ThreadAnchor): boolean {
    if (anchor.kind === "file") {
        return thread.subjectType === "FILE" && thread.path === anchor.path;
    }
    return (
        thread.subjectType === "LINE" &&
        thread.path === anchor.path &&
        thread.side === anchor.side &&
        thread.line === anchor.line &&
        thread.startLine === (anchor.startLine ?? null)
    );
}

// An earlier attempt's code review thread with the same anchor and title; a thread this attempt
// opened belongs to another of its findings, and one thread continues one finding.
function exactMatch(
    input: PlanInput,
    entry: RecordEntry,
    anchor: ThreadAnchor,
    taken: ReadonlySet<string>,
): ReviewThread | undefined {
    return input.threads.find((thread) => {
        const first = thread.comments[0]?.body ?? "";
        const title = titleOf(first);
        return (
            !taken.has(thread.id) &&
            publishedByCodeReview(thread) &&
            threadMarker(first)?.attempt !== input.attempt &&
            sameAnchor(thread, anchor) &&
            title !== null &&
            sameTitle(title, entry.title)
        );
    });
}

function linkedThread(input: PlanInput, entry: RecordEntry, id: string): Result<Target> {
    const thread = input.threads.find((item) => item.id === id);
    return thread === undefined
        ? {
              ok: false,
              error: `entry ${entry.id} continues the thread ${id}, which the pull request does not hold`,
          }
        : { ok: true, value: { kind: "thread", thread, match: false } };
}

function targetOf(
    input: PlanInput,
    entry: RecordEntry,
    taken: ReadonlySet<string>,
): Result<Target> {
    if (entry.thread !== null) {
        return linkedThread(input, entry, entry.thread);
    }
    const posted = postedIn(input.threads, input.attempt, entry.id);
    if (posted !== undefined) {
        return { ok: true, value: { kind: "thread", thread: posted, match: false } };
    }
    const anchor = anchorFor(entry.location, input.files, input.changeDir);
    const matched = anchor === null ? undefined : exactMatch(input, entry, anchor, taken);
    return {
        ok: true,
        value:
            matched === undefined
                ? { kind: "new", anchor }
                : { kind: "thread", thread: matched, match: true },
    };
}

// The thread each entry already holds, by its link or by this attempt's marker: no other entry
// may take it as an exact match, whichever comes first in the record.
function held(input: PlanInput): Set<string> {
    return new Set(
        input.entries.flatMap((entry) => {
            const id = entry.thread ?? postedIn(input.threads, input.attempt, entry.id)?.id;
            return id === undefined ? [] : [id];
        }),
    );
}

// A thread no stage of the runner published, which a round leaves to its quiet round: any such
// thread for an external review, a review bot's for a wrap-up.
function heldBy(
    stage: RoundStage,
    first: ThreadComment | undefined,
    bots: readonly ReviewBot[],
): boolean {
    if (threadMarker(first?.body ?? "") !== null) {
        return false;
    }
    return stage === "external-review" || botOf(first?.author ?? "", bots) !== null;
}

function holds(input: PlanInput, target: Target): boolean {
    const stage = roundStage(parseAttemptId(input.attempt)?.stage);
    return (
        target.kind === "thread" &&
        stage !== null &&
        heldBy(stage, target.thread.comments[0], input.bots)
    );
}

// Every published entry, and every unpublished one linked to a thread, with what to do; an entry
// linked to a thread the pull request does not hold fails the plan, so nothing is posted.
export function planEntries(input: PlanInput): Result<Planned[]> {
    const planned: Planned[] = [];
    const taken = held(input);
    for (const entry of input.entries) {
        const published = outcomeOf(entry);
        if (published === null) {
            continue;
        }
        const target = targetOf(input, entry, taken);
        if (!target.ok) {
            return target;
        }
        const thread = target.value.kind === "thread" ? target.value.thread : null;
        if (thread !== null) {
            taken.add(thread.id);
        }
        // A person's decision is final: its thread is resolved even when a review bot started it.
        planned.push({
            entry,
            published: carriedOut(entry, answeredForQa(entry, published, target.value), thread),
            target: target.value,
            held: entry.decided === undefined && holds(input, target.value),
        });
    }
    return { ok: true, value: planned };
}

// The generated status line sits right above the trace or the marker; a statement may hold a
// line that starts with `Status: ` too, above it.
const STATUS = /^Status: (.*)\r?\n(?:<details><summary>Trace<\/summary>|<!-- autonomous:)/gmu;

export function statusOf(body: string): string {
    return [...body.matchAll(STATUS)].at(-1)?.[1]?.trimEnd() ?? "";
}

// The state this attempt last posted for the finding in the thread: the status line of its last
// comment naming the finding, and the resolution marker's state. A proposed deferral and a created
// one share the state `deferred`, so the status tells them apart.
function lastPosted(
    thread: ReviewThread,
    attempt: string,
    finding: string,
): { status: string; state: string | null } | null {
    let last: { status: string; state: string | null } | null = null;
    for (const { body } of thread.comments) {
        const marker = parseMarkers(body).find((item) => namesEntry(item, attempt, finding));
        if (marker !== undefined) {
            const state = marker.kind === "resolution" ? marker.state : null;
            last = { status: statusOf(body), state };
        }
    }
    return last;
}

export function showsState(thread: ReviewThread, attempt: string, planned: Planned): boolean {
    const last = lastPosted(thread, attempt, planned.entry.id);
    const { status, publication } = planned.published;
    return last !== null && last.status === status && (last.state ?? publication) === publication;
}

const threadIdOf = ({ target }: Planned) => (target.kind === "thread" ? target.thread.id : null);

// The entries answered in the same thread as this one, itself included.
function sharing(planned: Planned, all: readonly Planned[]): readonly Planned[] {
    const id = threadIdOf(planned);
    return id === null ? [planned] : all.filter((item) => threadIdOf(item) === id);
}

// Null: the thread keeps its state (an entry not published, or a held thread). A thread several
// entries share stays open while any of them needs it open.
export function wantsResolved(planned: Planned, all: readonly Planned[]): boolean | null {
    if (planned.published.state === "kept" || planned.held) {
        return null;
    }
    return sharing(planned, all).every(({ published }) => published.state !== "open");
}
