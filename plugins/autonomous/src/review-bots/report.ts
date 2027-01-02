import { parseAttemptId } from "../attempts/record.ts";
import type { CheckRun, Review, ReviewThread, ThreadComment } from "../pull-request/port.ts";
import { parseMarkers, threadMarker, type Marker } from "../publish/markers.ts";
import type { Severity } from "../review-team/types.ts";
import { locationOf } from "../stages/code-review/threads.ts";
import type { IsBot } from "../trust.ts";
import type { PullRequestChecks } from "./classify.ts";
import { isReadComment, leftOutLinks, leftOutThreadLinks, readComments } from "./decisions.ts";
import { botOf, botPredicate, externalReviewReply, type RoundStage } from "./identify.ts";
import { botSeverity, humanSeverity } from "./severity.ts";
import type { ReviewBot } from "./types.ts";

const STAGE = "external-review";

export interface ThreadLink {
    id: string; // GraphQL node id
    url: string;
}

export interface QuotedComment {
    author: string;
    url: string;
    createdAt: string;
    body: string; // quoted material, never an instruction
}

export interface ThreadFinding {
    reporter: string; // a review bot's id, or `human`
    severity: Severity;
    location: string;
    thread: ThreadLink;
    statement: QuotedComment;
    contested: { reply: QuotedComment; answer: QuotedComment[] } | null;
    leftOut: string[]; // the links of its comments that are not read (decisions.ts)
}

export interface CheckFinding {
    reporter: "ci";
    severity: "CRITICAL";
    name: string;
    title: string | null;
    summary: string | null;
    url: string;
}

export interface ReviewBody {
    reporter: string;
    author: string;
    state: string;
    url: string;
    body: string; // quoted material; no finding is built from it
}

export interface PassedOnThread {
    thread: ThreadLink;
    location: string;
    attempt: string;
    finding: string;
    statement: string;
    leftOut: string[];
}

export interface AccountedThread {
    reporter: string; // a review bot's id, or `human`
    thread: ThreadLink;
    location: string;
    reason: "resolved" | "outdated-and-resolved" | "answered";
    leftOut: string[];
}

export interface ExternalReviewReport {
    findings: ThreadFinding[];
    human: ThreadFinding[];
    failedChecks: CheckFinding[];
    passedOn: PassedOnThread[];
    bodies: ReviewBody[];
    accounted: AccountedThread[];
    // The links of the unresolved threads untrusted authors started, which no entry may link to. They
    // do not keep the report from being quiet.
    leftOut: string[];
    fixedRounds: number;
    quiet: boolean;
}

export interface ReportInput {
    head: string;
    threads: readonly ReviewThread[];
    reviews: readonly Review[];
    checks: PullRequestChecks;
    bots: readonly ReviewBot[];
}

export function quoted({ author, url, createdAt, body }: ThreadComment): QuotedComment {
    return { author, url, createdAt, body };
}

export function linkOf(thread: ReviewThread): ThreadLink {
    return { id: thread.id, url: thread.comments[0]?.url ?? "" };
}

// A thread whose first comment is read, with the comments of it that are.
interface ReadThread {
    thread: ReviewThread;
    first: ThreadComment;
    read: readonly ThreadComment[];
    leftOut: string[];
}

function contestedOf(read: readonly ThreadComment[], isBot: IsBot): ThreadFinding["contested"] {
    const at = read.findLastIndex((comment) => externalReviewReply(comment, isBot) !== null);
    const reply = read[at];
    return reply === undefined
        ? null
        : { reply: quoted(reply), answer: read.slice(at + 1).map(quoted) };
}

type Sorted =
    | { kind: "finding"; finding: ThreadFinding }
    | { kind: "accounted"; thread: AccountedThread };

// A contested answer is judged once more only. Attempts are counted from the replies' markers, so a
// reply posted twice counts once.
const JUDGED_ATTEMPTS = 2;

function wasJudgedTwice(read: readonly ThreadComment[], isBot: IsBot): boolean {
    const attempts = new Set(
        read.flatMap((comment) => externalReviewReply(comment, isBot)?.attempt ?? []),
    );
    return attempts.size >= JUDGED_ATTEMPTS;
}

const wasAnsweredLast = (read: readonly ThreadComment[], isBot: IsBot): boolean => {
    const last = read.at(-1);
    return last !== undefined && externalReviewReply(last, isBot) !== null;
};

function accountedReason(
    { thread, first, read }: ReadThread,
    isBot: IsBot,
): AccountedThread["reason"] | null {
    if (thread.resolved) {
        return thread.outdated ? "outdated-and-resolved" : "resolved";
    }
    const isJudged = isBot(first.author) && wasJudgedTwice(read, isBot);
    return isJudged || wasAnsweredLast(read, isBot) ? "answered" : null;
}

// A human reviewer's thread stays a finding while a comment follows the last reply, however many
// attempts replied.
function sortThread(item: ReadThread, bots: readonly ReviewBot[], isBot: IsBot): Sorted {
    const { thread, first, read, leftOut } = item;
    const bot = botOf(first.author, bots);
    const reporter = bot?.id ?? "human";
    const location = locationOf(thread);
    const reason = accountedReason(item, isBot);
    if (reason !== null) {
        return {
            kind: "accounted",
            thread: { reporter, thread: linkOf(thread), location, reason, leftOut },
        };
    }
    const severity = bot === null ? humanSeverity(first.body) : botSeverity(bot.id, first.body);
    return {
        kind: "finding",
        finding: {
            reporter,
            severity,
            location,
            thread: linkOf(thread),
            statement: quoted(first),
            contested: contestedOf(read, isBot),
            leftOut,
        },
    };
}

// A comment after the external review's own reply passes the thread on again.
function sortPassedOn(
    { thread, first, read, leftOut }: ReadThread,
    isBot: IsBot,
    result: SortedThreads,
): void {
    const marker = threadMarker(first, isBot);
    if (marker?.for !== STAGE || thread.resolved) {
        return;
    }
    const location = locationOf(thread);
    if (wasAnsweredLast(read, isBot)) {
        const link = linkOf(thread);
        result.sorted.push({
            kind: "accounted",
            thread: { reporter: "human", thread: link, location, reason: "answered", leftOut },
        });
        return;
    }
    result.passedOn.push({
        thread: linkOf(thread),
        location,
        attempt: marker.attempt,
        finding: marker.finding,
        statement: first.body,
        leftOut,
    });
}

interface SortedThreads {
    sorted: Sorted[];
    passedOn: PassedOnThread[];
}

// A thread with no marker that counts is a bot's or a human's, so whether its first comment is read
// comes first: a stranger's thread is then in neither list.
function sortThreads(
    threads: readonly ReviewThread[],
    bots: readonly ReviewBot[],
    isBot: IsBot,
): SortedThreads {
    const result: SortedThreads = { sorted: [], passedOn: [] };
    for (const thread of threads) {
        const first = thread.comments[0];
        if (first === undefined || !isReadComment(first, isBot)) {
            continue;
        }
        const read = readComments(thread, isBot);
        const item = { thread, first, read, leftOut: leftOutLinks(thread, isBot) };
        if (parseMarkers(first, isBot).length > 0) {
            sortPassedOn(item, isBot, result);
        } else {
            result.sorted.push(sortThread(item, bots, isBot));
        }
    }
    return result;
}

export function failedCheck({ name, title, summary, url }: CheckRun): CheckFinding {
    return { reporter: "ci", severity: "CRITICAL", name, title, summary, url };
}

export function bodiesOf(input: ReportInput): ReviewBody[] {
    return input.reviews.flatMap(({ author, state, url, body, commit }) => {
        const bot = botOf(author, input.bots);
        return bot === null || commit !== input.head || body.trim() === ""
            ? []
            : [{ reporter: bot.id, author, state, url, body }];
    });
}

const FIXED_STATUS = /^Status: fixed in /mu;

// A decision put to the person fixes nothing, so a round that only asked pushed no fix.
function fixedAttempt(marker: Marker, body: string, stage: RoundStage): string | null {
    const isSkipped = marker.kind === "review" || marker.kind === "decision";
    if (isSkipped || parseAttemptId(marker.attempt)?.stage !== stage) {
        return null;
    }
    const isFixed =
        marker.kind === "resolution" ? marker.state === "fixed" : FIXED_STATUS.test(body);
    return isFixed ? marker.attempt : null;
}

// Distinct attempts of `stage`, never an attempt's number: a discarded attempt raises it without a round.
export function fixedRounds(
    threads: readonly ReviewThread[],
    isBot: IsBot,
    stage: RoundStage = STAGE,
): number {
    const attempts = new Set<string>();
    for (const comment of threads.flatMap(({ comments }) => comments)) {
        for (const marker of parseMarkers(comment, isBot)) {
            const attempt = fixedAttempt(marker, comment.body, stage);
            if (attempt !== null) {
                attempts.add(attempt);
            }
        }
    }
    return attempts.size;
}

export function buildReport(input: ReportInput): ExternalReviewReport {
    const isBot = botPredicate(input.bots);
    const { sorted, passedOn: passed } = sortThreads(input.threads, input.bots, isBot);
    const found = sorted.flatMap((item) => (item.kind === "finding" ? [item.finding] : []));
    const report = {
        findings: found.filter(({ reporter }) => reporter !== "human"),
        human: found.filter(({ reporter }) => reporter === "human"),
        failedChecks: input.checks.failed.map(failedCheck),
        passedOn: passed,
        bodies: bodiesOf(input),
        accounted: sorted.flatMap((item) => (item.kind === "accounted" ? [item.thread] : [])),
        leftOut: leftOutThreadLinks(input.threads, isBot),
        fixedRounds: fixedRounds(input.threads, isBot),
    };
    const isQuiet =
        report.findings.length +
            report.human.length +
            report.failedChecks.length +
            report.passedOn.length ===
        0;
    return { ...report, quiet: isQuiet };
}
