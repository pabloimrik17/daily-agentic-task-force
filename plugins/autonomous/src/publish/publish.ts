// Publish mode (spec autonomous-run, "Publish mode"; spec finding-threads; design D6 and D9 to
// D13): posts a code-review, qa, external-review or wrap-up attempt's findings as finding threads,
// one post at a time, reads them back, brings the walkthrough up to date (a QA has none) and
// writes `published.json`. It posts only COMMENT reviews, replies and resolutions, and in the
// quiet round of an external review or a wrap-up the dismissal of a review bot's request for
// changes (design D12 of add-external-review-stage): it never marks a
// pull request ready, approves or requests changes. A failed post stops the run, and the next run
// continues from the markers.

import { acquireLockAt } from "../attempts/lock.ts";
import type { AttemptId } from "../attempts/record.ts";
import { publishLockPath } from "../attempts/state.ts";
import type { Exec } from "../exec.ts";
import { isAutonomyLabel } from "../label-contract/contract.ts";
import type { Trackers } from "../label-triage/trackers/tracker.ts";
import type { ReviewThread } from "../pull-request/port.ts";
import { READ_BACK_TRIES, readUntil, type Wait } from "../read-back.ts";
import type { Result } from "../result.ts";
import { botOf, botPredicate, roundReply } from "../review-bots/identify.ts";
import { guideAvailability } from "../review-team/availability.ts";
import type { IsBot } from "../trust.ts";
import { decidedFaults } from "./decided.ts";
import { continuingReply, decisionReply, firstComment, reviewBody, stateReply } from "./format.ts";
import { parseMarkers, threadMarker } from "./markers.ts";
import { doesShowState, planEntries, wantsResolved, type Planned } from "./plan.ts";
import {
    findAttempt,
    prepare,
    type Prepared,
    type PrepareDeps as PrepareDependencies,
} from "./prepare.ts";
import { scenarioLead, unaccountedForQa } from "./qa.ts";
import { settleQuietRound } from "./quiet.ts";
import { PUBLISH_RECEIPT_SCHEMA, readPublishReceipt, writePublishReceipt } from "./receipt.ts";
import { blankPublish, type PublishReport, type ThreadPost } from "./report.ts";
import type {
    PlannotatorAccess,
    WalkthroughInput,
    WalkthroughNote,
    WalkthroughOutcome,
} from "./walkthrough.ts";

export interface PublishDeps extends PrepareDependencies {
    plannotatorIn: (directory: string) => Exec; // `plannotator guide import` reads git there
    walkthrough: (
        input: WalkthroughInput,
        plannotator: PlannotatorAccess,
    ) => Promise<WalkthroughOutcome>;
    wait?: Wait;
    // Read only for a wrap-up decision made in the session, which only an `HITL` task's human makes;
    // without it, such a decision is refused.
    trackers?: Trackers;
}

interface Publishing extends Prepared {
    deps: PublishDeps;
    report: PublishReport;
}

type Threaded = Planned & { target: { kind: "thread" } };

const isThreaded = (planned: Planned): planned is Threaded => planned.target.kind === "thread";

const urlOf = (thread: ReviewThread) => thread.comments[0]?.url ?? "";

const configuredBot = ({ deps }: Pick<Publishing, "deps">): IsBot =>
    botPredicate(deps.config.review.external.bots);

export async function runPublish(
    attempt: AttemptId,
    dependencies: PublishDeps,
    startedAt: Date,
): Promise<PublishReport> {
    const report = blankPublish(attempt, startedAt);
    const failure = await publishLocked(attempt, dependencies, report);
    if (failure !== null) {
        report.reasons.push(failure);
        return report;
    }
    report.outcome = "advance";
    return report;
}

// One publication per attempt at a time: the lock is held from before the findings and the
// threads are read until the receipt is written, so two runs never post one round's review
// twice, and none publishes a record another has already replaced.
async function publishLocked(
    attempt: AttemptId,
    dependencies: PublishDeps,
    report: PublishReport,
): Promise<string | null> {
    const found = await findAttempt(attempt, dependencies, report);
    if (!found.ok) {
        return found.error;
    }
    const file = publishLockPath(found.value.dir);
    const lock = await acquireLockAt(file, undefined, undefined, "publication");
    if (!lock.ok) {
        return lock.error;
    }
    try {
        const prepared = await prepare(found.value, dependencies, report);
        return prepared.ok
            ? await publish({ ...prepared.value, deps: dependencies, report })
            : prepared.error;
    } finally {
        await lock.release();
    }
}

async function publish(publishing: Publishing): Promise<string | null> {
    const first = await firstPlan(publishing);
    if (!first.ok) {
        return first.error;
    }
    const reviewed = await postReviews(publishing, first.value);
    if (!reviewed.ok) {
        return reviewed.error;
    }
    const planned = reviewed.value ? await replan(publishing, first.value) : first;
    if (!planned.ok) {
        return planned.error;
    }
    const threaded = planned.value.filter(isThreaded);
    const answered = await answer(publishing, threaded);
    if (answered !== null) {
        return answered;
    }
    const back = await readBack(publishing, threaded);
    if (!back.ok) {
        return back.error;
    }
    publishing.report.decisions = decisionThreads(threaded);
    return conclude(publishing, threaded, back.value);
}

// Every decision thread of the record, posted by this run or an earlier one.
function decisionThreads(threaded: readonly Threaded[]): ThreadPost[] {
    return threaded
        .filter(({ entry }) => entry.decision !== undefined)
        .map(({ entry, target }) => ({ finding: entry.id, url: urlOf(target.thread) }));
}

// A quiet round settles the threads its entries answered before the receipt is written.
async function conclude(
    publishing: Publishing,
    threaded: readonly Threaded[],
    threads: readonly ReviewThread[],
): Promise<string | null> {
    const { deps, findings, port, pullRequest, report } = publishing;
    if (findings.quiet === true) {
        const round = { port, number: pullRequest.number, report, wait: deps.wait };
        const settled = await settleQuietRound(
            { ...round, bots: deps.config.review.external.bots },
            threads,
        );
        if (settled !== null) {
            return settled;
        }
    }
    return finish(publishing, threaded, threads);
}

// A QA's record that leaves a thread addressed to QA unaccounted for publishes nothing, nor does a
// wrap-up's whose decisions or links the threads do not bear out, nor another stage's that links an
// untrusted author's thread.
async function firstPlan(publishing: Publishing): Promise<Result<Planned[]>> {
    const { deps, findings, threads } = publishing;
    const faults = [
        ...unaccountedForQa(findings.attempt, findings.entries, threads, configuredBot(publishing)),
        ...(await decidedFaults({
            attempt: findings.attempt,
            entries: findings.entries,
            threads,
            bots: deps.config.review.external.bots,
            autonomy: async () => autonomyOf(publishing),
        })),
    ];
    return faults.length === 0
        ? plan(publishing, threads)
        : { ok: false, error: faults.join("; ") };
}

// Read from the tracker now, as log mode reads it: the attempt record names the task, not its
// labels.
async function autonomyOf({ deps, record }: Publishing): Promise<Result<string | null>> {
    if (deps.trackers === undefined) {
        return { ok: false, error: "publish mode was given no tracker to read it from" };
    }
    const read = await deps.trackers[record.task.source].readTask(record.task.id);
    return read.ok ? { ok: true, value: read.value.labels.find(isAutonomyLabel) ?? null } : read;
}

function plan(publishing: Publishing, threads: readonly ReviewThread[]): Result<Planned[]> {
    const { deps, findings, files, changeDir } = publishing;
    return planEntries({
        attempt: findings.attempt,
        entries: findings.entries,
        threads,
        files,
        changeDir,
        bots: deps.config.review.external.bots,
    });
}

// Design D11: one review per round with new threads; the comments no thread can hold go in its
// body. True when a review was posted.
async function postReviews(
    publishing: Publishing,
    planned: readonly Planned[],
): Promise<Result<boolean>> {
    const rounds = [...new Set(planned.map(({ entry }) => entry.round))].sort((a, b) => a - b);
    let isPosted = false;
    for (const round of rounds) {
        const inRound = planned.filter(({ entry }) => entry.round === round);
        const review = await postReview(publishing, round, inRound);
        if (!review.ok) {
            return review;
        }
        isPosted ||= review.value;
    }
    return { ok: true, value: isPosted };
}

async function postReview(
    publishing: Publishing,
    round: number,
    planned: readonly Planned[],
): Promise<Result<boolean>> {
    const { findings, port, pullRequest, report } = publishing;
    const comment = ({ entry, published }: Planned) =>
        firstComment(findings.attempt, entry, published);
    const fresh = planned.filter(({ target }) => target.kind === "new");
    const anchored = fresh.flatMap((item) =>
        item.target.kind === "new" && item.target.anchor !== null
            ? [{ item, anchor: item.target.anchor }]
            : [],
    );
    const unanchored = fresh.filter((item) => anchored.every((a) => a.item !== item));
    if (anchored.length === 0) {
        noteUnanchored(publishing, round, planned, unanchored);
        return { ok: true, value: false };
    }
    const body = reviewBody({
        attempt: findings.attempt,
        stage: publishing.record.stage,
        round,
        states: anchored.flatMap(({ item }) =>
            item.published.state === "kept" ? [] : [item.published.state],
        ),
        review: findings.review,
        unanchored: unanchored.map(comment),
    });
    const threads = anchored.map(({ item, anchor }) => ({ anchor, body: comment(item) }));
    const posted = await port.review(pullRequest.number, body, threads);
    if (!posted.ok) {
        return posted;
    }
    report.reviews.push({ round, url: posted.value.url });
    return { ok: true, value: true };
}

// A round that opens no thread posts no review, so a comment no thread can hold has no body to go
// in. A round that holds a thread this attempt opened posted its review earlier, which carried it;
// a linked thread or an exact match belongs to no review of this attempt.
function noteUnanchored(
    publishing: Publishing,
    round: number,
    planned: readonly Planned[],
    unanchored: readonly Planned[],
): void {
    const { findings, report } = publishing;
    const isBot = configuredBot(publishing);
    if (planned.some((item) => wasOpenedBy(findings.attempt, item, isBot))) {
        return;
    }
    for (const { entry } of unanchored) {
        report.notes.push(
            `${entry.id} is not published: no thread can hold it, and round ${round} opens no thread whose review could carry it`,
        );
    }
}

function wasOpenedBy(attempt: string, { entry, target }: Planned, isBot: IsBot): boolean {
    if (target.kind !== "thread") {
        return false;
    }
    const marker = threadMarker(target.thread.comments[0], isBot);
    return marker?.attempt === attempt && marker.finding === entry.id;
}

const doesOpenThread = ({ target }: Planned) => target.kind === "new" && target.anchor !== null;

function threadOf(planned: readonly Planned[], id: string): ReviewThread | undefined {
    const target = planned.find((item) => item.entry.id === id)?.target;
    return target?.kind === "thread" ? target.thread : undefined;
}

// True once the list shows a thread for every entry the review opened one for. A list the plan
// refuses settles too: `replan` reports it.
function doesShowOpened(
    publishing: Publishing,
    opened: readonly Planned[],
    threads: readonly ReviewThread[],
): boolean {
    const now = plan(publishing, threads);
    return !now.ok || opened.every(({ entry }) => threadOf(now.value, entry.id) !== undefined);
}

// The read that follows the review can lag it, as the one `readBack` repeats.
async function replan(
    publishing: Publishing,
    before: readonly Planned[],
): Promise<Result<Planned[]>> {
    const { deps, port, pullRequest, report } = publishing;
    const opened = before.filter(doesOpenThread);
    const threads = await readUntil(
        async () => port.threads(pullRequest.number),
        (read) => doesShowOpened(publishing, opened, read),
        deps.wait,
    );
    if (!threads.ok) {
        return threads;
    }
    const planned = plan(publishing, threads.value);
    if (!planned.ok) {
        return planned;
    }
    for (const { entry } of opened) {
        const thread = threadOf(planned.value, entry.id);
        if (thread === undefined) {
            return {
                ok: false,
                error: `the review was posted but pull request #${pullRequest.number} holds no thread for ${entry.id} (${READ_BACK_TRIES})`,
            };
        }
        report.threads.opened.push({ finding: entry.id, url: urlOf(thread) });
    }
    return planned;
}

// Replies first, then the resolution each thread's state needs; one post at a time.
async function answer(
    publishing: Publishing,
    threaded: readonly Threaded[],
): Promise<string | null> {
    const settling: Settling = { threaded, settled: new Set() };
    for (const planned of threaded) {
        const replied = await reply(publishing, planned);
        if (replied !== null) {
            return replied;
        }
        const resolved = await settle(publishing, planned, settling);
        if (resolved !== null) {
            return resolved;
        }
    }
    return null;
}

// The threads this run already resolved or unresolved: entries that share one settle it once.
interface Settling {
    threaded: readonly Threaded[];
    settled: Set<string>;
}

async function reply(publishing: Publishing, planned: Threaded): Promise<string | null> {
    const { findings, port, report } = publishing;
    const { entry, target } = planned;
    const { thread, match } = target;
    if (!match && doesShowState(thread, findings.attempt, planned, configuredBot(publishing))) {
        return null;
    }
    const posted = await port.reply(thread.id, replyBody(publishing, planned));
    if (!posted.ok) {
        return posted.error;
    }
    const post: ThreadPost = { finding: entry.id, url: urlOf(thread) };
    report.threads.answered.push(post);
    if (match) {
        report.matches.push(post);
    }
    return null;
}

// A decision is put to the person whatever the thread, with no lead: it mentions no review bot.
function replyBody(publishing: Publishing, planned: Threaded): string {
    const { attempt } = publishing.findings;
    const { entry, published, target } = planned;
    if (entry.decision !== undefined) {
        return decisionReply(attempt, entry, published);
    }
    return target.match
        ? continuingReply(attempt, entry, published)
        : stateReply(
              attempt,
              entry,
              published,
              scenarioLead(entry, target.thread, configuredBot(publishing)) ??
                  mentionOf(publishing, planned),
          );
}

// Spec finding-threads, "A reply may mention its review bot": in the thread of a review bot that
// reported the entry, when its settings give a mention, and only with the thread's first answer:
// the second is final (design D16), so it asks the bot for nothing.
function mentionOf(publishing: Publishing, { entry, target }: Threaded): string | null {
    const { deps, findings } = publishing;
    const author = target.thread.comments[0]?.author ?? "";
    const bot = botOf(author, deps.config.review.external.bots);
    const isReported = entry.reporters.some(({ reviewer }) => reviewer === bot?.id);
    const isFirstAnswer = !wasAnsweredBefore(
        target.thread,
        findings.attempt,
        configuredBot(publishing),
    );
    return bot !== null && isReported && isFirstAnswer ? bot.mention : null;
}

// True when another external review or wrap-up attempt, so an earlier one, already replied in the
// thread: answered it, or put a decision to the person there.
function wasAnsweredBefore(thread: ReviewThread, attempt: string, isBot: IsBot): boolean {
    return thread.comments.some((comment) => {
        const reply = roundReply(comment, isBot)?.attempt;
        const asked = parseMarkers(comment, isBot).find(({ kind }) => kind === "decision")?.attempt;
        return [reply, asked].some((other) => other !== undefined && other !== attempt);
    });
}

async function settle(
    { port, report }: Publishing,
    planned: Threaded,
    { threaded, settled }: Settling,
): Promise<string | null> {
    const { thread } = planned.target;
    const resolved = wantsResolved(planned, threaded);
    if (resolved === null || thread.resolved === resolved || settled.has(thread.id)) {
        return null;
    }
    settled.add(thread.id);
    const changed = await (resolved ? port.resolve(thread.id) : port.unresolve(thread.id));
    if (!changed.ok) {
        return changed.error;
    }
    const post = { finding: planned.entry.id, url: urlOf(thread) };
    (resolved ? report.threads.resolved : report.threads.unresolved).push(post);
    return null;
}

// What the read-back finds wrong: a thread missing, its state not posted, or not resolved as it
// should be.
function misplaced(
    publishing: Publishing,
    threaded: readonly Threaded[],
    threads: readonly ReviewThread[],
): string[] {
    const { attempt } = publishing.findings;
    return threaded.flatMap((planned) => {
        const thread = threads.find(({ id }) => id === planned.target.thread.id);
        const { id } = planned.entry;
        if (thread === undefined) {
            return [`the thread of ${id} is gone`];
        }
        if (!doesShowState(thread, attempt, planned, configuredBot(publishing))) {
            return [`the thread of ${id} does not show "${planned.published.status}"`];
        }
        const wanted = wantsResolved(planned, threaded);
        return wanted === null || thread.resolved === wanted
            ? []
            : [`the thread of ${id} is ${thread.resolved ? "resolved" : "open"}`];
    });
}

async function readBack(
    publishing: Publishing,
    threaded: readonly Threaded[],
): Promise<Result<ReviewThread[]>> {
    const { deps, port, pullRequest } = publishing;
    const back = await readUntil(
        async () => port.threads(pullRequest.number),
        (threads) => misplaced(publishing, threaded, threads).length === 0,
        deps.wait,
    );
    if (!back.ok) {
        return back;
    }
    const wrong = misplaced(publishing, threaded, back.value);
    return wrong.length === 0
        ? back
        : {
              ok: false,
              error: `pull request #${pullRequest.number} read back wrong: ${wrong.join("; ")} (${READ_BACK_TRIES})`,
          };
}

async function finish(
    publishing: Publishing,
    threaded: readonly Threaded[],
    threads: readonly ReviewThread[],
): Promise<string | null> {
    const { dir, findings, pullRequest, report, digest } = publishing;
    const outcome = await updateWalkthrough(publishing, notesOf(threaded, threads));
    report.walkthrough = {
        outcome: outcome.outcome,
        reason: outcome.outcome === "none" ? outcome.reason : null,
    };
    const written = await writePublishReceipt(dir, {
        schema: PUBLISH_RECEIPT_SCHEMA,
        attempt: findings.attempt,
        pullRequest: { number: pullRequest.number, url: pullRequest.url },
        findingsDigest: digest,
        walkthroughDigest: outcome.outcome === "none" ? null : outcome.digest,
        publishedAt: report.startedAt,
        ...(findings.quiet === true && { quiet: true as const }),
    });
    if (!written.ok) {
        return written.error;
    }
    report.receipt = written.value;
    return null;
}

function notesOf(
    threaded: readonly Threaded[],
    threads: readonly ReviewThread[],
): WalkthroughNote[] {
    return threaded
        .filter(({ published }) => published.state !== "kept")
        .map(({ entry, published, target }) => {
            const thread = threads.find(({ id }) => id === target.thread.id) ?? target.thread;
            return {
                finding: entry.id,
                label: `${published.label}${published.blocking ? " (blocking)" : ""}`,
                statement: entry.statement,
                status: published.status,
                url: urlOf(thread),
                location: entry.location,
            };
        });
}

async function updateWalkthrough(
    publishing: Publishing,
    notes: WalkthroughNote[],
): Promise<WalkthroughOutcome> {
    const { deps, dir, patch, files, pullRequest, record, report } = publishing;
    if (record.stage === "qa") {
        return { outcome: "none", reason: "a QA attempt publishes no walkthrough" };
    }
    const last = await readPublishReceipt(dir);
    if (!last.ok) {
        report.notes.push(`${last.error}; the walkthrough is saved as if never saved before`);
    }
    const plannotator = await plannotatorAccess(deps.plannotatorIn(record.workspace.path));
    return deps.walkthrough(
        {
            attemptDir: dir,
            patch,
            files,
            notes,
            pullRequestUrl: pullRequest.url,
            lastDigest: last.ok ? (last.value?.walkthroughDigest ?? null) : null,
        },
        plannotator,
    );
}

async function plannotatorAccess(exec: Exec): Promise<PlannotatorAccess> {
    const found = await guideAvailability({ exec: () => exec });
    return found.available
        ? { available: true, exec }
        : { available: false, reason: found.reason ?? "not available" };
}
