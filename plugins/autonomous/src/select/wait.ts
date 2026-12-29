// The wait for the review bots. The pull request is found as the transition guards find it.

import { plural } from "../label-triage/render.ts";
import type {
    PullRequest,
    PullRequests,
    PullRequestsFactory,
    ReviewThread,
} from "../pull-request/port.ts";
import type { Forges } from "../pull-request/forges.ts";
import { pullRequestChecks } from "../review-bots/classify.ts";
import { threadsWithoutReply } from "../review-bots/decisions.ts";
import { botOf } from "../review-bots/identify.ts";
import { readExternalReview, type ExternalReviewRead } from "../review-bots/read.ts";
import type { ExternalReviewConfig, ReviewBot } from "../review-bots/types.ts";
import { workspaceOf } from "../transition/guards.ts";
import type { ExclusionVerdict } from "./excluded.ts";
import { failedRead } from "./forge-failures.ts";
import { hasOpenBesidesRequests, requestingPersons } from "./person-review.ts";
import type { ReviewBotsWait, StageName, WorkTask } from "./types.ts";

interface WaitDependencies {
    config: ExternalReviewConfig;
    state: string; // the state directory, whose attempt records name the workspace
    pullRequests: PullRequestsFactory;
    failureOf: Forges["failureOf"];
    apply: boolean; // only then is a draft marked ready
    now: Date;
}

// Null when the task's pull request is settled.
export type ReviewBotsCheck = (
    task: WorkTask,
    stage?: StageName,
) => Promise<ExclusionVerdict | null>;

interface Found {
    path: string; // the workspace the pull request is read from
    port: PullRequests;
    pullRequest: PullRequest;
}

type Lookup =
    | { ok: true; value: Found }
    | { ok: false; error: string; setAside?: ExclusionVerdict | null }; // set for a forge failure

async function pullRequestOf(
    task: WorkTask,
    dependencies: Pick<WaitDependencies, "state" | "pullRequests" | "failureOf">,
): Promise<Lookup> {
    const workspace = await workspaceOf(dependencies.state, { source: task.source, id: task.id });
    if (!workspace.ok) {
        return workspace;
    }
    const { path, branch } = workspace.value;
    const port = dependencies.pullRequests(path);
    const found = await port.find(branch);
    if (!found.ok) {
        return {
            ok: false,
            error: `cannot find the pull request of the branch ${branch}: ${found.error}`,
            setAside: await failedRead(dependencies.failureOf, path),
        };
    }
    return found.value === null
        ? { ok: false, error: `the branch ${branch} has no open pull request` }
        : { ok: true, value: { path, port, pullRequest: found.value } };
}

function link({ number, url }: PullRequest): ReviewBotsWait["pullRequest"] {
    return { number, url };
}

const waiting = (wait: ReviewBotsWait): ExclusionVerdict => ({
    reason: "waiting-for-review-bots",
    wait,
});

const unreadable = (
    pullRequest: PullRequest | null,
    error: string,
    draft: ReviewBotsWait["draft"] = null,
): ExclusionVerdict =>
    waiting({
        pullRequest: pullRequest === null ? null : link(pullRequest),
        draft,
        bots: [],
        running: [],
        reasons: [error],
    });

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

// The next run finds no draft, so only this report can say that the pull request was marked.
const markedThenFailed = (
    pullRequest: PullRequest,
    failure: ExclusionVerdict,
): ExclusionVerdict => {
    const marked = `pull request #${pullRequest.number} was marked ready for review`;
    return {
        ...failure,
        detail: [marked, failure.detail].join("; "),
        wait: {
            pullRequest: link(pullRequest),
            draft: "marked-ready",
            bots: [],
            running: [],
            reasons: [],
        },
    };
};

// Either way the task waits this run: marking it ready starts the review bots' wait (design D4).
// A pull request in wrap-up was converted to a draft by a person, so it stays one.
async function draftWait(
    found: Found,
    read: ExternalReviewRead,
    dependencies: WaitDependencies,
    stage: StageName | undefined,
): Promise<ExclusionVerdict> {
    const { path, port, pullRequest } = found;
    if (!dependencies.apply || stage === "wrap-up") {
        return waiting(waitOf(pullRequest, read, "left-draft"));
    }
    const marked = await port.ready(pullRequest.number);
    if (!marked.ok) {
        const wait = waitOf(pullRequest, read, "left-draft");
        const reason = `cannot mark pull request #${pullRequest.number} ready: ${marked.error}`;
        return waiting({ ...wait, reasons: [reason, ...wait.reasons] });
    }
    const again = await readExternalReview(
        port,
        pullRequest.number,
        dependencies.config,
        dependencies.now,
    );
    if (again.ok) {
        return waiting(waitOf(pullRequest, again.value, "marked-ready"));
    }
    const failure = await failedRead(dependencies.failureOf, path);
    return failure === null
        ? unreadable(pullRequest, again.error, "marked-ready")
        : markedThenFailed(pullRequest, failure);
}

export function reviewBotsCheck(dependencies: WaitDependencies): ReviewBotsCheck {
    return async (task, stage) => {
        const found = await pullRequestOf(task, dependencies);
        if (!found.ok) {
            return found.setAside ?? unreadable(null, found.error);
        }
        const { path, port, pullRequest } = found.value;
        const read = await readExternalReview(
            port,
            pullRequest.number,
            dependencies.config,
            dependencies.now,
        );
        if (!read.ok) {
            return (
                (await failedRead(dependencies.failureOf, path)) ??
                unreadable(pullRequest, read.error)
            );
        }
        if (read.value.draft) {
            return draftWait(found.value, read.value, dependencies, stage);
        }
        return read.value.settled.settled ? null : waiting(waitOf(pullRequest, read.value, null));
    };
}

// The waits of a task in wrap-up on a person. Null when nothing is waited for.
export type WrapUpCheck = (task: WorkTask) => Promise<ExclusionVerdict | null>;

type WrapUpDependencies = Pick<WaitDependencies, "state" | "pullRequests" | "failureOf"> & {
    bots: readonly ReviewBot[];
};

const forReplies = (detail: string): ExclusionVerdict => ({
    reason: "waiting-for-replies",
    detail,
});

interface Reading {
    port: PullRequests;
    number: number;
    bots: readonly ReviewBot[];
    cannotRead: (what: string, error: string) => Promise<ExclusionVerdict>;
}

// Read only once the decision threads hold every reply: a person's request for changes stands alone
// when nothing else is open, which the reviews, the head commit's checks and the merge state tell.
async function personReview(
    { port, number, bots, cannotRead }: Reading,
    threads: readonly ReviewThread[],
): Promise<ExclusionVerdict | null> {
    const isBot = (login: string) => botOf(login, bots) !== null;
    const reviews = await port.reviews(number);
    if (!reviews.ok) {
        return cannotRead("reviews", reviews.error);
    }
    const persons = requestingPersons(reviews.value, isBot);
    if (persons.length === 0) {
        return null;
    }
    const state = await port.state(number);
    if (!state.ok) {
        return cannotRead("state", state.error);
    }
    const runs = await port.checkRuns(state.value.head.sha);
    if (!runs.ok) {
        return cannotRead("check runs", runs.error);
    }
    const isAnythingElseOpen = hasOpenBesidesRequests({
        head: state.value.head.sha,
        threads,
        reviews: reviews.value,
        checks: pullRequestChecks(runs.value, bots),
        bots,
        mergeState: state.value.mergeStateStatus,
    });
    return isAnythingElseOpen
        ? null
        : {
              reason: "waiting-for-review",
              detail: `waiting for a new review from ${persons.join(", ")}`,
          };
}

const wrapUpWait = async (reading: Reading): Promise<ExclusionVerdict | null> => {
    const { port, number, bots, cannotRead } = reading;
    const threads = await port.threads(number);
    if (!threads.ok) {
        return cannotRead("review threads", threads.error);
    }
    const bare = threadsWithoutReply(threads.value, (login) => botOf(login, bots) !== null);
    return bare.length > 0
        ? forReplies(`waiting for your replies in ${plural(bare.length, "decision thread")}`)
        : personReview(reading, threads.value);
};

export function wrapUpCheck(dependencies: WrapUpDependencies): WrapUpCheck {
    return async (task) => {
        const found = await pullRequestOf(task, dependencies);
        if (!found.ok) {
            return found.setAside ?? forReplies(`waiting for your replies: ${found.error}`);
        }
        const { path, port, pullRequest } = found.value;
        const { number } = pullRequest;
        return wrapUpWait({
            port,
            number,
            bots: dependencies.bots,
            cannotRead: async (what, error) =>
                (await failedRead(dependencies.failureOf, path)) ??
                forReplies(
                    `waiting for your replies: cannot read the ${what} of pull request #${number}: ${error}`,
                ),
        });
    };
}
