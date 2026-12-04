// The wait for the review bots (spec work-selection, "Waiting for review bots"; spec review-bots,
// "The pull request of a task in external-review or wrap-up", "A draft pull request in
// external-review is marked ready" and "A draft pull request in wrap-up waits"; design D5). The
// pull request is found as the transition guards find it.

import { plural } from "../label-triage/render.ts";
import type {
    PullRequest,
    PullRequests,
    PullRequestsFactory,
    ReviewThread,
} from "../pull-request/port.ts";
import type { Result } from "../result.ts";
import { pullRequestChecks } from "../review-bots/classify.ts";
import { threadsWithoutReply } from "../review-bots/decisions.ts";
import { botOf } from "../review-bots/identify.ts";
import { type ExternalReviewRead, readExternalReview } from "../review-bots/read.ts";
import type { ExternalReviewConfig, ReviewBot } from "../review-bots/types.ts";
import { workspaceOf } from "../transition/guards.ts";
import type { ExclusionVerdict } from "./excluded.ts";
import { openBesides, requestingPersons } from "./person-review.ts";
import type { ReviewBotsWait, StageName, WorkTask } from "./types.ts";

interface WaitDeps {
    config: ExternalReviewConfig;
    state: string; // the state directory, whose attempt records name the workspace
    pullRequests: PullRequestsFactory;
    apply: boolean; // only then is a draft marked ready
    now: Date;
}

// Null when the task's pull request is settled. `stage`: the stage the task is selected for.
export type ReviewBotsCheck = (task: WorkTask, stage?: StageName) => Promise<ReviewBotsWait | null>;

interface Found {
    port: PullRequests;
    pullRequest: PullRequest;
}

async function pullRequestOf(
    task: WorkTask,
    deps: Pick<WaitDeps, "state" | "pullRequests">,
): Promise<Result<Found>> {
    const workspace = await workspaceOf(deps.state, { source: task.source, id: task.id });
    if (!workspace.ok) {
        return workspace;
    }
    const { path, branch } = workspace.value;
    const port = deps.pullRequests(path);
    const found = await port.find(branch);
    if (!found.ok) {
        return {
            ok: false,
            error: `cannot find the pull request of the branch ${branch}: ${found.error}`,
        };
    }
    return found.value === null
        ? { ok: false, error: `the branch ${branch} has no open pull request` }
        : { ok: true, value: { port, pullRequest: found.value } };
}

function link({ number, url }: PullRequest): ReviewBotsWait["pullRequest"] {
    return { number, url };
}

function unreadable(pullRequest: PullRequest | null, error: string): ReviewBotsWait {
    return {
        pullRequest: pullRequest === null ? null : link(pullRequest),
        draft: null,
        bots: [],
        running: [],
        reasons: [error],
    };
}

function waitOf(
    pullRequest: PullRequest,
    read: ExternalReviewRead,
    draft: ReviewBotsWait["draft"],
): ReviewBotsWait {
    return {
        pullRequest: link(pullRequest),
        draft,
        bots: read.bots,
        running: read.checks.running.map(({ name }) => name),
        reasons: read.settled.reasons,
    };
}

// Either way the task waits this run: marking it ready starts the review bots' wait (design D4).
// A pull request in wrap-up was converted to a draft by a person, so it stays one.
async function draftWait(
    found: Found,
    read: ExternalReviewRead,
    deps: WaitDeps,
    stage: StageName | undefined,
): Promise<ReviewBotsWait> {
    const { port, pullRequest } = found;
    if (!deps.apply || stage === "wrap-up") {
        return waitOf(pullRequest, read, "left-draft");
    }
    const marked = await port.ready(pullRequest.number);
    if (!marked.ok) {
        const wait = waitOf(pullRequest, read, "left-draft");
        const reason = `cannot mark pull request #${pullRequest.number} ready: ${marked.error}`;
        return { ...wait, reasons: [reason, ...wait.reasons] };
    }
    const again = await readExternalReview(port, pullRequest.number, deps.config, deps.now);
    const wait = again.ok
        ? waitOf(pullRequest, again.value, "marked-ready")
        : unreadable(pullRequest, again.error);
    return { ...wait, draft: "marked-ready" };
}

export function reviewBotsCheck(deps: WaitDeps): ReviewBotsCheck {
    return async (task, stage) => {
        const found = await pullRequestOf(task, deps);
        if (!found.ok) {
            return unreadable(null, found.error);
        }
        const { port, pullRequest } = found.value;
        const read = await readExternalReview(port, pullRequest.number, deps.config, deps.now);
        if (!read.ok) {
            return unreadable(pullRequest, read.error);
        }
        if (read.value.draft) {
            return draftWait(found.value, read.value, deps, stage);
        }
        return read.value.settled.settled ? null : waitOf(pullRequest, read.value, null);
    };
}

// The waits of a task in wrap-up on a person (spec work-selection, "A task waiting for replies in
// its decision threads is excluded" and "A task waiting for a person's review is excluded"; design
// D2, D3 of add-wrap-up-stage). Null when nothing is waited for.
export type WrapUpCheck = (task: WorkTask) => Promise<ExclusionVerdict | null>;

type WrapUpDeps = Pick<WaitDeps, "state" | "pullRequests"> & { bots: readonly ReviewBot[] };

const forReplies = (detail: string): ExclusionVerdict => ({
    reason: "waiting-for-replies",
    detail,
});

function cannotRead(what: string, number: number, error: string): ExclusionVerdict {
    return forReplies(
        `waiting for your replies: cannot read the ${what} of pull request #${number}: ${error}`,
    );
}

// Read only once the decision threads hold every reply: a person's request for changes stands alone
// when nothing else is open, which the reviews, the head commit's checks and the merge state tell.
async function personReview(
    port: PullRequests,
    number: number,
    threads: readonly ReviewThread[],
    bots: readonly ReviewBot[],
): Promise<ExclusionVerdict | null> {
    const isBot = (login: string) => botOf(login, bots) !== null;
    const reviews = await port.reviews(number);
    if (!reviews.ok) {
        return cannotRead("reviews", number, reviews.error);
    }
    const persons = requestingPersons(reviews.value, isBot);
    if (persons.length === 0) {
        return null;
    }
    const state = await port.state(number);
    if (!state.ok) {
        return cannotRead("state", number, state.error);
    }
    const runs = await port.checkRuns(state.value.head.sha);
    if (!runs.ok) {
        return cannotRead("check runs", number, runs.error);
    }
    const open = openBesides({
        head: state.value.head.sha,
        threads,
        reviews: reviews.value,
        checks: pullRequestChecks(runs.value, bots),
        bots,
        mergeState: state.value.mergeStateStatus,
    });
    return open
        ? null
        : {
              reason: "waiting-for-review",
              detail: `waiting for a new review from ${persons.join(", ")}`,
          };
}

async function wrapUpWait(
    port: PullRequests,
    number: number,
    bots: readonly ReviewBot[],
): Promise<ExclusionVerdict | null> {
    const threads = await port.threads(number);
    if (!threads.ok) {
        return cannotRead("review threads", number, threads.error);
    }
    const bare = threadsWithoutReply(threads.value, (login) => botOf(login, bots) !== null);
    return bare.length > 0
        ? forReplies(`waiting for your replies in ${plural(bare.length, "decision thread")}`)
        : personReview(port, number, threads.value, bots);
}

export function wrapUpCheck(deps: WrapUpDeps): WrapUpCheck {
    return async (task) => {
        const found = await pullRequestOf(task, deps);
        if (!found.ok) {
            return forReplies(`waiting for your replies: ${found.error}`);
        }
        const { port, pullRequest } = found.value;
        return wrapUpWait(port, pullRequest.number, deps.bots);
    };
}
