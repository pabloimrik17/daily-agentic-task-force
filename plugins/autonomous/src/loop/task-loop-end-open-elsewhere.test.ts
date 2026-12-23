// The end of a task loop whose task has an attempt open on another host: the runs are whole, with
// only the edges of the machine faked, and the pointers are those the loop left on this machine.

import { readFileSync } from "node:fs";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AttemptId } from "../attempts/record.ts";
import { ATTEMPT, dispatched } from "../dispatch/test-fixtures.ts";
import type { RunReport } from "../report.ts";
import { main } from "../run.ts";
import {
    holdPrerequisites,
    type SelectWorkspace,
    selectWorkspace,
    workTask,
} from "../select/test-fixtures.ts";
import type { WorkTask } from "../select/types.ts";
import { writeCopy } from "../update/fixtures/fake-cache.ts";
import { LAUNCHED, loopEdges } from "./dispatch-fixtures.ts";
import { taskLoopDir } from "./task-loops.ts";

const TASK = { source: "linear", id: "DOT-9" } as const;
const MERGE = "linear:DOT-9:ready-to-merge:1" as AttemptId;
const STILL_ITERATING = "received SIGTERM";

const RUNNING_THERE = ["personal", "AFK", "implement", "taken"];
const TWO_STAGES = ["personal", "AFK", "implement", "code-review", "taken"];

let machine: SelectWorkspace;
let copyDir: string;

beforeEach(async () => {
    machine = selectWorkspace();
    copyDir = await writeCopy(machine.state, "3.9.0");
    holdPrerequisites();
});

afterEach(async () => {
    vi.restoreAllMocks();
    await machine.remove();
});

const listed = (labels: string[]) => [workTask("linear", "DOT-9", labels)];

// Why the task loop stopped: its own end, or the signal sent in the wait after its second iteration.
async function stopReason(tasks: WorkTask[]): Promise<string | undefined> {
    const { deps, requests, created, workspace } = loopEdges(machine, copyDir, {
        tasks: () => tasks,
        iterations: 2,
        answering: () => LAUNCHED,
    });
    expect(await main(["--loop", "--apply", "--task", "linear:DOT-9"], deps)).toBe(0);
    expect(requests).toEqual([]);
    expect([...created, ...workspace.calls]).toEqual([]);
    const notices = readFileSync(join(taskLoopDir(machine.state, TASK), "loop.notices"), "utf8");
    return / ■ loop stopped: (.*)$/m.exec(notices)?.[1];
}

describe("a task loop whose task's attempt is retained on another host", () => {
    it.each([
        ["still in its stage", RUNNING_THERE],
        ["with two stage labels", TWO_STAGES],
    ])("ends, naming the attempt and its host, with the task %s", async (_, labels) => {
        await dispatched(machine.state, { state: "retained" });
        const reason = await stopReason(listed(labels));
        expect(reason).toMatch(/^linear:DOT-9 needs you: /);
        expect(reason).toContain(ATTEMPT);
        expect(reason).toContain("studio");
    });

    it("ends the same way when the task is no longer open", async () => {
        await dispatched(machine.state, { state: "retained" });
        const reason = await stopReason([]);
        expect(reason).toMatch(/^linear:DOT-9 needs you: /);
        expect(reason).toContain(ATTEMPT);
        expect(reason).toContain("studio");
    });

    it("does not end for another task's attempt", async () => {
        await dispatched(machine.state);
        await dispatched(machine.state, {
            launch: "launch-2",
            task: { source: "linear", id: "DOT-8", title: "Another task" },
            attempt: "linear:DOT-8:implement:1" as AttemptId,
            state: "retained",
        });
        expect(await stopReason(listed(RUNNING_THERE))).toBe(STILL_ITERATING);
    });
});

describe("a run given a task whose attempt is retained on another host", () => {
    it.each([
        ["still in its stage", RUNNING_THERE],
        ["with two stage labels", TWO_STAGES],
    ])("waits on the attempt and its host, with the task %s", async (_, labels) => {
        await dispatched(machine.state, { state: "retained" });
        const { deps, out } = loopEdges(machine, copyDir, {
            tasks: () => listed(labels),
            answering: () => LAUNCHED,
        });

        await main(["--task", "linear:DOT-9", "--json"], deps);

        const { steps } = JSON.parse(out[0]!) as RunReport;
        const reason = steps.find(({ step }) => step === "launch")?.reasons[0];
        expect(reason).toContain(ATTEMPT);
        expect(reason).toContain("studio");
    });
});

describe("a task loop whose task's attempt still runs on another host", () => {
    it("keeps waiting for it", async () => {
        await dispatched(machine.state);
        expect(await stopReason(listed(RUNNING_THERE))).toBe(STILL_ITERATING);
    });

    it("keeps waiting while the task carries two stage labels", async () => {
        await dispatched(machine.state);
        expect(await stopReason(listed(TWO_STAGES))).toBe(STILL_ITERATING);
    });

    it("keeps waiting when the merge closed the task before its session ended", async () => {
        await dispatched(machine.state, { stage: "ready-to-merge", attempt: MERGE });
        expect(await stopReason([])).toBe(STILL_ITERATING);
    });

    it("keeps waiting when the task closed and the host has not named the attempt yet", async () => {
        await dispatched(machine.state, { attempt: null });
        expect(await stopReason([])).toBe(STILL_ITERATING);
    });

    it("ends once the task is not open and only another task has an attempt there", async () => {
        await dispatched(machine.state, {
            task: { source: "linear", id: "DOT-8", title: "Another task" },
            attempt: "linear:DOT-8:implement:1" as AttemptId,
        });
        expect(await stopReason([])).toBe("linear:DOT-9 is not an open task");
    });
});
