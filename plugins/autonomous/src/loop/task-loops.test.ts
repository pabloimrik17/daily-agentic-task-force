import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { tempState as temporaryState } from "../attempts/test-fixtures.ts";
import { writeLoopArgs } from "./files.ts";
import { DEAD, NOW } from "./test-fixtures.ts";
import { isInTaskLoop, liveTaskLoops, loopDir, taskLoopDir, taskLoopKey } from "./task-loops.ts";

const STATES: string[] = [];
afterAll(() => {
    for (const dir of STATES) {
        rmSync(dir, { recursive: true, force: true });
    }
});

function state(): string {
    const dir = temporaryState();
    STATES.push(dir);
    return dir;
}

const DOT = { source: "linear", id: "DOT-120" } as const;

// A task loop's directory under `state`, with the lock of `pid` when given and the arguments
// of the loop when given.
async function taskLoop(
    dir: string,
    task: { source: "linear" | "beads" | "github"; id: string },
    held: { pid?: number | "ownerless"; args?: string[] },
): Promise<string> {
    const at = taskLoopDir(dir, task);
    mkdirSync(at, { recursive: true });
    if (held.pid === "ownerless") {
        writeFileSync(join(at, "loop.lock"), "");
    } else if (held.pid !== undefined) {
        writeFileSync(
            join(at, "loop.lock"),
            JSON.stringify({ pid: held.pid, startedAt: new Date().toISOString() }),
        );
    }
    if (held.args !== undefined) {
        await writeLoopArgs(at, held.args);
    }
    return at;
}

describe("taskLoopKey", () => {
    it("gives the three sources distinct keys with no slash or hash", () => {
        const keys = [
            taskLoopKey({ source: "linear", id: "DOT-120" }),
            taskLoopKey({ source: "beads", id: "agentic-task-2x0" }),
            taskLoopKey({ source: "github", id: "o/r#228" }),
        ];
        expect(keys).toEqual(["linear-DOT-120", "beads-agentic-task-2x0", "github-o%2Fr%23228"]);
        expect(new Set(keys).size).toBe(3);
        for (const key of keys) {
            expect(key).not.toMatch(/[/#]/);
        }
    });

    it("keeps one task's directory under the task-loops directory", () => {
        expect(taskLoopDir("/state", { source: "github", id: "o/r#228" })).toBe(
            join("/state", "task-loops", "github-o%2Fr%23228"),
        );
    });
});

describe("loopDir", () => {
    it("is the state directory without a task", () => {
        expect(loopDir("/state", undefined)).toBe("/state");
    });

    it("is the task loop's directory with a task", () => {
        expect(loopDir("/state", DOT)).toBe(join("/state", "task-loops", "linear-DOT-120"));
    });
});

describe("isInTaskLoop", () => {
    it("is true only for a loop given a task", () => {
        expect(isInTaskLoop({ loop: true, task: DOT })).toBe(true);
        expect(isInTaskLoop({ loop: true, task: undefined })).toBe(false);
        expect(isInTaskLoop({ loop: false, task: DOT })).toBe(false);
        expect(isInTaskLoop({ loop: false, task: undefined })).toBe(false);
    });
});

describe("liveTaskLoops", () => {
    it("lists a live owner with the task its recorded arguments name", async () => {
        const dir = state();
        const at = await taskLoop(dir, DOT, {
            pid: process.pid,
            args: ["--apply", "--task", "linear:DOT-120", "--interval", "5"],
        });
        expect(await liveTaskLoops(dir)).toEqual({
            live: [{ task: "linear:DOT-120", dir: at, pid: process.pid }],
            unreadable: [],
        });
    });

    it("keeps a GitHub task's id as recorded, not as encoded in the directory", async () => {
        const dir = state();
        const task = { source: "github", id: "o/r#228" } as const;
        const at = await taskLoop(dir, task, {
            pid: process.pid,
            args: ["--apply", "--task", "github:o/r#228"],
        });
        expect((await liveTaskLoops(dir)).live).toEqual([
            { task: "github:o/r#228", dir: at, pid: process.pid },
        ]);
    });

    it("lists every live task loop", async () => {
        const dir = state();
        await taskLoop(dir, DOT, { pid: process.pid, args: ["--task", "linear:DOT-120"] });
        await taskLoop(
            dir,
            { source: "beads", id: "X-12" },
            { pid: process.pid, args: ["--task", "beads:X-12"] },
        );
        const { live, unreadable } = await liveTaskLoops(dir);
        expect(live.map((loop) => loop.task).toSorted()).toEqual(["beads:X-12", "linear:DOT-120"]);
        expect(unreadable).toEqual([]);
    });

    it("lists nothing for a dead owner, leaving its lock", async () => {
        const dir = state();
        await taskLoop(dir, DOT, { pid: DEAD, args: ["--task", "linear:DOT-120"] });
        expect(await liveTaskLoops(dir)).toEqual({ live: [], unreadable: [] });
    });

    it("lists nothing for a directory without a lock", async () => {
        const dir = state();
        await taskLoop(dir, DOT, { args: ["--task", "linear:DOT-120"] });
        expect(await liveTaskLoops(dir)).toEqual({ live: [], unreadable: [] });
    });

    it("lists nothing when there is no task-loops directory", async () => {
        expect(await liveTaskLoops(state())).toEqual({ live: [], unreadable: [] });
    });

    it("ignores a loop of the state directory itself", async () => {
        const dir = state();
        writeFileSync(
            join(dir, "loop.lock"),
            JSON.stringify({ pid: process.pid, startedAt: NOW.toISOString() }),
        );
        expect(await liveTaskLoops(dir)).toEqual({ live: [], unreadable: [] });
    });

    it("reports an ownerless lock as unreadable and lists nothing live", async () => {
        const dir = state();
        const at = await taskLoop(dir, DOT, {
            pid: "ownerless",
            args: ["--task", "linear:DOT-120"],
        });
        const { live, unreadable } = await liveTaskLoops(dir);
        expect(live).toEqual([]);
        expect(unreadable).toEqual([`${at}: the loop lock names no owner`]);
    });

    it("lists a live owner with no recorded arguments as following its directory's task", async () => {
        const dir = state();
        const task = { source: "github", id: "o/r#228" } as const;
        const at = await taskLoop(dir, task, { pid: process.pid });
        expect(await liveTaskLoops(dir)).toEqual({
            live: [{ task: "github:o/r#228", dir: at, pid: process.pid }],
            unreadable: [],
        });
    });

    it.each([
        ["arguments without --task", ["--apply", "--interval", "5"]],
        ["a --task with no value", ["--apply", "--task"]],
        ["a --task that is not a task ref", ["--task", "DOT-120"]],
    ])("reports a live owner with %s as unreadable", async (_name, args) => {
        const dir = state();
        const at = await taskLoop(dir, DOT, { pid: process.pid, args });
        const { live, unreadable } = await liveTaskLoops(dir);
        expect(live).toEqual([]);
        expect(unreadable).toEqual([`${at}: the recorded arguments name no task`]);
    });

    it("lists the live ones beside an unreadable one", async () => {
        const dir = state();
        await taskLoop(dir, DOT, { pid: process.pid, args: ["--task", "linear:DOT-120"] });
        await taskLoop(dir, { source: "beads", id: "X-12" }, { pid: "ownerless" });
        const { live, unreadable } = await liveTaskLoops(dir);
        expect(live.map((loop) => loop.task)).toEqual(["linear:DOT-120"]);
        expect(unreadable).toHaveLength(1);
    });

    it("skips a stray file among the task loops' directories", async () => {
        const dir = state();
        await taskLoop(dir, DOT, { pid: process.pid, args: ["--task", "linear:DOT-120"] });
        writeFileSync(join(dir, "task-loops", "stray"), "");
        const { live, unreadable } = await liveTaskLoops(dir);
        expect(live).toHaveLength(1);
        expect(unreadable).toEqual([]);
    });

    it("reports a task-loops entry that is not a directory as unreadable without throwing", async () => {
        const dir = state();
        writeFileSync(join(dir, "task-loops"), "");
        const { live, unreadable } = await liveTaskLoops(dir);
        expect(live).toEqual([]);
        expect(unreadable).toHaveLength(1);
    });
});
