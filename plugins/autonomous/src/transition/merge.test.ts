// The merge as the seventh transition: transition mode's merge question, the answers merge@<head>
// and later, and the logbook entry of a merge (spec ready-to-merge-stage; design D1, D4, D5, D6, D8).

import { readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { attemptId, type TaskRef } from "../attempts/record.ts";
import { attemptDir, logbookReceiptPath, transitionedPath } from "../attempts/state.ts";
import type { AutonomousConfig } from "../config.ts";
import type { ExecResult } from "../exec.ts";
import { config, task, trackers } from "../label-triage/test-fixtures.ts";
import type { Tracker, Trackers } from "../label-triage/trackers/tracker.ts";
import { logbookMarker } from "../logbook/marker.ts";
import type {
    CheckRun,
    PullRequestComment,
    PullRequestLifecycle,
    PullRequests,
    ReviewThread,
} from "../pull-request/port.ts";
import { answerMerge } from "../merge/apply.ts";
import { conversationComment } from "../qa-comment/test-fixtures.ts";
import { exitCodeFor } from "../report.ts";
import type { Result } from "../result.ts";
import { ALL_PASSED, comment, CONFIG, prState, run, thread } from "../review-bots/test-fixtures.ts";
import type { AnswerRecord } from "../runner.ts";
import { transitionHandler } from "./answer.ts";
import type { GuardTools } from "./guards.ts";
import { runTransition, transitionQuestionId } from "./mode.ts";
import {
    fakeLabels,
    labelOperations,
    stateWithWorkspace,
    type FakeLabels,
} from "./test-fixtures.ts";
import { readTransitioned } from "./transitioned.ts";

const REF: TaskRef = { source: "linear", id: "DOT-121" };
const ID = transitionQuestionId(REF);
const HEAD = "4f2a9c1e0b7d3a5f6c8e9d1b2a3c4d5e6f708192";
const NUMBER = 130;
const URL = "https://github.com/demo/repo/pull/130";
const STARTED = new Date("2026-11-29T09:00:00.000Z");
const ANSWERED = new Date("2026-11-29T10:15:00.000Z");
const ATTEMPT = attemptId(REF, "ready-to-merge", 1);
const NO_STATE = join(tmpdir(), "autonomous-merge-no-state");

const ok = async <T>(value: T): Promise<Result<T>> => Promise.resolve({ ok: true, value });
const fail = async (error: string): Promise<{ ok: false; error: string }> =>
    Promise.resolve({ ok: false, error });
const noWait = async () => Promise.resolve();

interface Task {
    labels?: string[];
    bug?: boolean;
    closeErrors?: number; // the first closes that fail
}

// A Linear task that really closes and loses its label, logging each write.
function fakeTracker(calls: string[], given: Task = {}): { trackers: Trackers; now: () => string } {
    const state = {
        closed: false,
        labels: given.labels ?? ["personal", "AFK", "ready-to-merge"],
        closeErrors: given.closeErrors ?? 0,
    };
    const base = trackers([], { linear: [task("linear", REF.id, state.labels)] });
    const tracker: Tracker = {
        ...base.linear,
        readTask: async (id) =>
            Promise.resolve({
                ok: true,
                value: task("linear", id, [...state.labels], {
                    title: "Ready to merge stage",
                    closed: state.closed,
                    bug: given.bug ?? false,
                }),
            }),
        closeTask: async (id) => {
            calls.push(`closeTask ${id}`);
            if (state.closeErrors > 0) {
                state.closeErrors -= 1;
                return fail("linear: network unreachable");
            }
            state.closed = true;
            return ok(undefined);
        },
        addLabel: async (id, label) => {
            calls.push(`addLabel ${id} ${label}`);
            state.labels.push(label);
            return ok(undefined);
        },
        removeLabel: async (id, label) => {
            calls.push(`removeLabel ${id} ${label}`);
            state.labels = state.labels.filter((name) => name !== label);
            return ok(undefined);
        },
    };
    const now = () => `${state.closed ? "closed" : "open"} [${state.labels.join(", ")}]`;
    return { trackers: { ...base, linear: tracker }, now };
}

interface GitHub {
    lifecycle?: PullRequestLifecycle;
    head?: string;
    runs?: CheckRun[];
    threads?: ReviewThread[];
    mergeError?: string;
    commentError?: string;
    comments?: string[]; // already there, posted by the runner
    others?: PullRequestComment[]; // already there after them, by anyone
    added?: string; // what the branch adds under openspec/changes/
    tasks?: string; // its tasks.md
    mergeSetsTo?: PullRequestLifecycle; // what the merge leaves the pull request reading
    labels?: FakeLabels;
    stateErrorAfterMerge?: string; // reading the pull request back after the merge fails
}

// A pull request whose merge really merges it, and git answering the change reading.
function fakeGitHub(
    calls: string[],
    given: GitHub = {},
): { tools: GuardTools; comments: string[] } {
    let lifecycle = given.lifecycle ?? "OPEN";
    let isMerged = false;
    const comments = [...(given.comments ?? [])];
    const head = given.head ?? HEAD;
    const pullRequests = {
        defaultBranch: async () => ok("main"),
        findAny: async () => ok({ number: NUMBER, url: URL, title: "t", state: lifecycle }),
        state: async () =>
            isMerged && given.stateErrorAfterMerge !== undefined
                ? fail(given.stateErrorAfterMerge)
                : ok(prState({ state: lifecycle, head: { sha: head, committedAt: "" } })),
        checkRuns: async () => ok(given.runs ?? ALL_PASSED),
        checkSuites: async () => ok([]),
        threads: async () => ok(given.threads ?? []),
        merge: async (number: number, { method, head: sha }: { method: string; head: string }) => {
            calls.push(`pr merge ${number} --${method} --match-head-commit ${sha}`);
            if (given.mergeError !== undefined) {
                return fail(given.mergeError);
            }
            isMerged = true;
            lifecycle = given.mergeSetsTo ?? "MERGED";
            return ok(undefined);
        },
        commentRecords: async () =>
            ok([...comments.map((body) => conversationComment(body)), ...(given.others ?? [])]),
        comment: async (number: number, file: string) => {
            calls.push(`pr comment ${number}`);
            if (given.commentError !== undefined) {
                return fail(given.commentError);
            }
            comments.push(readFileSync(file, "utf8"));
            return ok(undefined);
        },
        ...labelOperations(given.labels ?? fakeLabels()),
    } as Partial<PullRequests> as PullRequests;
    const git = async (args: string[]): Promise<ExecResult> => {
        const [verb] = args.slice(2);
        const stdout = verb === "show" ? (given.tasks ?? "") : (given.added ?? "");
        return Promise.resolve({ ok: true, stdout });
    };
    const tools: GuardTools = {
        git,
        openspecIn: () => async () => Promise.resolve({ ok: false, error: "unused" }),
        pullRequests: () => pullRequests,
        bots: CONFIG.bots,
    };
    return { tools, comments };
}

const kept: string[] = [];

afterEach(() => {
    for (const directory of kept.splice(0)) {
        rmSync(directory, { recursive: true, force: true });
    }
});

// The task's open ready-to-merge attempt, with no persistence receipt: the stage persists nothing.
async function openAttempt(): Promise<string> {
    const { state, workspace } = await stateWithWorkspace(REF, {
        id: ATTEMPT,
        stage: "ready-to-merge",
        attempt: 1,
        state: "started",
        agentArgs: ["--model", "sonnet", "--effort", "low"],
        history: [
            { state: "pending", at: "2026-11-29T10:04:00.000Z" },
            { state: "created", at: "2026-11-29T10:04:30.000Z" },
            { state: "started", at: "2026-11-29T10:05:00.000Z" },
        ],
    });
    kept.push(state, workspace);
    return state;
}

// A completed attempt of another stage: the workspace is known, no attempt is open.
async function noOpenAttempt(): Promise<string> {
    const { state, workspace } = await stateWithWorkspace(REF);
    kept.push(state, workspace);
    return state;
}

async function answering(
    state: string,
    given: { trackers: Trackers; tools: GuardTools; configured?: AutonomousConfig },
    value: string,
): Promise<AnswerRecord> {
    const handler = transitionHandler(state, given.tools, noWait, () => ANSWERED);
    const [record] = await handler.answer([{ id: ID, values: [value] }], {
        config: given.configured ?? config(),
        trackers: given.trackers,
    });
    if (record === undefined) {
        throw new Error("no record");
    }
    return record;
}

async function transitioning(
    state: string,
    given: { trackers: Trackers; tools: GuardTools },
    from?: "ready-to-merge" | "external-review",
) {
    const dependencies = { config: config(), trackers: given.trackers, state, ...given.tools };
    return runTransition(REF, dependencies, STARTED, from);
}

const MERGE = `merge@${HEAD}`;
const MERGE_CALL = `pr merge ${NUMBER} --squash --match-head-commit ${HEAD}`;
const merges = (calls: string[]) => calls.filter((call) => call.startsWith("pr merge"));

describe("transition mode: the merge question", () => {
    it("Task in ready-to-merge: a HITL task whose guards hold gets the merge question, nothing is written, exit 0", async () => {
        const calls: string[] = [];
        const tracker = fakeTracker(calls, { labels: ["personal", "HITL", "ready-to-merge"] });
        const { tools } = fakeGitHub(calls);
        const report = await transitioning(await openAttempt(), { ...tracker, tools });
        const [question] = report.handoff?.questions ?? [];
        expect(question).toMatchObject({
            id: ID,
            step: "transition",
            header: "DOT-121",
            multiSelect: false,
        });
        expect(question?.options.map(({ label, value }) => [label, value])).toEqual([
            ["Merge", MERGE],
            ["Later", "later"],
        ]);
        expect(report.applied).toBe(false);
        expect(calls).toEqual([]);
        expect(exitCodeFor(report.outcome)).toBe(0);
    });

    it("AFK task in ready-to-merge: the merge question is handed off, nothing is merged, exit 0", async () => {
        const calls: string[] = [];
        const tracker = fakeTracker(calls);
        const { tools } = fakeGitHub(calls);
        const report = await transitioning(await openAttempt(), { ...tracker, tools });
        expect(report.handoff?.questions[0]?.options[0]?.value).toBe(MERGE);
        expect(merges(calls)).toEqual([]);
        expect(tracker.now()).toBe("open [personal, AFK, ready-to-merge]");
        expect(exitCodeFor(report.outcome)).toBe(0);
    });

    it("AFK task (leaving ready-to-merge always needs an answer): nothing is merged and the merge question is handed off", async () => {
        const calls: string[] = [];
        const tracker = fakeTracker(calls, { labels: ["work", "AFK", "ready-to-merge"] });
        const { tools } = fakeGitHub(calls);
        const report = await transitioning(await openAttempt(), { ...tracker, tools });
        expect(report.handoff?.questions).toHaveLength(1);
        expect(calls).toEqual([]);
    });

    it("Task in ready-to-merge that cannot be merged: the report names the unresolved thread, no handoff, exit 3", async () => {
        const calls: string[] = [];
        const open = thread([comment("someone", "Rename this.")], { path: "src/a.ts", line: 12 });
        const { tools } = fakeGitHub(calls, { threads: [open] });
        const report = await transitioning(await openAttempt(), { ...fakeTracker(calls), tools });
        expect(report.handoff).toBeUndefined();
        expect(report.reasons).toHaveLength(1);
        expect(report.reasons[0]).toContain("1 unresolved review thread, the first on src/a.ts:12");
        expect(exitCodeFor(report.outcome)).toBe(3);
    });

    it("What the prerequisites read reaches the question: the change and its unchecked tasks are in it", async () => {
        const calls: string[] = [];
        const { tools } = fakeGitHub(calls, {
            added: "openspec/changes/add-ready-to-merge-stage/tasks.md\n",
            tasks: "# Tasks\n\n- [x] 1.1 Done\n- [ ] 9.1 Write the README\n- [ ] 10.3 Real merge\n",
        });
        const report = await transitioning(await openAttempt(), { ...fakeTracker(calls), tools });
        expect(report.handoff?.questions[0]?.question.split("\n").slice(1)).toEqual([
            `Pull request: ${URL}`,
            `Head commit: ${HEAD}`,
            "Labels: [personal, AFK, ready-to-merge]",
            "OpenSpec change add-ready-to-merge-stage: not archived",
            "2 unchecked tasks:",
            "  - 9.1 Write the README",
            "  - 10.3 Real merge",
        ]);
    });

    it("From names the stage the task is in: --from ready-to-merge asks as without it", async () => {
        const calls: string[] = [];
        const { tools } = fakeGitHub(calls);
        const report = await transitioning(
            await openAttempt(),
            { ...fakeTracker(calls), tools },
            "ready-to-merge",
        );
        expect(report.handoff?.questions).toHaveLength(1);
        expect(exitCodeFor(report.outcome)).toBe(0);
    });

    it("--from external-review on a task in ready-to-merge: reported with its labels, nothing asked", async () => {
        const calls: string[] = [];
        const { tools } = fakeGitHub(calls);
        const report = await transitioning(
            await openAttempt(),
            { ...fakeTracker(calls), tools },
            "external-review",
        );
        expect(report.reasons).toEqual([
            "linear DOT-121 is in ready-to-merge, not external-review (labels [personal, AFK, ready-to-merge])",
        ]);
        expect(exitCodeFor(report.outcome)).toBe(3);
    });

    it("a pull request already merged is reported, with no question, exit 3", async () => {
        const calls: string[] = [];
        const { tools } = fakeGitHub(calls, { lifecycle: "MERGED" });
        const report = await transitioning(await openAttempt(), { ...fakeTracker(calls), tools });
        expect(report.handoff).toBeUndefined();
        expect(report.reasons[0]).toMatch(/^pull request #130 of .+ is already merged$/);
        expect(exitCodeFor(report.outcome)).toBe(3);
    });

    it("a task with no attempt on this machine has no branch to check: reported, exit 3", async () => {
        const calls: string[] = [];
        const { tools } = fakeGitHub(calls);
        const report = await transitioning(NO_STATE, { ...fakeTracker(calls), tools });
        expect(report.reasons).toEqual(["there is no workspace to check: the task has no attempt"]);
        expect(exitCodeFor(report.outcome)).toBe(3);
    });
});

describe("transition answers: merging", () => {
    it("Merge answered: applied, the pull request is merged by squash, the task is closed and carries no ready-to-merge", async () => {
        const calls: string[] = [];
        const tracker = fakeTracker(calls);
        const { tools } = fakeGitHub(calls);
        const record = await answering(await openAttempt(), { ...tracker, tools }, MERGE);
        expect(record.status).toBe("applied");
        expect(record.detail).toBe(
            `merged pull request #130 by squash on ${HEAD}; closed linear DOT-121 and removed ready-to-merge, read back`,
        );
        expect(calls.slice(0, 3)).toEqual([
            MERGE_CALL,
            "closeTask DOT-121",
            "removeLabel DOT-121 ready-to-merge",
        ]);
        expect(tracker.now()).toBe("closed [personal, AFK]");
    });

    it("Merged (a transition replaces the stage): no stage label is added and ready-to-merge is removed", async () => {
        const calls: string[] = [];
        const tracker = fakeTracker(calls);
        const { tools } = fakeGitHub(calls);
        await answering(await openAttempt(), { ...tracker, tools }, MERGE);
        expect(calls.filter((call) => call.startsWith("addLabel"))).toEqual([]);
        expect(calls.filter((call) => call.startsWith("removeLabel"))).toEqual([
            "removeLabel DOT-121 ready-to-merge",
        ]);
    });

    it("merges by the configured method", async () => {
        const calls: string[] = [];
        const { tools } = fakeGitHub(calls);
        const configured = {
            ...config(),
            merge: { method: "rebase" as const, askAgainIterations: 10 },
        };
        await answering(await openAttempt(), { ...fakeTracker(calls), tools, configured }, MERGE);
        expect(merges(calls)).toEqual([`pr merge 130 --rebase --match-head-commit ${HEAD}`]);
    });

    it("records the answer in the open attempt, by a human, at the answer's time", async () => {
        const calls: string[] = [];
        const state = await openAttempt();
        const { tools } = fakeGitHub(calls);
        await answering(state, { ...fakeTracker(calls), tools }, MERGE);
        const read = await readTransitioned(attemptDir(state, ATTEMPT));
        expect(read.ok && read.value).toMatchObject({
            answer: [MERGE],
            at: ANSWERED.toISOString(),
            by: "human",
        });
    });

    it("Head moved since the question: nothing is merged, failed, and the reason names both commits", async () => {
        const calls: string[] = [];
        const tracker = fakeTracker(calls);
        const { tools } = fakeGitHub(calls, { head: "9d0e1b7" });
        const record = await answering(await openAttempt(), { ...tracker, tools }, MERGE);
        expect(record).toMatchObject({
            status: "failed",
            detail: `the head commit of pull request #130 is now 9d0e1b7, not ${HEAD} as asked: nothing was merged`,
        });
        expect(merges(calls)).toEqual([]);
        expect(tracker.now()).toBe("open [personal, AFK, ready-to-merge]");
    });

    it("Guard failed since the question: nothing is merged, failed with the check's name, the task keeps ready-to-merge", async () => {
        const calls: string[] = [];
        const tracker = fakeTracker(calls);
        const runs = [...ALL_PASSED, run("Lint", { conclusion: "failure" })];
        const { tools } = fakeGitHub(calls, { runs });
        const record = await answering(await openAttempt(), { ...tracker, tools }, MERGE);
        expect(record).toMatchObject({
            status: "failed",
            detail: `the check Lint concluded failure on ${HEAD}`,
        });
        expect(merges(calls)).toEqual([]);
        expect(tracker.now()).toBe("open [personal, AFK, ready-to-merge]");
    });

    it("GitHub refuses the merge: the task keeps ready-to-merge and stays open, failed with the error", async () => {
        const calls: string[] = [];
        const tracker = fakeTracker(calls);
        const { tools } = fakeGitHub(calls, {
            mergeError: "gh pr merge: Head branch was modified",
        });
        const record = await answering(await openAttempt(), { ...tracker, tools }, MERGE);
        expect(record).toMatchObject({
            status: "failed",
            detail: "merging pull request #130 by squash: gh pr merge: Head branch was modified",
        });
        expect(tracker.now()).toBe("open [personal, AFK, ready-to-merge]");
    });

    it("the pull request still reads OPEN after the merge: failed, and the task is neither closed nor stripped of ready-to-merge", async () => {
        const calls: string[] = [];
        const tracker = fakeTracker(calls);
        const { tools } = fakeGitHub(calls, { mergeSetsTo: "OPEN" });
        const record = await answering(await openAttempt(), { ...tracker, tools }, "merge@4f2a9c1");
        expect(record.status).toBe("failed");
        expect(record.detail).toBe(
            "pull request #130 reads OPEN, not MERGED, after the merge (read 6 times over 30 s)",
        );
        expect(tracker.now()).toBe("open [personal, AFK, ready-to-merge]");
    });

    it("reading the pull request back fails: failed, and the task is not closed", async () => {
        const calls: string[] = [];
        const tracker = fakeTracker(calls);
        const { tools } = fakeGitHub(calls, { stateErrorAfterMerge: "gh: HTTP 502" });
        const record = await answering(await openAttempt(), { ...tracker, tools }, "merge@4f2a9c1");
        expect(record.status).toBe("failed");
        expect(record.detail).toBe("reading pull request #130 back after the merge: gh: HTTP 502");
        expect(tracker.now()).toBe("open [personal, AFK, ready-to-merge]");
    });

    it("Merge refused (a transition replaces the stage): the task still carries ready-to-merge", async () => {
        const calls: string[] = [];
        const tracker = fakeTracker(calls);
        const { tools } = fakeGitHub(calls, { mergeError: "merge conflict" });
        await answering(await openAttempt(), { ...tracker, tools }, MERGE);
        expect(calls.filter((call) => !call.startsWith("pr merge"))).toEqual([]);
        expect(tracker.now()).toContain("ready-to-merge");
    });

    it("Task left open after the merge: answered again, nothing is merged again, the task is closed without ready-to-merge, applied", async () => {
        const calls: string[] = [];
        const tracker = fakeTracker(calls, { closeErrors: 1 });
        const { tools } = fakeGitHub(calls);
        const state = await openAttempt();
        const first = await answering(state, { ...tracker, tools }, MERGE);
        expect(first.status).toBe("failed");
        expect(first.detail).toBe(
            "pull request #130 is merged, but closing DOT-121: linear: network unreachable; answering again finishes the task",
        );
        expect(tracker.now()).toBe("open [personal, AFK, ready-to-merge]");
        const second = await answering(state, { ...tracker, tools }, MERGE);
        expect(second.status).toBe("applied");
        expect(second.detail).toBe(
            "pull request #130 was already merged; closed linear DOT-121 and removed ready-to-merge, read back",
        );
        expect(merges(calls)).toEqual([MERGE_CALL]);
        expect(tracker.now()).toBe("closed [personal, AFK]");
    });

    it("Stage value answered for a merge: wrap-up is rejected and nothing is written", async () => {
        const calls: string[] = [];
        const tracker = fakeTracker(calls);
        const { tools } = fakeGitHub(calls);
        const record = await answering(await openAttempt(), { ...tracker, tools }, "wrap-up");
        expect(record).toMatchObject({
            status: "rejected",
            detail: "invalid for the merge: expected merge@<head> or later",
        });
        expect(calls).toEqual([]);
    });

    it("a merge answer for a task that has moved on is skipped", async () => {
        const calls: string[] = [];
        const tracker = fakeTracker(calls, { labels: ["personal", "AFK", "external-review"] });
        const { tools } = fakeGitHub(calls);
        const record = await answering(await openAttempt(), { ...tracker, tools }, MERGE);
        expect(record).toMatchObject({
            status: "skipped",
            detail: "already moved on: stage [external-review]",
        });
        expect(calls).toEqual([]);
    });

    it("control: merge@<full head> is applied with these fakes", async () => {
        const calls: string[] = [];
        const tracker = fakeTracker(calls);
        const { tools } = fakeGitHub(calls, { head: HEAD });
        const record = await answering(await openAttempt(), { ...tracker, tools }, `merge@${HEAD}`);
        expect(record.status).toBe("applied");
    });

    it("merge@<7-digit abbreviation of the head> merges the pull request whose full head it abbreviates", async () => {
        const calls: string[] = [];
        const tracker = fakeTracker(calls);
        const { tools } = fakeGitHub(calls, { head: HEAD });
        const record = await answering(
            await openAttempt(),
            { ...tracker, tools },
            `merge@${HEAD.slice(0, 7)}`,
        );
        expect(record.detail).not.toContain("is now");
        expect(record.status).toBe("applied");
    });

    it("an abbreviated head is merged with GitHub's full sha as --match-head-commit", async () => {
        const calls: string[] = [];
        const { tools } = fakeGitHub(calls);
        await answering(
            await openAttempt(),
            { ...fakeTracker(calls), tools },
            `merge@${HEAD.slice(0, 7)}`,
        );
        expect(merges(calls)).toEqual([MERGE_CALL]);
    });

    it("a malformed merge value is rejected", async () => {
        const calls: string[] = [];
        const { tools } = fakeGitHub(calls);
        const record = await answering(
            await openAttempt(),
            { ...fakeTracker(calls), tools },
            "merge@HEAD",
        );
        expect(record.status).toBe("rejected");
    });
});

describe("transition answers: Later", () => {
    it("Later with an open attempt: applied, the record holds later with its time, the labels are unchanged", async () => {
        const calls: string[] = [];
        const state = await openAttempt();
        const tracker = fakeTracker(calls);
        const { tools, comments } = fakeGitHub(calls);
        const record = await answering(state, { ...tracker, tools }, "later");
        expect(record).toMatchObject({
            status: "applied",
            detail: "later: nothing merged, linear DOT-121 keeps ready-to-merge",
        });
        expect(
            JSON.parse(readFileSync(transitionedPath(attemptDir(state, ATTEMPT)), "utf8")),
        ).toEqual({
            schema: "autonomous.transitioned.v1",
            answer: ["later"],
            at: ANSWERED.toISOString(),
            by: "human",
        });
        expect(calls).toEqual([]);
        expect(comments).toEqual([]);
        expect(tracker.now()).toBe("open [personal, AFK, ready-to-merge]");
    });

    it("Later with no open attempt: applied and nothing recorded", async () => {
        const calls: string[] = [];
        const state = await noOpenAttempt();
        const { tools } = fakeGitHub(calls);
        const record = await answering(state, { ...fakeTracker(calls), tools }, "later");
        expect(record.status).toBe("applied");
        expect(calls).toEqual([]);
        const read = await readTransitioned(
            attemptDir(state, `${REF.source}:${REF.id}:implement:1`),
        );
        expect(read).toEqual({ ok: true, value: null });
    });

    it("HITL task not merged: Later keeps ready-to-merge and nothing is merged", async () => {
        const calls: string[] = [];
        const tracker = fakeTracker(calls, { labels: ["personal", "HITL", "ready-to-merge"] });
        const { tools } = fakeGitHub(calls);
        await answering(await openAttempt(), { ...tracker, tools }, "later");
        expect(merges(calls)).toEqual([]);
        expect(tracker.now()).toBe("open [personal, HITL, ready-to-merge]");
    });
});

describe("The merge leaves a logbook entry", () => {
    it("Entry after the merge: one more comment with the stage, the attempt, the time of the answer, the head commit and squash", async () => {
        const calls: string[] = [];
        const state = await openAttempt();
        const { tools, comments } = fakeGitHub(calls);
        const record = await answering(state, { ...fakeTracker(calls), tools }, MERGE);
        expect(record.status).toBe("applied");
        expect(comments).toEqual([
            [
                logbookMarker(ATTEMPT),
                "### 🌴🚢 ready-to-merge · attempt 1",
                "",
                "`AFK` · `--model sonnet --effort low` · 2026-11-29 10:05 → 10:15 UTC (10 min) · no commits",
                "",
                `Merged by \`squash\` on a human's answer at 2026-11-29 10:15 UTC, on the head commit \`${HEAD}\`.`,
                "",
            ].join("\n"),
        ]);
        expect(
            JSON.parse(readFileSync(logbookReceiptPath(attemptDir(state, ATTEMPT)), "utf8")),
        ).toEqual({
            schema: "autonomous.logged.v1",
            attempt: ATTEMPT,
            pullRequest: { number: NUMBER, url: URL },
            at: ANSWERED.toISOString(),
        });
    });

    it("marks the entry of a task with no autonomy label ❔", async () => {
        const calls: string[] = [];
        const { tools, comments } = fakeGitHub(calls);
        const tracker = fakeTracker(calls, { labels: ["personal", "ready-to-merge"] });
        await answering(await openAttempt(), { ...tracker, tools }, MERGE);
        expect(comments[0]?.split("\n", 2)[1]).toBe("### ❔🚢 ready-to-merge · attempt 1");
    });

    it("Entry cannot be published: the answer is applied and the report carries the failure as a note", async () => {
        const calls: string[] = [];
        const { tools } = fakeGitHub(calls, { commentError: "gh pr comment: HTTP 502" });
        const record = await answering(
            await openAttempt(),
            { ...fakeTracker(calls), tools },
            MERGE,
        );
        expect(record.status).toBe("applied");
        expect(record.detail).toContain(
            "; the logbook entry of the merge was not published: gh pr comment: HTTP 502",
        );
    });

    it("Later: no comment is added to the pull request", async () => {
        const calls: string[] = [];
        const { tools, comments } = fakeGitHub(calls);
        await answering(await openAttempt(), { ...fakeTracker(calls), tools }, "later");
        expect(comments).toEqual([]);
        expect(calls).not.toContain(`pr comment ${NUMBER}`);
    });

    it("a repeated answer posts nothing twice: an entry carrying the attempt's marker is not posted again", async () => {
        const calls: string[] = [];
        const existing = `${logbookMarker(ATTEMPT)}\n### 🚢 ready-to-merge · attempt 1\n`;
        const { tools, comments } = fakeGitHub(calls, { comments: [existing] });
        const record = await answering(
            await openAttempt(),
            { ...fakeTracker(calls), tools },
            MERGE,
        );
        expect(record.status).toBe("applied");
        expect(comments).toEqual([existing]);
        expect(calls).not.toContain(`pr comment ${NUMBER}`);
    });

    it.each([
        ["a stranger", { author: "eve", association: "NONE" }],
        ["a review bot", { author: "coderabbitai", isOwn: true }],
    ])("the entry is posted over an entry marker copied by %s", async (_who, writer) => {
        const calls: string[] = [];
        const others = [conversationComment(`${logbookMarker(ATTEMPT)}\n### entry\n`, writer)];
        const { tools, comments } = fakeGitHub(calls, { others });
        const record = await answering(
            await openAttempt(),
            { ...fakeTracker(calls), tools },
            MERGE,
        );
        expect(record.status).toBe("applied");
        expect(comments).toHaveLength(1);
        expect(comments[0]).toContain(logbookMarker(ATTEMPT));
    });

    it("the entry of its own account without access is not posted again", async () => {
        const calls: string[] = [];
        const writer = { association: "CONTRIBUTOR", isOwn: true };
        const others = [conversationComment(`${logbookMarker(ATTEMPT)}\n### entry\n`, writer)];
        const { tools, comments } = fakeGitHub(calls, { others });
        const record = await answering(
            await openAttempt(),
            { ...fakeTracker(calls), tools },
            MERGE,
        );
        expect(record.status).toBe("applied");
        expect(comments).toEqual([]);
    });

    it("a repeated answer after the merge is skipped and posts nothing", async () => {
        const calls: string[] = [];
        const state = await openAttempt();
        const tracker = fakeTracker(calls);
        const { tools, comments } = fakeGitHub(calls);
        await answering(state, { ...tracker, tools }, MERGE);
        const again = await answering(state, { ...tracker, tools }, MERGE);
        expect(again.status).toBe("skipped");
        expect(comments).toHaveLength(1);
    });

    it("with no open attempt the entry has no header and no marker", async () => {
        const calls: string[] = [];
        const { tools, comments } = fakeGitHub(calls);
        const record = await answering(
            await noOpenAttempt(),
            { ...fakeTracker(calls), tools },
            MERGE,
        );
        expect(record.status).toBe("applied");
        expect(comments).toEqual([
            `Merged by \`squash\` on a human's answer at 2026-11-29 10:15 UTC, on the head commit \`${HEAD}\`.\n`,
        ]);
    });

    it("control: the run's own merge entry names the configured method", async () => {
        const calls: string[] = [];
        const { tools, comments } = fakeGitHub(calls);
        const configured = {
            ...config(),
            merge: { method: "rebase" as const, askAgainIterations: 10 },
        };
        const record = await answering(
            await openAttempt(),
            { ...fakeTracker(calls), tools, configured },
            "merge@4f2a9c1",
        );
        expect(record.status).toBe("applied");
        expect(comments.join("")).toContain("Merged by `rebase`");
    });

    it("Entry for a pull request already merged: nothing merged by the run, and the entry does not claim the configured method merged it", async () => {
        const calls: string[] = [];
        const { tools, comments } = fakeGitHub(calls, { lifecycle: "MERGED" });
        const configured = {
            ...config(),
            merge: { method: "rebase" as const, askAgainIterations: 10 },
        };
        const record = await answering(
            await openAttempt(),
            { ...fakeTracker(calls), tools, configured },
            "merge@4f2a9c1",
        );
        expect(record.status).toBe("applied");
        expect(record.detail).toContain("was already merged");
        expect(calls.filter((call) => call.startsWith("pr merge"))).toEqual([]);
        expect(comments).toHaveLength(1);
        expect(comments[0]).not.toContain("Merged by `rebase`");
    });
});

describe("transition answers: A merged pull request keeps no stage label", () => {
    const carries = ["AFK", "ready-to-merge"];

    it("Merged by the answer: the merged pull request carries AFK, by-autonomous and bug, and no stage label", async () => {
        const labels = fakeLabels({ carries });
        const tracker = fakeTracker([], { labels: ["personal", ...carries], bug: true });
        const { tools } = fakeGitHub([], { labels });
        const record = await answering(await openAttempt(), { ...tracker, tools }, MERGE);
        expect(record.status).toBe("applied");
        expect(record.detail).not.toContain("warning");
        expect(labels.carries).toEqual(["AFK", "by-autonomous", "bug"]);
    });

    it("a stage label the finished task still carries is not left on the pull request", async () => {
        const labels = fakeLabels({ carries: ["AFK", "wrap-up"] });
        const tracker = fakeTracker([], { labels: ["AFK", "implement", "ready-to-merge"] });
        const { tools } = fakeGitHub([], { labels });
        // Table order answers the earliest stage, so only the finish can meet such a task.
        const { status } = await answerMerge({
            tracker: tracker.trackers.linear,
            ref: REF,
            before: ["AFK", "implement", "ready-to-merge"],
            value: MERGE,
            method: "squash",
            aliases: undefined,
            state: await openAttempt(),
            tools,
            wait: noWait,
            now: () => ANSWERED,
        });
        expect(status).toBe("applied");
        expect(labels.carries).toEqual(["AFK", "by-autonomous"]);
    });

    it("the aliases of the task's source count", async () => {
        const labels = fakeLabels({ carries: ["ready-to-merge"] });
        const tracker = fakeTracker([], { labels: ["human", "ready-to-merge"] });
        const { tools } = fakeGitHub([], { labels });
        const given = config();
        const linear = { ...given.sources.linear, aliases: { HITL: ["human"] } };
        const configured = { ...given, sources: { ...given.sources, linear } };
        await answering(await openAttempt(), { ...tracker, tools, configured }, MERGE);
        expect(labels.carries).toEqual(["HITL", "by-autonomous"]);
    });

    it("Later: the pull request still carries ready-to-merge", async () => {
        const labels = fakeLabels({ carries });
        const { tools } = fakeGitHub([], { labels });
        const given = { ...fakeTracker([]), tools };
        const record = await answering(await openAttempt(), given, "later");
        expect(record.status).toBe("applied");
        expect(labels.calls).toEqual([]);
        expect(labels.carries).toEqual(carries);
    });

    it("Merge: a removal that fails is a note once, after the answer is recorded, and the task stays finished", async () => {
        const failures = { changeLabels: "gh pr edit: HTTP 502" };
        const labels = fakeLabels({ carries, failures });
        const tracker = fakeTracker([]);
        const { tools } = fakeGitHub([], { labels });
        const state = await openAttempt();
        const record = await answering(state, { ...tracker, tools }, MERGE);
        expect(record).toMatchObject({
            status: "applied",
            detail: `merged pull request #130 by squash on ${HEAD}; closed linear DOT-121 and removed ready-to-merge, read back; warning: pull request labels: changing the labels of #130: gh pr edit: HTTP 502`,
        });
        expect(tracker.now()).toBe("closed [personal, AFK]");
        const read = await readTransitioned(attemptDir(state, ATTEMPT));
        expect(read.ok && read.value?.answer).toEqual([MERGE]);
    });

    it("the read-back fails once the task lost its label: failed, and the pull request still loses its stage label", async () => {
        const calls: string[] = [];
        const labels = fakeLabels({ carries });
        const tracker = fakeTracker(calls, { labels: ["personal", ...carries], bug: true });
        const { linear } = tracker.trackers;
        const readTask: Tracker["readTask"] = async (id) =>
            tracker.now() === "closed [personal, AFK]"
                ? fail("linear: offline")
                : linear.readTask(id);
        const given = { ...tracker.trackers, linear: { ...linear, readTask } };
        const { tools } = fakeGitHub(calls, { labels });
        const record = await answering(await openAttempt(), { trackers: given, tools }, MERGE);
        expect(record).toMatchObject({
            status: "failed",
            detail: "pull request #130 is merged, but reading DOT-121 back: linear: offline; answering again finishes the task",
        });
        expect(labels.carries).toEqual(["AFK", "by-autonomous", "bug"]);
        expect(calls).not.toContain("pr comment 130");
    });

    it("the read-back never shows the removal: failed, and the pull request still loses its stage label", async () => {
        const labels = fakeLabels({ carries });
        const before = ["personal", ...carries];
        const tracker = fakeTracker([], { labels: before, bug: true });
        const { linear } = tracker.trackers;
        const readTask: Tracker["readTask"] = async (id) => {
            const read = await linear.readTask(id);
            return read.ok ? { ok: true, value: { ...read.value, labels: before } } : read;
        };
        const given = { ...tracker.trackers, linear: { ...linear, readTask } };
        const { tools } = fakeGitHub([], { labels });
        const record = await answering(await openAttempt(), { trackers: given, tools }, MERGE);
        expect(tracker.now()).toBe("closed [personal, AFK]");
        expect(record.status).toBe("failed");
        expect(record.detail).toContain("expected closed without ready-to-merge");
        expect(labels.carries).toEqual(["AFK", "by-autonomous", "bug"]);
    });

    it("the task's own label cannot be removed: failed, and the pull request's labels are not touched", async () => {
        const labels = fakeLabels({ carries });
        const { trackers: base } = fakeTracker([]);
        const linear: Tracker = {
            ...base.linear,
            removeLabel: async () => fail("linear: offline"),
        };
        const given = { ...base, linear };
        const { tools } = fakeGitHub([], { labels });
        const record = await answering(await openAttempt(), { trackers: given, tools }, MERGE);
        expect(record.status).toBe("failed");
        expect(labels.calls).toEqual([]);
    });
});
