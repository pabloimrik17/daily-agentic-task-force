// The report of a wrap-up round, built from the pull request by code (spec review-bots, "The report
// of a wrap-up round" to "A quiet report of wrap-up"; design D2 of add-wrap-up-stage): every open
// thread a trusted author started, whichever stage or reviewer, the failed checks, the requests for
// changes and a conflict with the base. An untrusted author's comment never reaches it as text,
// only as a link.

import { parseAttemptId } from "../attempts/record.ts";
import type { Review, ReviewThread, ThreadComment } from "../pull-request/port.ts";
import { threadMarker } from "../publish/markers.ts";
import { statusOf } from "../publish/plan.ts";
import type { Severity } from "../review-team/types.ts";
import { locationOf } from "../stages/code-review/threads.ts";
import {
    adoptedIn,
    type Decided,
    decidedIn,
    type IsBot,
    threadsWithoutReply,
    trustedComment,
    optionOf,
} from "./decisions.ts";
import { bareLogin, botOf, type RoundStage, roundReply } from "./identify.ts";
import {
    type CheckFinding,
    failedCheck,
    fixedRounds,
    linkOf,
    quoted,
    type QuotedComment,
    type ReportInput,
    type ReviewBody,
    type ThreadLink,
} from "./report.ts";
import { botSeverity, humanSeverity } from "./severity.ts";
import type { ReviewBot } from "./types.ts";

interface WrapUpFinding {
    reporters: string[]; // a review bot's id, `human`, or the reporters a finding thread names
    severity: Severity;
    location: string;
    thread: ThreadLink;
    statement: QuotedComment; // the thread's first comment, or the reply that adopted the thread
    comments: QuotedComment[]; // the later comments of trusted authors
    leftOut: string[]; // the links of the comments of untrusted authors, never quoted
    // Contested: the bot answered a round's reply. Judged twice: two attempts replied, so the
    // person decides.
    mark: "contested" | "judged-twice" | null;
}

interface WrapUpDecision {
    thread: ThreadLink;
    location: string;
    attempt: string; // the round that asked
    finding: string; // the entry it asked on
    reply: QuotedComment; // the latest reply of a trusted person
    option: string | null; // the option its first word names; null: a decision to put again
    reason: string; // the rest of the reply
    comments: QuotedComment[]; // the thread's comments of trusted authors
    leftOut: string[]; // the links of the comments of untrusted authors, never quoted
}

interface WaitingDecision {
    thread: ThreadLink;
    location: string;
}

export interface PersonRequest {
    author: string;
    url: string;
    body: string; // quoted material
}

interface WrapUpAccounted {
    reporters: string[];
    thread: ThreadLink;
    location: string;
    reason: "resolved" | "outdated-and-resolved" | "answered";
}

export interface WrapUpReport {
    findings: WrapUpFinding[];
    failedChecks: CheckFinding[];
    botRequests: ReviewBody[]; // the review bots' reviews requesting changes
    personRequests: PersonRequest[]; // the trusted persons' standing requests for changes
    conflict: string | null; // the merge state when it conflicts with the base or is behind it
    leftOut: ThreadLink[]; // the open threads untrusted authors started, never quoted
    decisions: WrapUpDecision[]; // decision threads a trusted person replied to
    waiting: WaitingDecision[]; // decision threads of the latest round with no reply
    accounted: WrapUpAccounted[];
    fixedRounds: number; // the wrap-up rounds that pushed fixes
    // Anything open but the persons' requests: while nothing is, the task waits for their review.
    openBesidesRequests: boolean;
    quiet: boolean;
}

export interface WrapUpInput extends ReportInput {
    mergeState: string; // GitHub's mergeStateStatus
}

// Merge states of a pull request that cannot merge as it is: a conflict with the base, or behind it.
const CONFLICTING = ["DIRTY", "BEHIND"];

// Review states that decide nothing on a pull request: a pending review and one that only comments.
const UNDECIDED = ["PENDING", "COMMENTED"];

// The answers that account for a finding, as the quiet round reads them (publish/quiet.ts): fixed,
// refuted, dismissed, settled, or deferred to a created task. Blocked and asked do not.
const ACCOUNTED = /^(?:fixed in |not published \((?:refuted|dismissed|settled)\)|deferred to )/u;

// Replies of external review and wrap-up attempts count together (design D16 of
// add-external-review-stage): a bot's thread two attempts replied in is left to the person.
const JUDGED_ATTEMPTS = 2;

const REPORTED_BY = /^Reported by ([^·<\r\n]+)/mu;
const TRACE_SEVERITY = /^Reported by [^\r\n]*? · (CRITICAL|WARNING|SUGGESTION)\b/mu;

interface Context {
    bots: readonly ReviewBot[];
    isBot: IsBot;
    waiting: ReadonlySet<string>; // the ids of the decision threads with no reply
    requesting: ReadonlySet<string>; // the bare logins of the persons whose request stands
}

interface Sorted {
    findings: WrapUpFinding[];
    accounted: WrapUpAccounted[];
    decisions: WrapUpDecision[];
    waiting: WaitingDecision[];
    leftOut: ThreadLink[];
}

// Who started the thread: a review bot, a stage of the runner by its marker, or a person.
type Starter = { kind: "bot"; bot: ReviewBot } | { kind: "runner" } | { kind: "human" };

function starterOf(first: ThreadComment, bots: readonly ReviewBot[]): Starter {
    const bot = botOf(first.author, bots);
    if (bot !== null) {
        return { kind: "bot", bot };
    }
    return threadMarker(first.body) === null ? { kind: "human" } : { kind: "runner" };
}

// The reporters a finding thread of the runner names in its trace, or its stage when it names none.
function runnerReporters(body: string): string[] {
    const named = (REPORTED_BY.exec(body)?.[1] ?? "").split(",").map((name) => name.trim());
    const reporters = named.filter((name) => name !== "");
    const stage = parseAttemptId(threadMarker(body)?.attempt ?? "")?.stage;
    return reporters.length > 0 || stage === undefined ? reporters : [stage];
}

function reportersOf(first: ThreadComment, starter: Starter): string[] {
    if (starter.kind === "bot") {
        return [starter.bot.id];
    }
    return starter.kind === "runner" ? runnerReporters(first.body) : ["human"];
}

function severityOf({ body }: ThreadComment, starter: Starter): Severity {
    if (starter.kind === "bot") {
        return botSeverity(starter.bot.id, body);
    }
    const traced = starter.kind === "runner" ? TRACE_SEVERITY.exec(body)?.[1] : undefined;
    return (traced as Severity | undefined) ?? humanSeverity(body);
}

function trustedOf(thread: ReviewThread, isBot: IsBot): ThreadComment[] {
    return thread.comments.filter((comment) => trustedComment(comment, isBot));
}

function untrustedLinks(thread: ReviewThread, isBot: IsBot): string[] {
    return thread.comments.flatMap((comment) =>
        trustedComment(comment, isBot) ? [] : comment.url,
    );
}

// The last trusted comment is a reply of a round of `stages` that accounts for the finding.
function answered(trusted: readonly ThreadComment[], stages?: readonly RoundStage[]): boolean {
    const last = trusted.at(-1);
    return (
        last !== undefined &&
        roundReply(last.body, stages) !== null &&
        ACCOUNTED.test(statusOf(last.body))
    );
}

// A bot's thread two attempts replied in is judged twice; one the bot answered after a single
// attempt's reply is contested.
function markOf(trusted: readonly ThreadComment[], bot: ReviewBot): WrapUpFinding["mark"] {
    const replies = trusted.flatMap(({ body }) => roundReply(body) ?? []);
    if (new Set(replies.map(({ attempt }) => attempt)).size >= JUDGED_ATTEMPTS) {
        return "judged-twice";
    }
    const last = trusted.at(-1);
    return replies.length > 0 && last !== undefined && botOf(last.author, [bot]) !== null
        ? "contested"
        : null;
}

// What a finding of an open thread states: its first comment, or for an untrusted author's thread a
// trusted person adopted, the rest of the adopting reply, quoting none of that author's text.
interface Subject {
    starter: Starter;
    reporters: string[];
    severity: Severity;
    statement: QuotedComment;
    later: ThreadComment[]; // the comments of trusted authors after the statement
}

function subjectOf(thread: ReviewThread, first: ThreadComment, ctx: Context): Subject {
    const starter = starterOf(first, ctx.bots);
    return {
        starter,
        reporters: reportersOf(first, starter),
        severity: severityOf(first, starter),
        statement: quoted(first),
        later: trustedOf(thread, ctx.isBot).slice(1),
    };
}

// A trusted person's `adopt` makes an untrusted author's thread a finding of `human`, answered as
// any other (spec review-bots, "Decision threads in the report of a wrap-up").
function adoptedSubject(thread: ReviewThread, adoption: ThreadComment, ctx: Context): Subject {
    const { reason } = optionOf(adoption.body, ["adopt"]);
    const after = thread.comments.slice(thread.comments.indexOf(adoption) + 1);
    return {
        starter: { kind: "human" },
        reporters: ["human"],
        severity: humanSeverity(reason),
        statement: { ...quoted(adoption), body: reason },
        later: after.filter((comment) => trustedComment(comment, ctx.isBot)),
    };
}

// A bot's or the runner's thread is answered once a round's reply accounts for it. A person's
// thread, or one a person adopted, is answered only by a wrap-up round's reply while that person's
// request for changes stands: the round did its part and the person reviews again. Selection reads
// the same report (select/person-review.ts).
function answeredFor({ starter, statement, later }: Subject, ctx: Context): boolean {
    if (starter.kind !== "human") {
        return answered(later);
    }
    return ctx.requesting.has(bareLogin(statement.author)) && answered(later, ["wrap-up"]);
}

// An open thread no decision is pending in: accounted for once answered, otherwise a finding.
function sortOpen(thread: ReviewThread, subject: Subject, ctx: Context, sorted: Sorted): void {
    const { starter, reporters, later } = subject;
    const location = locationOf(thread);
    if (answeredFor(subject, ctx)) {
        sorted.accounted.push({ reporters, thread: linkOf(thread), location, reason: "answered" });
        return;
    }
    sorted.findings.push({
        reporters,
        severity: subject.severity,
        location,
        thread: linkOf(thread),
        statement: subject.statement,
        comments: later.map(quoted),
        leftOut: untrustedLinks(thread, ctx.isBot),
        mark: starter.kind === "bot" ? markOf(later, starter.bot) : null,
    });
}

function sortDecided(
    thread: ReviewThread,
    decided: Decided,
    trusted: boolean,
    ctx: Context,
    sorted: Sorted,
): void {
    const { option, reason } = optionOf(decided.reply.body, decided.options);
    sorted.decisions.push({
        thread: linkOf(thread),
        location: locationOf(thread),
        attempt: decided.attempt,
        finding: decided.finding,
        reply: quoted(decided.reply),
        option,
        reason,
        comments: trustedOf(thread, ctx.isBot).map(quoted),
        leftOut: untrustedLinks(thread, ctx.isBot),
    });
    if (!trusted) {
        sorted.leftOut.push(linkOf(thread));
    }
}

// The subject of a thread a trusted author started or a trusted person adopted; null for an
// untrusted author's thread nobody adopted, which is only listed by its link.
function trustedSubject(thread: ReviewThread, first: ThreadComment, ctx: Context): Subject | null {
    if (trustedComment(first, ctx.isBot)) {
        return subjectOf(thread, first, ctx);
    }
    const adoption = adoptedIn(thread, ctx.isBot);
    return adoption === null ? null : adoptedSubject(thread, adoption, ctx);
}

function sortUnresolved(
    thread: ReviewThread,
    first: ThreadComment,
    ctx: Context,
    sorted: Sorted,
): void {
    const subject = trustedSubject(thread, first, ctx);
    const decided = decidedIn(thread, ctx.isBot);
    // The reply that adopted the thread is carried out as its finding, not as a decision.
    if (decided !== null && decided.reply.url !== subject?.statement.url) {
        sortDecided(thread, decided, subject !== null, ctx, sorted);
        return;
    }
    const pending = ctx.waiting.has(thread.id);
    if (pending) {
        sorted.waiting.push({ thread: linkOf(thread), location: locationOf(thread) });
    }
    if (subject === null) {
        sorted.leftOut.push(linkOf(thread));
    } else if (!pending) {
        sortOpen(thread, subject, ctx, sorted);
    }
}

function sortThread(thread: ReviewThread, ctx: Context, sorted: Sorted): void {
    const first = thread.comments[0];
    if (first === undefined) {
        return;
    }
    if (!thread.resolved) {
        sortUnresolved(thread, first, ctx, sorted);
        return;
    }
    if (trustedComment(first, ctx.isBot)) {
        sorted.accounted.push({
            reporters: reportersOf(first, starterOf(first, ctx.bots)),
            thread: linkOf(thread),
            location: locationOf(thread),
            reason: thread.outdated ? "outdated-and-resolved" : "resolved",
        });
    }
}

// Each review bot's review requesting changes, as the quiet round dismisses them.
function botRequests(input: ReportInput): ReviewBody[] {
    return input.reviews.flatMap(({ author, state, url, body }) => {
        const bot = botOf(author, input.bots);
        return bot === null || state !== "CHANGES_REQUESTED"
            ? []
            : [{ reporter: bot.id, author, state, url, body }];
    });
}

// Each author's latest review that decides, as GitHub's latestOpinionatedReviews reads them.
function latestReviews(reviews: readonly Review[]): Review[] {
    const latest = new Map<string, Review>();
    for (const review of reviews.filter(({ state }) => !UNDECIDED.includes(state))) {
        latest.set(bareLogin(review.author), review);
    }
    return [...latest.values()];
}

// Each trusted person, no review bot, whose latest review that decides requests changes, in the
// order of their reviews: only their later approval lifts it, and a dismissal leaves it DISMISSED.
export function personRequests(reviews: readonly Review[], isBot: IsBot): PersonRequest[] {
    return latestReviews(reviews)
        .filter((review) => review.state === "CHANGES_REQUESTED")
        .filter((review) => !isBot(review.author) && trustedComment(review, isBot))
        .map(({ author, url, body }) => ({ author, url, body }));
}

export function buildWrapUpReport(input: WrapUpInput): WrapUpReport {
    const isBot = (login: string) => botOf(login, input.bots) !== null;
    const waiting = new Set(threadsWithoutReply(input.threads, isBot).map(({ id }) => id));
    const persons = personRequests(input.reviews, isBot);
    const requesting = new Set(persons.map(({ author }) => bareLogin(author)));
    const sorted: Sorted = { findings: [], accounted: [], decisions: [], waiting: [], leftOut: [] };
    for (const thread of input.threads) {
        sortThread(thread, { bots: input.bots, isBot, waiting, requesting }, sorted);
    }
    const failedChecks = input.checks.failed.map(failedCheck);
    const conflict = CONFLICTING.includes(input.mergeState) ? input.mergeState : null;
    const open =
        conflict !== null ||
        [sorted.findings, failedChecks, sorted.decisions, sorted.waiting, sorted.leftOut].some(
            (items) => items.length > 0,
        );
    return {
        findings: sorted.findings,
        failedChecks,
        botRequests: botRequests(input),
        personRequests: persons,
        conflict,
        leftOut: sorted.leftOut,
        decisions: sorted.decisions,
        waiting: sorted.waiting,
        accounted: sorted.accounted,
        fixedRounds: fixedRounds(input.threads, "wrap-up"),
        openBesidesRequests: open,
        quiet: !open && persons.length === 0,
    };
}
