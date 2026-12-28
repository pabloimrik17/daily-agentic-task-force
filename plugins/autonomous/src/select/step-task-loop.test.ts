// The select step beside task loops (spec work-selection, "A task a task loop follows is excluded";
// spec slot-limits, "Only the loop is bound"; design D3, D5 and D6 of add-task-loop).

import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";

import { acquireLoopLock } from "../attempts/lock.ts";
import type { TaskRef } from "../attempts/record.ts";
import { writeRecord } from "../attempts/state.ts";
import { record } from "../attempts/test-fixtures.ts";
import type { CapacityData } from "../capacity/step.ts";
import { writeLoopArgs } from "../loop/files.ts";
import { taskLoopDir } from "../loop/task-loops.ts";
import type { StepResult } from "../runner.ts";
import { selectStep, slots } from "./step.ts";
import {
    closingTrackers,
    fakePullRequests,
    holdPrerequisites,
    locatedReader,
    readyToMergeState,
    selectContext,
    selectWorkspace,
    workTask,
    type SelectWorkspace,
} from "./test-fixtures.ts";
import type { SelectData, StageName, WorkTask } from "./types.ts";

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

// A pid no process holds: above the largest pid macOS and Linux give by default.
const DEAD = 2 ** 22;

const DOT_120: TaskRef = { source: "linear", id: "DOT-120" };

const IMPLEMENT = ["personal", "AFK", "implement"];

let workspace: SelectWorkspace;

beforeEach(() => {
    workspace = selectWorkspace();
    holdPrerequisites();
});

afterEach(async () => {
    vi.restoreAllMocks();
    await workspace.remove();
});

// The task loop of `task` in the state directory, its lock owned by `pid`, as `runLoop` leaves it.
async function taskLoop(
    task: TaskRef,
    pid: number,
    state: string = workspace.state,
): Promise<string> {
    const dir = taskLoopDir(state, task);
    const held = await acquireLoopLock(dir, pid);
    if (!held.ok) {
        throw new Error(held.error);
    }
    await writeLoopArgs(dir, ["--apply", "--task", `${task.source}:${task.id}`]);
    return dir;
}

async function run(tasks: WorkTask[], args: Parameters<typeof selectContext>[0]["args"] = {}) {
    const calls: string[] = [];
    return selectStep.run(
        selectContext({ workspace, calls, readers: [locatedReader("linear", tasks, calls)], args }),
    );
}

// The text report with every exclusion's detail removed: what it was before the details.
function withoutDetails(result: StepResult<SelectData>): StepResult<SelectData> {
    const excluded = result.data.excluded.map((task) => ({ ...task, detail: null }));
    return { ...result, data: { ...result.data, excluded } };
}

describe("select: a task a task loop follows", () => {
    it("Task followed between two stages: excluded as task loop, naming its pid, and not selected", async () => {
        await taskLoop(DOT_120, process.pid);

        const result = await run([workTask("linear", "DOT-120", IMPLEMENT)], { loop: true });

        expect(result).toMatchObject({ outcome: "wait", reasons: ["1 task loop"] });
        expect(result.data.selected).toBeNull();
        expect(result.data.excluded).toEqual([
            {
                source: "linear",
                id: "DOT-120",
                title: "Task DOT-120",
                reason: "task-loop",
                detail: `pid ${process.pid}`,
                stuck: false,
                scope: "personal",
            },
        ]);
        expect(selectStep.render(result)).toContain(
            `    task loop: 1\n      linear → DOT-120 → Task DOT-120 → pid ${process.pid}`,
        );
    });

    it("leaves the other tasks to the selection", async () => {
        await taskLoop(DOT_120, process.pid);

        const result = await run([
            workTask("linear", "DOT-120", IMPLEMENT),
            workTask("linear", "DOT-121", IMPLEMENT),
        ]);

        expect(result.data.selected).toMatchObject({ id: "DOT-121" });
        expect(result.data.excluded.map(({ id, reason }) => [id, reason])).toEqual([
            ["DOT-120", "task-loop"],
        ]);
    });

    it("comes after classification", async () => {
        await taskLoop(DOT_120, process.pid);

        const result = await run([workTask("linear", "DOT-120", ["implement"])]);

        expect(result.data.excluded).toMatchObject([{ id: "DOT-120", reason: "classification" }]);
    });

    it("comes before every other exclusion: an open attempt, taken and triage-me", async () => {
        await taskLoop(DOT_120, process.pid);
        await writeRecord(
            workspace.state,
            record({
                id: "linear:DOT-120:implement:1",
                task: { ...DOT_120, title: "Task DOT-120" },
                stage: "implement",
            }),
        );

        const result = await run([
            workTask("linear", "DOT-120", [...IMPLEMENT, "taken", "triage-me"], {
                blockedBy: ["DOT-119"],
            }),
        ]);

        expect(result.data.excluded).toMatchObject([{ id: "DOT-120", reason: "task-loop" }]);
    });

    it("Task loop that died: the task is not excluded and is selected", async () => {
        await taskLoop(DOT_120, DEAD);

        const result = await run([workTask("linear", "DOT-120", IMPLEMENT)], { loop: true });

        expect(result.data.excluded).toEqual([]);
        expect(result.data.selected).toMatchObject({ id: "DOT-120", stage: "implement" });
    });

    it("Not counted as stuck: no stuck section names the task", async () => {
        await taskLoop(DOT_120, process.pid);

        const result = await run([workTask("linear", "DOT-120", IMPLEMENT)], { loop: true });

        expect(result.data.excluded.filter((task) => task.stuck)).toEqual([]);
        expect(selectStep.render(result)).not.toContain("stuck");
    });

    it("excludes the task of each live task loop, and only those", async () => {
        await taskLoop(DOT_120, process.pid);
        await taskLoop({ source: "github", id: "owner/repo#7" }, process.pid);
        await taskLoop({ source: "linear", id: "DOT-121" }, DEAD);

        const result = await run([
            workTask("linear", "DOT-120", IMPLEMENT),
            workTask("linear", "DOT-121", IMPLEMENT),
        ]);

        expect(result.data.excluded.map(({ id }) => id)).toEqual(["DOT-120"]);
        expect(result.data.selected).toMatchObject({ id: "DOT-121" });
    });

    it("leaves the data as it was when no task loop exists", async () => {
        const result = await run([workTask("linear", "DOT-120", IMPLEMENT)]);

        expect(result.data).not.toHaveProperty("taskLoopsUnreadable");
        expect(selectStep.render(result)).not.toContain("task loop");
    });

    it("Unreadable lock: excludes nothing, and the data and the text report name it", async () => {
        const dir = taskLoopDir(workspace.state, DOT_120);
        mkdirSync(dir, { recursive: true });
        writeFileSync(join(dir, "loop.lock"), "not json");

        const result = await run([workTask("linear", "DOT-120", IMPLEMENT)]);

        expect(result.data.excluded).toEqual([]);
        expect(result.data.selected).toMatchObject({ id: "DOT-120" });
        expect(result.data.taskLoopsUnreadable).toEqual([`${dir}: the loop lock names no owner`]);
        expect(selectStep.render(result)).toContain(
            `  unreadable task loop: ${dir}: the loop lock names no owner`,
        );
    });

    it("Unreadable arguments: a live task loop that recorded no task excludes nothing, and is named", async () => {
        const dir = taskLoopDir(workspace.state, DOT_120);
        const held = await acquireLoopLock(dir, process.pid);
        expect(held.ok).toBe(true);
        writeFileSync(join(dir, "loop.args.json"), "{");

        const result = await run([workTask("linear", "DOT-120", IMPLEMENT)]);

        expect(result.data.excluded).toEqual([]);
        expect(result.data.taskLoopsUnreadable).toEqual([
            `${dir}: the recorded arguments name no task`,
        ]);
    });

    it("names an unreadable task loop when the step is not evaluable too", async () => {
        const dir = taskLoopDir(workspace.state, DOT_120);
        mkdirSync(dir, { recursive: true });
        writeFileSync(join(dir, "loop.lock"), "not json");
        const brokenDir = join(workspace.state, "attempts", "beads", "broken", "implement", "1");
        mkdirSync(brokenDir, { recursive: true });
        writeFileSync(join(brokenDir, "record.json"), "{");

        const result = await run([workTask("linear", "DOT-120", IMPLEMENT)]);

        expect(result.outcome).toBe("not-evaluable");
        expect(result.data.taskLoopsUnreadable).toHaveLength(1);
    });
});

describe("select: a closed ready-to-merge task a task loop follows", () => {
    const MERGED = {
        number: 12,
        url: "https://example.test/pull/12",
        title: "Build",
        state: "MERGED",
    } as const;
    const LABELS = ["personal", "AFK", "ready-to-merge"];
    const kept: string[] = [];

    afterEach(() => {
        for (const directory of kept.splice(0)) {
            rmSync(directory, { recursive: true, force: true });
        }
    });

    // DOT-7 closed, its pull request merged by hand, its label not yet removed.
    async function finishing(isFollowed: boolean, calls: string[]) {
        const state = await readyToMergeState({ source: "linear", id: "DOT-7" }, {});
        kept.push(state);
        if (isFollowed) {
            await taskLoop({ source: "linear", id: "DOT-7" }, process.pid, state);
        }
        const closed = { ...workTask("linear", "DOT-7", LABELS), closed: true };
        return selectStep.run(
            selectContext({
                workspace,
                calls,
                readers: [locatedReader("linear", [closed], calls)],
                pullRequests: fakePullRequests(calls, { any: MERGED }),
                trackers: closingTrackers(calls, "DOT-7", LABELS),
                state,
                args: { apply: true },
            }),
        );
    }

    it("Followed: select neither finishes nor lists it, so only its task loop does", async () => {
        const calls: string[] = [];

        const result = await finishing(true, calls);

        expect(result.data.excluded).toEqual([]);
        expect(result.data.selected).toBeNull();
        expect(calls.filter((call) => call.startsWith("linear:remove"))).toEqual([]);
        expect(calls.filter((call) => call.startsWith("linear:close"))).toEqual([]);
    });

    it("Not followed: select finishes it as before", async () => {
        const calls: string[] = [];

        const result = await finishing(false, calls);

        expect(result.data.excluded).toMatchObject([{ id: "DOT-7", reason: "merged" }]);
        expect(calls).toContain("linear:removeLabel:DOT-7:ready-to-merge");
    });
});

describe("select: what an exclusion names", () => {
    it("Split: a Linear task with two open children names both, and the text report is unchanged", async () => {
        const calls: string[] = [];
        const tasks = [workTask("linear", "DOT-120", IMPLEMENT)];
        const details = { "DOT-120": { children: ["DOT-121", "DOT-122"], childCount: 2 } };
        const result = await selectStep.run(
            selectContext({
                workspace,
                calls,
                readers: [locatedReader("linear", tasks, calls, { details })],
            }),
        );

        expect(result.data.excluded).toMatchObject([
            { id: "DOT-120", reason: "split", detail: "linear:DOT-121, linear:DOT-122" },
        ]);
        expect(result.data.readyToClose).toEqual([]);
        expect(result.reasons).toEqual(["1 split"]);
        expect(selectStep.render(result)).toBe(selectStep.render(withoutDetails(result)));
    });

    it("Split: a parent whose subtasks are all closed names none", async () => {
        const calls: string[] = [];
        const tasks = [workTask("linear", "DOT-120", ["personal", "AFK", "proposal"])];
        const details = { "DOT-120": { children: [], childCount: 2 } };
        const result = await selectStep.run(
            selectContext({
                workspace,
                calls,
                readers: [locatedReader("linear", tasks, calls, { details })],
            }),
        );

        expect(result.data.excluded).toMatchObject([
            { id: "DOT-120", reason: "split", detail: null },
        ]);
    });

    it("Classification: names the groups the task lacks, and the text report is unchanged", async () => {
        const result = await run([
            workTask("linear", "DOT-120", ["implement"]),
            workTask("linear", "DOT-121", ["personal", "work", "AFK", "implement"]),
        ]);

        expect(result.data.excluded).toMatchObject([
            { id: "DOT-120", reason: "classification", detail: "scope, autonomy" },
            { id: "DOT-121", reason: "classification", detail: "scope" },
        ]);
        expect(selectStep.render(result)).toBe(selectStep.render(withoutDetails(result)));
    });

    it("Unsupported stage: names the next stage, and the text report is unchanged", async () => {
        notSupported("wrap-up");
        const result = await run([workTask("linear", "DOT-120", ["personal", "AFK", "wrap-up"])]);

        expect(result.data.excluded).toMatchObject([
            { id: "DOT-120", reason: "unsupported-stage", detail: "wrap-up" },
        ]);
        expect(selectStep.render(result)).toBe(selectStep.render(withoutDetails(result)));
    });

    it("Blocked: names the open blockers, and the text report is unchanged", async () => {
        const result = await run([
            workTask("linear", "DOT-120", IMPLEMENT, { blockedBy: ["DOT-119", "DOT-118"] }),
        ]);

        expect(result.data.excluded).toMatchObject([
            { id: "DOT-120", reason: "blocked", detail: "DOT-119, DOT-118", stuck: false },
        ]);
        expect(result.reasons).toEqual(["1 blocked"]);
        expect(selectStep.render(result)).toBe(selectStep.render(withoutDetails(result)));
    });
});

describe("select: the slots of a task loop", () => {
    const full = (): StepResult<CapacityData> => {
        const kind = {
            occupied: 2,
            limit: 1,
            source: "default" as const,
            attempts: [],
            named: [],
            full: true,
        };
        return {
            step: "capacity",
            tier: "code",
            outcome: "advance",
            reasons: [],
            data: { grill: kind, work: kind, merge: kind },
        };
    };

    const context = (args: Parameters<typeof selectContext>[0]["args"]) =>
        selectContext({ calls: [], readers: [], results: [full()], args });

    it("An iteration of the loop is still bound", () => {
        expect(slots(context({ loop: true }))).toEqual({
            full: { grill: true, work: true, merge: true },
        });
    });

    it("Task loop over the limit: an iteration of a task loop binds no slot", () => {
        expect(slots(context({ loop: true, task: DOT_120 }))).toEqual({});
    });

    it("Manual run over the limit: a run given a task binds no slot", () => {
        expect(slots(context({ task: DOT_120 }))).toEqual({});
    });
});
