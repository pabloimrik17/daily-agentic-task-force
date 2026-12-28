// The end of a task loop whose task's host is another machine: only the loop launches there, and it
// leaves the task alone while the task loop lives. The runs are whole, with only the edges of the
// machine faked.

import { readFileSync } from "node:fs";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { dispatched } from "../dispatch/test-fixtures.ts";
import { updatePointer } from "../dispatch/pointers.ts";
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

// `labels` is read again by each iteration; `between` runs in the wait after each one, and the
// third wait stops a task loop that has not ended by itself.
const taskLoop = async (
    labels: () => string[],
    between?: (wait: number) => Promise<unknown>,
    isClosed = false,
): Promise<{ waits: number; reason: string | undefined; launched: unknown[] }> => {
    const { deps, requests, created, workspace } = loopEdges(machine, copyDir, {
        tasks: () => [workTask("linear", "DOT-9", labels(), { closed: isClosed })],
        iterations: 3,
        answering: () => LAUNCHED,
    });
    let waits = 0;
    const wait: MainDependencies["wait"] = async (ms, signal) => {
        waits += 1;
        await between?.(waits);
        await deps.wait(ms, signal);
    };
    expect(await main(["--loop", "--apply", "--task", "linear:DOT-9"], { ...deps, wait })).toBe(0);
    const notices = readFileSync(join(taskLoopDir(machine.state, TASK), "loop.notices"), "utf8");
    return {
        waits,
        reason: / ■ loop stopped: (.*)$/m.exec(notices)?.[1],
        launched: [...requests, ...created, ...workspace.calls],
    };
};

describe("a task loop whose task's host is another machine", () => {
    it("ends after its first iteration, naming the host, when no attempt is open there", async () => {
        await dispatched(machine.state);
        await endedThere();
        const { waits, reason, launched } = await taskLoop(() => ["personal", "AFK", "implement"]);
        expect(reason).toMatch(/^linear:DOT-9 .*\bstudio\b/);
        expect(waits).toBe(0);
        expect(launched).toEqual([]);
    });

    it("waits for the attempt open there, and ends, naming the host, once it has ended", async () => {
        await dispatched(machine.state);
        let labels = ["personal", "AFK", "implement", "taken"];
        const { waits, reason, launched } = await taskLoop(
            () => labels,
            async (wait) => {
                if (wait !== 2) {
                    return;
                }

                await endedThere();
                labels = ["personal", "AFK", "code-review"];
            },
        );
        expect(reason).toMatch(/^linear:DOT-9 .*\bstudio\b/);
        expect(waits).toBe(2);
        expect(launched).toEqual([]);
    });

    it("ends as not open for a closed task, whose merge only that host looks up", async () => {
        await dispatched(machine.state);
        await endedThere();
        const labels = (): string[] => ["personal", "AFK", "ready-to-merge"];
        const { waits, reason, launched } = await taskLoop(labels, undefined, true);
        expect(reason).toBe("linear:DOT-9 is not an open task");
        expect(waits).toBe(0);
        expect(launched).toEqual([]);
    });

    it("leaves a named launch of the task waiting, with the host in its reason", async () => {
        await dispatched(machine.state);
        await endedThere();
        const { deps, requests, created, workspace, out } = loopEdges(machine, copyDir, {
            tasks: () => [workTask("linear", "DOT-9", ["personal", "AFK", "implement"])],
            answering: () => LAUNCHED,
        });
        expect(await main(["--apply", "--task", "linear:DOT-9"], deps)).toBe(2);
        expect(out.join("\n")).toMatch(/linear:DOT-9 is excluded: .*\bstudio\b/);
        expect([...requests, ...created, ...workspace.calls]).toEqual([]);
    });

    it("names the host in a named launch that the quota gate stops", async () => {
        await dispatched(machine.state);
        await endedThere();
        const { deps, requests, created, workspace, out } = loopEdges(machine, copyDir, {
            tasks: () => [workTask("linear", "DOT-9", ["personal", "AFK", "implement"])],
            spent: () => true,
            answering: () => LAUNCHED,
        });
        expect(await main(["--apply", "--task", "linear:DOT-9"], deps)).toBe(2);
        const text = out.join("\n");
        expect(text).toContain("[quota-gate] wait");
        expect(text).not.toContain("[launch]");
        expect(text).toContain(
            "    - the task's attempts are on studio, and only the loop with --apply launches there",
        );
        expect([...requests, ...created, ...workspace.calls]).toEqual([]);
    });
});
