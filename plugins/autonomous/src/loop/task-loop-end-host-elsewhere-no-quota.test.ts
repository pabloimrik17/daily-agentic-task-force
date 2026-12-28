// The end of a task loop whose task's host is another machine while this machine has no quota: the
// quota gate waits before `launch` can say where the task's host is. The runs are whole, with only
// the edges of the machine faked.

import { readFileSync } from "node:fs";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { updatePointer } from "../dispatch/pointers.ts";
import { dispatched } from "../dispatch/test-fixtures.ts";
import type { RunReport } from "../report.ts";
import { main, type MainDeps as MainDependencies } from "../run.ts";
import {
    holdPrerequisites,
    selectWorkspace,
    workTask,
    type SelectWorkspace,
} from "../select/test-fixtures.ts";
import { writeCopy } from "../update/fixtures/fake-cache.ts";
import { LAUNCHED, loopEdges } from "./dispatch-fixtures.ts";
import { taskLoopDir } from "./task-loops.ts";

const TASK = { source: "linear", id: "DOT-9" } as const;
const RUNNING_THERE = ["personal", "AFK", "implement", "taken"];
const NEXT_STAGE = ["personal", "AFK", "code-review"];
const STILL_ITERATING = "received SIGTERM";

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

const endedThere = async () =>
    updatePointer(machine.state, "launch-1", { state: "completed", open: false });

interface Run {
    labels: () => string[]; // read again by each iteration
    between?: (wait: number) => Promise<unknown>; // runs in the wait after each iteration
}

// The third wait stops a task loop that has not ended by itself.
async function taskLoop({ labels, between }: Run) {
    const { deps, requests, created, workspace } = loopEdges(machine, copyDir, {
        tasks: () => [workTask("linear", "DOT-9", labels())],
        iterations: 3,
        spent: () => true,
        answering: () => LAUNCHED,
    });
    let waits = 0;
    const wait: MainDependencies["wait"] = async (ms, signal) => {
        waits += 1;
        await between?.(waits);
        await deps.wait(ms, signal);
    };
    const args = ["--loop", "--apply", "--json", "--task", "linear:DOT-9"];
    expect(await main(args, { ...deps, wait })).toBe(0);
    const fileOf = (name: string) =>
        readFileSync(join(taskLoopDir(machine.state, TASK), name), "utf8");
    const iterations = fileOf("loop.log")
        .split("\n")
        .filter((line) => line.includes('"autonomous.run.v2"'))
        .map((line) => (JSON.parse(line) as RunReport).steps)
        .map((steps) => steps.map(({ step, outcome }) => `${step} ${outcome}`));
    return {
        waits,
        iterations,
        reason: / ■ loop stopped: (.*)$/m.exec(fileOf("loop.notices"))?.[1],
        launched: [...requests, ...created, ...workspace.calls],
    };
}

const STOPPED_AT_THE_GATE = ["reconcile advance", "capacity advance", "quota-gate wait"];

describe("a task loop whose task's host is another machine, this machine out of quota", () => {
    it("ends after its first iteration, naming the host, when no attempt is open there", async () => {
        await dispatched(machine.state);
        await endedThere();
        const { waits, reason, launched } = await taskLoop({ labels: () => NEXT_STAGE });
        expect(launched).toEqual([]);
        expect(reason).toMatch(/^linear:DOT-9 .*\bstudio\b/);
        expect(waits).toBe(0);
    });

    it("ends, naming the host, once the attempt open there has ended", async () => {
        await dispatched(machine.state);
        let labels = RUNNING_THERE;
        const { waits, reason, launched } = await taskLoop({
            labels: () => labels,
            between: async (wait) => {
                if (wait !== 2) {
                    return;
                }

                await endedThere();
                labels = NEXT_STAGE;
            },
        });
        expect(launched).toEqual([]);
        expect(reason).toMatch(/^linear:DOT-9 .*\bstudio\b/);
        expect(waits).toBe(2);
    });

    it("keeps waiting while the attempt is open there", async () => {
        await dispatched(machine.state);
        const { iterations, reason, launched } = await taskLoop({ labels: () => RUNNING_THERE });
        expect(launched).toEqual([]);
        expect(reason).toBe(STILL_ITERATING);
        expect(iterations).toEqual(Array.from({ length: 3 }, () => STOPPED_AT_THE_GATE));
    });
});
