import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, it, vi } from "vitest";
import type { Exec, ExecResult } from "../exec.ts";
import { threadMarker } from "../publish/markers.ts";
import { READ_BACK_DELAYS_MS, READ_BACK_TRIES, type Wait } from "../read-back.ts";
import type { Result } from "../result.ts";
import { isMarkerAuthor, isTrustedAuthor } from "../trust.ts";
import { ghPullRequests, gitHubPullRequests, hookedTimeoutMs } from "./github.ts";
import checkRunsFixture from "./fixtures/check-runs.json";
import checkSuitesFixture from "./fixtures/check-suites.json";
import labelList from "./fixtures/label-list.json";
import comments from "./fixtures/pr-view-comments.json";
import viewLabels from "./fixtures/pr-view-labels.json";
import qaComments from "./fixtures/pr-view-qa-comments.json";
import ownerOrganization from "./fixtures/repo-owner-organization.json";
import ownerUser from "./fixtures/repo-owner-user.json";
import accountPlanFree from "./fixtures/account-plan-free.json";
import organizationNoPlan from "./fixtures/organization-no-plan.json";
import blockedState from "./fixtures/pr-state-blocked.json";
import closedState from "./fixtures/pr-state-closed.json";
import dirtyState from "./fixtures/pr-state-dirty.json";
import draftState from "./fixtures/pr-state-draft.json";
import mergedState from "./fixtures/pr-state-merged.json";
import unknownState from "./fixtures/pr-state-unknown.json";
import readyState from "./fixtures/pr-state-ready.json";
import reviewsFixture from "./fixtures/reviews.json";
import emptyList from "./fixtures/pr-list-empty.json";
import anyList from "./fixtures/pr-list-any.json";
import list from "./fixtures/pr-list.json";
import repositoryView from "./fixtures/repo-view.json";
import reviewThreads from "./fixtures/review-threads.json";

const DIR = "/work/tree";

// Three fakes, so a test can tell which exec ran a command.
function setup(stdout = "") {
    const reply = () => vi.fn<Exec>().mockResolvedValue({ ok: true, stdout });
    const execs = { gh: reply(), git: reply(), hooked: reply() };
    return { execs, port: gitHubPullRequests(execs, DIR) };
}

function failing(error: string) {
    const exec = vi.fn<Exec>().mockResolvedValue({ ok: false, error });
    return gitHubPullRequests({ gh: exec, git: exec, hooked: exec }, DIR);
}

function errorOf(result: Result<unknown>): string {
    if (result.ok) throw new Error("expected an error");
    return result.error;
}

const [FIRST, SECOND] = list.map(({ number, url, title }) => ({ number, url, title }));

const OPEN = { base: "main", branch: "feature/x", title: "T", bodyFile: "/b.md" };

it("reads the default branch from gh repo view", async () => {
    const { execs, port } = setup(JSON.stringify(repositoryView));
    expect(await port.defaultBranch()).toEqual({ ok: true, value: "main" });
    expect(execs.gh).toHaveBeenCalledWith(["repo", "view", "--json", "defaultBranchRef"]);
});

it("finds the first open pull request of a branch", async () => {
    const { execs, port } = setup(JSON.stringify(list));
    expect(await port.find("feature/x")).toEqual({ ok: true, value: FIRST });
    expect(execs.gh).toHaveBeenCalledWith([
        "pr",
        "list",
        "--head",
        "feature/x",
        "--state",
        "open",
        "--json",
        "number,url,title,isCrossRepository",
    ]);
});

it("skips a pull request whose head is in a fork", async () => {
    const fork = { ...list[0], number: 99, isCrossRepository: true };
    const { port } = setup(JSON.stringify([fork, list[1]]));
    expect(await port.find("feature/x")).toEqual({ ok: true, value: SECOND });
});

it("finds no pull request when every one listed is from a fork", async () => {
    const { port } = setup(JSON.stringify([{ ...list[0], isCrossRepository: true }]));
    expect(await port.find("feature/x")).toEqual({ ok: true, value: null });
});

it("finds no pull request when the list is empty", async () => {
    const { port } = setup(JSON.stringify(emptyList));
    expect(await port.find("feature/x")).toEqual({ ok: true, value: null });
});

it("counts the commits ahead after fetching the base", async () => {
    const { execs, port } = setup("3\n");
    expect(await port.ahead("main")).toEqual({ ok: true, value: 3 });
    expect(execs.git).toHaveBeenNthCalledWith(1, ["-C", DIR, "fetch", "origin", "main"]);
    expect(execs.git).toHaveBeenNthCalledWith(2, [
        "-C",
        DIR,
        "rev-list",
        "--count",
        "origin/main..HEAD",
    ]);
});

it("does not count when the fetch fails", async () => {
    const result = await failing("git failed: no network").ahead("main");
    expect(result).toEqual({ ok: false, error: "git fetch origin main: git failed: no network" });
});

it("lists the short ids of the commits since a time", async () => {
    const { execs, port } = setup("abc1234 feat: one\ndef5678 fix: two words\n\n");
    expect(await port.commitsSince("main", "2026-01-01T00:00:00Z")).toEqual({
        ok: true,
        value: ["abc1234", "def5678"],
    });
    expect(execs.git).toHaveBeenCalledWith([
        "-C",
        DIR,
        "log",
        "--since=2026-01-01T00:00:00Z",
        "--format=%h %s",
        "origin/main..HEAD",
    ]);
});

it("leaves out the empty commit pull-request mode adds", async () => {
    const { port } = setup(
        "abc1234 feat: one\n9f8e7d6 chore: open the pull request of DOT-121\ndef5678 chore: open the pull request\n",
    );
    expect(await port.commitsSince("main", "2026-01-01T00:00:00Z")).toEqual({
        ok: true,
        value: ["abc1234", "def5678"],
    });
});

it("returns no commits for empty output", async () => {
    const { port } = setup("");
    expect(await port.commitsSince("main", "2026-01-01T00:00:00Z")).toEqual({
        ok: true,
        value: [],
    });
});

it("runs the empty commit and the push on the hooked exec, never skipping hooks or forcing", async () => {
    const { execs, port } = setup();
    expect(await port.emptyCommit("chore: start")).toEqual({ ok: true, value: undefined });
    expect(await port.push("feature/x")).toEqual({ ok: true, value: undefined });
    expect(execs.hooked).toHaveBeenNthCalledWith(1, [
        "-C",
        DIR,
        "commit",
        "--only",
        "--allow-empty",
        "-m",
        "chore: start",
    ]);
    expect(execs.hooked).toHaveBeenNthCalledWith(2, [
        "-C",
        DIR,
        "push",
        "-u",
        "origin",
        "feature/x",
    ]);
    expect(execs.git).not.toHaveBeenCalled();
    expect(execs.gh).not.toHaveBeenCalled();
});

it("opens a draft pull request and takes its number from the URL", async () => {
    const url = "https://github.com/demo/repo/pull/42";
    const { execs, port } = setup(`${url}\n`);
    expect(await port.open(OPEN)).toEqual({ ok: true, value: { number: 42, url, title: "T" } });
    expect(execs.gh).toHaveBeenCalledWith([
        "pr",
        "create",
        "--draft",
        "--base",
        "main",
        "--head",
        "feature/x",
        "--title",
        "T",
        "--body-file",
        "/b.md",
    ]);
});

it("reports a create output without a pull request URL", async () => {
    const { port } = setup("done\n");
    expect(errorOf(await port.open(OPEN))).toContain(
        "gh pr create --head feature/x: unparseable output",
    );
});

it("edits the body, and the title only when given", async () => {
    const { execs, port } = setup();
    await port.edit(7, { bodyFile: "/b.md" });
    await port.edit(7, { title: "New", bodyFile: "/b.md" });
    expect(execs.gh).toHaveBeenNthCalledWith(1, ["pr", "edit", "7", "--body-file", "/b.md"]);
    expect(execs.gh).toHaveBeenNthCalledWith(2, [
        "pr",
        "edit",
        "7",
        "--title",
        "New",
        "--body-file",
        "/b.md",
    ]);
});

it("reads the names of a pull request's labels", async () => {
    const { execs, port } = setup(JSON.stringify(viewLabels));
    expect(await port.pullRequestLabels(7)).toEqual({ ok: true, value: ["bug"] });
    expect(execs.gh).toHaveBeenCalledExactlyOnceWith(["pr", "view", "7", "--json", "labels"]);
});

it("reads the names of the repository's labels, asking for one past the cap", async () => {
    const { execs, port } = setup(JSON.stringify(labelList));
    expect(await port.repositoryLabels()).toEqual({
        ok: true,
        value: labelList.map(({ name }) => name),
    });
    expect(execs.gh).toHaveBeenCalledExactlyOnceWith([
        "label",
        "list",
        "--json",
        "name",
        "--limit",
        "1001",
    ]);
});

it("refuses a listing of the repository's labels over the cap", async () => {
    const names = Array.from({ length: 1001 }, (_, index) => ({ name: `label-${index}` }));
    const { port } = setup(JSON.stringify(names));
    expect(await port.repositoryLabels()).toEqual({
        ok: false,
        error: "gh label list: more than 1000 results; the listing would be incomplete",
    });
});

// gh prints nothing, not `[]`, when a listing is empty, and exits 0.
it("reads a repository without labels as an empty list", async () => {
    const { port } = setup("");
    expect(await port.repositoryLabels()).toEqual({ ok: true, value: [] });
});

it("creates a label with its colour alone, neither forced nor described", async () => {
    const { execs, port } = setup();
    expect(await port.createLabel("verify", "#d6409f")).toEqual({ ok: true, value: undefined });
    expect(execs.gh).toHaveBeenCalledExactlyOnceWith([
        "label",
        "create",
        "verify",
        "--color",
        "d6409f",
    ]);
});

it("adds and removes the labels of a pull request in one command", async () => {
    const { execs, port } = setup();
    const change = { add: ["verify", "by-autonomous"], remove: ["implement", "bug"] };
    expect(await port.changeLabels(7, change)).toEqual({ ok: true, value: undefined });
    expect(execs.gh).toHaveBeenCalledExactlyOnceWith([
        "pr",
        "edit",
        "7",
        "--add-label",
        "verify,by-autonomous",
        "--remove-label",
        "implement,bug",
    ]);
});

it("leaves out the flag that has no label to add or remove", async () => {
    const { execs, port } = setup();
    await port.changeLabels(7, { add: ["bug"], remove: [] });
    await port.changeLabels(7, { add: [], remove: ["bug"] });
    expect(execs.gh).toHaveBeenNthCalledWith(1, ["pr", "edit", "7", "--add-label", "bug"]);
    expect(execs.gh).toHaveBeenNthCalledWith(2, ["pr", "edit", "7", "--remove-label", "bug"]);
});

it("names the label command that failed", async () => {
    const port = failing("gh failed: boom");
    expect(await port.pullRequestLabels(7)).toEqual({
        ok: false,
        error: "gh pr view 7: gh failed: boom",
    });
    expect(await port.repositoryLabels()).toEqual({
        ok: false,
        error: "gh label list: gh failed: boom",
    });
    expect(await port.createLabel("verify", "#d6409f")).toEqual({
        ok: false,
        error: "gh label create verify: gh failed: boom",
    });
    expect(await port.changeLabels(7, { add: ["verify"], remove: ["implement"] })).toEqual({
        ok: false,
        error: "gh pr edit 7 --add-label verify --remove-label implement: gh failed: boom",
    });
});

it("names the label read whose output is not what was expected", async () => {
    const { port } = setup(JSON.stringify([{ id: 1 }]));
    expect(errorOf(await port.pullRequestLabels(7))).toContain("gh pr view 7: unparseable output");
    expect(errorOf(await port.repositoryLabels())).toContain(
        "gh label list: unparseable output: output[0].name must be a string",
    );
});

it("comments from a file", async () => {
    const { execs, port } = setup();
    expect(await port.comment(7, "/c.md")).toEqual({ ok: true, value: undefined });
    expect(execs.gh).toHaveBeenCalledWith(["pr", "comment", "7", "--body-file", "/c.md"]);
});

it("reads the conversation comments in order, with who wrote each", async () => {
    const { execs, port } = setup(JSON.stringify(comments));
    expect(await port.commentRecords(7)).toEqual({
        ok: true,
        value: comments.comments.map(({ url, body }) => ({
            url,
            body,
            author: "pullfrog",
            association: "CONTRIBUTOR",
            isOwn: false,
        })),
    });
    expect(execs.gh).toHaveBeenCalledWith(["pr", "view", "7", "--json", "comments"]);
});

it("reads a comment of the reading account as its own", async () => {
    const { port } = setup(JSON.stringify(qaComments));
    const result = await port.commentRecords(7);
    if (!result.ok) throw new Error(result.error);
    expect(result.value.map(({ author, isOwn }) => [author, isOwn])).toEqual([
        ["ana", false],
        ["demo-user", true],
    ]);
});

it.each([null, { login: "" }])(
    "reads a comment whose account is gone, and does not trust it: author %j",
    async (author) => {
        const [recorded] = qaComments.comments;
        const gone = { ...recorded, author, authorAssociation: "NONE" };
        const { port } = setup(JSON.stringify({ comments: [gone] }));
        const result = await port.commentRecords(7);
        if (!result.ok) throw new Error(result.error);
        const [comment] = result.value;
        expect(comment).toMatchObject({ author: "", association: "NONE", isOwn: false });
        const writer = { login: "", association: comment?.association ?? null, isOwn: false };
        expect(isMarkerAuthor(writer, () => false)).toBe(false);
        expect(isTrustedAuthor(writer, () => false)).toBe(false);
    },
);

it("names the failed command in every error", async () => {
    const port = failing("gh failed: boom");
    expect(await port.find("feature/x")).toEqual({
        ok: false,
        error: "gh pr list --head feature/x: gh failed: boom",
    });
    expect(await port.defaultBranch()).toEqual({
        ok: false,
        error: "gh repo view: gh failed: boom",
    });
    expect(await port.commentRecords(7)).toEqual({
        ok: false,
        error: "gh pr view 7: gh failed: boom",
    });
    expect(await port.push("feature/x")).toEqual({
        ok: false,
        error: "git push -u origin feature/x: gh failed: boom",
    });
});

it("names the command when its output is not what was expected", async () => {
    const { port } = setup("not json");
    expect(errorOf(await port.find("feature/x"))).toContain(
        "gh pr list --head feature/x: unparseable output",
    );
    expect(errorOf(await port.defaultBranch())).toContain("gh repo view: unparseable output");
    const noName = setup(JSON.stringify({ defaultBranchRef: {} }));
    expect(errorOf(await noName.port.defaultBranch())).toContain(
        "defaultBranchRef.name must be a string",
    );
    const noCount = setup("many");
    expect(errorOf(await noCount.port.ahead("main"))).toContain(
        "git rev-list --count origin/main..HEAD: unparseable",
    );
});

it("gives a hooked command what is left of the budget, in whole seconds", () => {
    expect(hookedTimeoutMs(540_000, 0)).toBe(540_000);
    expect(hookedTimeoutMs(540_000, 300_400)).toBe(239_000);
});

it("never gives a hooked command a timeout of 0, which would mean none", () => {
    expect(hookedTimeoutMs(540_000, 539_900)).toBe(1000);
    expect(hookedTimeoutMs(540_000, 700_000)).toBe(1000);
});

// Review threads, through `gh api graphql` (design D8 of add-code-review-stage).

function scripted(...replies: ExecResult[]) {
    const gh = vi.fn<Exec>();
    for (const reply of replies) {
        gh.mockResolvedValueOnce(reply);
    }
    const unused = vi.fn<Exec>();
    const wait = vi.fn<Wait>().mockResolvedValue(undefined);
    const execs = { gh, git: unused, hooked: unused, wait };
    return { gh, wait, port: gitHubPullRequests(execs, DIR) };
}

function data(value: unknown): ExecResult {
    return { ok: true, stdout: JSON.stringify({ data: value }) };
}

function graphqlCall(gh: ReturnType<typeof vi.fn<Exec>>, index: number) {
    const [args] = gh.mock.calls[index] ?? [[]];
    const [api, endpoint, flag, query = "", ...variables] = args;
    expect([api, endpoint, flag]).toEqual(["api", "graphql", "-f"]);
    return { query: query.replace(/^query=/u, ""), variables };
}

const PR_42 = ["-F", "owner={owner}", "-F", "name={repo}", "-F", "number=42"];

const [MULTI_LINE, FILE_LEVEL, BOT] = reviewThreads.data.repository.pullRequest.reviewThreads.nodes;

function threadPage(nodes: unknown[], next: string | null) {
    const pageInfo = { hasNextPage: next !== null, endCursor: next };
    return data({ repository: { pullRequest: { reviewThreads: { pageInfo, nodes } } } });
}

function withComments(thread: object | undefined, nodes: unknown[], next: string | null) {
    return {
        ...thread,
        comments: { pageInfo: { hasNextPage: next !== null, endCursor: next }, nodes },
    };
}

it("reads a review thread comment of the reading account as its own", async () => {
    const [recorded] = MULTI_LINE?.comments.nodes ?? [];
    const own = { ...recorded, viewerDidAuthor: true };
    const { port } = scripted(threadPage([withComments(FILE_LEVEL, [own], null)], null));
    const result = await port.threads(42);
    if (!result.ok) throw new Error(result.error);
    expect(result.value[0]?.comments[0]?.isOwn).toBe(true);
});

// A bot and a user account can share a login; only the type tells them apart.
it.each([
    ["a bot", { __typename: "Bot" }, "greptile-apps[bot]"],
    ["a user account", { __typename: "User" }, "greptile-apps"],
    ["an account of unknown type", {}, "greptile-apps"],
])("names %s by its type in threads, their later pages and reviews", async (_name, type, named) => {
    const author = { ...type, login: "greptile-apps" };
    const [recorded] = MULTI_LINE?.comments.nodes ?? [];
    const written = { ...recorded, author };
    const pageInfo = { hasNextPage: false, endCursor: null };
    const [review] = reviewsFixture.data.repository.pullRequest.reviews.nodes;
    const reviews = { pageInfo, nodes: [{ ...review, author }] };
    const { port } = scripted(
        threadPage([withComments(FILE_LEVEL, [written], "C1")], null),
        data({ node: { comments: { pageInfo, nodes: [written] } } }),
        data({ repository: { pullRequest: { reviews } } }),
    );
    const threads = await port.threads(42);
    const listed = await port.reviews(42);
    if (!threads.ok || !listed.ok) throw new Error("expected threads and reviews");
    expect(threads.value[0]?.comments.map((comment) => comment.author)).toEqual([named, named]);
    expect(listed.value.map((item) => item.author)).toEqual([named]);
});

it("lists the review threads with their comments, markers intact", async () => {
    const { gh, port } = scripted({ ok: true, stdout: JSON.stringify(reviewThreads) });
    const result = await port.threads(42);
    if (!result.ok) throw new Error(result.error);
    const [first, second, third] = result.value;
    expect(first).toEqual({
        id: "PRRT_kwDOUNYMKc66_aaaa",
        path: "src/retry.ts",
        subjectType: "LINE",
        line: 42,
        startLine: 40,
        side: "RIGHT",
        resolved: true,
        outdated: false,
        comments: MULTI_LINE?.comments.nodes.map((comment) => ({
            id: comment.id,
            body: comment.body,
            url: comment.url,
            author: "demo-user",
            association: "OWNER",
            isOwn: false,
            createdAt: comment.createdAt,
        })),
    });
    expect(threadMarker(first?.comments[0], () => false)).toEqual({
        kind: "finding",
        attempt: "linear:DOT-121:code-review:1",
        finding: "f3",
    });
    expect(second).toMatchObject({ path: FILE_LEVEL?.path, subjectType: "FILE", line: null });
    expect(threadMarker(second?.comments[0], () => false)).toMatchObject({ for: "qa" });
    // A single-line thread's start line equal to its line reads as null; a deleted author as "".
    expect(third).toMatchObject({ line: 7, startLine: null, side: "LEFT", outdated: true });
    expect(third?.comments[0]).toMatchObject({
        body: "true",
        author: "",
        association: "NONE",
    });
    const call = graphqlCall(gh, 0);
    expect(call.variables).toEqual(PR_42);
    expect(call.query).toMatchInlineSnapshot(`
      "query ReviewThreads($owner: String!, $name: String!, $number: Int!, $after: String) {
        repository(owner: $owner, name: $name) { pullRequest(number: $number) { reviewThreads(first: 100, after: $after) {
          pageInfo { hasNextPage endCursor }
          nodes {
            id path subjectType line startLine diffSide isResolved isOutdated
            comments(first: 100) { pageInfo { hasNextPage endCursor } nodes { id body url author { __typename login } authorAssociation viewerDidAuthor createdAt } }
          }
        } } }
      }"
    `);
});

it("follows the pages of threads and of a thread's comments", async () => {
    const [firstComment, secondComment] = MULTI_LINE?.comments.nodes ?? [];
    const { gh, port } = scripted(
        threadPage([withComments(BOT, [firstComment], "C1")], "T1"),
        threadPage([FILE_LEVEL], null),
        data({
            node: {
                comments: {
                    pageInfo: { hasNextPage: false, endCursor: null },
                    nodes: [secondComment],
                },
            },
        }),
    );
    const result = await port.threads(42);
    if (!result.ok) throw new Error(result.error);
    expect(result.value.map((thread) => thread.id)).toEqual([BOT?.id, FILE_LEVEL?.id]);
    expect(result.value[0]?.comments.map((comment) => comment.id)).toEqual([
        firstComment?.id,
        secondComment?.id,
    ]);
    expect(graphqlCall(gh, 1).variables).toEqual([...PR_42, "-f", "after=T1"]);
    const comments = graphqlCall(gh, 2);
    expect(comments.variables).toEqual(["-f", `thread=${BOT?.id}`, "-f", "after=C1"]);
    expect(comments.query).toMatchInlineSnapshot(`
      "query ThreadComments($thread: ID!, $after: String) {
        node(id: $thread) {
          ... on PullRequestReviewThread { comments(first: 100, after: $after) { pageInfo { hasNextPage endCursor } nodes { id body url author { __typename login } authorAssociation viewerDidAuthor createdAt } } }
        }
      }"
    `);
});

it("names the listing in an unparseable thread", async () => {
    const { port } = scripted(threadPage([{ ...BOT, subjectType: "RANGE" }], null));
    expect(errorOf(await port.threads(42))).toContain(
        "gh api graphql reviewThreads 42: unparseable output: output.data.repository.pullRequest.reviewThreads.nodes[0].subjectType must be one of LINE, FILE",
    );
});

it("reads the url of this account's pending review, or null", async () => {
    const url = "https://github.com/demo/repo/pull/42#pullrequestreview-9";
    const reviews = (nodes: unknown[]) =>
        data({ repository: { pullRequest: { reviews: { nodes } } } });
    const { gh, port } = scripted(reviews([{ url }]), reviews([]));
    expect(await port.pendingReview(42)).toEqual({ ok: true, value: url });
    expect(await port.pendingReview(42)).toEqual({ ok: true, value: null });
    const call = graphqlCall(gh, 0);
    expect(call.variables).toEqual(PR_42);
    expect(call.query).toMatchInlineSnapshot(`
      "query PendingReview($owner: String!, $name: String!, $number: Int!) {
        repository(owner: $owner, name: $name) { pullRequest(number: $number) { reviews(states: PENDING, first: 1) { nodes { url } } } }
      }"
    `);
});

const POSTED = { id: "PRR_1", url: "https://github.com/demo/repo/pull/42#pullrequestreview-1" };

const NEW_THREADS = [
    {
        anchor: { kind: "line", path: "src/a.ts", line: 12, startLine: 10, side: "RIGHT" },
        body: "multi",
    },
    { anchor: { kind: "line", path: "src/a.ts", line: 3, side: "LEFT" }, body: "12" },
    { anchor: { kind: "file", path: "proposal.md" }, body: "file" },
] as const;

function pendingReviewReplies(): ExecResult[] {
    return [
        data({ repository: { pullRequest: { id: "PR_node" } } }),
        data({ addPullRequestReview: { pullRequestReview: { id: "PRR_1" } } }),
    ];
}

const THREAD_ADDED = data({ addPullRequestReviewThread: { thread: { id: "PRRT_new" } } });

it("posts one review: a pending review, one thread per entry, then submitted as COMMENT", async () => {
    const { gh, port } = scripted(
        ...pendingReviewReplies(),
        THREAD_ADDED,
        THREAD_ADDED,
        THREAD_ADDED,
        data({ submitPullRequestReview: { pullRequestReview: POSTED } }),
    );
    expect(await port.review(42, "true", NEW_THREADS)).toEqual({ ok: true, value: POSTED });
    expect(gh).toHaveBeenCalledTimes(6);
    const pullRequest = graphqlCall(gh, 0);
    expect(pullRequest.variables).toEqual(PR_42);
    expect(pullRequest.query).toMatchInlineSnapshot(`
      "query PullRequestId($owner: String!, $name: String!, $number: Int!) {
        repository(owner: $owner, name: $name) { pullRequest(number: $number) { id } }
      }"
    `);
    const pending = graphqlCall(gh, 1);
    expect(pending.variables).toEqual(["-f", "pullRequest=PR_node"]);
    expect(pending.query).toMatchInlineSnapshot(`
      "mutation AddPullRequestReview($pullRequest: ID!) {
        addPullRequestReview(input: { pullRequestId: $pullRequest }) { pullRequestReview { id } }
      }"
    `);
    const multi = graphqlCall(gh, 2);
    expect(multi.variables).toEqual([
        "-f",
        "review=PRR_1",
        "-f",
        "path=src/a.ts",
        "-f",
        "body=multi",
        "-f",
        "subjectType=LINE",
        "-F",
        "line=12",
        "-f",
        "side=RIGHT",
        "-F",
        "startLine=10",
        "-f",
        "startSide=RIGHT",
    ]);
    expect(multi.query).toMatchInlineSnapshot(`
      "mutation AddPullRequestReviewThread(
        $review: ID!, $path: String!, $body: String!, $subjectType: PullRequestReviewThreadSubjectType!,
        $line: Int, $side: DiffSide, $startLine: Int, $startSide: DiffSide
      ) {
        addPullRequestReviewThread(input: {
          pullRequestReviewId: $review, path: $path, body: $body, subjectType: $subjectType,
          line: $line, side: $side, startLine: $startLine, startSide: $startSide
        }) { thread { id } }
      }"
    `);
    expect(graphqlCall(gh, 3).variables).toEqual([
        "-f",
        "review=PRR_1",
        "-f",
        "path=src/a.ts",
        "-f",
        "body=12",
        "-f",
        "subjectType=LINE",
        "-F",
        "line=3",
        "-f",
        "side=LEFT",
    ]);
    expect(graphqlCall(gh, 4).variables).toEqual([
        "-f",
        "review=PRR_1",
        "-f",
        "path=proposal.md",
        "-f",
        "body=file",
        "-f",
        "subjectType=FILE",
    ]);
    const submit = graphqlCall(gh, 5);
    expect(submit.variables).toEqual(["-f", "review=PRR_1", "-f", "body=true"]);
    expect(submit.query).toMatchInlineSnapshot(`
      "mutation SubmitPullRequestReview($review: ID!, $body: String!) {
        submitPullRequestReview(input: { pullRequestReviewId: $review, event: COMMENT, body: $body }) { pullRequestReview { id url } }
      }"
    `);
});

it("deletes the pending review when a thread fails, and submits nothing", async () => {
    const { gh, port } = scripted(
        ...pendingReviewReplies(),
        THREAD_ADDED,
        { ok: false, error: "gh failed: gh: line must be part of the diff" },
        data({ deletePullRequestReview: { pullRequestReview: { id: "PRR_1" } } }),
    );
    expect(await port.review(42, "body", NEW_THREADS)).toEqual({
        ok: false,
        error: "gh api graphql addPullRequestReviewThread src/a.ts:3: gh failed: gh: line must be part of the diff; the pending review PRR_1 was deleted",
    });
    expect(gh).toHaveBeenCalledTimes(5);
    const deletion = graphqlCall(gh, 4);
    expect(deletion.variables).toEqual(["-f", "review=PRR_1"]);
    expect(deletion.query).toMatchInlineSnapshot(`
      "mutation DeletePullRequestReview($review: ID!) {
        deletePullRequestReview(input: { pullRequestReviewId: $review }) { pullRequestReview { id } }
      }"
    `);
});

it("reports a failed submit together with a failed deletion", async () => {
    const { port } = scripted(...pendingReviewReplies(), data({ submitPullRequestReview: null }), {
        ok: false,
        error: "gh failed: gh: timeout",
    });
    expect(await port.review(42, "body", [])).toEqual({
        ok: false,
        error: "gh api graphql submitPullRequestReview PRR_1: unparseable output: output.data.submitPullRequestReview must be an object; gh api graphql deletePullRequestReview PRR_1: gh failed: gh: timeout",
    });
});

it("replies in, resolves and unresolves a thread", async () => {
    const { gh, port } = scripted(
        data({ addPullRequestReviewThreadReply: { comment: { id: "PRRC_1" } } }),
        data({ resolveReviewThread: { thread: { id: "PRRT_1" } } }),
        data({ unresolveReviewThread: { thread: { id: "PRRT_1" } } }),
    );
    expect(await port.reply("PRRT_1", "false")).toEqual({ ok: true, value: undefined });
    expect(await port.resolve("PRRT_1")).toEqual({ ok: true, value: undefined });
    expect(await port.unresolve("PRRT_1")).toEqual({ ok: true, value: undefined });
    const reply = graphqlCall(gh, 0);
    expect(reply.variables).toEqual(["-f", "thread=PRRT_1", "-f", "body=false"]);
    expect(reply.query).toMatchInlineSnapshot(`
      "mutation AddPullRequestReviewThreadReply($thread: ID!, $body: String!) {
        addPullRequestReviewThreadReply(input: { pullRequestReviewThreadId: $thread, body: $body }) { comment { id } }
      }"
    `);
    const resolve = graphqlCall(gh, 1);
    expect(resolve.variables).toEqual(["-f", "thread=PRRT_1"]);
    expect(resolve.query).toMatchInlineSnapshot(`
      "mutation ResolveReviewThread($thread: ID!) {
        resolveReviewThread(input: { threadId: $thread }) { thread { id } }
      }"
    `);
    const unresolve = graphqlCall(gh, 2);
    expect(unresolve.variables).toEqual(["-f", "thread=PRRT_1"]);
    expect(unresolve.query).toMatchInlineSnapshot(`
      "mutation UnresolveReviewThread($thread: ID!) {
        unresolveReviewThread(input: { threadId: $thread }) { thread { id } }
      }"
    `);
});

it("reports a GraphQL error in a 200 response with the call's label", async () => {
    const { port } = scripted({
        ok: true,
        stdout: JSON.stringify({
            data: { resolveReviewThread: null },
            errors: [{ type: "NOT_FOUND", message: "Could not resolve to a node" }, { type: "X" }],
        }),
    });
    expect(await port.resolve("PRRT_gone")).toEqual({
        ok: false,
        error: 'gh api graphql resolveReviewThread PRRT_gone: Could not resolve to a node; {"type":"X"}',
    });
});

it("names the failed review-thread call in every error", async () => {
    const port = failing("gh failed: boom");
    expect(errorOf(await port.threads(42))).toBe(
        "gh api graphql reviewThreads 42: gh failed: boom",
    );
    expect(errorOf(await port.pendingReview(42))).toBe(
        "gh api graphql pendingReview 42: gh failed: boom",
    );
    expect(errorOf(await port.review(42, "b", NEW_THREADS))).toBe(
        "gh api graphql pullRequest 42: gh failed: boom",
    );
    expect(errorOf(await port.reply("T", "b"))).toBe(
        "gh api graphql addPullRequestReviewThreadReply T: gh failed: boom",
    );
    expect(errorOf(await port.resolve("T"))).toBe(
        "gh api graphql resolveReviewThread T: gh failed: boom",
    );
    expect(errorOf(await port.unresolve("T"))).toBe(
        "gh api graphql unresolveReviewThread T: gh failed: boom",
    );
});

it("deletes nothing when the pending review cannot be created", async () => {
    const { gh, port } = scripted(pendingReviewReplies()[0]!, {
        ok: false,
        error: "gh failed: gh: one pending review",
    });
    expect(errorOf(await port.review(42, "b", NEW_THREADS))).toBe(
        "gh api graphql addPullRequestReview 42: gh failed: gh: one pending review",
    );
    expect(gh).toHaveBeenCalledTimes(2);
});

// What the wait and the quiet round of external review read (design D2 of add-external-review-stage).

const ok = (value: unknown): ExecResult => ({ ok: true, stdout: JSON.stringify(value) });

it("reads a ready pull request: not a draft, its head commit and its last ready time", async () => {
    const { gh, port } = scripted(ok(readyState));
    expect(await port.state(42)).toEqual({
        ok: true,
        value: {
            state: "OPEN",
            mergeStateStatus: "CLEAN",
            draft: false,
            mergeQueue: false,
            base: "main",
            head: {
                sha: "ae801318e07587f58ed3ab73392d79a4a80281b5",
                committedAt: "2026-11-20T18:35:41Z",
            },
            readyAt: "2026-11-20T18:04:11Z",
        },
    });
    const call = graphqlCall(gh, 0);
    expect(call.variables).toEqual(PR_42);
    expect(call.query).toMatchInlineSnapshot(`
      "query PullRequestState($owner: String!, $name: String!, $number: Int!) {
        repository(owner: $owner, name: $name) { pullRequest(number: $number) { state mergeStateStatus isDraft isMergeQueueEnabled baseRefName
          commits(last: 1) { nodes { commit { oid committedDate } } }
          timelineItems(last: 1, itemTypes: [READY_FOR_REVIEW_EVENT]) {
            nodes { ... on ReadyForReviewEvent { createdAt } }
          } } }
      }"
    `);
});

it("reads a draft pull request that never was marked ready", async () => {
    const { port } = scripted(ok(draftState));
    expect(await port.state(42)).toEqual({
        ok: true,
        value: {
            state: "OPEN",
            mergeStateStatus: "DIRTY",
            draft: true,
            mergeQueue: false,
            base: "main",
            head: {
                sha: "e735b02a539cb4a7da064829c1f932c29a93b29f",
                committedAt: "2026-11-27T09:19:56Z",
            },
            readyAt: null,
        },
    });
});

it("names the state read in an unparseable response", async () => {
    const noCommit = data({
        repository: {
            pullRequest: { isDraft: false, commits: { nodes: [] }, timelineItems: { nodes: [] } },
        },
    });
    expect(errorOf(await scripted(noCommit).port.state(42))).toBe(
        "gh api graphql state 42: unparseable output: output.data.repository.pullRequest.commits.nodes[0] must be an object",
    );
});

it("marks a draft ready with gh pr ready", async () => {
    const { execs, port } = setup();
    expect(await port.ready(7)).toEqual({ ok: true, value: undefined });
    expect(execs.gh).toHaveBeenCalledWith(["pr", "ready", "7"]);
    expect(errorOf(await failing("gh failed: not a draft").ready(7))).toBe(
        "gh pr ready 7: gh failed: not a draft",
    );
});

const SHA = "0b804a417c28fbb153cd1c8ef5cbf8e66dd6941f";

function checkRunsEndpoint(page: number): string[] {
    return ["api", `repos/{owner}/{repo}/commits/${SHA}/check-runs?per_page=100&page=${page}`];
}

it("lists the check runs of a commit with their app, status, output and times", async () => {
    const { gh, port } = scripted(ok(checkRunsFixture));
    const result = await port.checkRuns(SHA);
    if (!result.ok) throw new Error(result.error);
    const [limited, finished, cancelled, plain] = result.value;
    expect(limited).toEqual({
        name: "CodeRabbit",
        app: "coderabbitai",
        status: "completed",
        conclusion: "neutral",
        title: "Review rate limited",
        summary: "Result: Rate limited - Review rate limited",
        url: "https://github.com/demo/repo/runs/1001",
        startedAt: "2026-11-25T20:36:27Z",
        completedAt: "2026-11-25T20:36:27Z",
    });
    expect(finished).toMatchObject({ app: "greptile-apps", conclusion: "success" });
    expect(cancelled).toMatchObject({ app: "pullfrog", conclusion: "cancelled" });
    // A run with no output reads as null title and summary.
    expect(plain).toMatchObject({ name: "audit", title: null, summary: null });
    // A run without an app reads as an empty slug, one not started has no times: derived, since
    // none of the recorded runs lacks them.
    const [first = {}] = checkRunsFixture.check_runs;
    const queued = scripted(
        ok({
            total_count: 1,
            check_runs: [
                {
                    ...first,
                    status: "queued",
                    conclusion: null,
                    started_at: null,
                    completed_at: null,
                    app: null,
                },
            ],
        }),
    );
    expect(await queued.port.checkRuns(SHA)).toMatchObject({
        ok: true,
        value: [{ app: "", status: "queued", startedAt: null, completedAt: null }],
    });
    expect(gh).toHaveBeenCalledTimes(1);
    expect(gh).toHaveBeenCalledWith(checkRunsEndpoint(1));
});

it("follows every page of the check runs, 100 to a page, until the count is reached", async () => {
    const [first = {}] = checkRunsFixture.check_runs;
    const full = Array.from({ length: 100 }, (_, index) => ({ ...first, name: `check ${index}` }));
    const { gh, port } = scripted(
        ok({ total_count: 101, check_runs: full }),
        ok({ total_count: 101, check_runs: [{ ...first, name: "check 100" }] }),
    );
    const result = await port.checkRuns(SHA);
    if (!result.ok) throw new Error(result.error);
    expect(result.value).toHaveLength(101);
    expect(result.value.at(-1)?.name).toBe("check 100");
    expect(gh).toHaveBeenCalledTimes(2);
    expect(gh).toHaveBeenNthCalledWith(1, checkRunsEndpoint(1));
    expect(gh).toHaveBeenNthCalledWith(2, checkRunsEndpoint(2));
});

it("stops listing check runs at an empty page, whatever the count says", async () => {
    const { gh, port } = scripted(ok({ total_count: 500, check_runs: [] }));
    expect(await port.checkRuns(SHA)).toEqual({ ok: true, value: [] });
    expect(gh).toHaveBeenCalledTimes(1);
});

it("names the check-run listing in a failure and in an unparseable page", async () => {
    expect(errorOf(await failing("gh failed: boom").checkRuns(SHA))).toBe(
        `gh api commits/${SHA}/check-runs: gh failed: boom`,
    );
    const noCount = scripted(ok({ check_runs: [] }));
    expect(errorOf(await noCount.port.checkRuns(SHA))).toContain(
        `gh api commits/${SHA}/check-runs: unparseable output: output.total_count must be a finite number`,
    );
});

function checkSuitesEndpoint(page: number): string[] {
    return ["api", `repos/{owner}/{repo}/commits/${SHA}/check-suites?per_page=100&page=${page}`];
}

it("lists the check suites of a commit with their creation time", async () => {
    const { gh, port } = scripted(ok(checkSuitesFixture));
    expect(await port.checkSuites(SHA)).toEqual({
        ok: true,
        value: [
            { createdAt: "2026-11-25T20:36:10Z" },
            { createdAt: "2026-11-25T20:36:08Z" },
            // A suite without an app is read too.
            { createdAt: "2026-11-25T20:36:12Z" },
        ],
    });
    expect(gh).toHaveBeenCalledTimes(1);
    expect(gh).toHaveBeenCalledWith(checkSuitesEndpoint(1));
});

it("follows every page of the check suites, 100 to a page", async () => {
    const [first = {}] = checkSuitesFixture.check_suites;
    const full = Array.from({ length: 100 }, () => first);
    const { gh, port } = scripted(
        ok({ total_count: 101, check_suites: full }),
        ok({ total_count: 101, check_suites: [first] }),
    );
    const result = await port.checkSuites(SHA);
    if (!result.ok) throw new Error(result.error);
    expect(result.value).toHaveLength(101);
    expect(gh).toHaveBeenNthCalledWith(1, checkSuitesEndpoint(1));
    expect(gh).toHaveBeenNthCalledWith(2, checkSuitesEndpoint(2));
});

it("reads an empty list of check suites", async () => {
    const { gh, port } = scripted(ok({ total_count: 0, check_suites: [] }));
    expect(await port.checkSuites(SHA)).toEqual({ ok: true, value: [] });
    expect(gh).toHaveBeenCalledTimes(1);
});

it("reads a check suite with a null creation time", async () => {
    const { port } = scripted(
        ok({
            total_count: 2,
            check_suites: [
                { app: { slug: "coderabbitai" }, created_at: null },
                { app: { slug: "github-actions" }, created_at: "2026-11-25T20:36:08Z" },
            ],
        }),
    );
    expect(await port.checkSuites(SHA)).toMatchObject({ ok: true });
});

it("rejects a malformed check suite with its path", async () => {
    const { port } = scripted(
        ok({ total_count: 1, check_suites: [{ app: { slug: "x" }, created_at: 5 }] }),
    );
    expect(errorOf(await port.checkSuites(SHA))).toContain(
        `gh api commits/${SHA}/check-suites: unparseable output: output.check_suites[0].created_at`,
    );
    expect(errorOf(await failing("gh failed: boom").checkSuites(SHA))).toBe(
        `gh api commits/${SHA}/check-suites: gh failed: boom`,
    );
});

it("rejects a check suite whose creation time is not a date", async () => {
    const { port } = scripted(
        ok({ total_count: 1, check_suites: [{ app: { slug: "x" }, created_at: "not a date" }] }),
    );
    expect(errorOf(await port.checkSuites(SHA))).toContain(
        `gh api commits/${SHA}/check-suites: unparseable output: output.check_suites[0].created_at`,
    );
});

it("reads a comment and a review without an association as having none", async () => {
    const [review = {}] = reviewsFixture.data.repository.pullRequest.reviews.nodes;
    const { authorAssociation: _dropped, ...bare } = review as Record<string, unknown>;
    const page = { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [bare] };
    const { port } = scripted(data({ repository: { pullRequest: { reviews: page } } }));
    const result = await port.reviews(42);
    if (!result.ok) throw new Error(result.error);
    expect(result.value[0]).not.toHaveProperty("association");
});

it("lists the reviews oldest first with their author, state and commit", async () => {
    const { gh, port } = scripted(ok(reviewsFixture));
    const result = await port.reviews(42);
    if (!result.ok) throw new Error(result.error);
    expect(result.value.map(({ id, author, state }) => [id, author, state])).toEqual([
        ["PRR_demo1", "pullfrog[bot]", "COMMENTED"],
        ["PRR_demo2", "greptile-apps[bot]", "COMMENTED"],
        ["PRR_demo3", "coderabbitai[bot]", "CHANGES_REQUESTED"],
    ]);
    expect(result.value[2]).toEqual({
        id: "PRR_demo3",
        author: "coderabbitai[bot]",
        association: "NONE",
        state: "CHANGES_REQUESTED",
        commit: "c2338a22165151255d29a376636e2af04196e085",
        body: "<!-- coderabbit-ai-generated:v1 -->\n\n**Actionable comments posted: 15**\n\n---",
        url: "https://github.com/demo/repo/pull/42#pullrequestreview-3",
    });
    // A bot that posts no body reads as "".
    expect(result.value[1]).toMatchObject({ author: "greptile-apps[bot]", body: "" });
    // A deleted author reads as "", a review whose commit is gone as null: derived, since the
    // recorded reviews all have both.
    const [review = {}] = reviewsFixture.data.repository.pullRequest.reviews.nodes;
    const gone = scripted(
        data({
            repository: {
                pullRequest: {
                    reviews: {
                        pageInfo: { hasNextPage: false, endCursor: null },
                        nodes: [{ ...review, author: null, commit: null, state: "DISMISSED" }],
                    },
                },
            },
        }),
    );
    expect(await gone.port.reviews(42)).toMatchObject({
        ok: true,
        value: [{ author: "", commit: null, state: "DISMISSED" }],
    });
    const call = graphqlCall(gh, 0);
    expect(call.variables).toEqual(PR_42);
    expect(call.query).toMatchInlineSnapshot(`
      "query Reviews($owner: String!, $name: String!, $number: Int!, $after: String) {
        repository(owner: $owner, name: $name) { pullRequest(number: $number) { reviews(first: 100, after: $after) {
          pageInfo { hasNextPage endCursor }
          nodes { id author { __typename login } authorAssociation state commit { oid } body url }
        } } }
      }"
    `);
});

it("follows the pages of reviews", async () => {
    const [first, second] = reviewsFixture.data.repository.pullRequest.reviews.nodes;
    const page = (nodes: unknown[], next: string | null) =>
        data({
            repository: {
                pullRequest: {
                    reviews: { pageInfo: { hasNextPage: next !== null, endCursor: next }, nodes },
                },
            },
        });
    const { gh, port } = scripted(page([first], "R1"), page([second], null));
    const result = await port.reviews(42);
    if (!result.ok) throw new Error(result.error);
    expect(result.value.map((review) => review.id)).toEqual([first?.id, second?.id]);
    expect(graphqlCall(gh, 1).variables).toEqual([...PR_42, "-f", "after=R1"]);
});

it("dismisses a review by its node id, with the message", async () => {
    const { gh, port } = scripted(
        data({ dismissPullRequestReview: { pullRequestReview: { id: "PRR_1" } } }),
    );
    expect(await port.dismiss(42, "PRR_1", "12")).toEqual({ ok: true, value: undefined });
    const call = graphqlCall(gh, 0);
    expect(call.variables).toEqual(["-f", "review=PRR_1", "-f", "message=12"]);
    expect(call.query).toMatchInlineSnapshot(`
      "mutation DismissPullRequestReview($review: ID!, $message: String!) {
        dismissPullRequestReview(input: { pullRequestReviewId: $review, message: $message }) { pullRequestReview { id } }
      }"
    `);
});

it("names the failed external review call in every error", async () => {
    const port = failing("gh failed: boom");
    expect(errorOf(await port.state(42))).toBe("gh api graphql state 42: gh failed: boom");
    expect(errorOf(await port.reviews(42))).toBe("gh api graphql reviews 42: gh failed: boom");
    expect(errorOf(await port.dismiss(42, "PRR_1", "m"))).toBe(
        "gh api graphql dismissPullRequestReview PRR_1: gh failed: boom",
    );
});

it("reports a GraphQL error in a 200 response to a dismissal with its label", async () => {
    const { port } = scripted({
        ok: true,
        stdout: JSON.stringify({
            data: { dismissPullRequestReview: null },
            errors: [{ message: "Can not dismiss a pending review" }],
        }),
    });
    expect(await port.dismiss(42, "PRR_1", "m")).toEqual({
        ok: false,
        error: "gh api graphql dismissPullRequestReview PRR_1: Can not dismiss a pending review",
    });
});

// The QA comment's port (add-qa-stage): the comment and its files in one command, the version it
// needs, the read-back and the owner's plan.

it("posts the comment and its attachments in one gh pr comment command", async () => {
    const { execs, port } = setup();
    const attachments = ["evidence/login.png#Login error", "evidence/flow.mp4"];
    expect(await port.commentAttached(7, "/qa.md", attachments)).toEqual({
        ok: true,
        value: undefined,
    });
    expect(execs.gh).toHaveBeenCalledTimes(1);
    expect(execs.gh).toHaveBeenCalledWith([
        "pr",
        "comment",
        "7",
        "--body-file",
        "/qa.md",
        "--attach",
        "evidence/login.png#Login error",
        "--attach",
        "evidence/flow.mp4",
    ]);
});

it("reports the failed attach command and gh's reason", async () => {
    const error = errorOf(
        await failing("HTTP 403: token cannot upload").commentAttached(7, "/qa.md", ["a.png"]),
    );
    expect(error).toBe(
        "gh pr comment 7 --body-file /qa.md --attach a.png: HTTP 403: token cannot upload",
    );
});

it("accepts a gh at the minimum version and a newer one", async () => {
    for (const version of ["2.99.0", "2.100.0", "3.0.1"]) {
        const { port } = setup(
            `gh version ${version} (2026-09-03)\nhttps://github.com/cli/cli/releases/tag/v${version}\n`,
        );
        expect(await port.checkAttach()).toEqual({ ok: true, value: undefined });
    }
});

it("names the gh version found and the one needed when gh is older", async () => {
    for (const version of ["2.98.9", "2.9.0", "1.99.0"]) {
        const { execs, port } = setup(`gh version ${version} (2026-01-01)\n`);
        const error = errorOf(await port.checkAttach());
        expect(error).toContain(`gh ${version}`);
        expect(error).toContain("2.99.0");
        expect(execs.gh).toHaveBeenCalledWith(["--version"]);
    }
});

it("reports a gh --version output without a version", async () => {
    const { port } = setup("hello\n");
    expect(errorOf(await port.checkAttach())).toContain("gh --version: unparseable output");
});

it("reads the comments of a pull request with their URLs and bodies", async () => {
    const { execs, port } = setup(JSON.stringify(qaComments));
    const result = await port.commentRecords(7);
    expect(execs.gh).toHaveBeenCalledWith(["pr", "view", "7", "--json", "comments"]);
    if (!result.ok) throw new Error(result.error);
    expect(result.value.map(({ url }) => url)).toEqual([
        "https://github.com/demo/repo/pull/7#issuecomment-1",
        "https://github.com/demo/repo/pull/7#issuecomment-2",
    ]);
    const found = result.value.find(({ body }) => body.includes("autonomous:qa v1"));
    expect(found?.url).toBe("https://github.com/demo/repo/pull/7#issuecomment-2");
    expect(found?.body).toContain("https://github.com/user-attachments/assets/9f8e7d6c");
});

it("finds no QA comment among comments that hold no marker", async () => {
    const { port } = setup(JSON.stringify({ comments: [qaComments.comments[0]] }));
    const result = await port.commentRecords(7);
    if (!result.ok) throw new Error(result.error);
    expect(result.value.some(({ body }) => body.includes("autonomous:qa v1"))).toBe(false);
});

it("reports a comment read-back that fails", async () => {
    expect(errorOf(await failing("boom").commentRecords(7))).toBe("gh pr view 7: boom");
});

it("reports a comment without a URL on read-back", async () => {
    const { port } = setup(JSON.stringify({ comments: [{ body: "b" }] }));
    expect(errorOf(await port.commentRecords(7))).toContain("gh pr view 7: unparseable output");
});

it("reads the plan of a user who owns the repository", async () => {
    const { execs, port } = setup();
    execs.gh
        .mockResolvedValueOnce({ ok: true, stdout: JSON.stringify(ownerUser) })
        .mockResolvedValueOnce({ ok: true, stdout: JSON.stringify(accountPlanFree) });
    expect(await port.ownerPlan()).toEqual({ ok: true, value: { owner: "demo", plan: "free" } });
    expect(execs.gh).toHaveBeenNthCalledWith(1, ["api", "repos/{owner}/{repo}"]);
    expect(execs.gh).toHaveBeenNthCalledWith(2, ["api", "user"]);
});

it("knows no plan when the token's own account is not the owner", async () => {
    const { execs, port } = setup();
    execs.gh
        .mockResolvedValueOnce({
            ok: true,
            stdout: JSON.stringify({ owner: { login: "other", type: "User" } }),
        })
        .mockResolvedValueOnce({ ok: true, stdout: JSON.stringify(accountPlanFree) });
    expect(await port.ownerPlan()).toEqual({ ok: true, value: { owner: "other", plan: null } });
});

it("knows no plan of an organization whose plan the token cannot read", async () => {
    const { execs, port } = setup();
    execs.gh
        .mockResolvedValueOnce({ ok: true, stdout: JSON.stringify(ownerOrganization) })
        .mockResolvedValueOnce({ ok: true, stdout: JSON.stringify(organizationNoPlan) });
    expect(await port.ownerPlan()).toEqual({ ok: true, value: { owner: "acme", plan: null } });
    expect(execs.gh).toHaveBeenNthCalledWith(2, ["api", "orgs/acme"]);
});

it("reports a failed owner plan read", async () => {
    expect(errorOf(await failing("HTTP 404").ownerPlan())).toBe(
        "gh api repos/{owner}/{repo}: HTTP 404",
    );
});

// The merge (design D2 and D3 of add-ready-to-merge-stage).

const [MERGED_ANY, OPEN_ANY, CLOSED_ANY] = anyList.map(({ number, url, title, state }) => ({
    number,
    url,
    title,
    state,
}));

const PR_LIST_ANY_ARGS = [
    "pr",
    "list",
    "--head",
    "feature/x",
    "--state",
    "all",
    "--json",
    "number,url,title,state,isCrossRepository",
];

it("findAny lists the branch's pull requests in any state, newest first", async () => {
    const { execs, port } = setup(JSON.stringify(anyList));
    expect(await port.findAny("feature/x")).toEqual({ ok: true, value: MERGED_ANY });
    expect(execs.gh).toHaveBeenCalledWith(PR_LIST_ANY_ARGS);
});

it.each([
    ["merged", anyList[0], MERGED_ANY],
    ["open", anyList[1], OPEN_ANY],
    ["closed", anyList[2], CLOSED_ANY],
])("findAny returns a %s pull request with its state", async (_name, listed, found) => {
    const { port } = setup(JSON.stringify([listed]));
    expect(await port.findAny("feature/x")).toEqual({ ok: true, value: found });
});

it("findAny skips a pull request whose head is in a fork", async () => {
    const fork = { ...anyList[0], number: 99, isCrossRepository: true };
    const { port } = setup(JSON.stringify([fork, anyList[2]]));
    expect(await port.findAny("feature/x")).toEqual({ ok: true, value: CLOSED_ANY });
});

it("findAny finds nothing when the list is empty", async () => {
    const { port } = setup(JSON.stringify(emptyList));
    expect(await port.findAny("feature/x")).toEqual({ ok: true, value: null });
});

it("findAny rejects a state outside OPEN, MERGED and CLOSED", async () => {
    const { port } = setup(JSON.stringify([{ ...anyList[0], state: "DRAFT" }]));
    expect(errorOf(await port.findAny("feature/x"))).toBe(
        'gh pr list --head feature/x --state all: unparseable output: output[0].state must be one of OPEN, MERGED, CLOSED (got "DRAFT")',
    );
});

const HEAD = "ae801318e07587f58ed3ab73392d79a4a80281b5";

it.each(["merge", "squash", "rebase"] as const)(
    "merges with --%s on the head the human saw, never deleting, queueing or bypassing",
    async (method) => {
        const { execs, port } = setup();
        expect(await port.merge(42, { method, head: HEAD })).toEqual({
            ok: true,
            value: undefined,
        });
        expect(execs.gh).toHaveBeenCalledTimes(1);
        expect(execs.gh).toHaveBeenCalledWith([
            "pr",
            "merge",
            "42",
            `--${method}`,
            "--match-head-commit",
            HEAD,
        ]);
    },
);

it("reports a failed merge with its label", async () => {
    const port = failing("gh failed: Head branch was modified");
    expect(errorOf(await port.merge(42, { method: "squash", head: HEAD }))).toBe(
        "gh pr merge 42: gh failed: Head branch was modified",
    );
});

it("reports a failed findAny with its label", async () => {
    const port = failing("gh failed: boom");
    expect(errorOf(await port.findAny("feature/x"))).toBe(
        "gh pr list --head feature/x --state all: gh failed: boom",
    );
});

const SETTLE = { settleMergeState: true };

it("reads a merged pull request without waiting for a merge state, even when asked to settle it", async () => {
    const { gh, wait, port } = scripted(ok(mergedState));
    const result = await port.state(42, SETTLE);
    expect(result.ok && [result.value.state, result.value.mergeStateStatus]).toEqual([
        "MERGED",
        "UNKNOWN",
    ]);
    expect(gh).toHaveBeenCalledTimes(1);
    expect(wait).not.toHaveBeenCalled();
});

it("reads a closed pull request without waiting for a merge state, even when asked to settle it", async () => {
    const { gh, wait, port } = scripted(ok(closedState));
    const result = await port.state(42, SETTLE);
    expect(result.ok && [result.value.state, result.value.mergeStateStatus]).toEqual([
        "CLOSED",
        "BLOCKED",
    ]);
    expect(gh).toHaveBeenCalledTimes(1);
    expect(wait).not.toHaveBeenCalled();
});

function withMergeState(status: string) {
    const { pullRequest } = readyState.data.repository;
    return { data: { repository: { pullRequest: { ...pullRequest, mergeStateStatus: status } } } };
}

it.each(["CLEAN", "BLOCKED", "DRAFT", "BEHIND", "DIRTY", "UNSTABLE", "HAS_HOOKS"])(
    "reads the merge state %s of an open pull request as GitHub gives it",
    async (status) => {
        const { gh, wait, port } = scripted(ok(withMergeState(status)));
        const result = await port.state(42);
        expect(result.ok && [result.value.state, result.value.mergeStateStatus]).toEqual([
            "OPEN",
            status,
        ]);
        expect(gh).toHaveBeenCalledTimes(1);
        expect(wait).not.toHaveBeenCalled();
    },
);

it("reads the shipped fixtures of a blocked, a conflicting and a draft pull request", async () => {
    const read = async (fixture: unknown) => scripted(ok(fixture)).port.state(42);
    const states = await Promise.all([blockedState, dirtyState, draftState].map(read));
    expect(states.map((r) => r.ok && [r.value.mergeStateStatus, r.value.draft])).toEqual([
        ["BLOCKED", false],
        ["DIRTY", false],
        ["DIRTY", true],
    ]);
});

it("returns an UNKNOWN merge state as read, at once, when not asked to settle it", async () => {
    const { gh, wait, port } = scripted(ok(unknownState), ok(readyState));
    const result = await port.state(42);
    expect(result.ok && [result.value.state, result.value.mergeStateStatus]).toEqual([
        "OPEN",
        "UNKNOWN",
    ]);
    expect(gh).toHaveBeenCalledTimes(1);
    expect(wait).not.toHaveBeenCalled();
});

it("retries an UNKNOWN merge state after the first read-back delay and settles", async () => {
    const { gh, wait, port } = scripted(ok(unknownState), ok(unknownState), ok(readyState));
    const result = await port.state(42, SETTLE);
    expect(result.ok && result.value.mergeStateStatus).toBe("CLEAN");
    expect(gh).toHaveBeenCalledTimes(3);
    expect(wait.mock.calls.map(([ms]) => ms)).toEqual(READ_BACK_DELAYS_MS.slice(0, 2));
});

it("reports a merge state that stays UNKNOWN as unreadable, after every read-back delay", async () => {
    const { gh, wait, port } = scripted(
        ...Array.from({ length: READ_BACK_DELAYS_MS.length + 1 }, () => ok(unknownState)),
    );
    expect(await port.state(42, SETTLE)).toEqual({
        ok: false,
        error: `gh api graphql state 42: unreadable: mergeStateStatus UNKNOWN, ${READ_BACK_TRIES}`,
    });
    expect(gh).toHaveBeenCalledTimes(READ_BACK_DELAYS_MS.length + 1);
    expect(wait.mock.calls.map(([ms]) => ms)).toEqual([...READ_BACK_DELAYS_MS]);
});

it("returns a failed read of the state at once, with no retry", async () => {
    const { gh, wait, port } = scripted(ok(unknownState), { ok: false, error: "gh failed: boom" });
    expect(errorOf(await port.state(42, SETTLE))).toBe("gh api graphql state 42: gh failed: boom");
    expect(gh).toHaveBeenCalledTimes(2);
    expect(wait).toHaveBeenCalledTimes(1);
});

it("runs gh without the GH_REPO of the shell, and keeps its other variables", async () => {
    const directory = mkdtempSync(path.join(tmpdir(), "autonomous-gh-repo-"));
    // Written to the working directory, so the log also shows that gh ran in the port's one.
    const script = `#!/bin/sh\necho "$1 $2: repo=$GH_REPO host=$GH_HOST" >> calls.log\necho "[]"\n`;
    writeFileSync(path.join(directory, "gh"), script, { mode: 0o755 });
    vi.stubEnv("PATH", directory);
    vi.stubEnv("GH_REPO", "acme/other");
    vi.stubEnv("GH_HOST", "github.example.com");
    try {
        const port = ghPullRequests(directory);
        expect(await port.find("feature/x")).toEqual({ ok: true, value: null });
        await port.changeLabels(7, { add: ["verify"], remove: [] });
        expect(readFileSync(path.join(directory, "calls.log"), "utf8").trim().split("\n")).toEqual([
            "pr list: repo= host=github.example.com",
            "pr edit: repo= host=github.example.com",
        ]);
    } finally {
        vi.unstubAllEnvs();
        rmSync(directory, { recursive: true, force: true });
    }
});
