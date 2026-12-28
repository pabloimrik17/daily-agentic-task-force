// A port answers for the repository of one directory: the attempt's worktree, or the repository
// when the worktree may be gone (discard). `git` and `gh` run on that directory. `twg` runs from
// the temporary directory, as the version checks of `gh` and `twg` do.

import type { Result } from "../result.ts";

export const EMPTY_COMMIT_SUBJECT = "chore: open the pull request of ";

export interface PullRequest {
    number: number;
    url: string;
    title: string;
}

export type PullRequestLifecycle = "OPEN" | "MERGED" | "CLOSED";

interface MergeRequest {
    method: "merge" | "squash" | "rebase"; // the same values as MergeMethod of config.ts
    head: string; // the full sha the human saw; `--match-head-commit` refuses any other
}

interface StateOptions {
    settleMergeState?: boolean;
}

interface OpenRequest {
    base: string;
    branch: string;
    title: string;
    bodyFile: string;
}

// Review threads exist only in GitHub's GraphQL API (design D8 of add-code-review-stage).
export type DiffSide = "LEFT" | "RIGHT";

export interface ThreadComment {
    id: string; // GraphQL node id
    body: string;
    url: string;
    author: string; // login; empty when the account is gone
    association?: string; // GitHub's authorAssociation; absent means untrusted (src/trust.ts)
    createdAt: string; // ISO 8601
}

export interface ReviewThread {
    id: string; // GraphQL node id
    path: string;
    subjectType: "LINE" | "FILE";
    line: number | null; // null at file level, or when GitHub no longer places it
    startLine: number | null;
    side: DiffSide | null;
    resolved: boolean;
    outdated: boolean;
    comments: ThreadComment[]; // oldest first; the first one's url is the thread's
}

export type ThreadAnchor =
    | { kind: "line"; path: string; line: number; startLine?: number; side: DiffSide }
    | { kind: "file"; path: string };

export interface NewThread {
    anchor: ThreadAnchor;
    body: string;
}

export interface PostedReview {
    id: string;
    url: string;
}

// A comment as the read-back of the QA comment needs it (design D6 of add-qa-stage): the body holds
// the marker and the asset references gh wrote in place of the attached files.
export interface PullRequestComment {
    url: string;
    body: string;
}

// What GitHub tells of the repository owner's plan, which sets the video limit (10 MB on Free,
// 100 MB otherwise). `plan` is GitHub's plan name, lower case, and null when the token cannot read it.
export interface OwnerPlan {
    owner: string; // login
    plan: string | null;
}

// The oldest `gh` whose `pr comment` takes `--attach`. When an older one fails a read for what looks
// like the repository, the failure counts against all of GitHub.
export const MINIMUM_GH_VERSION = "2.99.0";

// What both forges tell of a pull request.
export interface PullRequestSummary {
    state: PullRequestLifecycle;
    draft: boolean;
    base: string; // the branch it merges into, which need not be the default branch
    head: string; // the id of its head commit: full on GitHub, possibly abbreviated on Bitbucket
}

// Shared by every forge (git-operations.ts).
export interface GitOperations {
    ahead: (base: string) => Promise<Result<number>>; // commits on HEAD that origin/<base> lacks, after fetching it
    commitsSince: (base: string, since: string) => Promise<Result<string[]>>; // short ids on HEAD, not on origin/<base>, without the empty commit of pull-request mode
    emptyCommit: (message: string) => Promise<Result<void>>;
    push: (branch: string) => Promise<Result<void>>; // never forced; hooks run
    fetchBase: (base: string) => Promise<Result<void>>; // `git fetch origin <base>`: a branch, or a refspec to choose the ref it updates
}

// What every forge offers.
export interface CorePullRequests {
    defaultBranch: () => Promise<Result<string>>;
    find: (branch: string) => Promise<Result<PullRequest | null>>; // the open one; merged and closed ones never count
    // The newest pull request of the branch in any state; `find` stays the open one.
    findAny: (
        branch: string,
    ) => Promise<Result<(PullRequest & { state: PullRequestLifecycle }) | null>>;
    summary: (number: number) => Promise<Result<PullRequestSummary>>;
    open: (request: OpenRequest) => Promise<Result<PullRequest>>; // always a draft
    edit: (number: number, change: { title?: string; bodyFile: string }) => Promise<Result<void>>;
    ready: (number: number) => Promise<Result<void>>; // marks a draft ready for review
    comment: (number: number, file: string) => Promise<Result<void>>;
    comments: (number: number) => Promise<Result<string[]>>; // bodies, oldest first
}

// What only GitHub offers.
export interface ReviewAndMerge {
    // Fails when a label does not exist in the repository; gh creates none.
    addLabels: (number: number, labels: readonly string[]) => Promise<Result<void>>;
    // One `gh pr comment --body-file <file> --attach <a> ...`: the comment and its files in one command.
    // Each attachment is `<path>` or `<path>#<alt text>`, as gh reads it; a body reference must use the same path.
    commentAttached: (
        number: number,
        file: string,
        attachments: readonly string[],
    ) => Promise<Result<void>>;
    checkAttach: () => Promise<Result<void>>; // an error naming the gh version found and MINIMUM_GH_VERSION when it is older
    commentRecords: (number: number) => Promise<Result<PullRequestComment[]>>; // oldest first, with their URLs
    ownerPlan: () => Promise<Result<OwnerPlan>>; // the repository owner's login and plan; plan is null when unreadable
    threads: (number: number) => Promise<Result<ReviewThread[]>>; // every review thread, any author
    pendingReview: (number: number) => Promise<Result<string | null>>; // the url of this account's pending review
    // One review with the event COMMENT: a pending review, one thread per entry, then submitted.
    review: (
        number: number,
        body: string,
        threads: readonly NewThread[],
    ) => Promise<Result<PostedReview>>;
    reply: (thread: string, body: string) => Promise<Result<void>>;
    resolve: (thread: string) => Promise<Result<void>>;
    unresolve: (thread: string) => Promise<Result<void>>;
    // `settleMergeState`: retry UNKNOWN of an open pull request (only the merge guards ask);
    // without it the merge state is returned as read, at once.
    state: (number: number, options?: StateOptions) => Promise<Result<PullRequestState>>;
    // Never `--delete-branch`, `--auto` or `--admin`.
    merge: (number: number, request: MergeRequest) => Promise<Result<void>>;
    checkRuns: (sha: string) => Promise<Result<CheckRun[]>>; // every check run of the commit, every page
    checkSuites: (sha: string) => Promise<Result<CheckSuite[]>>; // every check suite of the commit, every page
    reviews: (number: number) => Promise<Result<Review[]>>; // oldest first
    dismiss: (number: number, review: string, message: string) => Promise<Result<void>>; // the node id names the review; the number is not sent
}

// What the adapter of one forge provides.
export type ForgePullRequests = CorePullRequests & ReviewAndMerge;

export type PullRequests = GitOperations & ForgePullRequests;

// What the wait and the quiet round of external review read (design D2 of add-external-review-stage).
export interface PullRequestState {
    state: PullRequestLifecycle;
    // GitHub's own verdict (CLEAN, BLOCKED, BEHIND, UNSTABLE, ...). Asked to, the port settles
    // UNKNOWN of an open pull request with the read-back delays and reports it unreadable when it
    // stays.
    mergeStateStatus: string;
    draft: boolean;
    // The base branch requires a merge queue (isMergeQueueEnabled): there `gh pr merge` queues the
    // pull request or enables auto-merge instead of merging it.
    mergeQueue: boolean;
    base: string; // the branch it merges into (baseRefName), which need not be the default branch
    head: { sha: string; committedAt: string }; // the head commit's id and committer time, ISO 8601
    readyAt: string | null; // the last ReadyForReviewEvent; null when it never had one
}

export interface CheckRun {
    name: string;
    app: string; // the app's slug; empty when the run has none
    status: string; // queued, in_progress or completed
    conclusion: string | null; // null until completed
    title: string | null;
    summary: string | null;
    url: string;
    startedAt: string | null; // ISO 8601
    completedAt: string | null;
}

// A check suite is created when a commit is pushed, one per app that listens to it, so the earliest
// `createdAt` is the push time (design D1 of cap-review-bot-waits).
export interface CheckSuite {
    createdAt: string; // ISO 8601
}

export interface Review {
    id: string; // the GraphQL node id, which is what `dismiss` takes (not the REST number)
    author: string; // login as the API gives it; compare with a review bot's through review-bots/identify.ts
    association?: string; // the reviewer's authorAssociation; absent means untrusted (src/trust.ts)
    state: string; // APPROVED, CHANGES_REQUESTED, COMMENTED, DISMISSED or PENDING
    commit: string | null; // the commit it was left on
    body: string;
    url: string;
}

export type PullRequestsFactory = (directory: string) => PullRequests;
