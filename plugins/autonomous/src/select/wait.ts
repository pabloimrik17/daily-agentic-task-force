// The wait for the review bots, and the waits of a task in wrap-up on a person. The pull request is
// looked up in the task's repository, so neither an attempt record nor a worktree is needed.

import { existsSync } from "node:fs";
import { stat } from "node:fs/promises";
import { join } from "node:path";

import { taskKey } from "../attempts/record.ts";
import type { Scope } from "../config.ts";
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
import { shellWord } from "../shell-quote.ts";
import { ifPresent } from "../workspace/worktrees.ts";
import { type ExclusionVerdict, scopeOf } from "./excluded.ts";
import { openBesides, requestingPersons } from "./person-review.ts";
import type { BranchLocation, LocateTask } from "./task-branch.ts";
import type { ReviewBotsWait, StageName, WorkTask } from "./types.ts";

interface WaitDeps {
    config: ExternalReviewConfig;
    locate: LocateTask;
    pullRequests: PullRequestsFactory;
    apply: boolean; // only then is a draft marked ready
    scopes?: AcceptedScopes; // absent, no draft is left a draft for its task's scope
    now: Date;
}

// Read only when a draft would be marked ready, so no other wait needs the machine scope.
export type AcceptedScopes = () => Promise<Result<readonly Scope[]>>;

// Null when the task's pull request is settled.
export type ReviewBotsCheck = (task: WorkTask, stage?: StageName) => Promise<ReviewBotsWait | null>;

interface Found {
    port: PullRequests;
    pullRequest: PullRequest;
}

// For a repository or a worktree. One that was moved can leave its folder behind, without the `.git`.
async function isGone(directory: string): Promise<boolean> {
    try {
        return (await ifPresent(stat(join(directory, ".git")))) === null;
    } catch {
        return false; // not readable, so it may be there
    }
}

// Discarding the attempt would not help: a discarded record still names the old path. A launch with
// `--task` takes the repository that matches the task now, and the record it makes names that one. A
// worktree that stayed behind still points to the old path, and the launch fails on it with a bare
// Git error, so its repair is given here.
async function goneReason(
    task: WorkTask,
    { repository, branch, path }: BranchLocation,
): Promise<string> {
    const replaced = existsSync(repository) ? ", in place of what is left there," : "";
    const repair =
        path === undefined || (await isGone(path))
            ? ""
            : `run \`git worktree repair ${shellWord(path)}\` in it if you moved it, then `;
    return `the repository ${repository} of the branch ${branch}, which the task's latest attempt record names, no longer exists; on the machine with that record, move it back to that path${replaced} if the path is directly under the workspace root, or, with it elsewhere directly under that root, ${repair}launch the task once with /autonomous:run --apply --task ${taskKey(task.source, task.id)}`;
}

async function pullRequestOf(
    task: WorkTask,
    deps: Pick<WaitDeps, "locate" | "pullRequests">,
): Promise<Result<Found>> {
    const located = await deps.locate(task);
    if (!located.ok) {
        return located;
    }
    const { repository, branch } = located.value;
    const port = deps.pullRequests(repository);
    const found = await port.find(branch);
    if (!found.ok) {
        const error = (await isGone(repository))
            ? await goneReason(task, located.value)
            : `cannot find the pull request of the branch ${branch}: ${found.error}`;
        return { ok: false, error };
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

// A pull request in wrap-up was converted to a draft by a person, so it stays one. The scope is an
// exclusion checked after the waits, so the write is withheld here.
async function mayMark(
    task: WorkTask,
    stage: StageName | undefined,
    { apply, scopes }: WaitDeps,
): Promise<Result<boolean>> {
    if (!apply || stage === "wrap-up") {
        return { ok: true, value: false };
    }
    if (scopes === undefined) {
        return { ok: true, value: true };
    }
    const accepted = await scopes();
    return accepted.ok ? { ok: true, value: accepted.value.includes(scopeOf(task)) } : accepted;
}

// Either way the task waits this run: marking it ready starts the review bots' wait (design D4).
async function draftWait(
    found: Found,
    read: ExternalReviewRead,
    deps: WaitDeps,
    allowed: Result<boolean>,
): Promise<ReviewBotsWait> {
    const { port, pullRequest } = found;
    if (allowed.ok && !allowed.value) {
        return waitOf(pullRequest, read, "left-draft");
    }
    const marked = allowed.ok ? await port.ready(pullRequest.number) : allowed;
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
            const allowed = await mayMark(task, stage, deps);
            return draftWait(found.value, read.value, deps, allowed);
        }
        return read.value.settled.settled ? null : waitOf(pullRequest, read.value, null);
    };
}

// The waits of a task in wrap-up on a person. Null when nothing is waited for.
export type WrapUpCheck = (task: WorkTask) => Promise<ExclusionVerdict | null>;

type WrapUpDeps = Pick<WaitDeps, "locate" | "pullRequests"> & { bots: readonly ReviewBot[] };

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
