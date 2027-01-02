// The merge guards (spec ready-to-merge-stage, "Merge guards" and "Ready to merge prerequisites";
// design D2). One reading for three callers: the stage's prerequisites, transition mode and the
// merge answer. The named guards run first and stop at the first failure, so its reason is
// specific; GitHub's own merge state is read last and covers what they do not name.

import { plural } from "../label-triage/render.ts";
import type {
    PullRequestLifecycle,
    PullRequests,
    PullRequestState,
    ReviewThread,
} from "../pull-request/port.ts";
import { pullRequestChecks } from "../review-bots/classify.ts";
import type { ReviewBot } from "../review-bots/types.ts";

// What the guards read of the branch's pull request, for the question and the answer.
export interface MergeReading {
    number: number;
    url: string;
    title: string;
    state: PullRequestLifecycle; // OPEN when the guards held, MERGED when it was already merged
    head: string; // the head commit's full sha
}

// `merged`: the pull request already reads MERGED, so the guards were not checked (D5 step 1).
// `unreadable`: a read failed, as opposed to a guard read and found failing.
export type MergeGuards =
    | { outcome: "held"; reading: MergeReading }
    | { outcome: "merged"; reading: MergeReading }
    | { outcome: "failed"; reason: string }
    | { outcome: "unreadable"; reason: string };

type Stop = Extract<MergeGuards, { outcome: "failed" | "unreadable" }>;

const failed = (reason: string): Stop => ({ outcome: "failed", reason });

const unreadable = (reason: string): Stop => ({ outcome: "unreadable", reason });

interface Open {
    pullRequests: PullRequests;
    reading: MergeReading;
    state: PullRequestState;
    bots: readonly ReviewBot[]; // their check runs are not checks of the pull request
}

type Guard = (open: Open) => Promise<Stop | null> | Stop | null;

const notDraft: Guard = ({ reading, state }) =>
    state.draft ? failed(`pull request #${reading.number} is a draft`) : null;

// GitHub reports CLEAN there too, and `gh pr merge` would queue it or enable auto-merge.
const noMergeQueue: Guard = ({ reading, state }) =>
    state.mergeQueue
        ? failed(`the base branch of pull request #${reading.number} requires a merge queue`)
        : null;

// Classified as the external review's exit guard classifies them (review-bots/classify.ts).
const checksEnded: Guard = async ({ pullRequests, reading, bots }) => {
    const { number, head } = reading;
    const runs = await pullRequests.checkRuns(head);
    if (!runs.ok) {
        return unreadable(`cannot read the check runs of pull request #${number}: ${runs.error}`);
    }
    const {
        failed: [failure],
        running: [unfinished],
    } = pullRequestChecks(runs.value, bots);
    if (failure !== undefined) {
        return failed(`the check ${failure.name} concluded ${failure.conclusion} on ${head}`);
    }
    return unfinished === undefined
        ? null
        : failed(`the check ${unfinished.name} has not ended on ${head}`);
};

function threadName({ path, line, comments }: ReviewThread): string {
    const place = line === null ? path : `${path}:${line}`;
    const url = comments[0]?.url;
    return url === undefined ? place : `${place} (${url})`;
}

const threadsResolved: Guard = async ({ pullRequests, reading }) => {
    const { number } = reading;
    const threads = await pullRequests.threads(number);
    if (!threads.ok) {
        return unreadable(
            `cannot read the review threads of pull request #${number}: ${threads.error}`,
        );
    }
    const open = threads.value.filter(({ resolved }) => !resolved);
    const [first] = open;
    return first === undefined
        ? null
        : failed(
              `pull request #${number} has ${plural(open.length, "unresolved review thread")}, the first on ${threadName(first)}`,
          );
};

const CLEAN = "CLEAN";

const mergeStateClean: Guard = ({ reading, state }) =>
    state.mergeStateStatus === CLEAN
        ? null
        : failed(
              `GitHub reports the merge state ${state.mergeStateStatus} for pull request #${reading.number}`,
          );

const GUARDS: readonly Guard[] = [
    notDraft,
    noMergeQueue,
    checksEnded,
    threadsResolved,
    mergeStateClean,
];

async function openGuards(open: Open): Promise<MergeGuards> {
    for (const guard of GUARDS) {
        const stop = await guard(open);
        if (stop !== null) {
            return stop;
        }
    }
    return { outcome: "held", reading: open.reading };
}

// For the callers that refuse a merged pull request: the stage's prerequisites and the merge question.
export const alreadyMerged = ({ number }: MergeReading, branch: string): string =>
    `pull request #${number} of ${branch} is already merged; close the task in its tracker`;

// The newest pull request of the branch in any state; its lifecycle is the state's, read after it.
export async function mergeGuards(
    pullRequests: PullRequests,
    branch: string,
    bots: readonly ReviewBot[],
): Promise<MergeGuards> {
    const found = await pullRequests.findAny(branch);
    if (!found.ok) {
        return unreadable(`cannot look up the pull request of ${branch}: ${found.error}`);
    }
    if (found.value === null) {
        return failed(`the branch ${branch} has no pull request`);
    }
    const { number, url, title } = found.value;
    const state = await pullRequests.state(number, { settleMergeState: true });
    if (!state.ok) {
        return unreadable(`cannot read the state of pull request #${number}: ${state.error}`);
    }
    const reading = { number, url, title, state: state.value.state, head: state.value.head.sha };
    return byLifecycle({ pullRequests, reading, state: state.value, bots }, branch);
}

function byLifecycle(open: Open, branch: string): Promise<MergeGuards> | MergeGuards {
    const { reading } = open;
    if (reading.state === "MERGED") {
        return { outcome: "merged", reading };
    }
    return reading.state === "CLOSED"
        ? failed(`pull request #${reading.number} of ${branch} was closed without being merged`)
        : openGuards(open);
}
