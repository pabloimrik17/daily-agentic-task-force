// `gh` reads its repository from its working directory, so its exec is made with `cwd: directory`.

import { READ_BACK_TRIES, readUntil, type Wait } from "../read-back.ts";
import type { Result } from "../result.ts";
import {
    array,
    choice,
    isFieldTrue,
    number,
    object,
    ParseError,
    string,
    type Json,
} from "../validate.ts";
import { isOlder, versionIn } from "./cli-version.ts";
import {
    answerIn,
    nothing,
    printed,
    valueIn,
    type Answer,
    type ForgeCall,
    type ForgeCalls,
} from "./forge-calls.ts";
import { GH } from "./failures.ts";
import type {
    CheckRun,
    CheckSuite,
    CorePullRequests,
    DiffSide,
    ForgePullRequests,
    NewThread,
    OwnerPlan,
    PostedReview,
    PullRequest,
    PullRequestComment,
    PullRequestLifecycle,
    PullRequestState,
    PullRequestSummary,
    Review,
    ReviewAndMerge,
    ReviewThread,
    ThreadAnchor,
    ThreadComment,
} from "./port.ts";

function readPullRequest(value: unknown, path: string): PullRequest {
    const json = object(value, path);
    return {
        number: number(json, "number", path),
        url: string(json, "url", path),
        title: string(json, "title", path),
    };
}

function readDefaultBranch(json: unknown): string {
    const ref = object(object(json, "output").defaultBranchRef, "output.defaultBranchRef");
    return string(ref, "name", "output.defaultBranchRef");
}

// `--head` matches the branch name alone, so a pull request from a fork with the same branch name
// is skipped: the first one listed whose head is in this repository, or -1.
function ownIndex(list: unknown[]): number {
    return list.findIndex((item, index) => {
        const path = `output[${index}]`;
        return !isFieldTrue(object(item, path), "isCrossRepository", path);
    });
}

const LIST_LIMIT = 100;

// The newest first, as `gh pr list` orders it. A full list with none of the repository's own proves
// nothing: the branch's pull request may be past the limit.
const ownIn = <T>(
    read: (item: unknown, path: string) => T,
): ((stdout: string) => Answer<T | null>) =>
    answerIn((json) => {
        const list = array(json, "output");
        const own = ownIndex(list);
        if (own !== -1) {
            return { ok: true, value: read(list[own], `output[${own}]`) };
        }
        return list.length < LIST_LIMIT
            ? { ok: true, value: null }
            : {
                  ok: false,
                  error: `the listing may be cut: it holds ${list.length} pull requests, none from the repository itself`,
              };
    });

const LIFECYCLES: readonly PullRequestLifecycle[] = ["OPEN", "MERGED", "CLOSED"];

const readAnyPullRequest = (
    value: unknown,
    path: string,
): PullRequest & { state: PullRequestLifecycle } => {
    const state = choice(object(value, path), "state", path, LIFECYCLES);
    return { ...readPullRequest(value, path), state };
};

const readSummary = (json: unknown): PullRequestSummary => {
    const summary = object(json, "output");
    return {
        state: choice(summary, "state", "output", LIFECYCLES),
        draft: isFieldTrue(summary, "isDraft", "output"),
        base: string(summary, "baseRefName", "output"),
        head: string(summary, "headRefOid", "output"),
    };
};

function readCommentBodies(json: unknown): string[] {
    const comments = array(object(json, "output").comments, "output.comments");
    return comments.map((comment, index) => {
        const path = `output.comments[${index}]`;
        return string(object(comment, path), "body", path);
    });
}

function readCommentRecords(json: unknown): PullRequestComment[] {
    const comments = array(object(json, "output").comments, "output.comments");
    return comments.map((comment, index) => {
        const path = `output.comments[${index}]`;
        const item = object(comment, path);
        return { url: string(item, "url", path), body: string(item, "body", path) };
    });
}

// `gh pr create` prints the new pull request's URL, `…/pull/<n>`, as its last line.
const createdAs =
    (title: string): ((stdout: string) => Answer<PullRequest>) =>
    (stdout) => {
        const url = stdout.trim().split("\n").at(-1)?.trim() ?? "";
        const match = /\/pull\/(\d+)$/.exec(url);
        if (match === null) {
            const shown = JSON.stringify(stdout.trim());
            return { ok: false, error: `unparseable output: no pull request URL in ${shown}` };
        }
        return { ok: true, value: { number: Number(match[1]), url, title } };
    };

// Review threads exist only in GitHub's GraphQL API (design D8 of add-code-review-stage). Strings go
// with `-f`, so a body such as "true" or "12" stays a string; `-F` types the numbers and fills
// gh's `{owner}` and `{repo}` placeholders from the working directory's repository.

const PULL_REQUEST_VARIABLES = "$owner: String!, $name: String!, $number: Int!";

function onPullRequest(selection: string): string {
    return `repository(owner: $owner, name: $name) { pullRequest(number: $number) { ${selection} } }`;
}

const COMMENTS_FIELDS =
    "pageInfo { hasNextPage endCursor } nodes { id body url author { login } authorAssociation createdAt }";

const THREADS_QUERY = `query ReviewThreads(${PULL_REQUEST_VARIABLES}, $after: String) {
  ${onPullRequest(`reviewThreads(first: 100, after: $after) {
    pageInfo { hasNextPage endCursor }
    nodes {
      id path subjectType line startLine diffSide isResolved isOutdated
      comments(first: 100) { ${COMMENTS_FIELDS} }
    }
  }`)}
}`;

const COMMENTS_QUERY = `query ThreadComments($thread: ID!, $after: String) {
  node(id: $thread) {
    ... on PullRequestReviewThread { comments(first: 100, after: $after) { ${COMMENTS_FIELDS} } }
  }
}`;

// GitHub shows a pending review only to its author.
const PENDING_REVIEW_QUERY = `query PendingReview(${PULL_REQUEST_VARIABLES}) {
  ${onPullRequest("reviews(states: PENDING, first: 1) { nodes { url } }")}
}`;

const PULL_REQUEST_ID_QUERY = `query PullRequestId(${PULL_REQUEST_VARIABLES}) {
  ${onPullRequest("id")}
}`;

// No event: the review stays pending until it is submitted.
const ADD_REVIEW_MUTATION = `mutation AddPullRequestReview($pullRequest: ID!) {
  addPullRequestReview(input: { pullRequestId: $pullRequest }) { pullRequestReview { id } }
}`;

// A variable left out leaves its input field unset.
const ADD_THREAD_MUTATION = `mutation AddPullRequestReviewThread(
  $review: ID!, $path: String!, $body: String!, $subjectType: PullRequestReviewThreadSubjectType!,
  $line: Int, $side: DiffSide, $startLine: Int, $startSide: DiffSide
) {
  addPullRequestReviewThread(input: {
    pullRequestReviewId: $review, path: $path, body: $body, subjectType: $subjectType,
    line: $line, side: $side, startLine: $startLine, startSide: $startSide
  }) { thread { id } }
}`;

// The event is fixed: a run never approves or requests changes.
const SUBMIT_REVIEW_MUTATION = `mutation SubmitPullRequestReview($review: ID!, $body: String!) {
  submitPullRequestReview(input: { pullRequestReviewId: $review, event: COMMENT, body: $body }) { pullRequestReview { id url } }
}`;

const DELETE_REVIEW_MUTATION = `mutation DeletePullRequestReview($review: ID!) {
  deletePullRequestReview(input: { pullRequestReviewId: $review }) { pullRequestReview { id } }
}`;

const REPLY_MUTATION = `mutation AddPullRequestReviewThreadReply($thread: ID!, $body: String!) {
  addPullRequestReviewThreadReply(input: { pullRequestReviewThreadId: $thread, body: $body }) { comment { id } }
}`;

const RESOLVE_MUTATION = `mutation ResolveReviewThread($thread: ID!) {
  resolveReviewThread(input: { threadId: $thread }) { thread { id } }
}`;

const UNRESOLVE_MUTATION = `mutation UnresolveReviewThread($thread: ID!) {
  unresolveReviewThread(input: { threadId: $thread }) { thread { id } }
}`;

function text(name: string, value: string): string[] {
    return ["-f", `${name}=${value}`];
}

function typed(name: string, value: number | string): string[] {
    return ["-F", `${name}=${value}`];
}

function pullRequestVariables(pullNumber: number): string[] {
    return [
        ...typed("owner", "{owner}"),
        ...typed("name", "{repo}"),
        ...typed("number", pullNumber),
    ];
}

function cursor(after: string | null): string[] {
    return after === null ? [] : text("after", after);
}

function graphQlErrors(response: Json): string | null {
    const errors = response.errors;
    if (!Array.isArray(errors) || errors.length === 0) {
        return null;
    }
    return errors
        .map((error: unknown) => {
            const message = (error as { message?: unknown } | null)?.message;
            return typeof message === "string" ? message : JSON.stringify(error);
        })
        .join("; ");
}

// gh exits non-zero when a response holds `errors`; they are read here too, so that a 200 response
// holding them is never taken for data.
const dataIn = <T>(read: (data: Json) => T): ((stdout: string) => Answer<T>) =>
    answerIn((json) => {
        const response = object(json, "output");
        const errors = graphQlErrors(response);
        return errors === null
            ? { ok: true, value: read(object(response.data, "output.data")) }
            : { ok: false, error: errors, said: { message: errors } };
    });

async function graphql<T>(
    call: ForgeCall,
    label: string,
    query: string,
    variables: string[],
    read: (data: Json) => T,
): Promise<Result<T>> {
    return call(label, ["api", "graphql", "-f", `query=${query}`, ...variables], dataIn(read));
}

function ignoreData(): void {}

function nullableNumber(parent: Json, key: string, path: string): number | null {
    return parent[key] === null ? null : number(parent, key, path);
}

function nullableString(parent: Json, key: string, path: string): string | null {
    return parent[key] === null ? null : string(parent, key, path);
}

function pullRequestOf(data: Json): Json {
    const repository = object(data.repository, "output.data.repository");
    return object(repository.pullRequest, "output.data.repository.pullRequest");
}

function payloadNode(data: Json, mutation: string, node: string): Json {
    const payload = object(data[mutation], `output.data.${mutation}`);
    return object(payload[node], `output.data.${mutation}.${node}`);
}

function payloadId(data: Json, mutation: string, node: string): string {
    return string(payloadNode(data, mutation, node), "id", `output.data.${mutation}.${node}`);
}

interface Page<T> {
    nodes: T[];
    next: string | null;
}

function readPage<T>(
    value: unknown,
    path: string,
    read: (node: unknown, path: string) => T,
): Page<T> {
    const connection = object(value, path);
    const info = object(connection.pageInfo, `${path}.pageInfo`);
    const hasMore = isFieldTrue(info, "hasNextPage", `${path}.pageInfo`);
    return {
        nodes: array(connection.nodes, `${path}.nodes`).map((node, index) =>
            read(node, `${path}.nodes[${index}]`),
        ),
        next: hasMore ? string(info, "endCursor", `${path}.pageInfo`) : null,
    };
}

async function collect<T>(
    fetchPage: (after: string | null) => Promise<Result<Page<T>>>,
    first: string | null,
): Promise<Result<T[]>> {
    const all: T[] = [];
    let after = first;
    do {
        const page = await fetchPage(after);
        if (!page.ok) {
            return page;
        }
        all.push(...page.value.nodes);
        after = page.value.next;
    } while (after !== null);
    return { ok: true, value: all };
}

// GitHub's `authorAssociation`; left out when absent, which reads as untrusted (src/trust.ts).
function association(json: Json, path: string): { association?: string } {
    return json.authorAssociation === undefined
        ? {}
        : { association: string(json, "authorAssociation", path) };
}

function readComment(value: unknown, path: string): ThreadComment {
    const json = object(value, path);
    const author = json.author === null ? null : object(json.author, `${path}.author`);
    return {
        id: string(json, "id", path),
        body: string(json, "body", path),
        url: string(json, "url", path),
        author: author === null ? "" : string(author, "login", `${path}.author`),
        ...association(json, path),
        createdAt: string(json, "createdAt", path),
    };
}

const SUBJECT_TYPES: readonly ReviewThread["subjectType"][] = ["LINE", "FILE"];

const DIFF_SIDES: readonly DiffSide[] = ["LEFT", "RIGHT"];

interface ListedThread {
    thread: ReviewThread;
    moreComments: string | null;
}

// GitHub gives a single-line thread a start line equal to its line; the port keeps it for a
// multi-line thread.
function readThread(value: unknown, path: string): ListedThread {
    const json = object(value, path);
    const line = nullableNumber(json, "line", path);
    const startLine = nullableNumber(json, "startLine", path);
    const comments = readPage(json.comments, `${path}.comments`, readComment);
    return {
        thread: {
            id: string(json, "id", path),
            path: string(json, "path", path),
            subjectType: choice(json, "subjectType", path, SUBJECT_TYPES),
            line,
            startLine: startLine === line ? null : startLine,
            side: json.diffSide === null ? null : choice(json, "diffSide", path, DIFF_SIDES),
            resolved: isFieldTrue(json, "isResolved", path),
            outdated: isFieldTrue(json, "isOutdated", path),
            comments: comments.nodes,
        },
        moreComments: comments.next,
    };
}

function readThreadPage(data: Json): Page<ListedThread> {
    const path = "output.data.repository.pullRequest.reviewThreads";
    return readPage(pullRequestOf(data).reviewThreads, path, readThread);
}

function readCommentPage(data: Json): Page<ThreadComment> {
    const node = object(data.node, "output.data.node");
    return readPage(node.comments, "output.data.node.comments", readComment);
}

function readPendingReview(data: Json): string | null {
    const path = "output.data.repository.pullRequest.reviews";
    const reviews = object(pullRequestOf(data).reviews, path);
    const [first] = array(reviews.nodes, `${path}.nodes`);
    return first === undefined
        ? null
        : string(object(first, `${path}.nodes[0]`), "url", `${path}.nodes[0]`);
}

const listThreads = async (
    call: ForgeCall,
    pullNumber: number,
): Promise<Result<ReviewThread[]>> => {
    const label = `gh api graphql reviewThreads ${pullNumber}`;
    const variables = pullRequestVariables(pullNumber);
    const listed = await collect(
        async (after) =>
            graphql(call, label, THREADS_QUERY, [...variables, ...cursor(after)], readThreadPage),
        null,
    );
    if (!listed.ok) {
        return listed;
    }
    const threads: ReviewThread[] = [];
    for (const { thread, moreComments } of listed.value) {
        const rest = await restOfComments(call, thread.id, moreComments);
        if (!rest.ok) {
            return rest;
        }
        threads.push({ ...thread, comments: [...thread.comments, ...rest.value] });
    }
    return { ok: true, value: threads };
};

async function restOfComments(
    call: ForgeCall,
    thread: string,
    after: string | null,
): Promise<Result<ThreadComment[]>> {
    if (after === null) {
        return { ok: true, value: [] };
    }
    const label = `gh api graphql comments ${thread}`;
    const variables = text("thread", thread);
    return collect(
        async (page) =>
            graphql(call, label, COMMENTS_QUERY, [...variables, ...cursor(page)], readCommentPage),
        after,
    );
}

function anchorVariables(anchor: ThreadAnchor): string[] {
    if (anchor.kind === "file") {
        return text("subjectType", "FILE");
    }
    const { line, startLine, side } = anchor;
    const range =
        startLine === undefined || startLine === line
            ? []
            : [...typed("startLine", startLine), ...text("startSide", side)];
    return [
        ...text("subjectType", "LINE"),
        ...typed("line", line),
        ...text("side", side),
        ...range,
    ];
}

function anchorName(anchor: ThreadAnchor): string {
    return anchor.kind === "file" ? anchor.path : `${anchor.path}:${anchor.line}`;
}

async function addThreads(
    call: ForgeCall,
    review: string,
    threads: readonly NewThread[],
): Promise<Result<void>> {
    for (const { anchor, body } of threads) {
        const label = `gh api graphql addPullRequestReviewThread ${anchorName(anchor)}`;
        const variables = [
            ...text("review", review),
            ...text("path", anchor.path),
            ...text("body", body),
            ...anchorVariables(anchor),
        ];
        const added = await graphql(call, label, ADD_THREAD_MUTATION, variables, (data) =>
            payloadId(data, "addPullRequestReviewThread", "thread"),
        );
        if (!added.ok) {
            return added;
        }
    }
    return { ok: true, value: undefined };
}

const submitReview = async (
    call: ForgeCall,
    review: string,
    body: string,
): Promise<Result<PostedReview>> => {
    const label = `gh api graphql submitPullRequestReview ${review}`;
    const variables = [...text("review", review), ...text("body", body)];
    return graphql(call, label, SUBMIT_REVIEW_MUTATION, variables, (data) => {
        const path = "output.data.submitPullRequestReview.pullRequestReview";
        const posted = payloadNode(data, "submitPullRequestReview", "pullRequestReview");
        return { id: string(posted, "id", path), url: string(posted, "url", path) };
    });
};

// A pending review left behind would block the next run's, since an account holds one per
// pull request.
const discardReview = async (
    call: ForgeCall,
    review: string,
    error: string,
): Promise<Result<never>> => {
    const label = `gh api graphql deletePullRequestReview ${review}`;
    const deleted = await graphql(
        call,
        label,
        DELETE_REVIEW_MUTATION,
        text("review", review),
        ignoreData,
    );
    const outcome = deleted.ok ? `the pending review ${review} was deleted` : deleted.error;
    return { ok: false, error: `${error}; ${outcome}` };
};

async function postReview(
    call: ForgeCall,
    pullNumber: number,
    body: string,
    threads: readonly NewThread[],
): Promise<Result<PostedReview>> {
    const pullRequest = await graphql(
        call,
        `gh api graphql pullRequest ${pullNumber}`,
        PULL_REQUEST_ID_QUERY,
        pullRequestVariables(pullNumber),
        (data) => string(pullRequestOf(data), "id", "output.data.repository.pullRequest"),
    );
    if (!pullRequest.ok) {
        return pullRequest;
    }
    const pending = await graphql(
        call,
        `gh api graphql addPullRequestReview ${pullNumber}`,
        ADD_REVIEW_MUTATION,
        text("pullRequest", pullRequest.value),
        (data) => payloadId(data, "addPullRequestReview", "pullRequestReview"),
    );
    if (!pending.ok) {
        return pending;
    }
    const added = await addThreads(call, pending.value, threads);
    const posted = added.ok ? await submitReview(call, pending.value, body) : added;
    return posted.ok ? posted : discardReview(call, pending.value, posted.error);
}

// What the wait and the quiet round of external review read (design D2 of add-external-review-stage).
// A review's id is its GraphQL node id, which is what `dismissPullRequestReview` takes; the REST
// dismissal wants the numeric id instead, and the two are not interchangeable.

const STATE_QUERY = `query PullRequestState(${PULL_REQUEST_VARIABLES}) {
  ${onPullRequest(`state mergeStateStatus isDraft isMergeQueueEnabled baseRefName
    commits(last: 1) { nodes { commit { oid committedDate } } }
    timelineItems(last: 1, itemTypes: [READY_FOR_REVIEW_EVENT]) {
      nodes { ... on ReadyForReviewEvent { createdAt } }
    }`)}
}`;

const REVIEWS_QUERY = `query Reviews(${PULL_REQUEST_VARIABLES}, $after: String) {
  ${onPullRequest(`reviews(first: 100, after: $after) {
    pageInfo { hasNextPage endCursor }
    nodes { id author { login } authorAssociation state commit { oid } body url }
  }`)}
}`;

const DISMISS_MUTATION = `mutation DismissPullRequestReview($review: ID!, $message: String!) {
  dismissPullRequestReview(input: { pullRequestReviewId: $review, message: $message }) { pullRequestReview { id } }
}`;

function readState(data: Json): PullRequestState {
    const path = "output.data.repository.pullRequest";
    const pullRequest = pullRequestOf(data);
    const commits = object(pullRequest.commits, `${path}.commits`);
    const [node] = array(commits.nodes, `${path}.commits.nodes`);
    const headPath = `${path}.commits.nodes[0].commit`;
    const head = object(object(node, `${path}.commits.nodes[0]`).commit, headPath);
    const events = object(pullRequest.timelineItems, `${path}.timelineItems`);
    const [ready] = array(events.nodes, `${path}.timelineItems.nodes`);
    const readyPath = `${path}.timelineItems.nodes[0]`;
    return {
        state: choice(pullRequest, "state", path, LIFECYCLES),
        mergeStateStatus: string(pullRequest, "mergeStateStatus", path),
        draft: isFieldTrue(pullRequest, "isDraft", path),
        mergeQueue: isFieldTrue(pullRequest, "isMergeQueueEnabled", path),
        base: string(pullRequest, "baseRefName", path),
        head: {
            sha: string(head, "oid", headPath),
            committedAt: string(head, "committedDate", headPath),
        },
        readyAt:
            ready === undefined ? null : string(object(ready, readyPath), "createdAt", readyPath),
    };
}

function readReview(value: unknown, path: string): Review {
    const json = object(value, path);
    const author = json.author === null ? null : object(json.author, `${path}.author`);
    const commit = json.commit === null ? null : object(json.commit, `${path}.commit`);
    return {
        id: string(json, "id", path),
        author: author === null ? "" : string(author, "login", `${path}.author`),
        ...association(json, path),
        state: string(json, "state", path),
        commit: commit === null ? null : string(commit, "oid", `${path}.commit`),
        body: string(json, "body", path),
        url: string(json, "url", path),
    };
}

function readReviewPage(data: Json): Page<Review> {
    const path = "output.data.repository.pullRequest.reviews";
    return readPage(pullRequestOf(data).reviews, path, readReview);
}

const listReviews = async (call: ForgeCall, pullNumber: number): Promise<Result<Review[]>> => {
    const label = `gh api graphql reviews ${pullNumber}`;
    const variables = pullRequestVariables(pullNumber);
    return collect(
        async (after) =>
            graphql(call, label, REVIEWS_QUERY, [...variables, ...cursor(after)], readReviewPage),
        null,
    );
};

// The check runs and check suites listings are wrapped in { total_count, check_runs } and
// { total_count, check_suites }. Both are held to 100 a page, so a page is known to be the
// last one from the count alone, with no cursor.
const CHECKS_PER_PAGE = 100;

function readCheckRun(value: unknown, path: string): CheckRun {
    const json = object(value, path);
    const app = json.app === null ? null : object(json.app, `${path}.app`);
    const output = object(json.output, `${path}.output`);
    return {
        name: string(json, "name", path),
        app: app === null ? "" : string(app, "slug", `${path}.app`),
        status: string(json, "status", path),
        conclusion: nullableString(json, "conclusion", path),
        title: nullableString(output, "title", `${path}.output`),
        summary: nullableString(output, "summary", `${path}.output`),
        url: string(json, "html_url", path),
        startedAt: nullableString(json, "started_at", path),
        completedAt: nullableString(json, "completed_at", path),
    };
}

function readCheckRunPage(page: number): (json: unknown) => Page<CheckRun> {
    return (json) => {
        const listing = object(json, "output");
        const total = number(listing, "total_count", "output");
        const runs = array(listing.check_runs, "output.check_runs").map((run, index) =>
            readCheckRun(run, `output.check_runs[${index}]`),
        );
        const hasMore = runs.length > 0 && page * CHECKS_PER_PAGE < total;
        return { nodes: runs, next: hasMore ? String(page + 1) : null };
    };
}

const listChecks = async <T>(
    call: ForgeCall,
    [sha, kind]: [sha: string, kind: "check-runs" | "check-suites"],
    readPageOf: (page: number) => (json: unknown) => Page<T>,
): Promise<Result<T[]>> => {
    const label = `gh api commits/${sha}/${kind}`;
    return collect(async (after) => {
        const page = after === null ? 1 : Number(after);
        const endpoint = `repos/{owner}/{repo}/commits/${sha}/${kind}`;
        const args = ["api", `${endpoint}?per_page=${CHECKS_PER_PAGE}&page=${page}`];
        return call(label, args, valueIn(readPageOf(page)));
    }, null);
};

// A suite without a creation time carries no push time, so it reads as null and is left out.
function readCheckSuite(value: unknown, path: string): CheckSuite | null {
    const createdAt = nullableString(object(value, path), "created_at", path);
    if (createdAt !== null && Number.isNaN(Date.parse(createdAt))) {
        throw new ParseError(`${path}.created_at must be a date`);
    }
    return createdAt === null ? null : { createdAt };
}

function readCheckSuitePage(page: number): (json: unknown) => Page<CheckSuite> {
    return (json) => {
        const listing = object(json, "output");
        const total = number(listing, "total_count", "output");
        const listed = array(listing.check_suites, "output.check_suites");
        const suites = listed.flatMap((suite, index) => {
            const read = readCheckSuite(suite, `output.check_suites[${index}]`);
            return read === null ? [] : [read];
        });
        const hasMore = listed.length > 0 && page * CHECKS_PER_PAGE < total;
        return { nodes: suites, next: hasMore ? String(page + 1) : null };
    };
}

type ExternalReviewOperation =
    | "state"
    | "merge"
    | "checkRuns"
    | "checkSuites"
    | "reviews"
    | "dismiss";

// GitHub computes the merge state lazily, so an open pull request may answer UNKNOWN for a while.
// A merged or closed one has no merge state to wait for.
function isSettled(state: PullRequestState): boolean {
    return state.state !== "OPEN" || state.mergeStateStatus !== "UNKNOWN";
}

// Only the merge guards wait for a merge state; every other reader takes UNKNOWN as read.
async function readPullRequestState(
    call: ForgeCall,
    pullNumber: number,
    settle: { wait: Wait | undefined } | null, // null: one read
): Promise<Result<PullRequestState>> {
    const label = `gh api graphql state ${pullNumber}`;
    const variables = pullRequestVariables(pullNumber);
    const read = async () => graphql(call, label, STATE_QUERY, variables, readState);
    if (settle === null) {
        return read();
    }
    const state = await readUntil(read, isSettled, settle.wait);
    return !state.ok || isSettled(state.value)
        ? state
        : {
              ok: false,
              error: `${label}: unreadable: mergeStateStatus UNKNOWN, ${READ_BACK_TRIES}`,
          };
}

const externalReview = (
    { read, run }: ForgeCalls,
    wait: Wait | undefined,
): Pick<ReviewAndMerge, ExternalReviewOperation> => ({
    state: async (pullNumber, options) =>
        readPullRequestState(
            read,
            pullNumber,
            options?.settleMergeState === true ? { wait } : null,
        ),
    // No `--delete-branch`, `--auto` or `--admin`: the head is the commit the human saw.
    merge: async (pullNumber, { method, head }) => {
        const args = ["pr", "merge", String(pullNumber), `--${method}`];
        const label = `gh pr merge ${pullNumber}`;
        return run(label, [...args, "--match-head-commit", head], nothing);
    },
    checkRuns: async (sha) => listChecks(read, [sha, "check-runs"], readCheckRunPage),
    checkSuites: async (sha) => listChecks(read, [sha, "check-suites"], readCheckSuitePage),
    reviews: async (pullNumber) => listReviews(read, pullNumber),
    // The review is named by its node id alone, so the pull request number is not sent.
    dismiss: async (_pullNumber, review, message) =>
        graphql(
            run,
            `gh api graphql dismissPullRequestReview ${review}`,
            DISMISS_MUTATION,
            [...text("review", review), ...text("message", message)],
            ignoreData,
        ),
});

type ThreadOperation = "threads" | "pendingReview" | "review" | "reply" | "resolve" | "unresolve";

const reviewThreads = ({ read, run }: ForgeCalls): Pick<ReviewAndMerge, ThreadOperation> => {
    const onThread = async (mutation: string, query: string, thread: string, body: string[] = []) =>
        graphql(
            run,
            `gh api graphql ${mutation} ${thread}`,
            query,
            [...text("thread", thread), ...body],
            ignoreData,
        );
    return {
        threads: async (pullNumber) => listThreads(read, pullNumber),
        pendingReview: async (pullNumber) =>
            graphql(
                read,
                `gh api graphql pendingReview ${pullNumber}`,
                PENDING_REVIEW_QUERY,
                pullRequestVariables(pullNumber),
                readPendingReview,
            ),
        // Its first command only reads, but the whole is one write.
        review: async (pullNumber, body, threads) => postReview(run, pullNumber, body, threads),
        reply: async (thread, body) =>
            onThread("addPullRequestReviewThreadReply", REPLY_MUTATION, thread, text("body", body)),
        resolve: async (thread) => onThread("resolveReviewThread", RESOLVE_MUTATION, thread),
        unresolve: async (thread) => onThread("unresolveReviewThread", UNRESOLVE_MUTATION, thread),
    };
};

// What the QA comment needs of the pull request (design D6 and D7 of add-qa-stage). The comment, its
// files and nothing else go in one command: a failure names it whole, and no fallback posts the text
// without its attachments.

function checkVersion(stdout: string): Result<void> {
    const found = versionIn(stdout, GH.version);
    if (found === null) {
        const shown = JSON.stringify(stdout.trim());
        return { ok: false, error: `gh --version: unparseable output: no version in ${shown}` };
    }
    return isOlder(found, GH.oldest)
        ? {
              ok: false,
              error: `gh ${found} cannot attach files to a comment: gh ${GH.oldest} or newer is needed`,
          }
        : { ok: true, value: undefined };
}

interface Owner {
    login: string;
    organization: boolean;
}

function readOwner(json: unknown): Owner {
    const owner = object(object(json, "output").owner, "output.owner");
    return {
        login: string(owner, "login", "output.owner"),
        organization: string(owner, "type", "output.owner") === "Organization",
    };
}

// GitHub gives the plan of the authenticated account in `user`, and of an organization in `orgs/<login>`
// to its owners alone: for anyone else the field is missing, which is not an error.
function readPlan(json: unknown): { login: string; plan: string | null } {
    const account = object(json, "output");
    const plan = account.plan === undefined ? null : object(account.plan, "output.plan");
    return {
        login: string(account, "login", "output"),
        plan: plan === null ? null : string(plan, "name", "output.plan").toLowerCase(),
    };
}

const readOwnerPlan = async ({ read, run }: ForgeCalls): Promise<Result<OwnerPlan>> => {
    const repository = "repos/{owner}/{repo}";
    const owner = await read(`gh api ${repository}`, ["api", repository], valueIn(readOwner));
    if (!owner.ok) {
        return owner;
    }
    const { login, organization } = owner.value;
    const endpoint = organization ? `orgs/${login}` : "user";
    const account = await run(`gh api ${endpoint}`, ["api", endpoint], valueIn(readPlan));
    // An account GitHub will not show (an organization behind SAML SSO, a token with no user of its
    // own) is an unknown plan, as a missing field is; only the repository read fails the port.
    // `user` is the token's own account, which says nothing of another owner's plan.
    const known = account.ok && account.value.login === login ? account.value.plan : null;
    return { ok: true, value: { owner: login, plan: known } };
};

type QaCommentOperation = "commentAttached" | "checkAttach" | "commentRecords" | "ownerPlan";

const qaComment = (calls: ForgeCalls): Pick<ReviewAndMerge, QaCommentOperation> => {
    const { read, run } = calls;
    return {
        async commentAttached(pullNumber, file, attachments) {
            const files = attachments.flatMap((attachment) => ["--attach", attachment]);
            const args = ["pr", "comment", String(pullNumber), "--body-file", file, ...files];
            return run(`gh ${args.join(" ")}`, args, nothing);
        },
        async checkAttach() {
            const out = await run("gh --version", ["--version"], printed);
            return out.ok ? checkVersion(out.value) : out;
        },
        async commentRecords(pullNumber) {
            const args = ["pr", "view", String(pullNumber), "--json", "comments"];
            return read(`gh pr view ${pullNumber}`, args, valueIn(readCommentRecords));
        },
        ownerPlan: async () => readOwnerPlan(calls),
    };
};

const lookups = (read: ForgeCall): Pick<CorePullRequests, "find" | "findAny"> => {
    const list = async <T>(
        label: string,
        [branch, state]: [branch: string, state: string],
        fields: string,
        item: (value: unknown, path: string) => T,
    ) => {
        const args = ["pr", "list", "--head", branch, "--state", state];
        const limit = ["--limit", String(LIST_LIMIT)];
        return read(label, [...args, ...limit, "--json", fields], ownIn(item));
    };
    return {
        find: async (branch) =>
            list(
                `gh pr list --head ${branch}`,
                [branch, "open"],
                "number,url,title,isCrossRepository",
                readPullRequest,
            ),
        findAny: async (branch) =>
            list(
                `gh pr list --head ${branch} --state all`,
                [branch, "all"],
                "number,url,title,state,isCrossRepository",
                readAnyPullRequest,
            ),
    };
};

export const gitHubPullRequests = (
    calls: ForgeCalls,
    wait?: Wait, // between the reads of a merge state that is still UNKNOWN; tests pass their own
): ForgePullRequests => {
    const { read, run } = calls;

    return {
        async defaultBranch() {
            const args = ["repo", "view", "--json", "defaultBranchRef"];
            return read("gh repo view", args, valueIn(readDefaultBranch));
        },
        async summary(pullNumber) {
            const fields = "state,isDraft,baseRefName,headRefOid";
            const args = ["pr", "view", String(pullNumber), "--json", fields];
            return read(`gh pr view ${pullNumber}`, args, valueIn(readSummary));
        },
        async open({ base, branch, title, bodyFile }) {
            const args = ["pr", "create", "--draft", "--base", base, "--head", branch];
            const content = ["--title", title, "--body-file", bodyFile];
            return run(`gh pr create --head ${branch}`, [...args, ...content], createdAs(title));
        },
        async edit(pullNumber, change) {
            const title = change.title === undefined ? [] : ["--title", change.title];
            const args = ["pr", "edit", String(pullNumber), ...title];
            const label = `gh pr edit ${pullNumber}`;
            return run(label, [...args, "--body-file", change.bodyFile], nothing);
        },
        ready: async (pullNumber) =>
            run(`gh pr ready ${pullNumber}`, ["pr", "ready", String(pullNumber)], nothing),
        async addLabels(pullNumber, labels) {
            const args = ["pr", "edit", String(pullNumber), "--add-label", labels.join(",")];
            return run(`gh ${args.join(" ")}`, args, nothing);
        },
        async comment(pullNumber, file) {
            const args = ["pr", "comment", String(pullNumber), "--body-file", file];
            return run(`gh pr comment ${pullNumber}`, args, nothing);
        },
        async comments(pullNumber) {
            const args = ["pr", "view", String(pullNumber), "--json", "comments"];
            return read(`gh pr view ${pullNumber}`, args, valueIn(readCommentBodies));
        },
        ...lookups(read),
        ...reviewThreads(calls),
        ...externalReview(calls, wait),
        ...qaComment(calls),
    };
};
