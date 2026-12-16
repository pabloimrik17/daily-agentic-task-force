// Spec task-loop, "Restarting a task loop", and autonomous-loop, "Restart and update check flags":
// --restart-loop --task reads the task loop's directory; the loop's lock is never signalled.

import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { tempState as temporaryState } from "../attempts/test-fixtures.ts";
import { UPDATE_SCHEMA, type UpdateCheck } from "../update/types.ts";
import { writeLoopArgs } from "./files.ts";
import type { LoopFlags } from "./loop-args.ts";
import { restartLoop, type RestartIo } from "./restart.ts";
import { taskLoopDir } from "./task-loops.ts";
import { DEAD, NOW } from "./test-fixtures.ts";

const STATES: string[] = [];
afterAll(() => {
    for (const dir of STATES) {
        rmSync(dir, { recursive: true, force: true });
    }
});

const DOT = { source: "linear", id: "DOT-120" } as const;
const GIVEN: LoopFlags = {
    apply: false,
    force: false,
    json: false,
    grills: undefined,
    parallel: undefined,
    interval: undefined,
    task: DOT,
};
const LOCK = (dir: string) => join(dir, "loop.lock");
const START = "start: bun '/plugins/2.7.0/src/run.ts' --loop";

function loopLock(dir: string, pid: number): void {
    mkdirSync(dir, { recursive: true });
    writeFileSync(LOCK(dir), JSON.stringify({ pid, startedAt: NOW.toISOString() }));
}

const current: UpdateCheck = {
    schema: UPDATE_SCHEMA,
    outcome: "current",
    running: { version: "2.7.0", directory: "/plugins/2.7.0" },
    installed: null,
    offered: null,
    holds: [],
    line: "autonomous 2.7.0 is current",
    root: "/plugins/2.7.0",
};

// A state directory holding a live loop, and the harness over the task loop's directory.
function setup(
    given: Partial<LoopFlags> = {},
    task: NonNullable<LoopFlags["task"]> | "none" = DOT,
) {
    const state = temporaryState();
    STATES.push(state);
    loopLock(state, process.pid);
    const at = task === "none" ? state : taskLoopDir(state, task);
    const out: string[] = [];
    const err: string[] = [];
    const signals: number[] = [];
    const io: RestartIo = {
        state: at,
        now: () => NOW,
        wait: async () => Promise.resolve(),
        stdout: (text) => out.push(text),
        stderr: (text) => err.push(text),
        signal: (pid) => {
            signals.push(pid);
            rmSync(LOCK(at), { force: true });
        },
        given: { ...GIVEN, task: task === "none" ? undefined : task, ...given },
        updateCheck: async () => Promise.resolve(current),
    };
    return { state, at, io, out, err, signals };
}

describe("restartLoop of a task loop", () => {
    it("starts again with the recorded arguments, signalling the task loop and not the loop", async () => {
        const h = setup();
        loopLock(h.at, process.pid);
        await writeLoopArgs(h.at, ["--apply", "--task", "linear:DOT-120", "--interval", "5"]);
        expect(await restartLoop(h.io)).toBe(0);
        expect(h.out.at(-1)).toBe(`${START} --apply --task linear:DOT-120 --interval 5`);
        expect(h.signals).toEqual([process.pid]);
        expect(readFileSync(LOCK(h.state), "utf8")).toContain(String(process.pid));
        expect(h.err).toEqual([]);
    });

    it("replaces a recorded flag with the given one and keeps a recorded --force", async () => {
        const h = setup({ interval: 10 });
        loopLock(h.at, process.pid);
        await writeLoopArgs(h.at, [
            "--apply",
            "--force",
            "--task",
            "linear:DOT-120",
            "--interval",
            "5",
        ]);
        expect(await restartLoop(h.io)).toBe(0);
        expect(h.out.at(-1)).toBe(`${START} --apply --force --task linear:DOT-120 --interval 10`);
    });

    it("carries the given task when no arguments were recorded", async () => {
        const h = setup();
        loopLock(h.at, process.pid);
        expect(await restartLoop(h.io)).toBe(0);
        expect(h.out.at(-1)).toBe(`${START} --apply --task linear:DOT-120`);
    });

    it("carries a GitHub task in single quotes", async () => {
        const task = { source: "github", id: "o/r#228" } as const;
        const h = setup({}, task);
        loopLock(h.at, process.pid);
        await writeLoopArgs(h.at, ["--apply", "--task", "github:o/r#228"]);
        expect(await restartLoop(h.io)).toBe(0);
        expect(h.out.at(-1)).toBe(`${START} --apply --task 'github:o/r#228'`);
    });

    it.each([
        ["no task loop directory", () => undefined],
        [
            "a dead owner",
            (at: string) => {
                loopLock(at, DEAD);
            },
        ],
    ])("prints not running with the task's start line and exits 2 with %s", async (_name, make) => {
        const h = setup();
        make(h.at);
        expect(await restartLoop(h.io)).toBe(2);
        expect(h.out).toEqual([
            "loop stopped: not running",
            "start one with /autonomous:loop --apply --task linear:DOT-120",
        ]);
        expect(h.signals).toEqual([]);
        expect(h.err).toEqual([]);
        expect(readFileSync(LOCK(h.state), "utf8")).toContain(String(process.pid));
    });

    it("keeps the loop's own lines when it is given no task", async () => {
        const h = setup({}, "none");
        expect(await restartLoop({ ...h.io, given: { ...GIVEN, task: undefined } })).toBe(0);
        expect(h.out.at(-1)).toBe(`${START} --apply`);
    });

    it("keeps the recorded --session-manager of the task loop when none is given", async () => {
        const h = setup();
        loopLock(h.at, process.pid);
        await writeLoopArgs(h.at, [
            "--apply",
            "--task",
            "linear:DOT-120",
            "--session-manager",
            "aoe",
        ]);
        expect(await restartLoop(h.io)).toBe(0);
        expect(h.out.at(-1)).toBe(`${START} --apply --task linear:DOT-120 --session-manager aoe`);
    });

    it("replaces the recorded --session-manager of the task loop with the given one", async () => {
        const h = setup({ sessionManager: "rex" });
        loopLock(h.at, process.pid);
        await writeLoopArgs(h.at, [
            "--apply",
            "--task",
            "linear:DOT-120",
            "--session-manager",
            "aoe",
        ]);
        expect(await restartLoop(h.io)).toBe(0);
        expect(h.out.at(-1)).toBe(`${START} --apply --task linear:DOT-120 --session-manager rex`);
    });
});
