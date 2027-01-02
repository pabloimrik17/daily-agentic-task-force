import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { attemptId, type AttemptId } from "../attempts/record.ts";
import { attemptDir, publishLockPath, writeRecord } from "../attempts/state.ts";
import {
    record as startedAttempt,
    tempState as temporaryState,
} from "../attempts/test-fixtures.ts";
import type { Exec, ExecResult } from "../exec.ts";
import { config, task, trackers } from "../label-triage/test-fixtures.ts";
import type { Trackers } from "../label-triage/trackers/tracker.ts";
import type {
    NewThread,
    PullRequests,
    Review,
    ReviewThread,
    ThreadAnchor,
    ThreadComment,
} from "../pull-request/port.ts";
import { READ_BACK_TRIES } from "../read-back.ts";
import type { Result } from "../result.ts";
import type { ReviewBot } from "../review-bots/types.ts";
import type { StageId } from "../stages/stage.ts";
import {
    changeFiles,
    gitSync,
    isolatedGit,
    repositoryAdding,
    temporaryDirectories,
} from "../stages/test-fixtures.ts";
import { decisionReply, firstComment, stateReply } from "./format.ts";
import { outcomeOf, publicationOf } from "./outcome.ts";
import { runPublish, type PublishDeps as PublishDependencies } from "./publish.ts";
import { digestOf, FINDINGS_FILE, isQuietReceipt, PUBLISH_RECEIPT_FILE } from "./receipt.ts";
import type { FindingEntry, RecordEntry } from "./record.ts";
import { PUBLISH_SCHEMA, renderPublishText, type PublishReport } from "./report.ts";
import {
    ATTEMPT,
    carried,
    decided,
    DECISION,
    DIFF,
    doubt,
    finding,
    findingsRecord,
    markersOf,
    recordText,
    REVIEWED_CHANGE,
    ROUND_ONE,
    threadMarkerOf,
} from "./test-fixtures.ts";
import type { PlannotatorAccess, WalkthroughInput, WalkthroughOutcome } from "./walkthrough.ts";

const STARTED = new Date("2026-11-25T10:00:00.000Z");
const SECOND = "linear:DOT-121:code-review:2" as AttemptId;
const PR_URL = "https://github.com/owner/repo/pull/7";
const BRANCH = "feature/DOT-121-fix-the-login";
const WORKTREE = "/w/repo-worktrees/feature-DOT-121-fix-the-login";

const STATES: string[] = [];
afterAll(() => {
    for (const dir of STATES) {
        rmSync(dir, { recursive: true, force: true });
    }
});

type Method = keyof PullRequests;

interface PortOptions {
    threads?: ReviewThread[];
    reviews?: Review[]; // the pull request's reviews, which a quiet round reads and dismisses
    pending?: string | null;
    failing?: { method: Method; error: string }; // every call of that method fails
    sticky?: boolean; // false: resolve and unresolve succeed but change nothing
    lag?: number; // the thread reads after a review that still return the list before it
    poster?: Poster; // the account that posts; the person's own, with access, by default
}

type Poster = Pick<ThreadComment, "author" | "association" | "isOwn">;

// The runner's own account when it is no collaborator: GitHub still says it wrote its comments.
const NO_ACCESS: Poster = { author: "machine", association: "CONTRIBUTOR", isOwn: true };

interface FakePort {
    port: PullRequests;
    calls: string[];
    threads: ReviewThread[];
    reviews: { body: string; threads: readonly NewThread[] }[];
    prReviews: Review[];
    dismissals: { review: string; message: string }[];
    options: PortOptions;
}

function comment(thread: string, index: number, body: string) {
    return {
        id: `${thread}-c${index}`,
        body,
        url: `${PR_URL}#discussion-${thread}-${index}`,
        author: "me", // the machine's gh account posts the stage's comments and the human's
        isOwn: false,
        association: "OWNER", // that account is the person's own
        createdAt: "2026-11-25T09:00:00Z",
    };
}

function thread(
    id: string,
    bodies: string[],
    overrides: Partial<Omit<ReviewThread, "comments">> = {},
): ReviewThread {
    return {
        id,
        path: "src/retry.ts",
        subjectType: "LINE",
        line: 12,
        startLine: null,
        side: "RIGHT",
        resolved: false,
        outdated: false,
        comments: bodies.map((body, index) => comment(id, index, body)),
        ...overrides,
    };
}

// The thread with every comment posted by `poster`.
const postedBy = (item: ReviewThread, poster: Partial<Poster>): ReviewThread => ({
    ...item,
    comments: item.comments.map((made) => ({ ...made, ...poster })),
});

function placed(id: string, anchor: ThreadAnchor, body: string): ReviewThread {
    return anchor.kind === "file"
        ? thread(id, [body], { path: anchor.path, subjectType: "FILE", line: null, side: null })
        : thread(id, [body], {
              path: anchor.path,
              line: anchor.line,
              startLine: anchor.startLine ?? null,
              side: anchor.side,
          });
}

function fakePort(options: PortOptions = {}): FakePort {
    const fake: FakePort = {
        port: {} as PullRequests,
        calls: [],
        threads: structuredClone(options.threads ?? []),
        reviews: [],
        prReviews: structuredClone(options.reviews ?? []),
        dismissals: [],
        options,
    };
    const call = async <T>(method: Method, detail: string, value: () => T): Promise<Result<T>> => {
        fake.calls.push(detail === "" ? method : `${method} ${detail}`);
        const failing = fake.options.failing;
        return Promise.resolve(
            failing?.method === method
                ? { ok: false, error: failing.error }
                : { ok: true, value: value() },
        );
    };
    const find = (id: string) => {
        const found = fake.threads.find((item) => item.id === id);
        if (found === undefined) {
            throw new Error(`no thread ${id}`);
        }
        return found;
    };
    const setResolved = (id: string, isResolved: boolean) => {
        if (fake.options.sticky !== false) {
            find(id).resolved = isResolved;
        }
    };
    let stale: { threads: ReviewThread[]; reads: number } | null = null;
    const listed = () => {
        if (stale === null || stale.reads === 0) {
            return structuredClone(fake.threads);
        }
        stale.reads -= 1;
        return structuredClone(stale.threads);
    };
    const unexpected = (method: Method) => async () => {
        fake.calls.push(method);
        return Promise.resolve({ ok: false as const, error: `${method} was not expected` });
    };
    fake.port = {
        defaultBranch: async () => call("defaultBranch", "", () => "main"),
        find: async (branch) =>
            call("find", branch, () => ({ number: 7, url: PR_URL, title: "fix: the login" })),
        findAny: unexpected("findAny"),
        ahead: unexpected("ahead"),
        commitsSince: unexpected("commitsSince"),
        emptyCommit: unexpected("emptyCommit"),
        pullRequestLabels: unexpected("pullRequestLabels"),
        repositoryLabels: unexpected("repositoryLabels"),
        createLabel: unexpected("createLabel"),
        changeLabels: unexpected("changeLabels"),
        push: unexpected("push"),
        open: unexpected("open"),
        edit: unexpected("edit"),
        comment: unexpected("comment"),
        commentAttached: unexpected("commentAttached"),
        checkAttach: unexpected("checkAttach"),
        commentRecords: unexpected("commentRecords"),
        ownerPlan: unexpected("ownerPlan"),
        threads: async () => call("threads", "", listed),
        pendingReview: async () => call("pendingReview", "", () => fake.options.pending ?? null),
        review: async (_number, body, threads) =>
            call("review", String(threads.length), () => {
                fake.reviews.push({ body, threads });
                stale = { threads: structuredClone(fake.threads), reads: options.lag ?? 0 };
                for (const { anchor, body: first } of threads) {
                    const opened = placed(`T${fake.threads.length + 1}`, anchor, first);
                    fake.threads.push(postedBy(opened, options.poster ?? {}));
                }
                const n = fake.reviews.length;
                return { id: `R${n}`, url: `${PR_URL}#pullrequestreview-${n}` };
            }),
        reply: async (id, body) =>
            call("reply", id, () => {
                const target = find(id);
                const made = comment(id, target.comments.length, body);
                target.comments.push({ ...made, ...options.poster });
            }),
        resolve: async (id) =>
            call("resolve", id, () => {
                setResolved(id, true);
            }),
        unresolve: async (id) =>
            call("unresolve", id, () => {
                setResolved(id, false);
            }),
        state: unexpected("state"),
        ready: unexpected("ready"),
        merge: unexpected("merge"),
        checkRuns: unexpected("checkRuns"),
        checkSuites: unexpected("checkSuites"),
        reviews: async () => call("reviews", "", () => structuredClone(fake.prReviews)),
        dismiss: async (_number, review, message) =>
            call("dismiss", review, () => {
                fake.dismissals.push({ review, message });
                const found = fake.prReviews.find((item) => item.id === review);
                if (found !== undefined && fake.options.sticky !== false) {
                    found.state = "DISMISSED";
                }
            }),
    };
    return fake;
}

const fail = (error: string): ExecResult => ({ ok: false, error });

function fakeGit(work: { ahead?: number | undefined; diff?: string | undefined } = {}): Exec {
    const { ahead = 0, diff = DIFF } = work;
    return async (args) => {
        const [verb] = args.slice(2);
        const changes = `openspec/changes/${REVIEWED_CHANGE}/proposal.md\n`;
        const answers: Record<string, ExecResult> = {
            fetch: { ok: true, stdout: "" },
            "rev-parse": { ok: true, stdout: "0ddba11\n" },
            "rev-list": { ok: true, stdout: `${ahead}\n` },
            log: { ok: true, stdout: "f00dfee\n" },
            "merge-base": { ok: true, stdout: "5ca1ab1e\n" },
            "ls-tree": { ok: true, stdout: "" }, // a wrap-up's change, read with no tasks.md
            diff: { ok: true, stdout: args.includes("--name-only") ? changes : diff },
        };
        return Promise.resolve(answers[verb ?? ""] ?? fail(`git ${verb} was not expected`));
    };
}

interface Setup {
    id?: AttemptId;
    text?: string | null; // findings.json; null: none
    entries?: readonly RecordEntry[];
    quiet?: boolean; // the record marks a quiet round
    bots?: readonly ReviewBot[]; // review.external.bots; BOTS by default
    port?: FakePort;
    plannotator?: boolean;
    walkthrough?: WalkthroughOutcome;
    ahead?: number;
    diff?: string;
    workspace?: Workspace; // a temporary repository, read with `git`
    git?: Exec;
    trackers?: Trackers; // read for a decision made in the session
}

interface Harness {
    deps: PublishDependencies;
    dir: string;
    text: string | null;
    fake: FakePort;
    walkthroughs: { input: WalkthroughInput; plannotator: PlannotatorAccess }[];
}

function textOf(id: AttemptId, entries: readonly RecordEntry[], isQuiet = false): string {
    const record = { ...findingsRecord(entries), attempt: id, ...(isQuiet && { quiet: true }) };
    return `${JSON.stringify(record, null, 2)}\n`;
}

// The shipped review bots, without mentions.
const BOTS: readonly ReviewBot[] = [
    { id: "coderabbit", login: "coderabbitai[bot]", check: "CodeRabbit", mention: null },
    { id: "greptile", login: "greptile-apps[bot]", check: "Greptile Review", mention: null },
    { id: "pullfrog", login: "pullfrog[bot]", check: "pullfrog", mention: null },
];

function configWith(bots: readonly ReviewBot[]): PublishDependencies["config"] {
    const base = config();
    const external = {
        waitMinutes: 30,
        runMinutes: 30,
        answerWaitMinutes: 10,
        rounds: 3,
        bots: [...bots],
    };
    return { ...base, review: { ...base.review, external } };
}

interface Workspace {
    path: string;
    branch: string;
}

// A started attempt of linear:DOT-121 whose stage and number come from its id; its directory.
async function writeAttempt(
    state: string,
    id: AttemptId,
    { path, branch }: Workspace = { path: WORKTREE, branch: BRANCH },
): Promise<string> {
    const [, , stage = "", n = ""] = id.split(":", 4);
    const ref = { source: "linear" as const, id: "DOT-121" };
    const record = startedAttempt({
        id: attemptId(ref, stage as StageId, Number(n)),
        task: { ...ref, title: "Fix the login" },
        stage: stage as StageId,
        attempt: Number(n),
        workspace: {
            manager: "worktrunk",
            repository: "/w/repo",
            inferredFrom: "project Repo",
            branch,
            path,
        },
    });
    await writeRecord(state, record);
    return attemptDir(state, record.id);
}

const plannotatorExec =
    (isAvailable: boolean): Exec =>
    async (args) =>
        Promise.resolve(
            isAvailable
                ? { ok: true, stdout: args[0] === "--version" ? "0.9.0\n" : "" }
                : fail("plannotator CLI not found on PATH"),
        );

const trackersOf = ({ trackers: given }: Setup) => (given === undefined ? {} : { trackers: given });

async function setup(options: Setup = {}): Promise<Harness> {
    const state = temporaryState();
    STATES.push(state);
    const id = options.id ?? ATTEMPT;
    const dir = await writeAttempt(state, id, options.workspace);
    const text =
        options.text === undefined
            ? textOf(id, options.entries ?? ROUND_ONE, options.quiet)
            : options.text;
    if (text !== null) {
        await writeFile(join(dir, FINDINGS_FILE), text);
    }
    const fake = options.port ?? fakePort();
    const walkthroughs: Harness["walkthroughs"] = [];
    const outcome = options.walkthrough ?? { outcome: "saved", digest: "0f".repeat(32) };
    const dependencies: PublishDependencies = {
        config: configWith(options.bots ?? BOTS),
        state,
        pullRequests: () => fake.port,
        git: options.git ?? fakeGit({ ahead: options.ahead, diff: options.diff }),
        plannotatorIn: () => plannotatorExec(options.plannotator === true),
        walkthrough: async (input, plannotator) => {
            walkthroughs.push({ input, plannotator });
            return Promise.resolve(outcome);
        },
        wait: async () => Promise.resolve(),
        ...trackersOf(options),
    };
    return { deps: dependencies, dir, text, fake, walkthroughs };
}

const publish = async (harness: Harness, id: AttemptId = ATTEMPT) =>
    runPublish(id, harness.deps, STARTED);

const EXTERNAL = "linear:DOT-121:external-review:1" as AttemptId;
const QUIET = "linear:DOT-121:external-review:2" as AttemptId;
const GREPTILE = "greptile-apps[bot]";
const CODERABBIT = "coderabbitai[bot]";

// A review bot's thread: its first comment, and any given in `by`, are the bot's.
function botThread(
    id: string,
    author: string,
    bodies: string[],
    overrides: Partial<Omit<ReviewThread, "comments">> = {},
    by: readonly number[] = [0],
): ReviewThread {
    const made = thread(id, bodies, overrides);
    return {
        ...made,
        comments: made.comments.map((item, index) =>
            by.includes(index) ? { ...item, author } : item,
        ),
    };
}

function reportedBy(reviewer: string, overrides: Partial<FindingEntry> = {}): FindingEntry {
    return finding({ reporters: [{ reviewer, ids: [] }], ...overrides });
}

function refutedBy(reviewer: string, overrides: Partial<FindingEntry> = {}): FindingEntry {
    return reportedBy(reviewer, {
        refutation: { outcome: "refuted", reproduction: null },
        publication: { state: "none" },
        reason: "The token is checked before the loop.",
        ...overrides,
    });
}

// The reply an attempt posted for `entry`, as publish mode writes it.
function replyOf(attempt: string, entry: RecordEntry): string {
    const outcome = outcomeOf(entry);
    if (outcome === null) {
        throw new Error(`${entry.id} posts nothing`);
    }
    return stateReply(attempt, entry, outcome);
}

const lastBody = (item: ReviewThread | undefined) => item?.comments.at(-1)?.body ?? "";

function changesRequested(id: string, author: string): Review {
    return {
        id,
        author,
        state: "CHANGES_REQUESTED",
        commit: "0ddba11",
        body: "Please fix the loop.",
        url: `${PR_URL}#pullrequestreview-${id}`,
    };
}

// A quiet round of the second external review attempt (or of `id`), whose record holds no entry.
const quietRound = async (
    port: FakePort,
    bots: readonly ReviewBot[] = BOTS,
    id: AttemptId = QUIET,
) => setup({ id, port, entries: [], quiet: true, bots });

const POSTS: ReadonlySet<string> = new Set(["review", "reply", "resolve", "unresolve", "dismiss"]);

const posts = (calls: readonly string[]) =>
    calls.filter((call) => POSTS.has(call.split(" ", 1)[0] ?? ""));

const findingOf = (thread: ReviewThread) => threadMarkerOf(thread.comments[0]?.body ?? "")?.finding;

const threadFor = (fake: FakePort, id: string) =>
    fake.threads.find((item) => findingOf(item) === id);

const human = (id: string, body = "This retry never stops.", overrides = {}) =>
    thread(id, [body], overrides);

// A thread an attempt published for `entry`, as publish mode wrote it.
function published(id: string, attempt: string, entry: RecordEntry, isResolved: boolean) {
    const outcome = publicationOf(entry);
    if (outcome === null) {
        throw new Error(`${entry.id} is not published`);
    }
    return thread(id, [firstComment(attempt, entry, outcome)], { resolved: isResolved });
}

function fixedByHuman(overrides: Partial<FindingEntry>): FindingEntry {
    return finding({
        round: 2,
        reporters: [{ reviewer: "human", ids: [] }],
        ...overrides,
    });
}

describe("runPublish: one review per round that opens threads", () => {
    it("First round: four new threads in one COMMENT review, its body a three-line index", async () => {
        const harness = await setup();
        const report = await publish(harness);
        expect(report.outcome).toBe("advance");
        expect(harness.fake.reviews).toHaveLength(1);
        const [review] = harness.fake.reviews;
        expect(review?.threads.map(({ body }) => threadMarkerOf(body)?.finding)).toEqual([
            "f1",
            "f4",
            "f5",
            "d1",
        ]);
        expect(review?.body.split("\n")).toEqual([
            "Code review, round 1",
            "Threads: 2 open, 2 resolved",
            "Review team: tier M, skipped coderabbit (rate limited)",
            "<!-- autonomous:review v1 attempt=linear:DOT-121:code-review:1 round=1 -->",
        ]);
        expect(review?.threads.map(({ anchor }) => anchor)).toEqual([
            { kind: "line", path: "src/retry.ts", line: 12, side: "RIGHT" },
            { kind: "line", path: "src/retry.ts", line: 12, side: "RIGHT" },
            { kind: "line", path: "src/retry.ts", line: 12, side: "RIGHT" },
            { kind: "file", path: `openspec/changes/${REVIEWED_CHANGE}/proposal.md` },
        ]);
        expect(report.reviews).toEqual([{ round: 1, url: `${PR_URL}#pullrequestreview-1` }]);
        expect(report.threads.opened.map(({ finding: id }) => id)).toEqual([
            "f1",
            "f4",
            "f5",
            "d1",
        ]);
        expect(report.threads.resolved.map(({ finding: id }) => id)).toEqual(["f1", "f5"]);
        expect(report.threads.answered).toEqual([]);
        expect(threadFor(harness.fake, "f1")?.resolved).toBe(true);
        expect(threadFor(harness.fake, "f4")?.resolved).toBe(false);
        expect(threadFor(harness.fake, "d1")?.resolved).toBe(false);
    });

    it("Human round with replies only: no review, and each of the two threads gains a reply", async () => {
        const port = fakePort({ threads: [human("H1"), human("H2", "Rename it.", { line: 41 })] });
        const harness = await setup({
            port,
            entries: [
                fixedByHuman({ id: "h1", thread: "H1" }),
                fixedByHuman({
                    id: "h2",
                    title: "Rename it.",
                    publication: { state: "fixed", commit: "def5678" },
                    thread: "H2",
                }),
            ],
        });
        const report = await publish(harness);
        expect(report.outcome).toBe("advance");
        expect(port.reviews).toEqual([]);
        expect(report.reviews).toEqual([]);
        expect(port.threads.map((item) => item.comments.length)).toEqual([2, 2]);
        expect(report.threads.answered.map(({ finding: id }) => id)).toEqual(["h1", "h2"]);
    });

    it("puts a finding no thread can hold in the round's review body", async () => {
        const nowhere = finding({ id: "f9", location: { scope: "file", file: "docs/absent.md" } });
        // A diff without the change's proposal, so the proposal cannot hold it either.
        const diff = DIFF.split("diff --git a/openspec", 1)[0] ?? "";
        const harness = await setup({ entries: [finding(), nowhere], diff });
        const report = await publish(harness);
        expect(report.outcome).toBe("advance");
        const [review] = harness.fake.reviews;
        expect(review?.threads).toHaveLength(1);
        expect(review?.body).toContain("<!-- autonomous:finding v1 attempt=");
        expect(review?.body).toContain("finding=f9");
    });
});

describe("runPublish: a finding no thread can hold, in a round that opens no thread", () => {
    const nowhere = finding({ id: "f9", location: { scope: "file", file: "docs/absent.md" } });
    // A diff without the change's proposal, so the proposal cannot hold it either.
    const diff = DIFF.split("diff --git a/openspec", 1)[0] ?? "";
    const note =
        "f9 is not published: no thread can hold it, and round 1 opens no thread whose review could carry it";

    it("notes it when the round holds only a linked thread", async () => {
        const port = fakePort({ threads: [human("H1")] });
        const linked = finding({ id: "f2", thread: "H1" });
        const harness = await setup({ port, entries: [linked, nowhere], diff });
        const report = await publish(harness);
        expect(report.outcome).toBe("advance");
        expect(port.reviews).toEqual([]);
        expect(report.notes).toContain(note);
    });

    it("notes it when the round holds only an exact match of an earlier attempt", async () => {
        const port = fakePort({ threads: [published("E1", ATTEMPT, finding(), false)] });
        const harness = await setup({ id: SECOND, port, entries: [finding(), nowhere], diff });
        const report = await publish(harness, SECOND);
        expect(report.outcome).toBe("advance");
        expect(port.reviews).toEqual([]);
        expect(report.notes).toContain(note);
    });

    it("does not note it on a second run, whose first run's review carried it", async () => {
        const harness = await setup({ entries: [finding(), nowhere], diff });
        await publish(harness);
        const report = await publish(harness);
        expect(report.outcome).toBe("advance");
        expect(harness.fake.reviews).toHaveLength(1);
        expect(report.notes).not.toContain(note);
    });
});

describe("runPublish: existing threads are answered, never duplicated", () => {
    it("Human comment fixed: the thread gains a reply naming the commit and is resolved", async () => {
        const port = fakePort({ threads: [human("H1")] });
        const harness = await setup({ port, entries: [fixedByHuman({ id: "h1", thread: "H1" })] });
        const report = await publish(harness);
        expect(report.outcome).toBe("advance");
        expect(posts(port.calls)).toEqual(["reply H1", "resolve H1"]);
        const [, reply] = port.threads[0]?.comments ?? [];
        expect(reply?.body).toContain("Status: fixed in abc1234");
        expect(markersOf(reply?.body ?? "")).toEqual([
            { kind: "resolution", attempt: ATTEMPT, finding: "h1", state: "fixed" },
        ]);
        expect(port.threads[0]?.resolved).toBe(true);
        expect(report.threads.resolved).toEqual([
            { finding: "h1", url: `${PR_URL}#discussion-H1-0` },
        ]);
    });

    it("Human suggestion fixed: the thread gains a reply naming the commit and is resolved, no new thread", async () => {
        const port = fakePort({ threads: [human("H1", "nit: rename it.")] });
        const nit = fixedByHuman({
            id: "h1",
            thread: "H1",
            severity: "SUGGESTION",
            label: "suggestion",
        });
        const unlinked = { ...nit, id: "h2", thread: null };
        const harness = await setup({ port, entries: [nit, unlinked] });
        const report = await publish(harness);
        expect(report.outcome).toBe("advance");
        expect(posts(port.calls)).toEqual(["reply H1", "resolve H1"]);
        expect(port.threads).toHaveLength(1);
        const [, reply] = port.threads[0]?.comments ?? [];
        expect(reply?.body).toContain("Status: fixed in abc1234");
        expect(markersOf(reply?.body ?? "")).toEqual([
            { kind: "resolution", attempt: ATTEMPT, finding: "h1", state: "fixed" },
        ]);
        expect(port.threads[0]?.resolved).toBe(true);
        expect(report.threads.answered.map(({ finding: id }) => id)).toEqual(["h1"]);
        expect(report.threads.resolved.map(({ finding: id }) => id)).toEqual(["h1"]);
        const before = port.calls.length;
        expect((await publish(harness)).outcome).toBe("advance");
        expect(posts(port.calls.slice(before))).toEqual([]);
    });

    it("Earlier fix that did not hold: a second attempt replies and unresolves", async () => {
        const earlier = published("E1", ATTEMPT, finding(), true);
        const port = fakePort({ threads: [earlier] });
        const again = finding({
            id: "f7",
            publication: { state: "blocked", reason: "the fix needs a schema change" },
            thread: "E1",
        });
        const harness = await setup({ id: SECOND, port, entries: [again] });
        const report = await publish(harness, SECOND);
        expect(report.outcome).toBe("advance");
        expect(posts(port.calls)).toEqual(["reply E1", "unresolve E1"]);
        expect(port.threads[0]?.comments.at(-1)?.body).toContain(
            "Status: blocked: the fix needs a schema change",
        );
        expect(port.threads[0]?.resolved).toBe(false);
        expect(report.threads.unresolved.map(({ finding: id }) => id)).toEqual(["f7"]);
    });

    it("Two entries in one thread, one open: both are answered and the thread stays open", async () => {
        const port = fakePort({ threads: [human("H1")] });
        const fixed = fixedByHuman({ id: "h1", thread: "H1" });
        const blocked = fixedByHuman({
            id: "h2",
            round: 3,
            thread: "H1",
            publication: { state: "blocked", reason: "needs the owner" },
        });
        const harness = await setup({ port, entries: [fixed, blocked] });
        const report = await publish(harness);
        expect(report.outcome).toBe("advance");
        expect(posts(port.calls)).toEqual(["reply H1", "reply H1"]);
        expect(port.threads[0]?.resolved).toBe(false);
        const before = port.calls.length;
        expect((await publish(harness)).outcome).toBe("advance");
        expect(posts(port.calls.slice(before))).toEqual([]);
    });

    it("Two entries in one thread, both fixed: the thread is resolved once", async () => {
        const port = fakePort({ threads: [human("H1")] });
        const first = fixedByHuman({ id: "h1", thread: "H1" });
        const second = fixedByHuman({
            id: "h2",
            round: 3,
            thread: "H1",
            publication: { state: "fixed", commit: "def5678" },
        });
        const harness = await setup({ port, entries: [first, second] });
        const report = await publish(harness);
        expect(report.outcome).toBe("advance");
        expect(posts(port.calls)).toEqual(["reply H1", "resolve H1", "reply H1"]);
        expect(report.threads.resolved).toHaveLength(1);
    });

    it("refuses, before any post, an entry linked to a thread the pull request does not hold", async () => {
        const harness = await setup({ entries: [fixedByHuman({ id: "h1", thread: "GONE" })] });
        const report = await publish(harness);
        expect(report.outcome).toBe("not-evaluable");
        expect(report.reasons.join("\n")).toContain("GONE");
        expect(posts(harness.fake.calls)).toEqual([]);
    });

    it("Linked entry of an external review: the bot's thread gains a reply naming the commit, and is not resolved", async () => {
        const port = fakePort({
            threads: [botThread("G1", GREPTILE, ["**P1** The loop never stops."])],
        });
        const entry = reportedBy("greptile", { id: "g1", thread: "G1" });
        const harness = await setup({ id: EXTERNAL, port, entries: [entry] });
        const report = await publish(harness, EXTERNAL);
        expect(report.outcome).toBe("advance");
        expect(posts(port.calls)).toEqual(["reply G1"]);
        expect(lastBody(port.threads[0])).toContain("Status: fixed in abc1234");
        expect(port.threads[0]?.resolved).toBe(false);
        expect(report.threads.resolved).toEqual([]);
    });

    it("never unresolves a review bot's thread an external review answers as open again", async () => {
        const resolved = botThread("C1", CODERABBIT, ["The loop never stops."], { resolved: true });
        const port = fakePort({ threads: [resolved] });
        const entry = reportedBy("coderabbit", {
            id: "c1",
            thread: "C1",
            publication: { state: "blocked", reason: "needs the owner" },
        });
        const harness = await setup({ id: EXTERNAL, port, entries: [entry] });
        expect((await publish(harness, EXTERNAL)).outcome).toBe("advance");
        expect(posts(port.calls)).toEqual(["reply C1"]);
        expect(port.threads[0]?.resolved).toBe(true);
    });
});

describe("runPublish: a linked entry that is not published is answered", () => {
    const refuted = (overrides: Partial<FindingEntry> = {}) =>
        finding({
            id: "f4",
            thread: "E1",
            reason: "No input makes it loop: the guard in `read` stops it.",
            refutation: { outcome: "refuted", reproduction: null },
            publication: { state: "none" },
            ...overrides,
        });

    const asked = () => published("E1", ATTEMPT, doubt({ id: "d2" }), false);

    const lastBody = (fake: FakePort, id: string) =>
        fake.threads.find((item) => item.id === id)?.comments.at(-1)?.body;

    it("Linked entry refuted: one reply with its outcome, the thread's state unchanged", async () => {
        const port = fakePort({ threads: [asked()] });
        const harness = await setup({ id: SECOND, port, entries: [refuted()] });
        const report = await publish(harness, SECOND);
        expect(report.outcome).toBe("advance");
        expect(posts(port.calls)).toEqual(["reply E1"]);
        expect(lastBody(port, "E1")).toBe(
            [
                "Status: not published (refuted): No input makes it loop: the guard in `read` stops it.",
                `<!-- autonomous:resolution v1 attempt=${SECOND} finding=f4 state=none -->`,
            ].join("\n"),
        );
        expect(port.threads[0]?.resolved).toBe(false);
        expect(report.threads.answered).toEqual([
            { finding: "f4", url: `${PR_URL}#discussion-E1-0` },
        ]);
        expect(report.threads.resolved).toEqual([]);
        expect(report.threads.unresolved).toEqual([]);
    });

    it("Linked entry dismissed or settled: one reply with its outcome, the thread's state unchanged", async () => {
        const port = fakePort({
            threads: [asked(), published("E2", ATTEMPT, finding({ id: "f2" }), true)],
        });
        const dismissed = refuted({
            id: "f5",
            destination: "dismiss",
            refutation: { outcome: "not-refuted", reproduction: null },
            reason: "The project's style allows it.",
        });
        const settled = doubt({
            id: "d3",
            thread: "E2",
            destination: "settled",
            reason: "The definition answers it.",
        });
        const entries = [dismissed, settled];
        const harness = await setup({ id: SECOND, port, entries });
        const report = await publish(harness, SECOND);
        expect(report.outcome).toBe("advance");
        expect(posts(port.calls)).toEqual(["reply E1", "reply E2"]);
        expect(lastBody(port, "E1")).toContain(
            "Status: not published (dismissed): The project's style allows it.",
        );
        expect(lastBody(port, "E2")).toContain(
            "Status: not published (settled): The definition answers it.",
        );
        expect(port.threads.map((item) => item.resolved)).toEqual([false, true]);
        expect(report.threads.answered.map(({ finding: id }) => id)).toEqual(["f5", "d3"]);
    });

    it("Human's finding withdrawn: the human's thread gains a reply and keeps its state", async () => {
        const port = fakePort({
            threads: [human("H1"), human("H2", "Rename it.", { resolved: true })],
        });
        const withdrawn = (id: string, at: string) =>
            fixedByHuman({
                id,
                thread: at,
                destination: "dismiss",
                refutation: { outcome: "not-refuted", reproduction: null },
                publication: { state: "none" },
                reason: "The human dropped it after the advisory refutation.",
            });
        const entries = [withdrawn("h1", "H1"), withdrawn("h2", "H2")];
        const harness = await setup({ port, entries });
        const report = await publish(harness);
        expect(report.outcome).toBe("advance");
        expect(posts(port.calls)).toEqual(["reply H1", "reply H2"]);
        expect(lastBody(port, "H1")).toContain("Status: not published (dismissed): The human");
        expect(port.threads.map((item) => item.resolved)).toEqual([false, true]);
        expect(report.threads.answered.map(({ finding: id }) => id)).toEqual(["h1", "h2"]);
    });

    it("Second run in the same attempt: no second reply", async () => {
        const port = fakePort({ threads: [asked()] });
        const harness = await setup({ id: SECOND, port, entries: [refuted()] });
        expect((await publish(harness, SECOND)).outcome).toBe("advance");
        const before = port.calls.length;
        const second = await publish(harness, SECOND);
        expect(second.outcome).toBe("advance");
        expect(posts(port.calls.slice(before))).toEqual([]);
        expect(port.threads[0]?.comments).toHaveLength(2);
        expect(second.threads.answered).toEqual([]);
    });

    it("Unpublished entry with no linked thread: nothing is posted", async () => {
        const port = fakePort({ threads: [asked()] });
        const harness = await setup({ id: SECOND, port, entries: [refuted({ thread: null })] });
        const report = await publish(harness, SECOND);
        expect(report.outcome).toBe("advance");
        expect(posts(port.calls)).toEqual([]);
        expect(port.threads[0]?.comments).toHaveLength(1);
    });
});

describe("runPublish: publishing is idempotent within an attempt", () => {
    it("Mode run twice: the second run posts nothing and succeeds", async () => {
        const harness = await setup();
        expect((await publish(harness)).outcome).toBe("advance");
        const before = harness.fake.calls.length;
        const second = await publish(harness);
        expect(second.outcome).toBe("advance");
        expect(posts(harness.fake.calls.slice(before))).toEqual([]);
        expect(second.threads).toEqual({ opened: [], answered: [], resolved: [], unresolved: [] });
        expect(existsSync(join(harness.dir, PUBLISH_RECEIPT_FILE))).toBe(true);
    });

    it("Runner's account without access: what it posted is found, so the second run posts nothing", async () => {
        const port = fakePort({ threads: [human("H1")], poster: NO_ACCESS });
        const entries = [...ROUND_ONE, fixedByHuman({ id: "h1", thread: "H1" })];
        const harness = await setup({ port, entries });
        expect((await publish(harness)).outcome).toBe("advance");
        expect(port.reviews).toHaveLength(1);
        rmSync(join(harness.dir, PUBLISH_RECEIPT_FILE));
        const before = port.calls.length;
        const second = await publish(harness);
        expect(second.outcome).toBe("advance");
        expect(posts(port.calls.slice(before))).toEqual([]);
        expect(second.threads).toEqual({ opened: [], answered: [], resolved: [], unresolved: [] });
    });

    it.each([
        ["a stranger", { author: "mallory", association: "NONE" }],
        ["a review bot", { author: CODERABBIT, association: "OWNER" }],
    ])(
        "Marker copied by a stranger: f3 is published, though %s holds its marker",
        async (_name, author) => {
            const copied = postedBy(published("X1", ATTEMPT, finding({ id: "f3" }), false), author);
            const port = fakePort({ threads: [copied] });
            const harness = await setup({ port, entries: [finding({ id: "f3" })] });
            const report = await publish(harness);
            expect(report.outcome).toBe("advance");
            expect(report.threads.opened.map(({ finding: id }) => id)).toEqual(["f3"]);
            expect(port.threads[0]).toEqual(copied);
        },
    );

    it("Run cut short: the next run resolves the fixed threads and posts no second review", async () => {
        const port = fakePort({ failing: { method: "resolve", error: "secondary rate limit" } });
        const harness = await setup({ port });
        const cut = await publish(harness);
        expect(cut.outcome).toBe("not-evaluable");
        expect(cut.reasons).toEqual(["secondary rate limit"]);
        expect(existsSync(join(harness.dir, PUBLISH_RECEIPT_FILE))).toBe(false);
        port.options.failing = undefined;
        const before = port.calls.length;
        const next = await publish(harness);
        expect(next.outcome).toBe("advance");
        expect(port.reviews).toHaveLength(1);
        expect(posts(port.calls.slice(before))).toEqual(["resolve T1", "resolve T3"]);
    });

    it("reads back a blocked reason that ends in a space", async () => {
        const port = fakePort({ threads: [human("H1")] });
        const blocked = fixedByHuman({
            thread: "H1",
            publication: { state: "blocked", reason: "needs owner " },
        });
        const harness = await setup({ port, entries: [blocked] });
        expect((await publish(harness)).outcome).toBe("advance");
        expect(port.threads[0]?.comments[1]?.body).toContain("Status: blocked: needs owner\n");
        const before = port.calls.length;
        expect((await publish(harness)).outcome).toBe("advance");
        expect(posts(port.calls.slice(before))).toEqual([]);
    });

    it("tells a proposed deferral from a created one, which share the state deferred", async () => {
        const proposed = finding({
            id: "f5",
            destination: "defer",
            publication: { state: "deferred", proposedTitle: "Stop retrying revoked tokens" },
        });
        const harness = await setup({ entries: [proposed] });
        await publish(harness);
        const created = finding({
            ...proposed,
            publication: { state: "deferred", followUp: "https://linear.app/x/issue/DOT-170" },
        });
        await writeFile(join(harness.dir, FINDINGS_FILE), textOf(ATTEMPT, [created]));
        const before = harness.fake.calls.length;
        const report = await publish(harness);
        expect(report.outcome).toBe("advance");
        expect(posts(harness.fake.calls.slice(before))).toEqual(["reply T1", "resolve T1"]);
    });
});

describe("runPublish: the thread read that follows a review can lag it", () => {
    it("waits the lag out and publishes", async () => {
        const port = fakePort({ lag: 2 });
        const report = await publish(await setup({ port }));
        expect(report.outcome).toBe("advance");
        expect(port.reviews).toHaveLength(1);
        expect(report.threads.opened).toHaveLength(4);
    });

    it("names the tries when the threads never show", async () => {
        const port = fakePort({ lag: 99 });
        const report = await publish(await setup({ port }));
        expect(report.outcome).toBe("not-evaluable");
        expect(report.reasons).toEqual([
            `the review was posted but pull request #7 holds no thread for f1 (${READ_BACK_TRIES})`,
        ]);
    });
});

describe("runPublish: one publication per attempt at a time", () => {
    it("posts each round's review once when two runs of one attempt overlap", async () => {
        const harness = await setup();
        const reports = await Promise.all([publish(harness), publish(harness)]);
        expect(reports.map(({ outcome }) => outcome).sort()).toEqual(["advance", "not-evaluable"]);
        expect(harness.fake.reviews).toHaveLength(1);
        const refused = reports.find(({ outcome }) => outcome === "not-evaluable");
        const lock = publishLockPath(harness.dir);
        expect(refused?.reasons[0]).toContain(`another publication holds ${lock}`);
    });

    it("reads the findings only once it holds the lock", async () => {
        const harness = await setup({ text: null });
        const lock = publishLockPath(harness.dir);
        await writeFile(lock, JSON.stringify({ pid: process.pid, startedAt: "t" }));
        const report = await publish(harness);
        expect(report.reasons).toEqual([
            `another publication holds ${lock} (pid ${process.pid}, started t)`,
        ]);
    });

    it("releases the lock when it ends, published or failed", async () => {
        const done = await setup();
        await publish(done);
        expect(existsSync(publishLockPath(done.dir))).toBe(false);

        const port = fakePort({ failing: { method: "review", error: "gh api failed" } });
        const failed = await setup({ port });
        expect((await publish(failed)).reasons).toEqual(["gh api failed"]);
        expect(existsSync(publishLockPath(failed.dir))).toBe(false);
    });
});

describe("runPublish: an exact match continues an existing thread", () => {
    it("Same finding found again: a reply in that thread, reported as a match", async () => {
        const earlier = published("E1", ATTEMPT, finding(), false);
        const port = fakePort({ threads: [earlier] });
        const again = finding({
            id: "f2",
            title: "the  retry loop never STOPS when the token is revoked.",
            publication: { state: "fixed", commit: "def5678" },
        });
        const harness = await setup({ id: SECOND, port, entries: [again] });
        const report = await publish(harness, SECOND);
        expect(report.outcome).toBe("advance");
        expect(port.reviews).toEqual([]);
        expect(posts(port.calls)).toEqual(["reply E1", "resolve E1"]);
        expect(report.matches).toEqual([{ finding: "f2", url: `${PR_URL}#discussion-E1-0` }]);
        const reply = port.threads[0]?.comments[1]?.body ?? "";
        expect(reply).toContain("Status: fixed in def5678");
        expect(markersOf(reply)).toEqual([
            { kind: "resolution", attempt: SECOND, finding: "f2", state: "fixed" },
        ]);
        const rerun = await publish(harness, SECOND);
        expect(rerun.matches).toEqual([]);
        expect(port.reviews).toEqual([]);
    });

    it("leaves a thread another entry is linked to, whichever comes first in the record", async () => {
        const earlier = published("E1", ATTEMPT, finding(), false);
        const port = fakePort({ threads: [earlier] });
        const unlinked = finding({ id: "f2", publication: { state: "fixed", commit: "def5678" } });
        const linked = finding({
            id: "f3",
            thread: "E1",
            publication: { state: "blocked", reason: "needs the owner" },
        });
        const harness = await setup({ id: SECOND, port, entries: [unlinked, linked] });
        const report = await publish(harness, SECOND);
        expect(report.outcome).toBe("advance");
        expect(report.matches).toEqual([]);
        expect(posts(port.calls)).toEqual(["review 1", "resolve T2", "reply E1"]);
    });

    it("reads its own status line, not a statement's line that starts the same way", async () => {
        const earlier = published("E1", ATTEMPT, finding(), false);
        const port = fakePort({ threads: [earlier] });
        const again = finding({
            id: "f2",
            statement: "Status: reproduced locally\nA revoked token makes `retry` loop forever.",
            publication: { state: "fixed", commit: "def5678" },
        });
        const harness = await setup({ id: SECOND, port, entries: [again] });
        expect((await publish(harness, SECOND)).outcome).toBe("advance");
        const before = port.calls.length;
        expect((await publish(harness, SECOND)).outcome).toBe("advance");
        expect(posts(port.calls.slice(before))).toEqual([]);
    });

    it("opens a new thread when the line range differs", async () => {
        const earlier = published("E1", ATTEMPT, finding(), false);
        const port = fakePort({ threads: [{ ...earlier, startLine: 11 }] });
        const harness = await setup({ id: SECOND, port, entries: [finding({ id: "f2" })] });
        const report = await publish(harness, SECOND);
        expect(report.matches).toEqual([]);
        expect(port.reviews).toHaveLength(1);
    });
});

describe("runPublish: a copied marker matches no finding", () => {
    it("opens a new thread beside a stranger's thread with the same place, title and a code review's marker", async () => {
        const copied = postedBy(published("X1", ATTEMPT, finding(), false), {
            author: "mallory",
            association: "NONE",
        });
        const port = fakePort({ threads: [copied] });
        const harness = await setup({ id: SECOND, port, entries: [finding({ id: "f2" })] });
        const report = await publish(harness, SECOND);
        expect(report.matches).toEqual([]);
        expect(report.threads.opened.map(({ finding: id }) => id)).toEqual(["f2"]);
        expect(port.threads[0]).toEqual(copied);
    });
});

describe("runPublish: only the stage's own threads are touched", () => {
    it("Bot thread: an open CodeRabbit thread no entry links to is left untouched", async () => {
        const bot = thread("BOT", [
            "issue: The retry loop never stops when the token is revoked.\n\n_coderabbit_",
        ]);
        const port = fakePort({ threads: [bot] });
        const harness = await setup({ port, entries: [finding()] });
        const report = await publish(harness);
        expect(report.outcome).toBe("advance");
        expect(port.calls.filter((call) => call.includes("BOT"))).toEqual([]);
        expect(port.threads[0]).toEqual(bot);
        expect(report.matches).toEqual([]);
        expect(port.reviews).toHaveLength(1);
    });

    it("leaves another stage's thread alone when no entry links to it", async () => {
        const verify = published("V1", "linear:DOT-121:verify:1", finding(), false);
        const port = fakePort({ threads: [verify] });
        const harness = await setup({ port, entries: [finding()] });
        await publish(harness);
        expect(port.calls.filter((call) => call.includes("V1"))).toEqual([]);
    });

    it("Bot thread linked by an external review: publish mode replies in that thread", async () => {
        const port = fakePort({
            threads: [botThread("C1", CODERABBIT, ["The loop never stops."])],
        });
        const entry = refutedBy("coderabbit", { id: "c1", thread: "C1" });
        const harness = await setup({ id: EXTERNAL, port, entries: [entry] });
        expect((await publish(harness, EXTERNAL)).outcome).toBe("advance");
        expect(posts(port.calls)).toEqual(["reply C1"]);
    });
});

describe("runPublish: the publish receipt", () => {
    it("Receipt written: names the pull request and the digest of the record", async () => {
        const harness = await setup();
        const report = await publish(harness);
        const file = join(harness.dir, PUBLISH_RECEIPT_FILE);
        expect(report.receipt).toBe(file);
        expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({
            schema: "autonomous.published.v1",
            attempt: ATTEMPT,
            pullRequest: { number: 7, url: PR_URL },
            findingsDigest: digestOf(harness.text ?? ""),
            walkthroughDigest: "0f".repeat(32),
            publishedAt: STARTED.toISOString(),
        });
    });

    it("Read-back fails: a thread the run resolved reads back open, so no receipt and exit 3", async () => {
        const port = fakePort({ sticky: false });
        const harness = await setup({ port });
        const report = await publish(harness);
        expect(report.outcome).toBe("not-evaluable");
        expect(report.reasons.join("\n")).toContain("the thread of f1 is open");
        expect(report.receipt).toBeNull();
        expect(existsSync(join(harness.dir, PUBLISH_RECEIPT_FILE))).toBe(false);
        expect(harness.walkthroughs).toEqual([]);
    });

    it("passes the walkthrough every finding read back and records its outcome", async () => {
        const harness = await setup({
            plannotator: false,
            walkthrough: { outcome: "none", reason: "Plannotator is not available (gone)" },
        });
        const report = await publish(harness);
        expect(report.walkthrough).toEqual({
            outcome: "none",
            reason: "Plannotator is not available (gone)",
        });
        const [call] = harness.walkthroughs;
        expect(call?.plannotator).toEqual({
            available: false,
            reason: "plannotator CLI not found on PATH",
        });
        expect(call?.input).toMatchObject({
            attemptDir: harness.dir,
            patch: DIFF,
            pullRequestUrl: PR_URL,
            lastDigest: null,
        });
        expect(call?.input.notes.map((note) => [note.finding, note.label, note.status])).toEqual([
            ["f1", "issue (blocking)", "fixed in abc1234"],
            ["f4", "issue", "passed on to QA #qa"],
            ["f5", "issue", "deferred to https://linear.app/monolab/issue/DOT-170"],
            ["d1", "question (blocking)", "open question"],
        ]);
        const receipt = JSON.parse(
            readFileSync(join(harness.dir, PUBLISH_RECEIPT_FILE), "utf8"),
        ) as { walkthroughDigest: unknown };
        expect(receipt.walkthroughDigest).toBeNull();
    });

    it("hands the walkthrough Plannotator and the last saved digest", async () => {
        const harness = await setup({ plannotator: true });
        await publish(harness);
        await publish(harness);
        const [first, second] = harness.walkthroughs;
        expect(first?.plannotator.available).toBe(true);
        expect(first?.input.lastDigest).toBeNull();
        expect(second?.input.lastDigest).toBe("0f".repeat(32));
    });
});

describe("runPublish: comments are posted with the user's account", () => {
    it("Human comment beside a stage's: only the stage's comment carries a hidden marker", async () => {
        const port = fakePort({ threads: [human("H1")] });
        const harness = await setup({ port, entries: [fixedByHuman({ id: "h1", thread: "H1" })] });
        await publish(harness);
        const comments = port.threads[0]?.comments ?? [];
        expect(comments.map(({ author }) => author)).toEqual(["me", "me"]);
        expect(comments.map(({ body }) => markersOf(body).length)).toEqual([0, 1]);
    });

    it("never takes a marker-less thread of the same account for a code review thread", async () => {
        const lookalike = human(
            "H1",
            "issue: The retry loop never stops when the token is revoked.",
        );
        const port = fakePort({ threads: [lookalike] });
        const harness = await setup({ id: SECOND, port, entries: [finding()] });
        const report = await publish(harness, SECOND);
        expect(report.matches).toEqual([]);
        expect(port.calls.filter((call) => call.includes("H1"))).toEqual([]);
    });
});

describe("runPublish: publishing leaves the pull request a draft", () => {
    it("Draft kept: the run only reads, posts COMMENT reviews, replies and resolutions", async () => {
        const port = fakePort({ threads: [human("H1")] });
        const harness = await setup({
            port,
            entries: [...ROUND_ONE, fixedByHuman({ id: "h1", thread: "H1" })],
        });
        await publish(harness);
        await publish(harness);
        const methods = new Set(port.calls.map((call) => call.split(" ", 1)[0]));
        expect([...methods].sort()).toEqual([
            "defaultBranch",
            "find",
            "pendingReview",
            "reply",
            "resolve",
            "review",
            "threads",
        ]);
    });
});

describe("runPublish: an invalid record publishes nothing", () => {
    it("Missing destination: nothing is posted, the reason names the entry and the field", async () => {
        const { destination: _, ...broken } = finding({ id: "f3" });
        const harness = await setup({ text: recordText([broken]) });
        const report = await publish(harness);
        expect(report.outcome).toBe("not-evaluable");
        expect(report.reasons).toHaveLength(1);
        expect(report.reasons[0]).toContain(join(harness.dir, FINDINGS_FILE));
        expect(report.reasons[0]).toContain("$.entries[f3].destination");
        expect(harness.fake.calls).toEqual([]);
        expect(report.receipt).toBeNull();
    });

    it("refuses a record that names another attempt", async () => {
        const harness = await setup({ text: textOf(SECOND, ROUND_ONE) });
        const report = await publish(harness);
        expect(report.reasons.join("\n")).toContain(`names ${SECOND}, not ${ATTEMPT}`);
        expect(harness.fake.calls).toEqual([]);
    });
});

describe("runPublish: a pending review of the account", () => {
    it("is refused before any post, naming its url", async () => {
        const pending = `${PR_URL}#pullrequestreview-99`;
        const port = fakePort({ pending });
        const harness = await setup({ port });
        const report = await publish(harness);
        expect(report.outcome).toBe("not-evaluable");
        expect(report.reasons.join("\n")).toContain(pending);
        expect(posts(port.calls)).toEqual([]);
    });
});

describe("runPublish: preconditions", () => {
    it("names the unpushed commits", async () => {
        const harness = await setup({ ahead: 1 });
        const report = await publish(harness);
        expect(report.reasons).toEqual([
            `the branch ${BRANCH} has 1 commit origin/${BRANCH} lacks: f00dfee`,
        ]);
        expect(posts(harness.fake.calls)).toEqual([]);
    });

    it("refuses an attempt of another stage", async () => {
        const id = "linear:DOT-121:verify:1" as AttemptId;
        const harness = await setup({ id });
        const report = await publish(harness, id);
        expect(report.reasons).toEqual([
            `attempt ${id} belongs to the verify stage; publish mode publishes code-review, qa, external-review and wrap-up attempts only`,
        ]);
        expect(harness.fake.calls).toEqual([]);
    });

    it("names the missing record", async () => {
        const harness = await setup({ text: null });
        const report = await publish(harness);
        expect(report.reasons).toEqual([`${join(harness.dir, FINDINGS_FILE)} is missing`]);
    });
});

describe("runPublish: an external review holds the threads it answers open", () => {
    it("Refuted bot finding: the Greptile thread gains one reply, not published (refuted) with the reason, and stays open", async () => {
        const port = fakePort({
            threads: [botThread("G1", GREPTILE, ["**P2** The loop never stops."])],
        });
        const entry = refutedBy("greptile", { id: "g1", thread: "G1" });
        const harness = await setup({ id: EXTERNAL, port, entries: [entry] });
        expect((await publish(harness, EXTERNAL)).outcome).toBe("advance");
        expect((await publish(harness, EXTERNAL)).outcome).toBe("advance");
        const replies = port.threads[0]?.comments.slice(1) ?? [];
        expect(replies).toHaveLength(1);
        expect(replies[0]?.body).toContain(
            "Status: not published (refuted): The token is checked before the loop.",
        );
        expect(markersOf(replies[0]?.body ?? "")).toEqual([
            { kind: "resolution", attempt: EXTERNAL, finding: "g1", state: "none" },
        ]);
        expect(port.threads[0]?.resolved).toBe(false);
        expect(posts(port.calls)).toEqual(["reply G1"]);
    });

    it("Already decided by the code review: the reply says not published (dismissed), gives the reason and holds that URL", async () => {
        const decision = "https://github.com/o/r/pull/9#discussion_r1";
        const port = fakePort({
            threads: [botThread("C1", CODERABBIT, ["The loop never stops."])],
        });
        const entry = reportedBy("coderabbit", {
            id: "c1",
            thread: "C1",
            destination: "dismiss",
            refutation: { outcome: "not-refuted", reproduction: null },
            publication: { state: "none" },
            reason: `Decided in the code review, ${decision}: a revoked token is retried once.`,
        });
        const harness = await setup({ id: EXTERNAL, port, entries: [entry] });
        expect((await publish(harness, EXTERNAL)).outcome).toBe("advance");
        const reply = lastBody(port.threads[0]);
        expect(reply).toContain("Status: not published (dismissed): Decided in the code review");
        expect(reply).toContain("a revoked token is retried once.");
        expect(reply).toContain(decision);
        expect(port.threads[0]?.resolved).toBe(false);
    });

    it("Finding thread addressed to external review: the thread gains a reply naming the commit and is resolved", async () => {
        const passed = finding({
            destination: "pass-on",
            refutation: { outcome: "not-refuted", reproduction: null },
            publication: { state: "passed-on", stage: "external-review" },
        });
        const addressed = published("P1", ATTEMPT, passed, false);
        expect(threadMarkerOf(addressed.comments[0]?.body ?? "")?.for).toBe("external-review");
        const port = fakePort({ threads: [addressed] });
        const harness = await setup({
            id: EXTERNAL,
            port,
            entries: [finding({ id: "e1", thread: "P1" })],
        });
        expect((await publish(harness, EXTERNAL)).outcome).toBe("advance");
        expect(posts(port.calls)).toEqual(["reply P1", "resolve P1"]);
        expect(lastBody(port.threads[0])).toContain("Status: fixed in abc1234");
        expect(port.threads[0]?.resolved).toBe(true);
    });
});

describe("runPublish: a review bot's thread that repeats a marker stays the bot's", () => {
    it.each<AttemptId>([EXTERNAL, "linear:DOT-121:wrap-up:1"])(
        "Marker in a review bot's comment: %s answers the thread and holds it open",
        async (id) => {
            const repeated = published("C1", ATTEMPT, finding(), false);
            const port = fakePort({ threads: [postedBy(repeated, { author: CODERABBIT })] });
            const entry = reportedBy("coderabbit", { id: "c1", thread: "C1" });
            const harness = await setup({ id, port, entries: [entry] });
            expect((await publish(harness, id)).outcome).toBe("advance");
            expect(posts(port.calls)).toEqual(["reply C1"]);
        },
    );
});

describe("runPublish: a reply may mention its review bot", () => {
    it("No mention configured: the reply in a Greptile thread holds no @ mention of Greptile", async () => {
        const port = fakePort({
            threads: [botThread("G1", GREPTILE, ["**P1** The loop never stops."])],
        });
        const entry = reportedBy("greptile", { id: "g1", thread: "G1" });
        const harness = await setup({ id: EXTERNAL, port, entries: [entry] });
        expect((await publish(harness, EXTERNAL)).outcome).toBe("advance");
        expect(lastBody(port.threads[0])).not.toMatch(/@greptile/iu);
        expect(lastBody(port.threads[0]).startsWith("Status: ")).toBe(true);
    });

    it("Mention configured: the reply in a CodeRabbit thread starts with @coderabbitai", async () => {
        const bots = BOTS.map((bot) =>
            bot.id === "coderabbit" ? { ...bot, mention: "@coderabbitai" } : bot,
        );
        const port = fakePort({
            threads: [botThread("C1", CODERABBIT, ["The loop never stops."])],
        });
        const entry = refutedBy("coderabbit", { id: "c1", thread: "C1" });
        const harness = await setup({ id: EXTERNAL, port, entries: [entry], bots });
        expect((await publish(harness, EXTERNAL)).outcome).toBe("advance");
        expect(lastBody(port.threads[0]).startsWith("@coderabbitai")).toBe(true);
        expect((await publish(harness, EXTERNAL)).outcome).toBe("advance");
        expect(posts(port.calls)).toEqual(["reply C1"]);
    });

    it("does not mention a bot in its thread when another reporter's entry is answered there", async () => {
        const bots = BOTS.map((bot) =>
            bot.id === "coderabbit" ? { ...bot, mention: "@coderabbitai" } : bot,
        );
        const port = fakePort({
            threads: [botThread("C1", CODERABBIT, ["The loop never stops."])],
        });
        const entry = refutedBy("ci", { id: "c1", thread: "C1" });
        const harness = await setup({ id: EXTERNAL, port, entries: [entry], bots });
        expect((await publish(harness, EXTERNAL)).outcome).toBe("advance");
        expect(lastBody(port.threads[0])).not.toContain("@coderabbitai");
    });

    it("Second answer: the reply in a Pullfrog thread that holds an earlier attempt's reply holds no mention", async () => {
        const rejudging = "linear:DOT-121:external-review:2" as AttemptId;
        const bots = BOTS.map((bot) =>
            bot.id === "pullfrog" ? { ...bot, mention: "@pullfrog" } : bot,
        );
        const entry = refutedBy("pullfrog", { id: "p1", thread: "P1" });
        const port = fakePort({
            threads: [
                botThread(
                    "P1",
                    "pullfrog[bot]",
                    [
                        "The loop never stops.",
                        `@pullfrog\n\n${replyOf(EXTERNAL, entry)}`,
                        "The check runs after the first send.",
                    ],
                    {},
                    [0, 2],
                ),
            ],
        });
        const blocked = refutedBy("pullfrog", {
            id: "p1",
            thread: "P1",
            refutation: { outcome: "survived", reproduction: null },
            publication: { state: "blocked", reason: "refuted twice; left for a person" },
        });
        const harness = await setup({ id: rejudging, port, entries: [blocked], bots });
        expect((await publish(harness, rejudging)).outcome).toBe("advance");
        expect(posts(port.calls)).toEqual(["reply P1"]);
        expect(lastBody(port.threads[0])).not.toContain("@pullfrog");
        expect(lastBody(port.threads[0]).startsWith("Status: blocked")).toBe(true);
    });
});

describe("runPublish: the record may mark a quiet round", () => {
    it("Quiet mark on a code review record: nothing is posted, the report names the field, and the mode fails", async () => {
        const harness = await setup({ entries: [], quiet: true });
        const report = await publish(harness);
        expect(report.outcome).toBe("not-evaluable");
        expect(report.reasons.join("\n")).toContain("$.quiet");
        expect(harness.fake.calls).toEqual([]);
        expect(report.receipt).toBeNull();
    });

    it("refuses a quiet record of an external review that sends an entry to fix", async () => {
        const harness = await setup({ id: QUIET, entries: [reportedBy("greptile")], quiet: true });
        const report = await publish(harness, QUIET);
        expect(report.reasons.join("\n")).toContain("$.entries[f1] is sent to fix");
        expect(harness.fake.calls).toEqual([]);
    });
});

describe("runPublish: the quiet round resolves the answered threads", () => {
    it("Greptile thread answered as fixed: the thread is resolved", async () => {
        const entry = reportedBy("greptile", { id: "g1", thread: "G1" });
        const answered = botThread("G1", GREPTILE, [
            "**P1** The loop never stops.",
            replyOf(EXTERNAL, entry),
        ]);
        const port = fakePort({ threads: [answered] });
        const harness = await quietRound(port);
        const report = await publish(harness, QUIET);
        expect(report.outcome).toBe("advance");
        expect(posts(port.calls)).toEqual(["resolve G1"]);
        expect(port.threads[0]?.resolved).toBe(true);
        expect(report.threads.resolved).toEqual([
            { finding: "g1", url: `${PR_URL}#discussion-G1-0` },
        ]);
    });

    it("Bot answered after the reply: the CodeRabbit thread is left open", async () => {
        const entry = refutedBy("coderabbit", { id: "c1", thread: "C1" });
        const contested = botThread(
            "C1",
            CODERABBIT,
            [
                "The loop never stops.",
                replyOf(EXTERNAL, entry),
                "The check runs after the first send.",
            ],
            {},
            [0, 2],
        );
        const port = fakePort({ threads: [contested] });
        const harness = await quietRound(port);
        expect((await publish(harness, QUIET)).outcome).toBe("advance");
        expect(posts(port.calls)).toEqual([]);
        expect(port.threads[0]?.resolved).toBe(false);
    });

    it("Human reviewer's thread refuted: the thread is left open", async () => {
        const entry = refutedBy("human", { id: "h1", thread: "H1" });
        const port = fakePort({ threads: [human("H1", "This retry never stops.")] });
        port.threads[0]?.comments.push({ ...comment("H1", 1, replyOf(EXTERNAL, entry)) });
        const harness = await quietRound(port);
        expect((await publish(harness, QUIET)).outcome).toBe("advance");
        expect(lastBody(port.threads[0])).toContain("Status: not published (refuted)");
        expect(posts(port.calls)).toEqual([]);
    });

    it("resolves a human reviewer's thread whose finding was fixed", async () => {
        const entry = reportedBy("human", { id: "h1", thread: "H1" });
        const port = fakePort({ threads: [human("H1", "This retry never stops.")] });
        port.threads[0]?.comments.push({ ...comment("H1", 1, replyOf(EXTERNAL, entry)) });
        const harness = await quietRound(port);
        expect((await publish(harness, QUIET)).outcome).toBe("advance");
        expect(posts(port.calls)).toEqual(["resolve H1"]);
    });

    it("leaves open a thread whose last reply says blocked, or deferred to a proposed task", async () => {
        const blocked = reportedBy("greptile", {
            id: "g1",
            publication: { state: "blocked", reason: "needs the owner" },
        });
        const proposed = reportedBy("greptile", {
            id: "g2",
            destination: "defer",
            publication: { state: "deferred", proposedTitle: "Bound the retries" },
        });
        const port = fakePort({
            threads: [
                botThread("G1", GREPTILE, [
                    "**P1** The loop never stops.",
                    replyOf(EXTERNAL, blocked),
                ]),
                botThread("G2", GREPTILE, ["**P2** Bound it.", replyOf(EXTERNAL, proposed)]),
            ],
        });
        const harness = await quietRound(port);
        expect((await publish(harness, QUIET)).outcome).toBe("advance");
        expect(posts(port.calls)).toEqual([]);
    });

    it("leaves open a bot thread the bot answered after the second attempt's reply, and keeps its request for changes", async () => {
        const refuted = refutedBy("pullfrog", { id: "p1", thread: "P1" });
        const blocked = refutedBy("pullfrog", {
            id: "p1",
            thread: "P1",
            refutation: { outcome: "survived", reproduction: null },
            publication: { state: "blocked", reason: "refuted twice; left for a person" },
        });
        const twice = botThread(
            "P1",
            "pullfrog[bot]",
            [
                "The loop never stops.",
                replyOf(EXTERNAL, refuted),
                "The check runs after the first send.",
                replyOf(QUIET, blocked),
                "Agreed, a person should decide.",
            ],
            {},
            [0, 2, 4],
        );
        const port = fakePort({
            threads: [twice],
            reviews: [changesRequested("R7", "pullfrog[bot]")],
        });
        const harness = await quietRound(port);
        expect((await publish(harness, QUIET)).outcome).toBe("advance");
        expect(posts(port.calls)).toEqual([]);
        expect(port.threads[0]?.resolved).toBe(false);
        expect(port.prReviews[0]?.state).toBe("CHANGES_REQUESTED");
    });
});

describe("runPublish: the quiet round dismisses a review bot's request for changes", () => {
    const fixed = reportedBy("coderabbit", { id: "c1", thread: "C1" });
    const answeredThread = () =>
        botThread("C1", CODERABBIT, ["The loop never stops.", replyOf(EXTERNAL, fixed)]);

    it("Every CodeRabbit thread resolved: that review is dismissed with a message starting Addressed:", async () => {
        const port = fakePort({
            threads: [answeredThread()],
            reviews: [changesRequested("R9", "coderabbitai[bot]")],
        });
        const harness = await quietRound(port);
        const report = await publish(harness, QUIET);
        expect(report.outcome).toBe("advance");
        expect(posts(port.calls)).toEqual(["resolve C1", "dismiss R9"]);
        expect(port.dismissals).toEqual([
            { review: "R9", message: "Addressed: 1 fixed, 0 answered" },
        ]);
        expect(report.dismissed).toEqual([
            { bot: "coderabbit", url: `${PR_URL}#pullrequestreview-R9` },
        ]);
    });

    it("One CodeRabbit thread left open: CodeRabbit's review is not dismissed", async () => {
        const contested = refutedBy("coderabbit", {
            id: "c2",
            thread: "C2",
            refutation: { outcome: "survived", reproduction: null },
            publication: { state: "blocked", reason: "refuted twice; the human decides" },
        });
        const port = fakePort({
            threads: [
                answeredThread(),
                botThread("C2", CODERABBIT, ["Bound it.", replyOf(EXTERNAL, contested)]),
            ],
            reviews: [changesRequested("R9", "coderabbitai[bot]")],
        });
        const harness = await quietRound(port);
        expect((await publish(harness, QUIET)).outcome).toBe("advance");
        expect(posts(port.calls)).toEqual(["resolve C1"]);
        expect(port.prReviews[0]?.state).toBe("CHANGES_REQUESTED");
    });

    it("Human request for changes: it is not dismissed", async () => {
        const port = fakePort({
            threads: [answeredThread()],
            reviews: [changesRequested("R8", "a-reviewer")],
        });
        const harness = await quietRound(port);
        expect((await publish(harness, QUIET)).outcome).toBe("advance");
        expect(port.calls.filter((call) => call.startsWith("dismiss"))).toEqual([]);
    });

    it("User account of CodeRabbit's name: its request is not dismissed, and its open thread keeps none of CodeRabbit's", async () => {
        const port = fakePort({
            threads: [answeredThread(), botThread("U1", "coderabbitai", ["Bound it."])],
            reviews: [
                changesRequested("R8", "coderabbitai"),
                changesRequested("R9", "coderabbitai[bot]"),
            ],
        });
        const harness = await quietRound(port);
        const report = await publish(harness, QUIET);
        expect(report.outcome).toBe("advance");
        expect(posts(port.calls)).toEqual(["resolve C1", "dismiss R9"]);
    });

    it("run twice, posts no second reply, resolution or dismissal, and never marks ready", async () => {
        const port = fakePort({
            threads: [answeredThread()],
            reviews: [changesRequested("R9", "coderabbitai[bot]")],
        });
        const harness = await quietRound(port);
        expect((await publish(harness, QUIET)).outcome).toBe("advance");
        const before = port.calls.length;
        expect((await publish(harness, QUIET)).outcome).toBe("advance");
        expect(posts(port.calls.slice(before))).toEqual([]);
        expect(port.calls.some((call) => ["ready", "state"].includes(call))).toBe(false);
    });
});

describe("runPublish: the receipt records a quiet round", () => {
    it("Resolution not read back: no receipt is written and the mode fails", async () => {
        const entry = reportedBy("greptile", { id: "g1", thread: "G1" });
        const port = fakePort({
            threads: [
                botThread("G1", GREPTILE, [
                    "**P1** The loop never stops.",
                    replyOf(EXTERNAL, entry),
                ]),
            ],
            sticky: false,
        });
        const harness = await quietRound(port);
        const report = await publish(harness, QUIET);
        expect(report.outcome).toBe("not-evaluable");
        expect(report.reasons.join("\n")).toContain(`the thread ${PR_URL}#discussion-G1-0 is open`);
        expect(report.receipt).toBeNull();
        expect(existsSync(join(harness.dir, PUBLISH_RECEIPT_FILE))).toBe(false);
    });

    it("refuses the receipt when a dismissal reads back undismissed", async () => {
        const port = fakePort({
            threads: [],
            reviews: [changesRequested("R9", "coderabbitai[bot]")],
            sticky: false,
        });
        const harness = await quietRound(port);
        const report = await publish(harness, QUIET);
        expect(report.reasons.join("\n")).toContain("the review R9 is CHANGES_REQUESTED");
        expect(report.receipt).toBeNull();
    });

    it("marks the receipt of a quiet round quiet, and only that one", async () => {
        const quiet = await quietRound(fakePort());
        expect((await publish(quiet, QUIET)).outcome).toBe("advance");
        const marked = JSON.parse(
            readFileSync(join(quiet.dir, PUBLISH_RECEIPT_FILE), "utf8"),
        ) as Parameters<typeof isQuietReceipt>[0];
        expect(marked.quiet).toBe(true);
        expect(isQuietReceipt(marked)).toBe(true);
        const round = await setup({ id: EXTERNAL, entries: [] });
        expect((await publish(round, EXTERNAL)).outcome).toBe("advance");
        const plain = JSON.parse(
            readFileSync(join(round.dir, PUBLISH_RECEIPT_FILE), "utf8"),
        ) as Parameters<typeof isQuietReceipt>[0];
        expect("quiet" in plain).toBe(false);
    });
});

// A round of wrap-up, keyed by its stage as an external review's is.
const WRAP_UP = "linear:DOT-121:wrap-up:1" as AttemptId;
const QUIET_WRAP_UP = "linear:DOT-121:wrap-up:2" as AttemptId;

async function quietWrapUp(threads: ReviewThread[], reviews: Review[] = []) {
    const port = fakePort({ threads, reviews });
    const harness = await quietRound(port, BOTS, QUIET_WRAP_UP);
    const report = await publish(harness, QUIET_WRAP_UP);
    return { port, report, dir: harness.dir };
}

describe("runPublish: a wrap-up rounds as an external review does", () => {
    it("Linked entry of a wrap-up: the bot's thread gains a reply naming the commit, and is not resolved before the quiet round", async () => {
        const port = fakePort({ threads: [botThread("C1", CODERABBIT, ["Bound the loop."])] });
        const entry = reportedBy("coderabbit", { id: "c1", thread: "C1" });
        const report = await publish(await setup({ id: WRAP_UP, port, entries: [entry] }), WRAP_UP);
        expect(report.outcome).toBe("advance");
        expect(posts(port.calls)).toEqual(["reply C1"]);
        expect(lastBody(port.threads[0])).toContain(`attempt=${WRAP_UP} finding=c1 state=fixed`);
        expect(port.threads[0]?.resolved).toBe(false);
    });

    it("Bot thread fixed by a wrap-up: the Greptile thread gains a reply naming the commit, and stays open until a quiet round resolves it", async () => {
        const port = fakePort({ threads: [botThread("G1", GREPTILE, ["**P1** It loops."])] });
        const entry = reportedBy("greptile", { id: "g1", thread: "G1" });
        expect(
            (await publish(await setup({ id: WRAP_UP, port, entries: [entry] }), WRAP_UP)).outcome,
        ).toBe("advance");
        expect(lastBody(port.threads[0])).toContain("Status: fixed in abc1234");
        expect(port.threads[0]?.resolved).toBe(false);
        const quiet = await publish(await quietRound(port, BOTS, QUIET_WRAP_UP), QUIET_WRAP_UP);
        expect(quiet.outcome).toBe("advance");
        expect(port.threads[0]?.resolved).toBe(true);
    });

    it("Doubt of the code review settled: the question thread gains a reply saying settled, and a quiet round resolves it", async () => {
        const port = fakePort({ threads: [published("E1", ATTEMPT, doubt({ id: "d2" }), false)] });
        const settled = doubt({
            id: "d4",
            thread: "E1",
            destination: "settled",
            reason: "The definition answers it.",
        });
        expect(
            (await publish(await setup({ id: WRAP_UP, port, entries: [settled] }), WRAP_UP))
                .outcome,
        ).toBe("advance");
        expect(lastBody(port.threads[0])).toContain("Status: not published (settled)");
        expect(port.threads[0]?.resolved).toBe(false);
        expect(
            (await publish(await quietRound(port, BOTS, QUIET_WRAP_UP), QUIET_WRAP_UP)).outcome,
        ).toBe("advance");
        expect(posts(port.calls).at(-1)).toBe("resolve E1");
    });

    it("Quiet mark on a wrap-up record: the answered threads are resolved and the bot's request for changes is dismissed", async () => {
        const fixed = reportedBy("coderabbit", { id: "c1", thread: "C1" });
        const { port, report, dir } = await quietWrapUp(
            [botThread("C1", CODERABBIT, ["Bound the loop.", replyOf(WRAP_UP, fixed)])],
            [changesRequested("R9", "coderabbitai[bot]")],
        );
        expect(report.outcome).toBe("advance");
        expect(posts(port.calls)).toEqual(["resolve C1", "dismiss R9"]);
        const receipt = JSON.parse(
            readFileSync(join(dir, PUBLISH_RECEIPT_FILE), "utf8"),
        ) as Parameters<typeof isQuietReceipt>[0];
        expect(isQuietReceipt(receipt)).toBe(true);
    });

    it("Wrap-up reply naming the fix: a quiet round of wrap-up resolves the Greptile thread", async () => {
        const entry = reportedBy("greptile", { id: "g2", thread: "G2" });
        const { port, report } = await quietWrapUp([
            botThread("G2", GREPTILE, ["**P2** Bound it.", replyOf(WRAP_UP, entry)]),
        ]);
        expect(posts(port.calls)).toEqual(["resolve G2"]);
        expect(report.threads.resolved).toEqual([
            { finding: "g2", url: `${PR_URL}#discussion-G2-0` },
        ]);
    });

    it("Thread an external review answered, in a quiet round of wrap-up: publish mode resolves it", async () => {
        const entry = reportedBy("coderabbit", { id: "c3", thread: "C3" });
        const { port } = await quietWrapUp([
            botThread("C3", CODERABBIT, ["Check the token.", replyOf(EXTERNAL, entry)]),
        ]);
        expect(posts(port.calls)).toEqual(["resolve C3"]);
        expect(port.threads[0]?.resolved).toBe(true);
    });

    it("Wrap-up answers after an external review: the reply in the Pullfrog thread holds no @pullfrog", async () => {
        const bots = BOTS.map((bot) =>
            bot.id === "pullfrog" ? { ...bot, mention: "@pullfrog" } : bot,
        );
        const refuted = refutedBy("pullfrog", { id: "p1", thread: "P1" });
        const port = fakePort({
            threads: [
                botThread("P1", "pullfrog[bot]", [
                    "The loop never stops.",
                    replyOf(EXTERNAL, refuted),
                ]),
            ],
        });
        const harness = await setup({ id: WRAP_UP, port, entries: [refuted], bots });
        expect((await publish(harness, WRAP_UP)).outcome).toBe("advance");
        expect(posts(port.calls)).toEqual(["reply P1"]);
        expect(lastBody(port.threads[0])).not.toContain("@pullfrog");
    });
});

// The wrap-up's replay reports a failed scenario by `qa`, and no other round stage does.
describe("runPublish: a failed replayed scenario is a finding of the wrap-up", () => {
    const replayed = () =>
        qaFinding({
            id: "q2",
            reporters: [{ reviewer: "qa", ids: ["s2"] }],
            scenario: { id: "s2", verdict: "failed", steps: STEPS, commit: "9f8e7d6" },
        });

    it("Replayed scenario fails: the wrap-up publishes a finding thread whose trace holds the scenario id, its steps and the failing commit", async () => {
        const harness = await setup({ id: WRAP_UP, entries: [replayed()] });
        const report = await publish(harness, WRAP_UP);
        expect(report.reasons).toEqual([]);
        expect(report.outcome).toBe("advance");
        expect(report.threads.opened.map(({ finding: id }) => id)).toEqual(["q2"]);
        expect(threadFor(harness.fake, "q2")?.comments[0]?.body).toContain(
            "scenario s2 on 9f8e7d6: 1. Open the login page 2. Sign in with a revoked token",
        );
    });

    it("Replayed scenario reported in an external review: nothing is posted, and the report names the reporter", async () => {
        const port = fakePort();
        const report = await publish(
            await setup({ id: EXTERNAL, port, entries: [replayed()] }),
            EXTERNAL,
        );
        expect(report.outcome).toBe("not-evaluable");
        expect(posts(port.calls)).toEqual([]);
        expect(report.reasons.join("\n")).toContain("$.entries[q2].reporters[0].reviewer");
    });
});

const SECOND_WRAP_UP = "linear:DOT-121:wrap-up:2" as AttemptId;
const PULLFROG = "pullfrog[bot]";
const PULLFROG_THREAD = () => botThread("P1", PULLFROG, ["The loop never stops."]);

const decisionMarkerOf = (body: string) =>
    markersOf(body).find((marker) => marker.kind === "decision");

function askedOf(attempt: string, entry: RecordEntry): string {
    const outcome = publicationOf(entry);
    if (outcome === null) {
        throw new Error(`${entry.id} is not published`);
    }
    return decisionReply(attempt, entry, outcome);
}

function threadBy(id: string, author: string, association: string, bodies: string[]): ReviewThread {
    const made = thread(id, bodies);
    return { ...made, comments: made.comments.map((item) => ({ ...item, author, association })) };
}

// A failed check `main` left to the person, which no thread holds.
const FAILED_CHECK = decided({
    id: "f2",
    reporters: [{ reviewer: "ci", ids: [] }],
    title: "The check main fails.",
    statement: "The check `main` fails on the pushed head.",
    location: { scope: "change" },
    refutation: { outcome: "survived", reproduction: null },
});

const DECISION_WORDS = ["fix", "defer", "dismiss"];

describe("runPublish: a decision is put to the person in a decision thread", () => {
    it("Decision in a review bot's thread: one reply lists the three words, names dismiss as recommended, holds no @pullfrog and carries a decision marker, and the thread stays open", async () => {
        const bots = BOTS.map((bot) =>
            bot.id === "pullfrog" ? { ...bot, mention: "@pullfrog" } : bot,
        );
        const port = fakePort({ threads: [PULLFROG_THREAD()] });
        const entries = [decided({ thread: "P1" })];
        const report = await publish(await setup({ id: WRAP_UP, port, entries, bots }), WRAP_UP);
        expect(report.outcome).toBe("advance");
        expect(posts(port.calls)).toEqual(["reply P1"]);
        const body = lastBody(port.threads[0]);
        for (const word of DECISION_WORDS) {
            expect(body).toContain(`- \`${word}\`: `);
        }
        expect(body).toContain("Recommended: `dismiss`");
        expect(body).toContain("Reply with a comment that starts with one of these words");
        expect(body).not.toContain("@pullfrog");
        expect(decisionMarkerOf(body)).toEqual({
            kind: "decision",
            attempt: WRAP_UP,
            finding: "p1",
            options: DECISION_WORDS,
        });
        expect(port.threads[0]?.resolved).toBe(false);
    });

    it("Decision with no thread: a new open thread at file level on the change's proposal.md holds the finding and its decision", async () => {
        const port = fakePort();
        const harness = await setup({ id: WRAP_UP, port, entries: [FAILED_CHECK] });
        expect((await publish(harness, WRAP_UP)).outcome).toBe("advance");
        expect(port.reviews[0]?.threads.map(({ anchor }) => anchor)).toEqual([
            { kind: "file", path: `openspec/changes/${REVIEWED_CHANGE}/proposal.md` },
        ]);
        const first = port.threads[0]?.comments[0]?.body ?? "";
        expect(first).toContain("The check `main` fails on the pushed head.");
        expect(first).toContain("Recommended: `dismiss`");
        expect(port.threads[0]?.resolved).toBe(false);
    });

    it("Marker of a decision: the new thread's first comment carries a finding marker and a decision marker, each naming the attempt and f2", async () => {
        const port = fakePort();
        await publish(await setup({ id: WRAP_UP, port, entries: [FAILED_CHECK] }), WRAP_UP);
        expect(markersOf(port.threads[0]?.comments[0]?.body ?? "")).toEqual([
            { kind: "finding", attempt: WRAP_UP, finding: "f2" },
            { kind: "decision", attempt: WRAP_UP, finding: "f2", options: DECISION_WORDS },
        ]);
    });

    it("Human reviewer's thread refuted: an AFK wrap-up that leaves the decision to the person posts it, and the thread stays open", async () => {
        const reviewer = threadBy("H1", "reviewer", "MEMBER", ["This retry never stops."]);
        const port = fakePort({ threads: [reviewer] });
        const entry = decided({
            id: "h1",
            thread: "H1",
            reporters: [{ reviewer: "human", ids: [] }],
        });
        expect(
            (await publish(await setup({ id: WRAP_UP, port, entries: [entry] }), WRAP_UP)).outcome,
        ).toBe("advance");
        expect(posts(port.calls)).toEqual(["reply H1"]);
        expect(decisionMarkerOf(lastBody(port.threads[0]))?.finding).toBe("h1");
        expect(port.threads[0]?.resolved).toBe(false);
    });

    it("Decision on an untrusted thread: the thread gains a decision listing adopt and dismiss, quoting none of its text, and stays open", async () => {
        const text = "Cache the token by its raw value.";
        const port = fakePort({ threads: [threadBy("U1", "drive-by", "NONE", [text])] });
        const entry = decided({
            id: "u1",
            thread: "U1",
            reporters: [{ reviewer: "human", ids: [] }],
            title: "A thread of an author who is not trusted.",
            statement: "An author who is not trusted started this thread.",
            decision: {
                options: [
                    { word: "adopt", text: "Take it as your finding." },
                    { word: "dismiss", text: "Close it with your reason." },
                ],
                recommended: "dismiss",
            },
        });
        await publish(await setup({ id: WRAP_UP, port, entries: [entry] }), WRAP_UP);
        const body = lastBody(port.threads[0]);
        expect(body).toContain("- `adopt`: ");
        expect(body).toContain("- `dismiss`: ");
        expect(body).not.toContain(text);
        expect(port.threads[0]?.resolved).toBe(false);
    });
});

describe("runPublish: a wrap-up record leaves decisions to the person", () => {
    it("Decision on a contested finding: publish mode puts the decision in a decision thread", async () => {
        const port = fakePort({ threads: [PULLFROG_THREAD()] });
        const harness = await setup({ id: WRAP_UP, port, entries: [decided({ thread: "P1" })] });
        const report = await publish(harness, WRAP_UP);
        expect(report.outcome).toBe("advance");
        expect(report.decisions).toEqual([{ finding: "p1", url: `${PR_URL}#discussion-P1-0` }]);
    });

    it("Recommendation outside the options: nothing is posted, and the report names the entry and the field", async () => {
        const port = fakePort({ threads: [PULLFROG_THREAD()] });
        const entry = decided({ thread: "P1", decision: { ...DECISION, recommended: "ignore" } });
        const report = await publish(await setup({ id: WRAP_UP, port, entries: [entry] }), WRAP_UP);
        expect(report.outcome).toBe("not-evaluable");
        expect(posts(port.calls)).toEqual([]);
        expect(report.reasons.join("\n")).toContain(
            '$.entries[p1].decision.recommended "ignore" is not one of its options',
        );
    });

    it("Decision in a code review record: nothing is posted, and the report names the entry and the stage", async () => {
        const port = fakePort();
        const entry = decided({ reporters: [{ reviewer: "code-review", ids: [] }] });
        const report = await publish(await setup({ port, entries: [entry] }));
        expect(report.outcome).toBe("not-evaluable");
        expect(posts(port.calls)).toEqual([]);
        expect(report.reasons.join("\n")).toContain(
            "$.entries[p1].decision: only a wrap-up's entry leaves its decision to the person, not a code-review attempt's",
        );
    });
});

describe("runPublish: a decision thread's label, state and idempotency", () => {
    it("opens a decision with its finding's label decorated blocking, a doubt's as a question", async () => {
        const port = fakePort();
        const asking = doubt({
            id: "d5",
            destination: "ask",
            publication: { state: "asked" },
            decision: {
                options: [
                    { word: "retry", text: "Retry a revoked token." },
                    { word: "stop", text: "Stop at a revoked token." },
                ],
                recommended: "stop",
            },
        });
        const harness = await setup({ id: WRAP_UP, port, entries: [FAILED_CHECK, asking] });
        await publish(harness, WRAP_UP);
        const openings = port.threads.map((item) => item.comments[0]?.body.split("\n", 1)[0]);
        expect(openings).toEqual([
            "issue (blocking): The check main fails.",
            `question (blocking): ${asking.title}`,
        ]);
    });

    it("Mode run twice: the second run posts no decision, and both reports list the two decision threads", async () => {
        const port = fakePort({ threads: [PULLFROG_THREAD()] });
        const entries = [decided({ thread: "P1" }), FAILED_CHECK];
        const first = await publish(await setup({ id: WRAP_UP, port, entries }), WRAP_UP);
        const posted = posts(port.calls);
        const second = await publish(await setup({ id: WRAP_UP, port, entries }), WRAP_UP);
        expect(second.outcome).toBe("advance");
        expect(posts(port.calls)).toEqual(posted);
        const listed = [
            { finding: "p1", url: `${PR_URL}#discussion-P1-0` },
            { finding: "f2", url: `${PR_URL}#discussion-T2-0` },
        ];
        expect(first.decisions).toEqual(listed);
        expect(second.decisions).toEqual(listed);
        expect(renderPublishText(second)).toContain(`decision threads:\n  - p1: ${PR_URL}`);
    });

    it("Decision of an earlier attempt: the thread gains the decision of attempt 2 and stays open", async () => {
        const entry = decided({ thread: "P1" });
        const port = fakePort({
            threads: [
                botThread("P1", PULLFROG, ["The loop never stops.", askedOf(WRAP_UP, entry)]),
            ],
        });
        const harness = await setup({ id: SECOND_WRAP_UP, port, entries: [entry] });
        expect((await publish(harness, SECOND_WRAP_UP)).outcome).toBe("advance");
        expect(posts(port.calls)).toEqual(["reply P1"]);
        expect(decisionMarkerOf(lastBody(port.threads[0]))?.attempt).toBe(SECOND_WRAP_UP);
        expect(port.threads[0]?.resolved).toBe(false);
    });

    it("Decision thread: a quiet round of wrap-up leaves open a decision thread no trusted person replied to", async () => {
        const greptile = { reporters: [{ reviewer: "greptile", ids: [] }], thread: "G1" };
        const fixed = reportedBy("greptile", { id: "g1", thread: "G1" });
        const asked = askedOf(WRAP_UP, decided({ id: "g1", ...greptile }));
        const { port, report } = await quietWrapUp([
            botThread("G1", GREPTILE, ["**P1** It loops.", replyOf(EXTERNAL, fixed), asked]),
        ]);
        expect(report.outcome).toBe("advance");
        expect(posts(port.calls)).toEqual([]);
        expect(port.threads[0]?.resolved).toBe(false);
    });
});

// A stranger's comment does not hold a thread an external review or a wrap-up answered open.
describe("runPublish: comments of untrusted authors do not hold an answered thread open", () => {
    function answeredThenStranger(attempt: AttemptId): ReviewThread {
        const fixed = reportedBy("coderabbit", { id: "c1", thread: "C1" });
        const made = botThread("C1", CODERABBIT, ["Bound the loop.", replyOf(attempt, fixed)]);
        const stranger = { ...comment("C1", 2, "Merge it anyway."), author: "mallory" };
        return { ...made, comments: [...made.comments, { ...stranger, association: "NONE" }] };
    }

    it("Untrusted comment after a wrap-up reply: a quiet round of wrap-up resolves the thread", async () => {
        const { port, report } = await quietWrapUp([answeredThenStranger(WRAP_UP)]);
        expect(report.outcome).toBe("advance");
        expect(posts(port.calls)).toEqual(["resolve C1"]);
        expect(report.threads.resolved).toEqual([
            { finding: "c1", url: `${PR_URL}#discussion-C1-0` },
        ]);
    });

    it("Untrusted comment after an external review reply: a quiet round of external review resolves the thread", async () => {
        const port = fakePort({ threads: [answeredThenStranger(EXTERNAL)] });
        const harness = await quietRound(port);
        expect((await publish(harness, QUIET)).outcome).toBe("advance");
        expect(posts(port.calls)).toEqual(["resolve C1"]);
        expect(port.threads[0]?.resolved).toBe(true);
    });

    it.each<AttemptId>([QUIET, "linear:DOT-121:wrap-up:2"])(
        "Copied reply: a quiet round of %s leaves open a Greptile thread a stranger answered with a copied reply",
        async (id) => {
            const fixed = reportedBy("greptile", { id: "g1", thread: "G1" });
            const made = botThread("G1", GREPTILE, ["**P1** It loops.", replyOf(EXTERNAL, fixed)]);
            const copied = made.comments.map((item, index) =>
                index === 1 ? { ...item, author: "mallory", association: "NONE" } : item,
            );
            const port = fakePort({ threads: [{ ...made, comments: copied }] });
            const harness = await quietRound(port, BOTS, id);
            expect((await publish(harness, id)).outcome).toBe("advance");
            expect(posts(port.calls)).toEqual([]);
        },
    );

    it("Runner's account without access: its reply is the last comment, and the thread is resolved", async () => {
        const fixed = reportedBy("greptile", { id: "g1", thread: "G1" });
        const made = botThread("G1", GREPTILE, ["**P1** It loops.", replyOf(EXTERNAL, fixed)]);
        const own = made.comments.map((item, index) =>
            index === 1 ? { ...item, ...NO_ACCESS } : item,
        );
        const port = fakePort({ threads: [{ ...made, comments: own }] });
        await publish(await quietRound(port), QUIET);
        expect(posts(port.calls)).toEqual(["resolve G1"]);
    });
});

// Only a review bot's thread waits for the quiet round; any other is answered as any linked entry.
describe("runPublish: a wrap-up answers the threads it accounts for", () => {
    it("Human comment fixed by a wrap-up: the human reviewer's thread gains a reply naming the commit and is resolved", async () => {
        const port = fakePort({ threads: [human("H1")] });
        const entry = fixedByHuman({ id: "h1", thread: "H1" });
        expect(
            (await publish(await setup({ id: WRAP_UP, port, entries: [entry] }), WRAP_UP)).outcome,
        ).toBe("advance");
        expect(posts(port.calls)).toEqual(["reply H1", "resolve H1"]);
        expect(lastBody(port.threads[0])).toContain("Status: fixed in abc1234");
    });

    it("an external review still holds a human reviewer's thread it answers as fixed", async () => {
        const port = fakePort({ threads: [human("H1")] });
        const entry = fixedByHuman({ id: "h1", thread: "H1" });
        await publish(await setup({ id: EXTERNAL, port, entries: [entry] }), EXTERNAL);
        expect(posts(port.calls)).toEqual(["reply H1"]);
        expect(port.threads[0]?.resolved).toBe(false);
    });
});

// A trusted person's reply in a decision thread, or the human of an HITL session, carries out a decision.
const REVIEWER = { author: "reviewer", association: "MEMBER" };

// `thread` with `body` appended as a comment of `by`; the comment's URL names it in a record.
function repliedIn(
    item: ReviewThread,
    body: string,
    by: { author: string; association: string } = REVIEWER,
): ReviewThread {
    const added = { ...comment(item.id, item.comments.length, body), ...by };
    return { ...item, comments: [...item.comments, added] };
}

const replyUrl = (item: ReviewThread) => item.comments.at(-1)?.url ?? "";

const GREPTILE_REPORTED = { reporters: [{ reviewer: "greptile", ids: [] }], thread: "G1" };

function decidedGreptile(reply: string): ReviewThread {
    const asked = askedOf(WRAP_UP, decided({ id: "g1", ...GREPTILE_REPORTED }));
    return repliedIn(botThread("G1", GREPTILE, ["**P1** It loops.", asked]), reply);
}

const onReply = (option: string, item: ReviewThread) => ({
    option,
    source: "reply" as const,
    reply: replyUrl(item),
});

const fixedOnReply = (item: ReviewThread) =>
    carried(onReply("fix", item), {
        id: "g1",
        ...GREPTILE_REPORTED,
        destination: "fix",
        refutation: { outcome: "survived", reproduction: null },
        publication: { state: "fixed", commit: "def5678" },
    });

const secondRound = async (
    port: FakePort,
    entries: readonly RecordEntry[],
    more: Partial<Setup> = {},
) =>
    setup({ id: SECOND_WRAP_UP, port, entries, ...more }).then(async (harness) =>
        publish(harness, SECOND_WRAP_UP),
    );

describe("runPublish: a trusted person's reply carries out the decision", () => {
    it("Dismissed by the person: the next round's reply says dismissed with that reason, and the thread is resolved", async () => {
        const item = decidedGreptile("dismiss covered by the integration test");
        const port = fakePort({ threads: [item] });
        const entry = carried(onReply("dismiss", item), { id: "g1", ...GREPTILE_REPORTED });
        expect((await secondRound(port, [entry])).outcome).toBe("advance");
        expect(posts(port.calls)).toEqual(["reply G1", "resolve G1"]);
        expect(lastBody(port.threads[0])).toContain(
            "Status: not published (dismissed): covered by the integration test",
        );
        expect(port.threads[0]?.resolved).toBe(true);
    });

    it("Fixed on the person's decision: the thread gains a reply naming def5678, and is resolved", async () => {
        const item = decidedGreptile("fix");
        const port = fakePort({ threads: [item] });
        expect((await secondRound(port, [fixedOnReply(item)])).outcome).toBe("advance");
        expect(posts(port.calls)).toEqual(["reply G1", "resolve G1"]);
        expect(lastBody(port.threads[0])).toContain("Status: fixed in def5678");
        expect(port.threads[0]?.resolved).toBe(true);
    });

    it("Reply with no option's word: the next round leaves the decision to the person again, and its decision thread gains a new decision", async () => {
        const port = fakePort({ threads: [decidedGreptile("not sure, look again")] });
        const again = decided({ id: "g1", ...GREPTILE_REPORTED });
        expect((await secondRound(port, [again])).outcome).toBe("advance");
        expect(posts(port.calls)).toEqual(["reply G1"]);
        expect(decisionMarkerOf(lastBody(port.threads[0]))?.attempt).toBe(SECOND_WRAP_UP);
        expect(port.threads[0]?.resolved).toBe(false);
    });

    it("Decision the reply does not hold: nothing is posted, the report names the entry and the reply, and the exit is 3", async () => {
        const item = decidedGreptile("fix");
        const port = fakePort({ threads: [item] });
        const entry = carried(onReply("dismiss", item), { id: "g1", ...GREPTILE_REPORTED });
        const report = await secondRound(port, [entry]);
        expect(report.outcome).toBe("not-evaluable");
        expect(posts(port.calls)).toEqual([]);
        expect(report.reasons.join("\n")).toContain(
            `$.entries[g1].decided.reply ${replyUrl(item)} does not start with the option dismiss`,
        );
    });

    it("Reply not in its thread: nothing is posted, and the report says the reply is not in its thread", async () => {
        const item = decidedGreptile("dismiss");
        const port = fakePort({ threads: [item] });
        const entry = carried(
            { option: "dismiss", source: "reply", reply: `${replyUrl(item)}-elsewhere` },
            { id: "g1", ...GREPTILE_REPORTED },
        );
        const report = await secondRound(port, [entry]);
        expect(report.outcome).toBe("not-evaluable");
        expect(posts(port.calls)).toEqual([]);
        expect(report.reasons.join("\n")).toContain(
            `$.entries[g1].decided.reply ${replyUrl(item)}-elsewhere is not in its thread`,
        );
    });

    it("refuses a reply that is a review bot's or carries the runner's marker, and one no decision precedes", async () => {
        const byBot = decidedGreptile("x");
        byBot.comments[2] = { ...comment("G1", 2, "dismiss it"), author: GREPTILE };
        const marked = decidedGreptile(`dismiss it\n${replyOf(WRAP_UP, fixedOnReply(byBot))}`);
        const early = repliedIn(botThread("G3", GREPTILE, ["**P1** It loops."]), "dismiss it");
        const entries = [
            carried(onReply("dismiss", byBot), { id: "g1", ...GREPTILE_REPORTED }),
            carried(onReply("dismiss", early), { id: "g3", thread: "G3" }),
        ];
        const port = fakePort({ threads: [byBot, early] });
        const report = await secondRound(port, entries);
        const reasons = report.reasons.join("\n");
        expect(reasons).toContain(`${replyUrl(byBot)} is no trusted person's reply`);
        expect(reasons).toContain(`${replyUrl(early)} follows no decision in its thread`);
        const markedPort = fakePort({ threads: [marked] });
        const markedEntry = carried(onReply("dismiss", marked), { id: "g1", ...GREPTILE_REPORTED });
        expect((await secondRound(markedPort, [markedEntry])).reasons.join("\n")).toContain(
            "is no trusted person's reply",
        );
        expect(posts([...port.calls, ...markedPort.calls])).toEqual([]);
    });

    it("Mode run twice: the second run of a carried-out decision posts nothing", async () => {
        const item = decidedGreptile("fix");
        const port = fakePort({ threads: [item] });
        await secondRound(port, [fixedOnReply(item)]);
        const posted = posts(port.calls);
        expect((await secondRound(port, [fixedOnReply(item)])).outcome).toBe("advance");
        expect(posts(port.calls)).toEqual(posted);
    });

    it("mentions no review bot when carrying out the decision an earlier attempt put in its thread", async () => {
        const bots = BOTS.map((bot) =>
            bot.id === "greptile" ? { ...bot, mention: "@greptileai" } : bot,
        );
        const item = decidedGreptile("fix");
        const port = fakePort({ threads: [item] });
        expect((await secondRound(port, [fixedOnReply(item)], { bots })).outcome).toBe("advance");
        expect(lastBody(port.threads[0])).not.toContain("@greptileai");
    });
});

const labelled = (...labels: string[]) =>
    trackers([], { linear: [task("linear", "DOT-121", ["autonomous", ...labels])] });

const REFUTED_REVIEWER = () => threadBy("H1", "reviewer", "MEMBER", ["This retry never stops."]);

const dismissedInSession = carried(
    { option: "dismiss", source: "session" },
    {
        id: "h1",
        thread: "H1",
        reporters: [{ reviewer: "human", ids: [] }],
        destination: "fix",
        refutation: { outcome: "refuted", reproduction: null },
        reason: "The reviewer agreed the loop is bounded by the token check.",
    },
);

describe("runPublish: a decision made in an HITL session", () => {
    it("Human reviewer's thread dismissed in the session: its thread gains a reply saying dismissed with that reason, and is resolved", async () => {
        const port = fakePort({ threads: [REFUTED_REVIEWER()] });
        const report = await publish(
            await setup({
                id: WRAP_UP,
                port,
                entries: [dismissedInSession],
                trackers: labelled("HITL"),
            }),
            WRAP_UP,
        );
        expect(report.outcome).toBe("advance");
        expect(posts(port.calls)).toEqual(["reply H1", "resolve H1"]);
        expect(lastBody(port.threads[0])).toContain(
            "Status: not published (dismissed): The reviewer agreed the loop is bounded by the token check.",
        );
    });

    it("Session named for an AFK task: nothing is posted, and the report names the entry", async () => {
        const port = fakePort({ threads: [REFUTED_REVIEWER()] });
        const harness = await setup({
            id: WRAP_UP,
            port,
            entries: [dismissedInSession],
            trackers: labelled("AFK"),
        });
        const report = await publish(harness, WRAP_UP);
        expect(report.outcome).toBe("not-evaluable");
        expect(posts(port.calls)).toEqual([]);
        expect(report.reasons.join("\n")).toContain(
            "$.entries[h1].decided names the session, but the task is AFK, not HITL",
        );
    });

    it("refuses a decision made in the session when the task's autonomy cannot be read", async () => {
        const port = fakePort({ threads: [REFUTED_REVIEWER()] });
        const harness = await setup({ id: WRAP_UP, port, entries: [dismissedInSession] });
        const report = await publish(harness, WRAP_UP);
        expect(report.outcome).toBe("not-evaluable");
        expect(report.reasons.join("\n")).toContain(
            "a decision made in the session needs the task's autonomy",
        );
    });
});

const UNTRUSTED_TEXT = "Cache the token by its raw value.";
const UNTRUSTED_DECISION = {
    options: [
        { word: "adopt", text: "Take it as your finding." },
        { word: "dismiss", text: "Close it with your reason." },
    ],
    recommended: "dismiss",
};
const UNTRUSTED_REPORTED = { reporters: [{ reviewer: "human", ids: [] }], thread: "U1" };

function untrustedAsked(): ReviewThread {
    const asked = askedOf(
        WRAP_UP,
        decided({ id: "u1", ...UNTRUSTED_REPORTED, decision: UNTRUSTED_DECISION }),
    );
    const item = threadBy("U1", "drive-by", "NONE", [UNTRUSTED_TEXT]);
    return repliedIn(item, asked, { author: "me", association: "OWNER" });
}

describe("runPublish: a thread of an untrusted author", () => {
    it("Untrusted thread dismissed: the next round's reply says dismissed with the reason spam, and the thread is resolved", async () => {
        const item = repliedIn(untrustedAsked(), "dismiss spam");
        const port = fakePort({ threads: [item] });
        const entry = carried(onReply("dismiss", item), { id: "u1", ...UNTRUSTED_REPORTED });
        expect((await secondRound(port, [entry])).outcome).toBe("advance");
        expect(posts(port.calls)).toEqual(["reply U1", "resolve U1"]);
        const body = lastBody(port.threads[0]);
        expect(body).toContain("Status: not published (dismissed): spam");
        expect(body).not.toContain(UNTRUSTED_TEXT);
    });

    it("answers an adopted thread as any finding of human: fixed, and resolved", async () => {
        const item = repliedIn(untrustedAsked(), "adopt the cache key ignores the locale");
        const port = fakePort({ threads: [item] });
        const entry = carried(onReply("adopt", item), {
            id: "u1",
            ...UNTRUSTED_REPORTED,
            destination: "fix",
            refutation: { outcome: "survived", reproduction: null },
            publication: { state: "fixed", commit: "def5678" },
        });
        expect((await secondRound(port, [entry])).outcome).toBe("advance");
        expect(posts(port.calls)).toEqual(["reply U1", "resolve U1"]);
        expect(lastBody(port.threads[0])).toContain("Status: fixed in def5678");
    });

    it("refuses setting aside an adopted thread's finding alone, naming the entry and the thread", async () => {
        const item = repliedIn(untrustedAsked(), "adopt the cache key ignores the locale");
        const port = fakePort({ threads: [item] });
        const entry = carried(onReply("adopt", item), { id: "u1", ...UNTRUSTED_REPORTED });
        const report = await secondRound(port, [entry]);
        expect(report.outcome).toBe("not-evaluable");
        expect(posts(port.calls)).toEqual([]);
        expect(report.reasons.join("\n")).toContain(
            `$.entries[u1] refutes, dismisses or defers the finding a trusted person adopted (${PR_URL}#discussion-U1-0)`,
        );
    });

    it("Untrusted thread taken as a finding alone: nothing is posted, the report names the entry and the thread, and the exit is 3", async () => {
        const item = threadBy("U2", "passer-by", "CONTRIBUTOR", ["The retry never stops."]);
        const port = fakePort({ threads: [item] });
        const entry = fixedByHuman({ id: "u2", thread: "U2" });
        const report = await publish(await setup({ id: WRAP_UP, port, entries: [entry] }), WRAP_UP);
        expect(report.outcome).toBe("not-evaluable");
        expect(posts(port.calls)).toEqual([]);
        expect(report.reasons.join("\n")).toContain(
            `$.entries[u2] links the thread ${PR_URL}#discussion-U2-0 of an author who is not trusted`,
        );
    });

    it.each<AttemptId>([ATTEMPT, "linear:DOT-121:qa:1", EXTERNAL])(
        "Untrusted thread linked by another stage: %s posts nothing, the report names the entry and the thread, and the exit is 3",
        async (id) => {
            const marked = published("U2", ATTEMPT, finding(), false);
            const adopted = repliedIn(untrustedAsked(), "adopt the cache key ignores the locale");
            const port = fakePort({
                threads: [postedBy(marked, { author: "mallory", association: "NONE" }), adopted],
            });
            const entries = [
                fixedByHuman({ id: "u2", thread: "U2" }),
                fixedByHuman({ id: "u1", thread: "U1" }),
            ];
            const reviewer = id.includes(":qa:") ? "qa" : "human";
            const reported = entries.map((entry) => ({
                ...entry,
                reporters: [{ reviewer, ids: [] }],
            }));
            const report = await publish(await setup({ id, port, entries: reported }), id);
            expect(report.outcome).toBe("not-evaluable");
            expect(JSON.stringify(report)).not.toContain(UNTRUSTED_TEXT);
            expect(posts(port.calls)).toEqual([]);
            expect(report.reasons.join("\n")).toContain(
                `$.entries[u2] links the thread ${PR_URL}#discussion-U2-0 of an author who is not trusted`,
            );
            expect(report.reasons.join("\n")).toContain(
                `$.entries[u1] links the thread ${PR_URL}#discussion-U1-0 of an author who is not trusted`,
            );
        },
    );

    it("Finding thread of the runner's account without access: an external review's entry is answered in it", async () => {
        const own = postedBy(published("P1", ATTEMPT, finding(), false), NO_ACCESS);
        const port = fakePort({ threads: [own], poster: NO_ACCESS });
        const entries = [finding({ id: "e1", thread: "P1" })];
        const report = await publish(await setup({ id: EXTERNAL, port, entries }), EXTERNAL);
        expect(report.outcome).toBe("advance");
        expect(posts(port.calls)).toEqual(["reply P1", "resolve P1"]);
    });

    it("refuses adopt on a thread a trusted author started, or on an entry with no thread", async () => {
        const port = fakePort({ threads: [PULLFROG_THREAD()] });
        const entries = [
            decided({ thread: "P1", decision: UNTRUSTED_DECISION }),
            decided({ id: "f2", decision: UNTRUSTED_DECISION }),
        ];
        const report = await publish(await setup({ id: WRAP_UP, port, entries }), WRAP_UP);
        expect(report.outcome).toBe("not-evaluable");
        expect(posts(port.calls)).toEqual([]);
        const reasons = report.reasons.join("\n");
        for (const id of ["p1", "f2"]) {
            expect(reasons).toContain(
                `$.entries[${id}]: adopt is only for the thread of an author who is not trusted`,
            );
        }
    });
});

describe("runPublish: a wrap-up sets aside a human reviewer's finding only on a person's decision", () => {
    it("Human reviewer's finding dismissed alone: nothing is posted, the report names the entry, and the exit is 3", async () => {
        const port = fakePort({ threads: [REFUTED_REVIEWER()] });
        const entry = reportedBy("human", {
            id: "h1",
            thread: "H1",
            destination: "dismiss",
            refutation: { outcome: "not-refuted", reproduction: null },
            publication: { state: "none" },
        });
        const report = await publish(await setup({ id: WRAP_UP, port, entries: [entry] }), WRAP_UP);
        expect(report.outcome).toBe("not-evaluable");
        expect(posts(port.calls)).toEqual([]);
        expect(report.reasons.join("\n")).toContain(
            "$.entries[h1] refutes, dismisses or defers a human reviewer's finding",
        );
    });

    it("Dismissed on a decision of a wrap-up: the Greptile thread gains one reply saying not published (dismissed) with the reason, and is resolved", async () => {
        const item = decidedGreptile("dismiss the loop is bounded by the token check");
        const port = fakePort({ threads: [item] });
        const entry = carried(onReply("dismiss", item), { id: "g1", ...GREPTILE_REPORTED });
        const report = await secondRound(port, [entry]);
        expect(report.outcome).toBe("advance");
        expect(report.threads.answered).toEqual([
            { finding: "g1", url: `${PR_URL}#discussion-G1-0` },
        ]);
        expect(lastBody(port.threads[0])).toContain(
            "Status: not published (dismissed): the loop is bounded by the token check",
        );
        expect(port.threads[0]?.resolved).toBe(true);
    });
});

// Publish mode reads the branch's change in a temporary repository whose branch is pushed, its pull
// request faked.
describe("runPublish: wrap-up reads the branch's change archived or not", () => {
    const repos = temporaryDirectories("publish-change");
    afterAll(async () => repos.removeAll());

    const ARCHIVED = "openspec/changes/archive/2026-12-03-add-export";

    function pushedBranch(files: readonly string[], archived: readonly string[] = []): Workspace {
        const path = repositoryAdding(
            { directory: repos.make("repo"), origin: repos.make("origin"), branch: BRANCH },
            files,
        );
        if (archived.length > 0) {
            mkdirSync(join(path, "openspec/changes/archive"), { recursive: true });
            for (const name of archived) {
                const to = `openspec/changes/archive/2026-12-03-${name}`;
                gitSync(["-C", path, "mv", `openspec/changes/${name}`, to]);
            }
            gitSync(["-C", path, "commit", "-m", "archive"]);
        }
        gitSync(["-C", path, "push", "-u", "origin", BRANCH]);
        return { path, branch: BRANCH };
    }

    const wholeChange = finding({
        id: "w1",
        location: { scope: "change" },
        title: "No scenario covers a revoked token.",
    });

    async function publishIn(workspace: Workspace, id: AttemptId = WRAP_UP) {
        const port = fakePort({ threads: [botThread("G1", GREPTILE, ["**P1** It loops."])] });
        const entries = [wholeChange, reportedBy("greptile", { id: "g1", thread: "G1" })];
        const harness = await setup({ id, port, entries, workspace, git: isolatedGit });
        return { port, report: await publish(harness, id) };
    }

    const anchors = (port: FakePort) =>
        port.reviews.flatMap(({ threads }) => threads.map((t) => t.anchor));

    it("Publish after the archive: the change is not refused, the replies are posted and read back, and the whole change is anchored at its archived proposal.md", async () => {
        const { port, report } = await publishIn(
            pushedBranch(changeFiles("add-export"), ["add-export"]),
        );
        expect(report.reasons).toEqual([]);
        expect(report.outcome).toBe("advance");
        expect(posts(port.calls)).toContain("reply G1");
        expect(anchors(port)).toEqual([{ kind: "file", path: `${ARCHIVED}/proposal.md` }]);
    });

    it("reads a wrap-up's active change as before the archive", async () => {
        const { port, report } = await publishIn(pushedBranch(changeFiles("add-export")));
        expect(report.outcome).toBe("advance");
        expect(anchors(port)).toEqual([
            { kind: "file", path: "openspec/changes/add-export/proposal.md" },
        ]);
    });

    it("Branch without a change: refused, the reason says the branch adds no OpenSpec change, and nothing is posted", async () => {
        const { port, report } = await publishIn(pushedBranch(["src/retry.ts"]));
        expect(report.outcome).toBe("not-evaluable");
        expect(report.reasons.join("\n")).toContain(`${BRANCH} adds no OpenSpec change`);
        expect(posts(port.calls)).toEqual([]);
    });

    it("Branch adding more than one change: refused, the reason names one and two, one of them archived", async () => {
        const files = [...changeFiles("one"), ...changeFiles("two")];
        const { port, report } = await publishIn(pushedBranch(files, ["one"]));
        expect(report.outcome).toBe("not-evaluable");
        expect(report.reasons.join("\n")).toContain("more than one OpenSpec change");
        expect(report.reasons.join("\n")).toContain("one, two");
        expect(posts(port.calls)).toEqual([]);
    });

    it("keeps requiring an active change for an external review: an archived one refuses it", async () => {
        const branch = pushedBranch(changeFiles("add-export"), ["add-export"]);
        const { port, report } = await publishIn(branch, EXTERNAL);
        expect(report.outcome).toBe("not-evaluable");
        expect(report.reasons.join("\n")).toContain("adds no OpenSpec change");
        expect(posts(port.calls)).toEqual([]);
    });
});

// A QA attempt's record, its findings reported by `qa` and each naming the scenario that tried it.
const QA_ATTEMPT = "linear:DOT-121:qa:1" as AttemptId;
const STEPS = ["Open the login page", "Sign in with a revoked token"];

function qaFinding(overrides: Partial<FindingEntry> = {}): FindingEntry {
    return finding({
        id: "q1",
        reporters: [{ reviewer: "qa", ids: ["s3"] }],
        refutation: { outcome: "survived", reproduction: null },
        publication: { state: "fixed", commit: "def5678" },
        scenario: { id: "s3", verdict: "failed", steps: STEPS, commit: "abc1234" },
        ...overrides,
    });
}

const qaRound = async (entries: readonly RecordEntry[], port?: FakePort) =>
    setup({ id: QA_ATTEMPT, entries, ...(port !== undefined && { port }) });

// The code review's finding f4, passed on to QA, as its open thread T9 shows it.
const PASSED_ON = ROUND_ONE.find(({ id }) => id === "f4")!;
const passedOnThread = () => published("T9", ATTEMPT, PASSED_ON, false);
const PASSED_ON_URL = `${PR_URL}#discussion-T9-0`;

function answering(overrides: Partial<FindingEntry> = {}): FindingEntry {
    return qaFinding({
        id: "q5",
        title: PASSED_ON.title,
        thread: "T9",
        scenario: { id: "s5", verdict: "failed", steps: STEPS, commit: "abc1234" },
        ...overrides,
    });
}

async function answerPassedOn(entry: RecordEntry) {
    const port = fakePort({ threads: [passedOnThread()] });
    const harness = await qaRound([entry], port);
    const report = await publish(harness, QA_ATTEMPT);
    const target = port.threads.find(({ id }) => id === "T9");
    return { report, port, target, reply: lastBody(target) };
}

describe("runPublish: a QA publishes its findings as finding threads", () => {
    it("QA attempt published: the threads and replies are posted and read back, the receipt is written and no walkthrough is published", async () => {
        const harness = await qaRound(
            [qaFinding(), answering()],
            fakePort({ threads: [passedOnThread()] }),
        );
        const report = await publish(harness, QA_ATTEMPT);
        expect(report.outcome).toBe("advance");
        expect(report.threads.opened.map(({ finding: id }) => id)).toEqual(["q1"]);
        expect(report.threads.answered).toEqual([{ finding: "q5", url: PASSED_ON_URL }]);
        expect(report.receipt).toBe(join(harness.dir, PUBLISH_RECEIPT_FILE));
        expect(report.walkthrough).toEqual({
            outcome: "none",
            reason: "a QA attempt publishes no walkthrough",
        });
        expect(harness.walkthroughs).toEqual([]);
        expect(harness.fake.reviews[0]?.body.split("\n", 1)[0]).toBe("QA, round 1");
    });

    it("QA attempt: publish mode does not refuse it for its stage", async () => {
        const report = await publish(await qaRound([qaFinding()]), QA_ATTEMPT);
        expect(report.reasons).toEqual([]);
        expect(report.outcome).toBe("advance");
    });

    it("Finding fixed by a QA: resolved, the status names the fix and the trace holds the steps of s3", async () => {
        const harness = await qaRound([qaFinding()]);
        await publish(harness, QA_ATTEMPT);
        const opened = threadFor(harness.fake, "q1");
        const body = opened?.comments[0]?.body ?? "";
        expect(opened?.resolved).toBe(true);
        expect(body).toContain("Status: fixed in def5678");
        expect(body).toContain(
            "scenario s3 on abc1234: 1. Open the login page 2. Sign in with a revoked token",
        );
    });

    it("Blocked finding of a QA: published open, opening with issue (blocking):", async () => {
        const blocked = qaFinding({
            severity: "CRITICAL",
            title: "The acceptance criterion on revoked tokens is not met.",
            publication: { state: "blocked", reason: "The fix needs a decision on the API." },
        });
        const harness = await qaRound([blocked]);
        await publish(harness, QA_ATTEMPT);
        const opened = threadFor(harness.fake, "q1");
        expect(opened?.resolved).toBe(false);
        expect(opened?.comments[0]?.body.split("\n", 1)[0]).toBe(
            "issue (blocking): The acceptance criterion on revoked tokens is not met.",
        );
    });

    it("Finding with no line: anchored at file level to the change's proposal.md", async () => {
        const harness = await qaRound([qaFinding({ location: { scope: "change" } })]);
        await publish(harness, QA_ATTEMPT);
        expect(harness.fake.reviews[0]?.threads.map(({ anchor }) => anchor)).toEqual([
            { kind: "file", path: `openspec/changes/${REVIEWED_CHANGE}/proposal.md` },
        ]);
    });

    it("QA with no finding: no review is posted, the receipt is written and the exit is 0", async () => {
        const harness = await qaRound([]);
        const report = await publish(harness, QA_ATTEMPT);
        expect(posts(harness.fake.calls)).toEqual([]);
        expect(report.outcome).toBe("advance");
        expect(existsSync(join(harness.dir, PUBLISH_RECEIPT_FILE))).toBe(true);
    });
});

describe("runPublish: a pre-existing finding is published as deferred", () => {
    const preExisting = (publication: FindingEntry["publication"]) =>
        qaFinding({
            destination: "defer",
            publication,
            scenario: { id: "s4", verdict: "pre-existing", steps: STEPS, commit: "abc1234" },
        });

    it("Follow-up proposed: the thread is published open and its status line says pre-existing", async () => {
        const proposed = preExisting({ state: "deferred", proposedTitle: "Stop the retry loop" });
        const harness = await qaRound([proposed]);
        await publish(harness, QA_ATTEMPT);
        const opened = threadFor(harness.fake, "q1");
        expect(opened?.resolved).toBe(false);
        expect(opened?.comments[0]?.body).toContain(
            'Status: pre-existing, deferred: follow-up proposed, "Stop the retry loop"',
        );
    });

    it("Follow-up created: the thread is published resolved and its status holds pre-existing and the URL", async () => {
        const followUp = "https://linear.app/monolab/issue/DOT-201";
        const harness = await qaRound([preExisting({ state: "deferred", followUp })]);
        await publish(harness, QA_ATTEMPT);
        const opened = threadFor(harness.fake, "q1");
        expect(opened?.resolved).toBe(true);
        expect(opened?.comments[0]?.body).toContain(
            `Status: pre-existing, deferred to ${followUp}`,
        );
    });
});

describe("runPublish: a QA accounts for the threads addressed to it", () => {
    it("Thread with no entry: nothing is posted, the report names the thread's URL and the exit is 3", async () => {
        const port = fakePort({ threads: [passedOnThread()] });
        const report = await publish(await qaRound([qaFinding()], port), QA_ATTEMPT);
        expect(report.outcome).toBe("not-evaluable");
        expect(report.reasons).toEqual([
            `the thread ${PASSED_ON_URL} is addressed to QA and no entry of the record links to it: link the entry of the scenario that tried it`,
        ]);
        expect(posts(port.calls)).toEqual([]);
    });

    it("Copied for=qa marker: a stranger's thread needs no entry, and is left untouched", async () => {
        const copied = postedBy(passedOnThread(), { author: "mallory", association: "NONE" });
        const port = fakePort({ threads: [copied] });
        const report = await publish(await qaRound([qaFinding()], port), QA_ATTEMPT);
        expect(report.outcome).toBe("advance");
        expect(port.threads[0]).toEqual(copied);
    });

    it("Entry with no scenario: nothing is posted and the report names the entry and the field", async () => {
        const { scenario: _dropped, ...unnamed } = answering();
        const { report, port } = await answerPassedOn(unnamed);
        expect(report.reasons).toEqual([
            `$.entries[q5].scenario is missing: the entry linked to the thread ${PASSED_ON_URL}, addressed to QA, must name the scenario that tried it`,
        ]);
        expect(posts(port.calls)).toEqual([]);
    });

    it("refuses a flaky scenario's entry that names no proposed follow-up task, naming the entry", async () => {
        const flaky = answering({
            refutation: { outcome: "refuted", reproduction: null },
            publication: { state: "none" },
            scenario: { id: "s5", verdict: "flaky", steps: STEPS, commit: "abc1234" },
        });
        const { report, port } = await answerPassedOn(flaky);
        expect(report.outcome).toBe("not-evaluable");
        expect(report.reasons).toEqual([
            `$.entries[q5].scenario.followUp is missing: the entry linked to the thread ${PASSED_ON_URL}, addressed to QA, has the flaky scenario s5: name its proposed follow-up task, as qa.json's finding.followUp names it`,
        ]);
        expect(posts(port.calls)).toEqual([]);
    });

    it("Reply says how: the reply names s5, its verdict and def5678", async () => {
        const { reply } = await answerPassedOn(answering());
        expect(reply.split("\n").slice(0, 3)).toEqual([
            "Scenario s5: failed",
            "",
            "Status: fixed in def5678",
        ]);
    });
});

describe("runPublish: a QA resolves the threads addressed to it that it accounts for", () => {
    const refuted = answering({
        refutation: { outcome: "refuted", reproduction: null },
        publication: { state: "none" },
        reason: "Scenario s5 passed: the loop stops on a revoked token.",
        scenario: { id: "s5", verdict: "passed", steps: STEPS, commit: "abc1234" },
    });

    it("Passed-on finding that does not reproduce: one reply naming the scenario and its verdict, and resolved", async () => {
        const { report, target, reply } = await answerPassedOn(refuted);
        expect(target?.comments).toHaveLength(2);
        expect(reply.startsWith("Scenario s5: passed\n\n")).toBe(true);
        expect(target?.resolved).toBe(true);
        expect(report.threads.resolved).toEqual([{ finding: "q5", url: PASSED_ON_URL }]);
    });

    it("Passed-on finding fixed: a reply naming def5678, and resolved", async () => {
        const { target, reply } = await answerPassedOn(answering());
        expect(reply).toContain("Status: fixed in def5678");
        expect(target?.resolved).toBe(true);
    });

    it("Passed-on finding blocked: a reply, and the thread stays open", async () => {
        const blocked = answering({ publication: { state: "blocked", reason: "Needs the API." } });
        const { report, target, reply } = await answerPassedOn(blocked);
        expect(reply).toContain("Status: blocked: Needs the API.");
        expect(target?.resolved).toBe(false);
        expect(report.outcome).toBe("advance");
    });

    it("Passed-on finding whose scenario is flaky: one reply naming the scenario, flaky and the proposed follow-up task, and the thread stays open", async () => {
        const flaky = answering({
            refutation: { outcome: "refuted", reproduction: null },
            publication: { state: "none" },
            reason: "Scenario s5 failed once and passed three repeats.",
            scenario: {
                id: "s5",
                verdict: "flaky",
                steps: STEPS,
                commit: "abc1234",
                followUp: "Find why the revoked-token check fails now and then",
            },
        });
        const { report, target, reply } = await answerPassedOn(flaky);
        expect(report.outcome).toBe("advance");
        expect(target?.comments).toHaveLength(2);
        expect(reply.split("\n").slice(0, 3)).toEqual([
            "Scenario s5: flaky",
            "",
            'Status: flaky, deferred: follow-up proposed, "Find why the revoked-token check fails now and then"',
        ]);
        expect(target?.resolved).toBe(false);
        expect(report.threads.resolved).toEqual([]);
    });

    it("Passed-on finding deferred while its scenario ended flaky: the reply names the finding's proposed task, and the thread stays open", async () => {
        const deferred = answering({
            destination: "defer",
            publication: { state: "deferred", proposedTitle: "Report a busy port in one line" },
            scenario: {
                id: "s5",
                verdict: "flaky",
                steps: STEPS,
                commit: "abc1234",
                followUp: "Find why the revoked-token check fails now and then",
            },
        });
        const { report, target, reply } = await answerPassedOn(deferred);
        expect(report.outcome).toBe("advance");
        expect(reply.split("\n").slice(0, 3)).toEqual([
            "Scenario s5: flaky",
            "",
            'Status: deferred: follow-up proposed, "Report a busy port in one line"',
        ]);
        expect(target?.resolved).toBe(false);
    });

    it("Refuted entry of a QA linked to a thread addressed to QA: one reply with the outcome and the reason, and resolved", async () => {
        const { target, reply } = await answerPassedOn(refuted);
        expect(target?.comments).toHaveLength(2);
        expect(reply).toContain(
            "Status: not published (refuted): Scenario s5 passed: the loop stops on a revoked token.",
        );
        expect(target?.resolved).toBe(true);
    });

    it("resolves a thread addressed to QA whose linked finding is dismissed with a reason", async () => {
        const dismissed = answering({
            destination: "dismiss",
            refutation: { outcome: "not-refuted", reproduction: null },
            publication: { state: "none" },
            reason: "The project's style allows it.",
            scenario: { id: "s5", verdict: "passed", steps: STEPS, commit: "abc1234" },
        });
        const { report, target, reply } = await answerPassedOn(dismissed);
        expect(target?.comments).toHaveLength(2);
        expect(reply.split("\n").slice(0, 3)).toEqual([
            "Scenario s5: passed",
            "",
            "Status: not published (dismissed): The project's style allows it.",
        ]);
        expect(target?.resolved).toBe(true);
        expect(report.threads.resolved).toEqual([{ finding: "q5", url: PASSED_ON_URL }]);
    });

    it("leaves open a thread addressed to QA whose linked entry is a doubt", async () => {
        const settled = doubt({
            id: "q6",
            reporters: [{ reviewer: "qa", ids: ["s5"] }],
            thread: "T9",
            destination: "settled",
            reason: "Scenario s5 passed: the definition answers it.",
            scenario: { id: "s5", verdict: "passed", steps: STEPS, commit: "abc1234" },
        });
        const { report, target, reply } = await answerPassedOn(settled);
        expect(report.outcome).toBe("advance");
        expect(target?.comments).toHaveLength(2);
        expect(reply.split("\n").slice(0, 3)).toEqual([
            "Scenario s5: passed",
            "",
            "Status: not published (settled): Scenario s5 passed: the definition answers it.",
        ]);
        expect(target?.resolved).toBe(false);
        expect(report.threads.resolved).toEqual([]);
    });
});

describe("runPublish: a QA passes no finding on", () => {
    it("Passed on by a QA: nothing is posted, the report names the entry and the destination and the exit is 3", async () => {
        const passing = qaFinding({
            destination: "pass-on",
            refutation: { outcome: "not-refuted", reproduction: null },
            publication: { state: "passed-on", stage: "external-review" },
        });
        const harness = await qaRound([passing]);
        const report = await publish(harness, QA_ATTEMPT);
        expect(report.outcome).toBe("not-evaluable");
        expect(report.reasons[0]).toContain(
            "$.entries[q1] passes its finding on to external-review: a QA passes no finding on",
        );
        expect(posts(harness.fake.calls)).toEqual([]);
    });

    it("Doubt about a failed scenario: nothing is posted, the report names the entry and the scenario and the exit is 3", async () => {
        const asking = doubt({
            id: "q2",
            reporters: [{ reviewer: "qa", ids: [] }],
            destination: "publish",
            scenario: { id: "s6", verdict: "failed", steps: STEPS, commit: "abc1234" },
        });
        const harness = await qaRound([asking]);
        const report = await publish(harness, QA_ATTEMPT);
        expect(report.outcome).toBe("not-evaluable");
        expect(report.reasons[0]).toContain(
            "$.entries[q2] is a doubt about the failed scenario s6: a failed scenario is a finding, never a doubt",
        );
        expect(posts(harness.fake.calls)).toEqual([]);
    });
});

describe("runPublish: a QA defers a finding only after its scenario passed", () => {
    const deferred = (scenario: FindingEntry["scenario"]) =>
        qaFinding({
            id: "q7",
            severity: "SUGGESTION",
            label: "suggestion",
            destination: "defer",
            publication: { state: "deferred", proposedTitle: "Report a busy port in one line" },
            ...(scenario !== undefined && { scenario }),
        });

    it("Deferred with a passed scenario: its thread is published open as deferred and the exit is 0", async () => {
        const passed = deferred({ id: "s7", verdict: "passed", steps: STEPS, commit: "abc1234" });
        const harness = await qaRound([passed]);
        const report = await publish(harness, QA_ATTEMPT);
        expect(report.outcome).toBe("advance");
        const opened = threadFor(harness.fake, "q7");
        expect(opened?.resolved).toBe(false);
        expect(opened?.comments[0]?.body).toContain(
            'Status: deferred: follow-up proposed, "Report a busy port in one line"',
        );
    });

    it("Deferred with a flaky scenario: its thread is published open as deferred and the exit is 0", async () => {
        const flaky = deferred({ id: "s8", verdict: "flaky", steps: STEPS, commit: "abc1234" });
        const harness = await qaRound([flaky]);
        const report = await publish(harness, QA_ATTEMPT);
        expect(report.outcome).toBe("advance");
        const opened = threadFor(harness.fake, "q7");
        expect(opened?.resolved).toBe(false);
        expect(opened?.comments[0]?.body).toContain(
            'Status: deferred: follow-up proposed, "Report a busy port in one line"',
        );
    });

    it("Deferred with a failed scenario: nothing is posted, the report names the entry and the scenario and the exit is 3", async () => {
        const failed = deferred({ id: "s6", verdict: "failed", steps: STEPS, commit: "abc1234" });
        const harness = await qaRound([failed]);
        const report = await publish(harness, QA_ATTEMPT);
        expect(report.outcome).toBe("not-evaluable");
        expect(report.reasons[0]).toContain(
            "$.entries[q7] is deferred, but its scenario s6 ended failed: a QA defers a surviving finding only when its scenario ended passed, flaky or pre-existing; fix it or block on it",
        );
        expect(posts(harness.fake.calls)).toEqual([]);
    });

    it("Deferred with no scenario: nothing is posted, the report names the entry and the exit is 3", async () => {
        const { scenario: _dropped, ...unnamed } = deferred(undefined);
        const harness = await qaRound([unnamed]);
        const report = await publish(harness, QA_ATTEMPT);
        expect(report.outcome).toBe("not-evaluable");
        expect(report.reasons[0]).toContain("$.entries[q7] is deferred and names no scenario");
        expect(posts(harness.fake.calls)).toEqual([]);
    });
});

describe("renderPublishText", () => {
    it("lists the posts, the walkthrough and the receipt", async () => {
        const harness = await setup();
        const report: PublishReport = await publish(harness);
        expect(report.schema).toBe(PUBLISH_SCHEMA);
        const text = renderPublishText(report);
        expect(text).toContain("outcome: advance");
        expect(text).toContain("threads opened:\n  - f1: ");
        expect(text).toContain("exact matches: none");
        expect(text).toContain(`round 1: ${PR_URL}#pullrequestreview-1`);
        expect(text).toContain("walkthrough: saved");
        expect(text).toContain(`receipt: ${join(harness.dir, PUBLISH_RECEIPT_FILE)}`);
    });
});
