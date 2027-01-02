// Spec code-review-stage, "Finding threads read at launch"; design D10. Spec qa-stage, "Findings
// passed on to QA are read at launch": the same read for the QA stage. Both specs, "Untrusted authors
// in the threads": a comment that is not read gives its link only.

import { parseAttemptId } from "../../attempts/record.ts";
import type { DiffSide, ReviewThread } from "../../pull-request/port.ts";
import { parseMarkers, renderMarker, threadMarker } from "../../publish/markers.ts";
import { leftOutLinks, leftOutThreadLinks } from "../../review-bots/decisions.ts";
import { botPredicate } from "../../review-bots/identify.ts";
import {
    LEFT_OUT_TITLE,
    leftOutComments,
    leftOutThreads,
    type LeftOut,
} from "../../review-bots/left-out.ts";
import type { ReviewBot } from "../../review-bots/types.ts";
import type { IsBot } from "../../trust.ts";
import { contextValue, requiredPullRequest, type Check } from "../openspec-stage.ts";
import type { StageContext } from "../stage.ts";

export const THREADS_KEY = "findingThreads";

// The stages that read the threads addressed to them.
type ReadingStage = "code-review" | "qa";

// `published`: a stage of this kind published it, open or resolved; `addressed`: a thread another
// stage passed on to this one.
type ThreadGroup = "published" | "addressed";

interface ListedThread {
    group: ThreadGroup;
    id: string; // GraphQL node id, what a record entry's `thread` names
    url: string;
    resolved: boolean;
    location: string;
    heading: string;
    markers: string[]; // those that count
    leftOut: string[]; // the links of its comments that are not read
}

interface ThreadListing {
    threads: ListedThread[];
    leftOut: string[]; // the links of the unresolved threads untrusted authors started
    bots: string[]; // the configured review bots' logins
}

// `resolved`: whether a resolved thread addressed to the stage is listed too; the code review lists
// only open ones, QA every one (spec qa-stage, "Findings passed on to QA are read at launch").
interface ThreadReading {
    stage: ReadingStage;
    resolved: boolean;
}

function groupOf(
    thread: ReviewThread,
    { stage, resolved }: ThreadReading,
    isBot: IsBot,
): ThreadGroup | null {
    const marker = threadMarker(thread.comments[0], isBot);
    if (marker === null) {
        return null;
    }
    if (parseAttemptId(marker.attempt)?.stage === stage) {
        return "published";
    }
    return marker.for === stage && (resolved || !thread.resolved) ? "addressed" : null;
}

const SIDES: Record<DiffSide, string> = { RIGHT: "new side", LEFT: "old side" };

export function locationOf({ path, subjectType, line, startLine, side }: ReviewThread): string {
    if (subjectType === "FILE") {
        return `\`${path}\`, file level`;
    }
    if (line === null) {
        return `\`${path}\`, no longer placed on the diff`;
    }
    const lines =
        startLine === null || startLine === line ? `line ${line}` : `lines ${startLine}-${line}`;
    return side === null ? `\`${path}\`, ${lines}` : `\`${path}\`, ${lines}, ${SIDES[side]}`;
}

function listed(thread: ReviewThread, reading: ThreadReading, isBot: IsBot): ListedThread[] {
    const group = groupOf(thread, reading, isBot);
    if (group === null) {
        return [];
    }
    return [
        {
            group,
            id: thread.id,
            url: thread.comments[0]?.url ?? "",
            resolved: thread.resolved,
            location: locationOf(thread),
            heading: (thread.comments[0]?.body ?? "").split(/\r?\n/, 1)[0]?.trim() ?? "",
            markers: thread.comments.flatMap((comment) =>
                parseMarkers(comment, isBot).map(renderMarker),
            ),
            leftOut: leftOutLinks(thread, isBot),
        },
    ];
}

const listingOf = (
    threads: readonly ReviewThread[],
    reading: ThreadReading,
    bots: readonly ReviewBot[],
): ThreadListing => {
    const isBot = botPredicate(bots);
    return {
        threads: threads.flatMap((thread) => listed(thread, reading, isBot)),
        leftOut: leftOutThreadLinks(threads, isBot),
        bots: bots.map(({ login }) => login),
    };
};

// A pull request whose threads cannot be read fails the prerequisites: the triage could not link
// a finding to the thread an earlier attempt published. Nor does it go on without the configured
// review bots: it would take each of their threads for a stranger's.
export function readThreads(reading: ThreadReading): Check {
    return async ({ readers, externalReview }, read) => {
        if (externalReview === undefined) {
            return {
                ok: false,
                error: `the ${reading.stage} prerequisites were given no review.external settings`,
            };
        }
        const { number } = requiredPullRequest(read, reading.stage);
        const threads = await readers.pullRequests.threads(number);
        if (!threads.ok) {
            return {
                ok: false,
                error: `cannot read the review threads of pull request #${number}: ${threads.error}`,
                unreadable: true,
            };
        }
        const listing = listingOf(threads.value, reading, externalReview.config.bots);
        return { ok: true, value: { [THREADS_KEY]: JSON.stringify(listing) } };
    };
}

export const findingThreads = readThreads({ stage: "code-review", resolved: false });

function threadLine(thread: ListedThread): string {
    const { id, url, resolved, location, heading, markers, leftOut } = thread;
    const state = resolved ? "resolved" : "open";
    const marks = markers.map((marker) => `\`${marker}\``).join(", ");
    const line = `- \`${id}\`, ${state}, at ${location}: "${heading}"; markers ${marks}; ${url}`;
    return leftOut.length === 0 ? line : `${line}; ${leftOutComments(leftOut)}`;
}

function group(threads: readonly ListedThread[], which: ThreadGroup, none: string): string[] {
    const lines = threads.filter((thread) => thread.group === which).map(threadLine);
    return lines.length === 0 ? [none] : lines;
}

const listingIn = (context: StageContext, stage: ReadingStage) =>
    JSON.parse(contextValue(context, stage, THREADS_KEY)) as ThreadListing;

export const listedBots = (context: StageContext, stage: ReadingStage): string[] =>
    listingIn(context, stage).bots;

export const leftOutOfListing = (context: StageContext, stage: ReadingStage): LeftOut => {
    const { threads, leftOut } = listingIn(context, stage);
    return { threads: leftOut, comments: threads.flatMap((thread) => thread.leftOut) };
};

const leftOutLines = (links: readonly string[]): string[] =>
    links.length === 0
        ? []
        : [
              "",
              LEFT_OUT_TITLE,
              "",
              leftOutThreads(links.length),
              "",
              ...links.map((url) => `- ${url}`),
              "",
              "Wrap-up asks the person about those threads: link no entry to one.",
          ];

// The stage the threads were read for, and each group's heading and the line that stands for it
// when it is empty.
export interface ThreadGroups {
    stage: ReadingStage;
    published: readonly [heading: string, none: string];
    addressed: readonly [heading: string, none: string];
}

const CODE_REVIEW_GROUPS: ThreadGroups = {
    stage: "code-review",
    published: [
        "Threads a code review published",
        "None: no code review has published a thread here yet.",
    ],
    addressed: [
        "Findings passed on to code review",
        "None: no open thread is addressed to code review.",
    ],
};

// The external review lists these alone: the threads passed on to it, and those left out, are in its
// report.
export function publishedThreadLines(context: StageContext): string[] {
    const { stage, published } = CODE_REVIEW_GROUPS;
    return group(listingIn(context, stage).threads, "published", published[1]);
}

// The links of the comments left out of the threads `publishedThreadLines` lists.
export const publishedLeftOut = (context: StageContext): string[] =>
    listingIn(context, CODE_REVIEW_GROUPS.stage)
        .threads.filter((thread) => thread.group === "published")
        .flatMap((thread) => thread.leftOut);

export function threadLines(
    context: StageContext,
    { stage, published, addressed }: ThreadGroups = CODE_REVIEW_GROUPS,
): string[] {
    const { threads, leftOut } = listingIn(context, stage);
    return [
        `#### ${published[0]}`,
        "",
        ...group(threads, "published", published[1]),
        "",
        `#### ${addressed[0]}`,
        "",
        ...group(threads, "addressed", addressed[1]),
        ...leftOutLines(leftOut),
    ];
}
