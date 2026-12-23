import { rmSync } from "node:fs";

import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";

import { type AttemptRecord, taskKey } from "../attempts/record.ts";
import { record as attemptRecord, tempState } from "../attempts/test-fixtures.ts";
import type { Exec } from "../exec.ts";
import { LABEL_TRIAGE } from "../label-triage/question-id.ts";
import type { LabelTriageData } from "../label-triage/step.ts";
import { config } from "../label-triage/test-fixtures.ts";
import type { TriageRecord } from "../label-triage/write.ts";
import { NOW } from "../quota-gate/test-fixtures.ts";
import { ALL_PASSED, CONFIG, run } from "../review-bots/test-fixtures.ts";
import type { StepResult } from "../runner.ts";
import { proposalStage } from "../stages/proposal/stage.ts";
import { labelledThisRun, repositoryChecks, selectCandidates } from "./candidates.ts";
import subIssues from "./readers/fixtures/github-subissues.json";
import { githubWorkReader } from "./readers/github.ts";
import { BRANCH, stateWithWorkspace } from "../transition/test-fixtures.ts";
import { fakePullRequests, type PullRequestFacts, workTask } from "./test-fixtures.ts";
import type { StageName, WorkTask } from "./types.ts";
import { reviewBotsCheck } from "./wait.ts";
import type { MergeCheck } from "../merge/wait.ts";

// Every declared stage is supported, so a test of a stage this
// build does not support names it here, for that test alone.
const unsupported = vi.hoisted(() => new Set<string>());

vi.mock("./stage.ts", async (importOriginal) => {
    const actual = await importOriginal<typeof import("./stage.ts")>();
    return {
        ...actual,
        isSupported: (stage: StageName) => !unsupported.has(stage) && actual.isSupported(stage),
    };
});

function notSupported(stage: StageName): void {
    unsupported.add(stage);
    onTestFinished(() => {
        unsupported.delete(stage);
    });
}

function evaluate(
    tasks: WorkTask[],
    overrides: Partial<Parameters<typeof selectCandidates>[1]> = {},
) {
    return selectCandidates(tasks, {
        config: config(),
        labelledThisRun: new Set(),
        details: (listed) => Promise.resolve({ ok: true, value: [...listed] }),
        ...overrides,
    });
}

const NO_NODES = { nodes: [], totalCount: 0 };

// `output` is what `gh issue view --json subIssues` prints for the issue; `listed` adds
// to what `gh issue list` prints for it, whose blockers and blocked issues default to none.
async function githubIssue(output: unknown, listed: Record<string, unknown> = {}) {
    const issue = {
        number: 1,
        title: "Synthetic issue",
        body: "",
        labels: [{ name: "personal" }, { name: "grill-me" }],
        updatedAt: "2026-01-01T00:00:00Z",
        state: "OPEN",
        blockedBy: NO_NODES,
        blocking: NO_NODES,
        ...listed,
    };
    const exec = vi.fn<Exec>((args) =>
        Promise.resolve({
            ok: true,
            stdout: JSON.stringify(args[1] === "list" ? [issue] : output),
        }),
    );
    const reader = githubWorkReader(exec, { enabled: true, repos: ["owner/repo"] });
    const result = await reader.list();
    if (!result.ok) throw new Error(result.error);
    const details = (listed: readonly WorkTask[]) => reader.details(listed);
    return { exec, tasks: result.value, details };
}

function triageResult(records: TriageRecord[]): StepResult<LabelTriageData> {
    return {
        step: LABEL_TRIAGE,
        outcome: "advance",
        tier: "code",
        reasons: [],
        data: {
            sources: [],
            records,
            conflicts: [],
            notJudged: [],
            remainder: 0,
            judgement: null,
            failures: [],
            marked: [],
            unmarked: [],
            markedRead: 0,
        },
    };
}

function record(overrides: Partial<TriageRecord> = {}): TriageRecord {
    return {
        source: "linear",
        taskId: "TEST-1",
        title: "Task TEST-1",
        group: "stage",
        labels: ["grill-me"],
        confidence: 1,
        reason: "Test classification",
        tier: "code",
        status: "applied",
        detail: null,
        ...overrides,
    };
}

describe("selectCandidates", () => {
    it("keeps an unblocking task and the tasks it blocks", async () => {
        const task = workTask("linear", "TEST-1", undefined, { blocks: ["TEST-2", "TEST-3"] });

        expect(await evaluate([task])).toEqual({
            ok: true,
            value: {
                candidates: [{ task, scope: "personal", autonomy: null, stage: "grill-me" }],
                excluded: [],
                readyToClose: [],
            },
        });
    });

    it("excludes a taken grill-me task", async () => {
        const task = workTask("linear", "TEST-1", ["personal", "grill-me", "taken"]);

        expect(await evaluate([task])).toMatchObject({
            ok: true,
            value: {
                candidates: [],
                excluded: [
                    {
                        source: "linear",
                        id: "TEST-1",
                        title: task.title,
                        reason: "taken",
                        detail: null,
                        stuck: false,
                        scope: "personal",
                    },
                ],
            },
        });
    });

    // spec work-selection, "A marked task is excluded"
    it("excludes a task carrying triage-me as triage-me (stale mark)", async () => {
        const task = workTask("linear", "TEST-1", ["personal", "grill-me", "triage-me"]);

        expect(await evaluate([task])).toMatchObject({
            ok: true,
            value: {
                candidates: [],
                excluded: [
                    {
                        source: "linear",
                        id: "TEST-1",
                        title: task.title,
                        reason: "triage-me",
                        detail: null,
                        stuck: false,
                        scope: "personal",
                    },
                ],
            },
        });
    });

    it("excludes a marked task without autonomy or stage under classification (marked and incomplete)", async () => {
        const task = workTask("linear", "TEST-1", ["personal", "triage-me"]);

        expect(await evaluate([task])).toMatchObject({
            ok: true,
            value: { candidates: [], excluded: [{ reason: "classification" }] },
        });
    });

    it("excludes a taken and marked task as taken", async () => {
        const task = workTask("linear", "TEST-1", ["personal", "grill-me", "taken", "triage-me"]);

        expect(await evaluate([task])).toMatchObject({
            ok: true,
            value: { candidates: [], excluded: [{ reason: "taken" }] },
        });
    });

    it("excludes a marked task as triage-me before labelled this run and detail", async () => {
        const task = workTask("linear", "TEST-1", ["personal", "AFK", "implement", "triage-me"], {
            blockedBy: ["TEST-0"],
        });
        const details = vi.fn(() => Promise.reject(new Error("detail must not be read")));

        expect(
            await evaluate([task], { details, labelledThisRun: new Set(["linear:TEST-1"]) }),
        ).toMatchObject({
            ok: true,
            value: { candidates: [], excluded: [{ reason: "triage-me" }] },
        });
        expect(details).not.toHaveBeenCalled();
    });

    it("does not exclude a task read without the mark, nothing written to it (mark removed in this run)", async () => {
        const task = workTask("linear", "TEST-1", ["work", "HITL", "proposal"]);

        expect(await evaluate([task])).toMatchObject({
            ok: true,
            value: { candidates: [{ task, stage: "proposal" }], excluded: [] },
        });
    });

    it("reports taken, not unsupported stage, for a taken AFK task", async () => {
        const task = workTask("beads", "task-1", ["work", "AFK", "proposal", "taken"]);

        expect(await evaluate([task])).toMatchObject({
            ok: true,
            value: { candidates: [], excluded: [{ reason: "taken" }] },
        });
    });

    it("keeps an in_progress task without taken", async () => {
        const task = workTask("beads", "task-1", ["work", "grill-me"], { status: "in_progress" });

        expect(await evaluate([task])).toMatchObject({
            ok: true,
            value: { candidates: [{ task, scope: "work" }], excluded: [] },
        });
    });

    it("excludes a task labelled this run, and permits it next run", async () => {
        const task = workTask();

        expect(
            await evaluate([task], { labelledThisRun: new Set([taskKey(task.source, task.id)]) }),
        ).toMatchObject({
            ok: true,
            value: { candidates: [], excluded: [{ reason: "labelled-this-run" }] },
        });
        expect(await evaluate([task])).toMatchObject({
            ok: true,
            value: { candidates: [{ task }], excluded: [] },
        });
    });

    it("excludes a parent whose detail reveals an open child", async () => {
        const task = workTask("linear", "TEST-1", undefined, { children: null });
        const details = vi.fn((listed: readonly WorkTask[]) =>
            Promise.resolve({
                ok: true as const,
                value: listed.map((each) => ({ ...each, children: ["TEST-2"] })),
            }),
        );

        expect(await evaluate([task], { details })).toMatchObject({
            ok: true,
            value: { candidates: [], excluded: [{ reason: "split" }] },
        });
        expect(details).toHaveBeenCalledExactlyOnceWith([task]);
    });

    it("does not use an alias to rescue a missing scope", async () => {
        const task = workTask("beads", "task-1", ["nazaries", "grill-me"]);

        expect(await evaluate([task])).toMatchObject({
            ok: true,
            value: { candidates: [], excluded: [{ reason: "classification" }] },
        });
    });

    it("does not use a structural rule to rescue a missing scope", async () => {
        expect(await evaluate([workTask("linear", "TEST-1", ["grill-me"])])).toMatchObject({
            ok: true,
            value: { candidates: [], excluded: [{ reason: "classification" }] },
        });
    });

    it("excludes a task without a stage label under classification", async () => {
        const task = workTask("linear", "TEST-1", ["personal", "AFK"]);

        expect(await evaluate([task])).toMatchObject({
            ok: true,
            value: { candidates: [], excluded: [{ reason: "classification" }] },
        });
    });

    it.each([
        ["personal", "work", "grill-me"],
        ["personal"],
        ["personal", "proposal"],
        ["personal", "AFK", "HITL", "grill-me"],
        ["personal", "AFK", "grill-me", "proposal"],
    ])("excludes missing or conflicting classification %j", async (...labels) => {
        expect(await evaluate([workTask("linear", "TEST-1", labels)])).toMatchObject({
            ok: true,
            value: { candidates: [], excluded: [{ reason: "classification" }] },
        });
    });

    it.each([
        { labels: ["grill-me", "taken"], reason: "classification" },
        { labels: ["personal", "grill-me", "taken"], reason: "taken" },
        { labels: ["personal", "grill-me"], reason: "labelled-this-run", labelled: true },
        { labels: ["personal", "AFK", "wrap-up"], reason: "unsupported-stage" },
        { labels: ["personal", "grill-me"], reason: "blocked", blocked: true },
    ])("never reads detail for $reason", async ({ labels, reason, labelled, blocked }) => {
        notSupported("wrap-up");
        const task = workTask("linear", "TEST-1", labels, {
            blockedBy: blocked ? ["TEST-0"] : [],
            children: ["TEST-2"],
        });
        const details = vi.fn(() => Promise.reject(new Error("detail must not be read")));

        expect(
            await evaluate([task], {
                details,
                labelledThisRun: new Set(labelled ? ["linear:TEST-1"] : []),
            }),
        ).toMatchObject({
            ok: true,
            value: { candidates: [], excluded: [{ reason }] },
        });
        expect(details).not.toHaveBeenCalled();
    });

    it("Task ready to implement: is a candidate, not excluded as an unsupported stage", async () => {
        const task = workTask("linear", "TEST-1", ["personal", "AFK", "implement"]);

        expect(await evaluate([task])).toMatchObject({
            ok: true,
            value: { candidates: [{ task, autonomy: "AFK", stage: "implement" }], excluded: [] },
        });
    });

    it("Task ready to verify: is a candidate, not excluded as an unsupported stage", async () => {
        const task = workTask("linear", "TEST-1", ["personal", "AFK", "verify"]);

        expect(await evaluate([task])).toMatchObject({
            ok: true,
            value: { candidates: [{ task, autonomy: "AFK", stage: "verify" }], excluded: [] },
        });
    });

    it("Task ready for code review: is a candidate, not excluded as an unsupported stage", async () => {
        const task = workTask("linear", "TEST-1", ["personal", "AFK", "code-review"]);

        expect(await evaluate([task])).toMatchObject({
            ok: true,
            value: { candidates: [{ task, autonomy: "AFK", stage: "code-review" }], excluded: [] },
        });
    });

    it("Task waiting for external review: is a candidate, not excluded as an unsupported stage", async () => {
        const task = workTask("linear", "TEST-1", ["personal", "HITL", "external-review"]);

        expect(await evaluate([task])).toMatchObject({
            ok: true,
            value: {
                candidates: [{ task, autonomy: "HITL", stage: "external-review" }],
                excluded: [],
            },
        });
    });

    it("Task ready for QA: is a candidate, not excluded as an unsupported stage", async () => {
        const task = workTask("linear", "TEST-1", ["personal", "HITL", "qa"]);

        expect(await evaluate([task])).toMatchObject({
            ok: true,
            value: { candidates: [{ task, autonomy: "HITL", stage: "qa" }], excluded: [] },
        });
    });

    it("Task ready to merge: is a candidate, not excluded as an unsupported stage", async () => {
        const task = workTask("linear", "TEST-1", ["personal", "AFK", "ready-to-merge"]);

        expect(await evaluate([task])).toMatchObject({
            ok: true,
            value: {
                candidates: [{ task, autonomy: "AFK", stage: "ready-to-merge" }],
                excluded: [],
            },
        });
    });

    it.each(["wrap-up"] as const)(
        "Task in a stage declared later: %s is excluded as an unsupported stage",
        async (stage) => {
            notSupported(stage);
            const task = workTask("linear", "TEST-1", ["personal", "AFK", stage]);

            expect(await evaluate([task])).toMatchObject({
                ok: true,
                value: { candidates: [], excluded: [{ reason: "unsupported-stage" }] },
            });
        },
    );

    it("keeps an AFK task in proposal as a candidate", async () => {
        const task = workTask("linear", "TEST-1", ["personal", "AFK", "proposal"]);

        expect(await evaluate([task])).toMatchObject({
            ok: true,
            value: { candidates: [{ task, autonomy: "AFK", stage: "proposal" }], excluded: [] },
        });
    });

    it("skips the unsupported-stage check when the stage is supplied", async () => {
        const task = workTask("linear", "TEST-1", ["personal", "AFK", "proposal"]);

        expect(await evaluate([task], { stage: "test" })).toMatchObject({
            ok: true,
            value: { candidates: [{ task, stage: "proposal" }], excluded: [] },
        });
    });

    it("reports each excluded task only under its first applicable check", async () => {
        const task = workTask("linear", "TEST-1", ["grill-me", "taken"], {
            blockedBy: ["TEST-0"],
            children: ["TEST-2"],
        });

        expect(await evaluate([task], { labelledThisRun: new Set(["linear:TEST-1"]) })).toEqual({
            ok: true,
            value: {
                candidates: [],
                excluded: [
                    {
                        source: task.source,
                        id: task.id,
                        title: task.title,
                        reason: "classification",
                        detail: "scope",
                        stuck: false,
                        scope: null,
                    },
                ],
                readyToClose: [],
            },
        });
    });

    it("excludes a GitHub task with an open blocker as blocked, without reading detail", async () => {
        const blocker = { number: 3, state: "OPEN", repository: { nameWithOwner: "owner/repo" } };
        const { exec, tasks, details } = await githubIssue(
            { subIssues: NO_NODES },
            { blockedBy: { nodes: [blocker], totalCount: 1 } },
        );

        expect(tasks[0]).toMatchObject({ blockedBy: ["owner/repo#3"] });
        expect(await evaluate(tasks, { details })).toMatchObject({
            ok: true,
            value: { candidates: [], excluded: [{ id: "owner/repo#1", reason: "blocked" }] },
        });
        expect(exec.mock.calls.filter(([args]) => args[1] === "view")).toEqual([]);
    });

    it("excludes a GitHub issue with an open sub-issue as split", async () => {
        const { tasks, details } = await githubIssue(subIssues);

        expect(await evaluate(tasks, { details })).toEqual({
            ok: true,
            value: {
                candidates: [],
                excluded: [
                    {
                        source: "github",
                        id: "owner/repo#1",
                        title: "Synthetic issue",
                        reason: "split",
                        detail: "github:ghrecon-ec0359/sv-issues#10, github:ghrecon-ec0359/sv-issues#11",
                        stuck: false,
                        scope: "personal",
                    },
                ],
                readyToClose: [],
            },
        });
    });

    it("excludes a parent in proposal whose subtasks are all closed as split, ready to close", async () => {
        const task = workTask("linear", "TEST-1", ["personal", "AFK", "proposal"], {
            children: [],
            childCount: 2,
        });

        expect(await evaluate([task])).toEqual({
            ok: true,
            value: {
                candidates: [],
                excluded: [
                    {
                        source: "linear",
                        id: "TEST-1",
                        title: task.title,
                        reason: "split",
                        detail: null,
                        stuck: false,
                        scope: "personal",
                    },
                ],
                readyToClose: [{ source: "linear", id: "TEST-1", title: task.title }],
            },
        });
    });

    it("excludes a parent in proposal with an open subtask as split, not ready to close", async () => {
        const task = workTask("linear", "TEST-1", ["personal", "AFK", "proposal"], {
            children: ["TEST-2"],
            childCount: 3,
        });

        expect(await evaluate([task])).toMatchObject({
            ok: true,
            value: { candidates: [], excluded: [{ reason: "split" }], readyToClose: [] },
        });
    });

    it("keeps a grill of a task whose only subtask is closed as a candidate", async () => {
        const task = workTask("linear", "TEST-1", ["personal", "grill-me"], {
            children: [],
            childCount: 1,
        });

        expect(await evaluate([task])).toMatchObject({
            ok: true,
            value: { candidates: [{ task, stage: "grill-me" }], excluded: [], readyToClose: [] },
        });
    });

    it("does not exclude a task in proposal that never had a child", async () => {
        const task = workTask("beads", "task-1", ["personal", "AFK", "proposal"], {
            children: [],
            childCount: 0,
        });

        expect(await evaluate([task])).toMatchObject({
            ok: true,
            value: { candidates: [{ task, stage: "proposal" }], excluded: [], readyToClose: [] },
        });
    });

    it("keeps the description returned by detail", async () => {
        const task = workTask();
        const detailed = { ...task, description: "Detailed synthetic task", children: [] };

        expect(
            await evaluate([task], {
                details: () => Promise.resolve({ ok: true, value: [detailed] }),
            }),
        ).toMatchObject({
            ok: true,
            value: { candidates: [{ task: detailed }] },
        });
    });

    it("keeps a grill task without autonomy as a candidate with a null autonomy", async () => {
        const task = workTask("beads", "task-1", ["work", "grill-me"]);

        expect(await evaluate([task])).toMatchObject({
            ok: true,
            value: { candidates: [{ task, scope: "work", autonomy: null, stage: "grill-me" }] },
        });
    });

    it.each(["AFK", "HITL"])("keeps %s autonomy when combined with grill-me", async (autonomy) => {
        const task = workTask("linear", "TEST-1", ["personal", autonomy, "grill-me"]);

        expect(await evaluate([task])).toMatchObject({
            ok: true,
            value: { candidates: [{ autonomy, stage: "grill-me" }] },
        });
    });

    it("matches taken case-sensitively", async () => {
        const task = workTask("linear", "TEST-1", ["personal", "grill-me", "Taken"]);

        expect(await evaluate([task])).toMatchObject({
            ok: true,
            value: { candidates: [{ task }], excluded: [] },
        });
    });

    it("matches labelled-this-run by source as well as id", async () => {
        expect(
            await evaluate([workTask()], { labelledThisRun: new Set(["beads:TEST-1"]) }),
        ).toMatchObject({
            ok: true,
            value: { candidates: [{ task: { source: "linear", id: "TEST-1" } }] },
        });
    });

    it("excludes a task whose triage write failed after adding grill-me", async () => {
        const task = workTask();
        const failed = record({ status: "failed", detail: "linear: add label failed" });

        expect(
            await evaluate([task], { labelledThisRun: labelledThisRun([triageResult([failed])]) }),
        ).toMatchObject({
            ok: true,
            value: { candidates: [], excluded: [{ reason: "labelled-this-run" }] },
        });
    });

    it.each<TriageRecord["status"]>(["proposed", "asked"])(
        "does not exclude a task triage only left %s",
        async (status) => {
            const task = workTask();

            expect(
                await evaluate([task], {
                    labelledThisRun: labelledThisRun([triageResult([record({ status })])]),
                }),
            ).toMatchObject({
                ok: true,
                value: { candidates: [{ task }], excluded: [] },
            });
        },
    );

    it("passes a detail error through unchanged and stops reading", async () => {
        const details = vi.fn(() =>
            Promise.resolve({ ok: false as const, error: "linear issue view TEST-1: unavailable" }),
        );

        expect(await evaluate([workTask(), workTask("linear", "TEST-2")], { details })).toEqual({
            ok: false,
            error: "linear issue view TEST-1: unavailable",
        });
        expect(details).toHaveBeenCalledTimes(1);
    });
});

// Spec work-selection, "Bulk reads of task details" and "A failed bulk read" (design D3).
describe("selectCandidates: one read of the details", () => {
    const merging = workTask("linear", "M-1", ["personal", "HITL", "ready-to-merge"]);
    const merged: MergeCheck = () =>
        Promise.resolve({ ok: true, value: { kind: "merged", detail: "merged by hand" } });
    const reading = () =>
        vi.fn((listed: readonly WorkTask[]) =>
            Promise.resolve({ ok: true as const, value: [...listed] }),
        );

    it("reads the tasks the listing does not exclude in one call, closed and excluded ones not", async () => {
        const details = reading();
        const first = workTask("linear", "TEST-1");
        const taken = workTask("linear", "TEST-2", ["personal", "grill-me", "taken"]);
        const closed = { ...merging, closed: true };
        const last = workTask("beads", "B-1");

        const found = await evaluate([first, taken, closed, last], { details, merge: merged });

        expect(details).toHaveBeenCalledExactlyOnceWith([first, last]);
        expect(found).toMatchObject({
            value: { candidates: [{ task: { id: "TEST-1" } }, { task: { id: "B-1" } }] },
        });
    });

    it("No-loop task merged by hand: its detail comes in the same call as the others'", async () => {
        const details = reading();
        const noLoop = { ...merging, labels: [...merging.labels, "no-loop"] };
        const blocked = { ...noLoop, id: "M-2", blockedBy: ["M-0"] };
        const other = workTask("linear", "TEST-1");

        const found = await evaluate([noLoop, blocked, other], { details, merge: merged });

        expect(details).toHaveBeenCalledExactlyOnceWith([noLoop, other]);
        expect(found).toMatchObject({
            value: {
                candidates: [{ task: { id: "TEST-1" } }],
                excluded: [
                    { id: "M-1", reason: "merged" },
                    { id: "M-2", reason: "no-loop" },
                ],
            },
        });
    });

    it.each([
        { name: "an open task", task: merging },
        { name: "a closed task", task: { ...merging, closed: true } },
    ])(
        "Failure before the merges by hand: the merge check never runs for $name",
        async ({ task }) => {
            const merge = vi.fn(merged);
            const details = () =>
                Promise.resolve({ ok: false as const, error: "linear issue view" });

            expect(await evaluate([task, workTask()], { details, merge })).toEqual({
                ok: false,
                error: "linear issue view",
            });
            expect(merge).not.toHaveBeenCalled();
        },
    );

    it("keeps the listing's order among tasks excluded before and after the detail", async () => {
        const details = (listed: readonly WorkTask[]) =>
            Promise.resolve({
                ok: true as const,
                value: listed.map((each) => ({ ...each, children: ["TEST-9"] })),
            });
        const taken = (id: string) => workTask("linear", id, ["personal", "grill-me", "taken"]);
        const tasks = [workTask(), taken("TEST-2"), workTask("linear", "TEST-3"), taken("TEST-4")];

        const found = await evaluate(tasks, { details });

        expect(found.ok && found.value.excluded.map(({ id, reason }) => [id, reason])).toEqual([
            ["TEST-1", "split"],
            ["TEST-2", "taken"],
            ["TEST-3", "split"],
            ["TEST-4", "taken"],
        ]);
    });
});

describe("selectCandidates: no free slot", () => {
    const grill = workTask("linear", "G-1", ["personal", "grill-me"]);
    const proposal = workTask("linear", "P-1", ["personal", "AFK", "proposal"]);

    it("excludes the grill-me task when the grill kind is full and keeps the proposal task", async () => {
        const result = await evaluate([grill, proposal], {
            full: { grill: true, work: false, merge: false },
        });

        expect(result).toEqual({
            ok: true,
            value: {
                candidates: [expect.objectContaining({ task: proposal, stage: "proposal" })],
                excluded: [
                    {
                        source: "linear",
                        id: "G-1",
                        title: "Task G-1",
                        reason: "no-free-slot",
                        detail: null,
                        stuck: false,
                        scope: "personal",
                    },
                ],
                readyToClose: [],
            },
        });
    });

    it("excludes a proposal task when the work kind is full", async () => {
        const result = await evaluate([grill, proposal], {
            full: { grill: false, work: true, merge: false },
        });

        expect(result).toMatchObject({
            ok: true,
            value: {
                candidates: [{ task: grill }],
                excluded: [{ id: "P-1", reason: "no-free-slot" }],
            },
        });
    });

    it("excludes a blocked grill-me task as blocked, not as no free slot", async () => {
        const blocked = workTask("linear", "G-2", ["personal", "grill-me"], { blockedBy: ["X-1"] });

        const result = await evaluate([blocked], {
            full: { grill: true, work: true, merge: false },
        });

        expect(result).toMatchObject({ ok: true, value: { excluded: [{ reason: "blocked" }] } });
    });

    it("excludes a split task as split, not as no free slot", async () => {
        const parent = workTask("linear", "G-3", ["personal", "grill-me"], { children: ["C-1"] });

        const result = await evaluate([parent], {
            full: { grill: true, work: true, merge: false },
        });

        expect(result).toMatchObject({ ok: true, value: { excluded: [{ reason: "split" }] } });
    });

    it("excludes a proposal parent whose children are all closed as split, ready to close", async () => {
        const parent = workTask("linear", "P-2", ["personal", "AFK", "proposal"], {
            children: [],
            childCount: 1,
        });

        const result = await evaluate([parent], {
            full: { grill: true, work: true, merge: false },
        });

        expect(result).toMatchObject({
            ok: true,
            value: {
                excluded: [{ id: "P-2", reason: "split" }],
                readyToClose: [{ id: "P-2" }],
            },
        });
    });

    it("keeps the grill-me task outside a loop whatever the kinds", async () => {
        const result = await evaluate([grill]);

        expect(result).toMatchObject({
            ok: true,
            value: { candidates: [{ task: grill }], excluded: [] },
        });
    });

    it("keeps the grill-me task when its kind has a free slot", async () => {
        const result = await evaluate([grill], {
            full: { grill: false, work: true, merge: false },
        });

        expect(result).toMatchObject({ ok: true, value: { candidates: [{ task: grill }] } });
    });
});

describe("selectCandidates: scope not accepted on this machine", () => {
    const work = workTask("linear", "W-1", ["work", "grill-me"]);
    const personal = workTask("linear", "P-1", ["personal", "grill-me"]);

    it("excludes a work task on a personal machine, after every other check, and not as stuck", async () => {
        const result = await evaluate([work, personal], { machineScope: "personal" });

        expect(result).toEqual({
            ok: true,
            value: {
                candidates: [expect.objectContaining({ task: personal, scope: "personal" })],
                excluded: [
                    {
                        source: "linear",
                        id: "W-1",
                        title: "Task W-1",
                        reason: "scope-not-accepted",
                        detail: null,
                        stuck: false,
                        scope: "work",
                    },
                ],
                readyToClose: [],
            },
        });
    });

    it("keeps both scopes on a work machine", async () => {
        const result = await evaluate([work, personal], { machineScope: "work" });

        expect(result).toMatchObject({
            ok: true,
            value: { candidates: [{ task: work }, { task: personal }], excluded: [] },
        });
    });

    it("excludes nothing for its scope when no machine scope is given", async () => {
        const result = await evaluate([work]);

        expect(result).toMatchObject({ ok: true, value: { candidates: [{ task: work }] } });
    });

    it("reports a work task that another exclusion applies to under that one (repository)", async () => {
        const unplaced = workTask("linear", "W-2", ["work", "grill-me"]);
        const result = await evaluate([unplaced], {
            machineScope: "personal",
            workspace: repositoryChecks([]),
        });

        expect(result).toMatchObject({
            ok: true,
            value: {
                candidates: [],
                excluded: [{ id: "W-2", reason: "repository", scope: "work" }],
            },
        });
    });

    it("reports a blocked work task as blocked", async () => {
        const blocked = workTask("linear", "W-3", ["work", "grill-me"], { blockedBy: ["X-1"] });
        const result = await evaluate([blocked], { machineScope: "personal" });

        expect(result).toMatchObject({ ok: true, value: { excluded: [{ reason: "blocked" }] } });
    });

    it("Task of another scope with no free slot: excluded as no free slot", async () => {
        const result = await evaluate([work], {
            machineScope: "personal",
            full: { grill: true, work: false, merge: false },
        });

        expect(result).toMatchObject({
            ok: true,
            value: { candidates: [], excluded: [{ id: "W-1", reason: "no-free-slot" }] },
        });
    });
});

describe("selectCandidates: waiting for review bots", () => {
    const kept: string[] = [];
    const task = workTask("linear", "DOT-7", ["personal", "AFK", "external-review"]);

    afterEach(() => {
        for (const directory of kept.splice(0)) {
            rmSync(directory, { recursive: true, force: true });
        }
    });

    // The task's attempt record names an existing workspace unless `state` is given.
    async function waitDeps(calls: string[], facts: PullRequestFacts, state?: string) {
        const directories =
            state === undefined
                ? await stateWithWorkspace({ source: task.source, id: task.id })
                : { state, workspace: state };
        kept.push(directories.state, directories.workspace);
        return {
            wait: reviewBotsCheck({
                config: CONFIG,
                state: directories.state,
                pullRequests: fakePullRequests(calls, facts),
                apply: false,
                now: NOW,
            }),
        };
    }

    it("Review bot still reviewing: excludes the task as waiting for review bots", async () => {
        const calls: string[] = [];
        const startedAt = new Date(NOW.getTime() - 12 * 60_000).toISOString();
        const checkRuns = [
            ...ALL_PASSED.slice(1),
            run("CodeRabbit", { status: "in_progress", startedAt }),
        ];
        const result = await evaluate([task], await waitDeps(calls, { checkRuns }));

        expect(result).toMatchObject({
            ok: true,
            value: {
                candidates: [],
                excluded: [
                    {
                        id: "DOT-7",
                        reason: "waiting-for-review-bots",
                        wait: {
                            pullRequest: { number: 12, url: "https://example.test/pull/12" },
                            draft: null,
                            running: [],
                            reasons: ["coderabbit is reviewing, 18 minutes left"],
                        },
                    },
                ],
            },
        });
        expect(calls).toEqual([
            `pr find ${BRANCH}`,
            "pr state 12",
            "pr checkRuns a1b2c3d",
            "pr checkSuites a1b2c3d",
            "pr threads 12",
            "pr reviews 12",
        ]);
    });

    it("Settled pull request: is a candidate", async () => {
        const result = await evaluate([task], await waitDeps([], { checkRuns: ALL_PASSED }));

        expect(result).toMatchObject({
            ok: true,
            value: { candidates: [{ task, stage: "external-review" }], excluded: [] },
        });
    });

    it("Taken task in external-review: is excluded as taken, and its pull request is not read", async () => {
        const calls: string[] = [];
        const taken = workTask("linear", "DOT-7", ["personal", "AFK", "external-review", "taken"]);
        const result = await evaluate([taken], await waitDeps(calls, {}));

        expect(result).toMatchObject({ ok: true, value: { excluded: [{ reason: "taken" }] } });
        expect(calls).toEqual([]);
    });

    it("No attempt record: excludes the task as waiting, because this machine holds no workspace of it", async () => {
        const calls: string[] = [];
        const result = await evaluate([task], await waitDeps(calls, {}, tempState()));

        expect(result).toMatchObject({
            ok: true,
            value: {
                excluded: [
                    {
                        reason: "waiting-for-review-bots",
                        wait: {
                            pullRequest: null,
                            bots: [],
                            reasons: ["there is no workspace to check: the task has no attempt"],
                        },
                    },
                ],
            },
        });
        expect(calls).toEqual([]);
    });

    it("excludes a task whose branch has no open pull request as waiting, naming the branch", async () => {
        const result = await evaluate([task], await waitDeps([], { found: null }));

        expect(result).toMatchObject({
            ok: true,
            value: {
                excluded: [
                    {
                        reason: "waiting-for-review-bots",
                        wait: { reasons: [`the branch ${BRANCH} has no open pull request`] },
                    },
                ],
            },
        });
    });

    it("excludes a task whose pull request cannot be found as waiting, with the error", async () => {
        const result = await evaluate([task], await waitDeps([], { found: "gh: offline" }));

        expect(result).toMatchObject({
            ok: true,
            value: {
                excluded: [
                    {
                        wait: {
                            reasons: [
                                `cannot find the pull request of the branch ${BRANCH}: gh: offline`,
                            ],
                        },
                    },
                ],
            },
        });
    });

    it("excludes a split task in external-review as split, without reading its pull request", async () => {
        const calls: string[] = [];
        const parent = workTask("linear", "DOT-7", ["personal", "AFK", "external-review"], {
            children: ["DOT-8"],
        });
        const result = await evaluate([parent], await waitDeps(calls, {}));

        expect(result).toMatchObject({ ok: true, value: { excluded: [{ reason: "split" }] } });
        expect(calls).toEqual([]);
    });

    it("excludes a task in external-review without a repository as repository, without reading its pull request", async () => {
        const calls: string[] = [];
        const deps = await waitDeps(calls, {});
        const result = await evaluate([task], { ...deps, workspace: repositoryChecks([]) });

        expect(result).toMatchObject({ ok: true, value: { excluded: [{ reason: "repository" }] } });
        expect(calls).toEqual([]);
    });

    it("excludes a waiting task as waiting for review bots, not as no free slot", async () => {
        const deps = await waitDeps([], { checkRuns: [] });
        const result = await evaluate([task], {
            ...deps,
            full: { grill: false, work: true, merge: false },
        });

        expect(result).toMatchObject({
            ok: true,
            value: { excluded: [{ reason: "waiting-for-review-bots" }] },
        });
    });

    it("reads no pull request for a task in another stage", async () => {
        const calls: string[] = [];
        const implement = workTask("linear", "DOT-7", ["personal", "AFK", "implement"]);
        const result = await evaluate([implement], await waitDeps(calls, {}));

        expect(result).toMatchObject({ ok: true, value: { candidates: [{ stage: "implement" }] } });
        expect(calls).toEqual([]);
    });

    it("keeps an unsettled task as a candidate without a wait check, as launch checks a supplied task", async () => {
        expect(await evaluate([task])).toMatchObject({
            ok: true,
            value: { candidates: [{ task, stage: "external-review" }], excluded: [] },
        });
    });
});

describe("labelledThisRun", () => {
    it("takes applied and failed records from label-triage and deduplicates task keys", () => {
        const results: StepResult[] = [
            { step: "quota-gate", tier: "code", outcome: "advance", reasons: [], data: null },
            triageResult([
                record(),
                record({ group: "scope", labels: ["personal"] }),
                record({ source: "beads" }),
                record({ taskId: "TEST-2", status: "proposed" }),
                record({ taskId: "TEST-3", status: "asked" }),
                record({ taskId: "TEST-4", status: "failed" }),
            ]),
        ];

        expect(labelledThisRun(results)).toEqual(
            new Set(["linear:TEST-1", "beads:TEST-1", "linear:TEST-4"]),
        );
    });

    it("counts a failed record as labelled, since a write was attempted", () => {
        const failed = record({ status: "failed", detail: "linear: add label failed" });

        expect(labelledThisRun([triageResult([failed])])).toEqual(new Set(["linear:TEST-1"]));
    });

    it("does not count a proposed record skipped after a write failure", () => {
        const skipped = record({
            status: "proposed",
            detail: "skipped after a write failure",
        });

        expect(labelledThisRun([triageResult([skipped])])).toEqual(new Set());
    });

    it("returns no labelled tasks without an applied record", () => {
        expect(labelledThisRun([])).toEqual(new Set());
        expect(labelledThisRun([triageResult([record({ status: "proposed" })])])).toEqual(
            new Set(),
        );
    });
});

describe("selectCandidates: an open attempt", () => {
    const retained = record228("retained");

    function record228(state: AttemptRecord["state"]): AttemptRecord {
        return attemptRecord({
            id: "github:o/r#228:proposal:1",
            task: { source: "github", id: "o/r#228", title: "Task o/r#228" },
            stage: "proposal",
            state,
        });
    }

    const github228 = (labels: string[]) => workTask("github", "o/r#228", labels);

    it("Retained attempt: excluded as open attempt with the attempt's id and retained, and stuck", async () => {
        const task = github228(["personal", "AFK", "proposal"]);

        expect(await evaluate([task], { records: [retained] })).toMatchObject({
            ok: true,
            value: {
                candidates: [],
                excluded: [
                    {
                        id: "o/r#228",
                        reason: "open-attempt",
                        detail: "attempt github:o/r#228:proposal:1 is retained",
                        stuck: true,
                        scope: "personal",
                    },
                ],
            },
        });
    });

    it("Running attempt that also carries taken: excluded as open attempt, not as taken, and not stuck", async () => {
        const task = github228(["personal", "AFK", "proposal", "taken"]);

        expect(await evaluate([task], { records: [record228("started")] })).toMatchObject({
            ok: true,
            value: {
                excluded: [
                    {
                        reason: "open-attempt",
                        detail: "attempt github:o/r#228:proposal:1 is started",
                        stuck: false,
                        scope: "personal",
                    },
                ],
            },
        });
    });

    it("Discarded attempt: not excluded as open attempt", async () => {
        const task = github228(["personal", "AFK", "proposal"]);

        expect(await evaluate([task], { records: [record228("discarded")] })).toMatchObject({
            ok: true,
            value: { candidates: [{ task: { id: "o/r#228" } }], excluded: [] },
        });
    });

    it("checks no attempt when no records are given, as launch does", async () => {
        const task = github228(["personal", "AFK", "proposal"]);

        expect(await evaluate([task])).toMatchObject({ ok: true, value: { excluded: [] } });
    });
});

describe("selectCandidates: the repository", () => {
    const REPOSITORIES = ["/w/dotfiles", "/w/monolab"];
    const workspace = () => repositoryChecks(REPOSITORIES);

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it("No signal: excluded as repository with launch's reason, and stuck", async () => {
        const task = workTask("beads", "B-1", ["personal", "grill-me"]);

        expect(await evaluate([task], { workspace: workspace() })).toEqual({
            ok: true,
            value: {
                candidates: [],
                excluded: [
                    {
                        source: "beads",
                        id: "B-1",
                        title: "Task B-1",
                        reason: "repository",
                        detail: "no repository under the workspace root matches beads signals [none]",
                        stuck: true,
                        scope: "personal",
                    },
                ],
                readyToClose: [],
            },
        });
    });

    it("Signal that names no directory: the reason lists the signal", async () => {
        const task = workTask("beads", "B-1", ["personal", "grill-me", "datf"]);

        expect(await evaluate([task], { workspace: workspace() })).toMatchObject({
            ok: true,
            value: {
                excluded: [
                    {
                        reason: "repository",
                        detail: "no repository under the workspace root matches beads signals [datf]",
                    },
                ],
            },
        });
    });

    it("Several repositories: the reason names both", async () => {
        const task = workTask("beads", "B-1", ["personal", "grill-me", "dotfiles", "monolab"]);

        expect(await evaluate([task], { workspace: workspace() })).toMatchObject({
            ok: true,
            value: {
                excluded: [
                    {
                        reason: "repository",
                        detail: "several repositories match: /w/dotfiles (dotfiles), /w/monolab (monolab)",
                    },
                ],
            },
        });
    });

    it("Blocked task without a repository: excluded as blocked, not as repository, and not stuck", async () => {
        const task = workTask("beads", "B-1", ["personal", "grill-me"], { blockedBy: ["B-0"] });

        expect(await evaluate([task], { workspace: workspace() })).toMatchObject({
            ok: true,
            value: { excluded: [{ reason: "blocked", detail: "B-0", stuck: false }] },
        });
    });

    it("infers a Linear task's repository from the project details() reads", async () => {
        const task = workTask("linear", "DOT-1", ["personal", "grill-me"]);
        const details = (listed: readonly WorkTask[]) =>
            Promise.resolve({
                ok: true as const,
                value: listed.map((each) => ({ ...each, project: "Dotfiles" })),
            });

        expect(await evaluate([task], { workspace: workspace(), details })).toMatchObject({
            ok: true,
            value: { candidates: [{ task: { id: "DOT-1", project: "Dotfiles" } }], excluded: [] },
        });
    });

    it("comes before no free slot", async () => {
        const task = workTask("beads", "B-1", ["personal", "grill-me"]);

        expect(
            await evaluate([task], {
                workspace: workspace(),
                full: { grill: true, work: true, merge: false },
            }),
        ).toMatchObject({ ok: true, value: { excluded: [{ reason: "repository" }] } });
    });

    it("No free slot: the task is not stuck", async () => {
        const task = workTask("beads", "B-1", ["personal", "grill-me", "dotfiles"]);

        expect(
            await evaluate([task], {
                workspace: workspace(),
                full: { grill: true, work: false, merge: false },
            }),
        ).toMatchObject({
            ok: true,
            value: { excluded: [{ reason: "no-free-slot", detail: null, stuck: false }] },
        });
    });

    it("Repository without an OpenSpec root: two proposal tasks are excluded, the repository checked once", async () => {
        const check = vi.spyOn(proposalStage, "repositoryPrerequisites");
        const tasks = ["B-1", "B-2"].map((id) =>
            workTask("beads", id, ["personal", "AFK", "proposal", "dotfiles"]),
        );
        const reason =
            "the repository /w/dotfiles has no OpenSpec root: /w/dotfiles/openspec is not a directory";

        expect(await evaluate(tasks, { workspace: workspace() })).toMatchObject({
            ok: true,
            value: {
                candidates: [],
                excluded: [
                    { id: "B-1", reason: "repository-prerequisites", detail: reason, stuck: true },
                    { id: "B-2", reason: "repository-prerequisites", detail: reason, stuck: true },
                ],
            },
        });
        expect(check).toHaveBeenCalledTimes(1);
        expect(check).toHaveBeenCalledWith("/w/dotfiles");
    });

    it("OpenSpec root cannot be read: an error with the read error, and no task excluded", async () => {
        const reason = "the OpenSpec root /w/dotfiles/openspec of /w/dotfiles cannot be read: EIO";
        vi.spyOn(proposalStage, "repositoryPrerequisites").mockResolvedValue({
            ok: false,
            reason,
            unreadable: true,
        });
        const tasks = ["B-1", "B-2"].map((id) =>
            workTask("beads", id, ["personal", "AFK", "proposal", "dotfiles"]),
        );

        expect(await evaluate(tasks, { workspace: workspace() })).toEqual({
            ok: false,
            error: reason,
        });
    });

    it("Grill in the same repository: not excluded as repository prerequisites", async () => {
        const task = workTask("beads", "B-1", ["personal", "grill-me", "dotfiles"]);

        expect(await evaluate([task], { workspace: workspace() })).toMatchObject({
            ok: true,
            value: { candidates: [{ task: { id: "B-1" } }], excluded: [] },
        });
    });
});

describe("selectCandidates: ready to merge", () => {
    const merging = workTask("linear", "M-1", ["personal", "AFK", "ready-to-merge"]);
    const implementing = workTask("linear", "I-1", ["personal", "AFK", "implement"]);
    const until = new Date(NOW.getTime() + 70 * 60_000);
    const askedLater: MergeCheck = () =>
        Promise.resolve({ ok: true, value: { kind: "asked-later", until } });

    it("Merge slot: a ready-to-merge task is excluded as no free slot when the merge kind is full", async () => {
        const result = await evaluate([merging, implementing], {
            full: { grill: false, work: false, merge: true },
        });

        expect(result).toMatchObject({
            ok: true,
            value: {
                candidates: [{ task: implementing }],
                excluded: [{ id: "M-1", reason: "no-free-slot", stuck: false }],
            },
        });
    });

    it("Merge slot: a ready-to-merge task is kept when only the work and grill kinds are full", async () => {
        const result = await evaluate([merging], {
            full: { grill: true, work: true, merge: false },
        });

        expect(result).toMatchObject({
            ok: true,
            value: { candidates: [{ task: merging }], excluded: [] },
        });
    });

    it("Merge slot: a full merge kind leaves a work task alone", async () => {
        const result = await evaluate([implementing], {
            full: { grill: false, work: false, merge: true },
        });

        expect(result).toMatchObject({ ok: true, value: { candidates: [{ task: implementing }] } });
    });

    it("Within the wait: a task asked later is excluded as asked later, not stuck, with the end of the wait", async () => {
        const result = await evaluate([merging], { merge: askedLater });

        expect(result).toEqual({
            ok: true,
            value: {
                candidates: [],
                excluded: [
                    {
                        source: "linear",
                        id: "M-1",
                        title: "Task M-1",
                        reason: "asked-later",
                        detail: null,
                        stuck: false,
                        scope: "personal",
                        until: until.toISOString(),
                    },
                ],
                readyToClose: [],
            },
        });
    });

    it("Task asked later does not hold the others back: the implement candidate is kept", async () => {
        const result = await evaluate([merging, implementing], { merge: askedLater });

        expect(result).toMatchObject({
            ok: true,
            value: {
                candidates: [{ task: implementing, stage: "implement" }],
                excluded: [{ id: "M-1", reason: "asked-later" }],
            },
        });
    });

    it("comes before no free slot: a task asked later is excluded as asked later when the merge kind is full", async () => {
        const result = await evaluate([merging], {
            merge: askedLater,
            full: { grill: false, work: false, merge: true },
        });

        expect(result).toMatchObject({
            ok: true,
            value: { excluded: [{ reason: "asked-later" }] },
        });
    });

    it("Merged by hand: a task merged by hand is excluded as merged with the reason of the check", async () => {
        const merge: MergeCheck = () =>
            Promise.resolve({
                ok: true,
                value: { kind: "merged", detail: "pull request #12 was merged by hand" },
            });

        expect(await evaluate([merging], { merge })).toMatchObject({
            ok: true,
            value: {
                candidates: [],
                excluded: [
                    {
                        reason: "merged",
                        detail: "pull request #12 was merged by hand",
                        stuck: false,
                    },
                ],
            },
        });
    });

    it("Merged by hand: the check runs for a ready-to-merge task only", async () => {
        const checked: string[] = [];
        const merge: MergeCheck = (task) => {
            checked.push(task.id);
            return Promise.resolve({ ok: true, value: null });
        };

        await evaluate([merging, implementing], { merge });

        expect(checked).toEqual(["M-1"]);
    });

    it("Supplied task: a launch runs no check, so a task asked later is a candidate", async () => {
        const result = await evaluate([merging], { stage: "ready-to-merge" });

        expect(result).toMatchObject({ ok: true, value: { candidates: [{ task: merging }] } });
    });

    it("A check that fails fails the selection with its error", async () => {
        const merge: MergeCheck = () => Promise.resolve({ ok: false, error: "gh: offline" });

        expect(await evaluate([merging], { merge })).toEqual({ ok: false, error: "gh: offline" });
    });

    it("Finish left to do: a closed task merged by hand is excluded as merged, so the finish runs again", async () => {
        const closed = { ...merging, closed: true };
        const merge: MergeCheck = () =>
            Promise.resolve({
                ok: true,
                value: { kind: "merged", detail: "pull request #12 was merged by hand" },
            });

        expect(await evaluate([closed], { merge })).toMatchObject({
            ok: true,
            value: { candidates: [], excluded: [{ id: "M-1", reason: "merged" }] },
        });
    });

    it("Finish left to do: a closed task the check does not find merged is left out", async () => {
        const closed = { ...merging, closed: true };
        const empty = { ok: true, value: { candidates: [], excluded: [], readyToClose: [] } };

        expect(await evaluate([closed], { merge: askedLater })).toEqual(empty);
        expect(await evaluate([closed], {})).toEqual(empty);
    });

    it("Finish left to a task loop: a closed task a live task loop follows is left out, and the check never runs", async () => {
        const closed = { ...merging, closed: true };
        const checked: string[] = [];
        const merge: MergeCheck = (task) => {
            checked.push(task.id);
            return Promise.resolve({
                ok: true,
                value: { kind: "merged", detail: "pull request #12 is merged" },
            });
        };
        const followed = [
            { task: "linear:M-1" as const, dir: "/state/task-loops/linear-M-1", pid: 42 },
        ];

        expect(await evaluate([closed], { merge, followed })).toEqual({
            ok: true,
            value: { candidates: [], excluded: [], readyToClose: [] },
        });
        expect(checked).toEqual([]);
        expect(await evaluate([closed], { merge })).toMatchObject({
            ok: true,
            value: { excluded: [{ id: "M-1", reason: "merged" }] },
        });
    });

    it("Finish left to an open attempt: a closed task an attempt holds is left out, and the check never runs", async () => {
        const closed = { ...merging, closed: true };
        const held = attemptRecord({
            id: "linear:M-1:ready-to-merge:1",
            task: { source: "linear", id: "M-1", title: "Task M-1" },
            stage: "ready-to-merge",
        });
        const checked: string[] = [];
        const merge: MergeCheck = (task) => {
            checked.push(task.id);
            return Promise.resolve({
                ok: true,
                value: { kind: "merged", detail: "pull request #12 is merged" },
            });
        };

        expect(await evaluate([closed], { merge, records: [held] })).toEqual({
            ok: true,
            value: { candidates: [], excluded: [], readyToClose: [] },
        });
        expect(checked).toEqual([]);

        const discarded = { ...held, state: "discarded" as const };
        expect(await evaluate([closed], { merge, records: [discarded] })).toMatchObject({
            ok: true,
            value: { excluded: [{ id: "M-1", reason: "merged" }] },
        });
    });
});

// Spec work-selection, "A task left out by no-loop is excluded", and label-contract, "Near-miss
// no-loop".
describe("selectCandidates: no-loop", () => {
    const workspace = repositoryChecks([]); // no repository, so a read for one would make it stuck
    const noLoop = (labels: string[], overrides: Partial<WorkTask> = {}) =>
        workTask("linear", "TEST-1", [...labels, "no-loop"], overrides);
    const unread = () => vi.fn(() => Promise.reject(new Error("detail must not be read")));

    it("Task left out by no-loop: excluded as no-loop, no repository inferred, not stuck, no detail read", async () => {
        const task = noLoop(["personal", "AFK", "implement"]);
        const details = unread();

        expect(await evaluate([task], { details, workspace })).toMatchObject({
            ok: true,
            value: {
                candidates: [],
                excluded: [
                    {
                        source: "linear",
                        id: "TEST-1",
                        title: task.title,
                        reason: "no-loop",
                        detail: null,
                        stuck: false,
                        scope: "personal",
                    },
                ],
            },
        });
        expect(details).not.toHaveBeenCalled();
    });

    it("Taken task that carries no-loop: excluded as taken", async () => {
        const task = noLoop(["personal", "AFK", "implement", "taken"]);

        expect(await evaluate([task])).toMatchObject({
            value: { candidates: [], excluded: [{ reason: "taken" }] },
        });
    });

    it("Incomplete task that carries no-loop: excluded under classification", async () => {
        const task = noLoop(["grill-me"]);

        expect(await evaluate([task])).toMatchObject({
            value: { candidates: [], excluded: [{ reason: "classification", scope: null }] },
        });
    });

    it("comes after triage-me, the open attempt and the task loop", async () => {
        const marked = noLoop(["personal", "grill-me", "triage-me"]);
        const held = noLoop(["personal", "AFK", "proposal"]);
        const record = attemptRecord({
            id: "linear:TEST-1:proposal:1",
            task: { source: "linear", id: "TEST-1", title: "Task TEST-1" },
            stage: "proposal",
            state: "started",
        });
        const followed = [{ task: "linear:TEST-1" as const, dir: "/state/task-loops/x", pid: 42 }];

        expect(await evaluate([marked])).toMatchObject({
            value: { excluded: [{ reason: "triage-me" }] },
        });
        expect(await evaluate([held], { records: [record] })).toMatchObject({
            value: { excluded: [{ reason: "open-attempt" }] },
        });
        expect(await evaluate([held], { followed })).toMatchObject({
            value: { excluded: [{ reason: "task-loop" }] },
        });
    });

    it("comes before labelled this run, an unsupported stage and blocked", async () => {
        const labelled = noLoop(["personal", "AFK", "implement"]);
        const unsupported = noLoop(["personal", "AFK", "wrap-up"]);
        const blocked = noLoop(["personal", "AFK", "implement"], { blockedBy: ["TEST-0"] });

        expect(
            await evaluate([labelled], { labelledThisRun: new Set(["linear:TEST-1"]) }),
        ).toMatchObject({ value: { excluded: [{ reason: "no-loop" }] } });
        expect(await evaluate([unsupported])).toMatchObject({
            value: { excluded: [{ reason: "no-loop" }] },
        });
        expect(await evaluate([blocked])).toMatchObject({
            value: { excluded: [{ reason: "no-loop", detail: null }] },
        });
    });

    it("No-loop task in external-review: excluded as no-loop, its pull request is never read", async () => {
        const task = noLoop(["personal", "AFK", "external-review"]);
        const wait = vi.fn(() => Promise.reject(new Error("the pull request must not be read")));

        expect(await evaluate([task], { wait })).toMatchObject({
            value: { candidates: [], excluded: [{ reason: "no-loop" }] },
        });
        expect(wait).not.toHaveBeenCalled();
    });

    it("Subtask of a no-loop task: the label is the task's own, so a subtask without it is a candidate", async () => {
        const subtask = workTask("linear", "TEST-2", ["personal", "AFK", "implement"], {
            parent: { id: "TEST-1", url: null },
        });

        expect(await evaluate([noLoop(["personal", "AFK", "implement"]), subtask])).toMatchObject({
            value: {
                candidates: [{ task: { id: "TEST-2" } }],
                excluded: [{ id: "TEST-1", reason: "no-loop" }],
            },
        });
    });

    it("No-loop parent whose children are closed: excluded as no-loop, not listed as ready to close", async () => {
        const parent = noLoop(["personal", "AFK", "proposal"], { children: [], childCount: 2 });

        expect(await evaluate([parent])).toMatchObject({
            ok: true,
            value: { candidates: [], excluded: [{ reason: "no-loop" }], readyToClose: [] },
        });
    });

    it("Near-miss no-loop: a task that carries No-Loop is not excluded as no-loop", async () => {
        const task = workTask("linear", "TEST-1", ["personal", "AFK", "implement", "No-Loop"]);

        expect(await evaluate([task])).toMatchObject({
            ok: true,
            value: { candidates: [{ task }], excluded: [] },
        });
    });

    it("Named: a launch for a supplied task ignores the label, and every other exclusion still applies", async () => {
        expect(
            await evaluate([noLoop(["personal", "AFK", "implement"])], { named: true }),
        ).toMatchObject({ value: { candidates: [{ stage: "implement" }], excluded: [] } });
        expect(
            await evaluate([noLoop(["personal", "AFK", "implement", "taken"])], { named: true }),
        ).toMatchObject({ value: { excluded: [{ reason: "taken" }] } });
        expect(
            await evaluate([noLoop(["personal", "grill-me", "triage-me"])], { named: true }),
        ).toMatchObject({ value: { excluded: [{ reason: "triage-me" }] } });
        expect(
            await evaluate([noLoop(["personal", "AFK", "implement"], { blockedBy: ["TEST-0"] })], {
                named: true,
            }),
        ).toMatchObject({ value: { excluded: [{ reason: "blocked" }] } });
    });
});

// Spec work-selection, "A merged no-loop task is finished" (design D4).
describe("selectCandidates: a no-loop task in ready-to-merge", () => {
    const LABELS = ["personal", "HITL", "ready-to-merge", "no-loop"];
    const merging = workTask("linear", "M-1", LABELS);
    const merged: MergeCheck = () =>
        Promise.resolve({
            ok: true,
            value: { kind: "merged", detail: "pull request #12 was merged by hand" },
        });
    const open: MergeCheck = () => Promise.resolve({ ok: true, value: null });

    it("Merged by hand: excluded as merged, with the reason of the check", async () => {
        expect(await evaluate([merging], { merge: merged })).toMatchObject({
            ok: true,
            value: {
                candidates: [],
                excluded: [
                    {
                        id: "M-1",
                        reason: "merged",
                        detail: "pull request #12 was merged by hand",
                        stuck: false,
                    },
                ],
            },
        });
    });

    it("Merged by hand while blocked: excluded as no-loop, the merge check never runs", async () => {
        const blocked = workTask("linear", "M-1", LABELS, { blockedBy: ["M-0"] });
        const merge = vi.fn(merged);

        expect(await evaluate([blocked], { merge })).toMatchObject({
            value: { excluded: [{ id: "M-1", reason: "no-loop", detail: null }] },
        });
        expect(merge).not.toHaveBeenCalled();
    });

    it("Not merged: excluded as no-loop, also when the check would have it asked later", async () => {
        const later: MergeCheck = () =>
            Promise.resolve({ ok: true, value: { kind: "asked-later", until: NOW } });

        expect(await evaluate([merging], { merge: open })).toMatchObject({
            value: { candidates: [], excluded: [{ reason: "no-loop" }] },
        });
        expect(await evaluate([merging], { merge: later })).toMatchObject({
            value: { candidates: [], excluded: [{ reason: "no-loop" }] },
        });
    });

    it("Not merged: the detail is read, the label is the only reason it is not a candidate", async () => {
        const details = vi.fn((listed: readonly WorkTask[]) =>
            Promise.resolve({ ok: true as const, value: [...listed] }),
        );
        const found = await evaluate([merging], { details, merge: open });

        expect(found).toMatchObject({ value: { excluded: [{ reason: "no-loop" }] } });
        expect(details).toHaveBeenCalledTimes(1);

        const unlabelled = workTask("linear", "M-1", LABELS.slice(0, -1));
        expect(await evaluate([unlabelled], { details, merge: open })).toMatchObject({
            value: { candidates: [{ stage: "ready-to-merge" }], excluded: [] },
        });
    });

    it("A read that fails is an error, as for a task without the label", async () => {
        const merge: MergeCheck = () => Promise.resolve({ ok: false, error: "gh: offline" });

        expect(await evaluate([merging], { merge })).toEqual({ ok: false, error: "gh: offline" });
    });

    it("Without the merge check, as in a manual run, no read is paid and it is no-loop", async () => {
        const details = vi.fn(() => Promise.reject(new Error("detail must not be read")));

        expect(await evaluate([merging], { details })).toMatchObject({
            value: { excluded: [{ reason: "no-loop" }] },
        });
        expect(details).not.toHaveBeenCalled();
    });

    it("Other stages never run the merge check", async () => {
        const merge = vi.fn(merged);
        const task = workTask("linear", "I-1", ["personal", "AFK", "implement", "no-loop"]);

        expect(await evaluate([task], { merge })).toMatchObject({
            value: { excluded: [{ reason: "no-loop" }] },
        });
        expect(merge).not.toHaveBeenCalled();
    });

    it("A closed task merged by hand is finished whether or not it carries no-loop", async () => {
        const closed = { ...merging, closed: true };

        expect(await evaluate([closed], { merge: merged })).toMatchObject({
            ok: true,
            value: { candidates: [], excluded: [{ id: "M-1", reason: "merged" }] },
        });
        expect(await evaluate([closed], { merge: open })).toEqual({
            ok: true,
            value: { candidates: [], excluded: [], readyToClose: [] },
        });
    });
});
