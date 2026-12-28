import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { tempState as temporaryState } from "../attempts/test-fixtures.ts";
import { UPDATE_SCHEMA, type UpdateCheck } from "../update/types.ts";
import { writeLoopArgs } from "./files.ts";
import { loopFlags, type LoopFlags } from "./loop-args.ts";
import { RESTART_POLL_MS, RESTART_WAIT_MS, restartLoop, type RestartIo } from "./restart.ts";
import { DEAD, NOW } from "./test-fixtures.ts";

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

const LOOP_PID = process.pid;
const LOCK = (dir: string) => join(dir, "loop.lock");
const NONE: LoopFlags = {
    apply: false,
    force: false,
    json: false,
    grills: undefined,
    parallel: undefined,
    interval: undefined,
};

function loopLock(dir: string, pid: number): void {
    writeFileSync(LOCK(dir), JSON.stringify({ pid, startedAt: NOW.toISOString() }));
}

function errno(code: string, message: string): Error {
    return Object.assign(new Error(message), { code });
}

function check(overrides: Partial<UpdateCheck> = {}): UpdateCheck {
    return {
        schema: UPDATE_SCHEMA,
        outcome: "current",
        running: { version: "2.7.0", directory: "/plugins/2.7.0" },
        installed: null,
        offered: null,
        holds: [],
        line: "autonomous 2.7.0 is current",
        root: "/plugins/2.7.0",
        ...overrides,
    };
}

// `onWait` runs on each poll, as the loop would between two reads.
function harness(
    dir: string,
    overrides: Partial<RestartIo> = {},
    onWait: (n: number) => void = () => undefined,
    result: UpdateCheck = check(),
) {
    const out: string[] = [];
    const err: string[] = [];
    const waits: number[] = [];
    const signals: number[] = [];
    const checks: number[] = [];
    const io: RestartIo = {
        state: dir,
        now: () => NOW,
        wait: async (ms) => {
            waits.push(ms);
            onWait(waits.length);
            return Promise.resolve();
        },
        stdout: (text) => out.push(text),
        stderr: (text) => err.push(text),
        signal: (pid) => {
            signals.push(pid);
            rmSync(LOCK(dir), { force: true });
        },
        given: NONE,
        updateCheck: async () => {
            checks.push(1);
            return Promise.resolve(result);
        },
        ...overrides,
    };
    return { io, out, err, waits, signals, checks };
}

function started(h: { out: string[] }): string {
    return h.out.at(-1) ?? "";
}

describe("restartLoop without a live loop", () => {
    it("prints not running and exits 2, running no check and sending nothing", async () => {
        const dir = state();
        const h = harness(dir);
        expect(await restartLoop(h.io)).toBe(2);
        expect(h.out).toEqual([
            "loop stopped: not running",
            "start one with /autonomous:loop --apply",
        ]);
        expect(h.err).toEqual([]);
        expect(h.checks).toEqual([]);
        expect(h.signals).toEqual([]);
    });

    it("treats a lock of a dead owner as not running", async () => {
        const dir = state();
        loopLock(dir, DEAD);
        const h = harness(dir);
        expect(await restartLoop(h.io)).toBe(2);
        expect(h.out).toEqual([
            "loop stopped: not running",
            "start one with /autonomous:loop --apply",
        ]);
        expect(h.checks).toEqual([]);
        expect(h.signals).toEqual([]);
    });

    it("reports a lock with no readable owner on stderr and exits 1", async () => {
        const dir = state();
        writeFileSync(LOCK(dir), "");
        const h = harness(dir);
        expect(await restartLoop(h.io)).toBe(1);
        expect(h.out).toEqual([]);
        expect(h.err).toEqual([
            "cannot restart the loop: its lock names no owner (a loop still starting, or a damaged lock)",
        ]);
        expect(h.checks).toEqual([]);
        expect(h.signals).toEqual([]);
    });
});

describe("restartLoop arguments", () => {
    it("starts again with the recorded arguments", async () => {
        const dir = state();
        loopLock(dir, LOOP_PID);
        await writeLoopArgs(dir, loopFlags({ ...NONE, apply: true, parallel: 3 }));
        const h = harness(dir);
        expect(await restartLoop(h.io)).toBe(0);
        expect(started(h)).toBe(
            "start: bun '/plugins/2.7.0/src/run.ts' --loop --apply --parallel 3",
        );
    });

    it("replaces a recorded flag with the given one", async () => {
        const dir = state();
        loopLock(dir, LOOP_PID);
        await writeLoopArgs(dir, loopFlags({ ...NONE, apply: true, parallel: 3 }));
        const h = harness(dir, { given: { ...NONE, parallel: 1 } });
        expect(await restartLoop(h.io)).toBe(0);
        expect(started(h)).toBe(
            "start: bun '/plugins/2.7.0/src/run.ts' --loop --apply --parallel 1",
        );
    });

    it("keeps a recorded --force and --json that the restart does not repeat", async () => {
        const dir = state();
        loopLock(dir, LOOP_PID);
        await writeLoopArgs(
            dir,
            loopFlags({ ...NONE, apply: true, force: true, json: true, grills: 2 }),
        );
        const h = harness(dir, { given: { ...NONE, interval: 5 } });
        expect(await restartLoop(h.io)).toBe(0);
        expect(started(h)).toBe(
            "start: bun '/plugins/2.7.0/src/run.ts' --loop --apply --force --json --grills 2 --interval 5",
        );
    });

    it("keeps a recorded --session-manager that the restart does not repeat", async () => {
        const dir = state();
        loopLock(dir, LOOP_PID);
        await writeLoopArgs(dir, loopFlags({ ...NONE, apply: true, sessionManager: "aoe" }));
        const h = harness(dir);
        expect(await restartLoop(h.io)).toBe(0);
        expect(started(h)).toBe(
            "start: bun '/plugins/2.7.0/src/run.ts' --loop --apply --session-manager aoe",
        );
    });

    it("replaces a recorded --session-manager with the given one", async () => {
        const dir = state();
        loopLock(dir, LOOP_PID);
        await writeLoopArgs(dir, loopFlags({ ...NONE, apply: true, sessionManager: "aoe" }));
        const h = harness(dir, { given: { ...NONE, sessionManager: "rex" } });
        expect(await restartLoop(h.io)).toBe(0);
        expect(started(h)).toBe(
            "start: bun '/plugins/2.7.0/src/run.ts' --loop --apply --session-manager rex",
        );
    });

    it("adds a --force given to the restart", async () => {
        const dir = state();
        loopLock(dir, LOOP_PID);
        await writeLoopArgs(dir, loopFlags({ ...NONE, apply: true }));
        const h = harness(dir, { given: { ...NONE, force: true } });
        expect(await restartLoop(h.io)).toBe(0);
        expect(started(h)).toBe("start: bun '/plugins/2.7.0/src/run.ts' --loop --apply --force");
    });

    it("starts with --apply alone and the given flags when no arguments were recorded", async () => {
        const dir = state();
        loopLock(dir, LOOP_PID);
        const h = harness(dir, { given: { ...NONE, grills: 4 } });
        expect(await restartLoop(h.io)).toBe(0);
        expect(started(h)).toBe("start: bun '/plugins/2.7.0/src/run.ts' --loop --apply --grills 4");
    });

    it("starts with --apply alone when the recorded arguments do not parse", async () => {
        const dir = state();
        loopLock(dir, LOOP_PID);
        writeFileSync(join(dir, "loop.args.json"), JSON.stringify({ args: ["--no-such-flag"] }));
        const h = harness(dir);
        expect(await restartLoop(h.io)).toBe(0);
        expect(started(h)).toBe("start: bun '/plugins/2.7.0/src/run.ts' --loop --apply");
    });
});

describe("restartLoop that meets a hold", () => {
    it("prints the held line and waits, exiting 2 without a signal", async () => {
        const dir = state();
        loopLock(dir, LOOP_PID);
        const line = "update 2.7.0 → 2.8.0 waits for you: qa stage";
        const h = harness(dir, {}, undefined, check({ outcome: "held", line }));
        expect(await restartLoop(h.io)).toBe(2);
        expect(h.out).toEqual([line, "loop restart: waiting for you; nothing stopped"]);
        expect(h.checks).toHaveLength(1);
        expect(h.signals).toEqual([]);
        expect(h.waits).toEqual([]);
        expect(readFileSync(LOCK(dir), "utf8")).toContain(`"pid":${LOOP_PID}`);
    });
});

describe("restartLoop with a live loop", () => {
    it("prints the check line, stops the loop and prints the start line from the installed copy", async () => {
        const dir = state();
        loopLock(dir, LOOP_PID);
        const line =
            "autonomous 2.8.0 installed (this session runs 2.7.0) · /reload-plugins to load it here";
        const h = harness(
            dir,
            {},
            undefined,
            check({ outcome: "installed", line, root: "/plugins/2.8.0" }),
        );
        expect(await restartLoop(h.io)).toBe(0);
        expect(h.out).toEqual([
            line,
            "loop stopped",
            "start: bun '/plugins/2.8.0/src/run.ts' --loop --apply",
        ]);
        expect(h.err).toEqual([]);
        expect(h.checks).toHaveLength(1);
        expect(h.signals).toEqual([LOOP_PID]);
    });

    it("polls every 250 ms until the loop ends, sending one signal", async () => {
        const dir = state();
        loopLock(dir, LOOP_PID);
        const h = harness(dir, { signal: (pid) => void h.signals.push(pid) }, (n) => {
            if (n === 3) {
                rmSync(LOCK(dir));
            }
        });
        expect(await restartLoop(h.io)).toBe(0);
        expect(h.waits).toEqual([RESTART_POLL_MS, RESTART_POLL_MS, RESTART_POLL_MS]);
        expect(h.signals).toEqual([LOOP_PID]);
        expect(h.out).toContain("loop stopped");
    });

    it("sees a loop that ends at the last poll of the 9 minutes", async () => {
        const dir = state();
        loopLock(dir, LOOP_PID);
        const polls = RESTART_WAIT_MS / RESTART_POLL_MS;
        const h = harness(dir, { signal: (pid) => void h.signals.push(pid) }, (n) => {
            if (n === polls) {
                rmSync(LOCK(dir));
            }
        });
        expect(await restartLoop(h.io)).toBe(0);
        expect(h.out).toContain("loop stopped");
        expect(h.signals).toEqual([LOOP_PID]);
    });

    it("prints the timeout line and exits 1 when the loop is alive after 9 minutes, starting nothing", async () => {
        const dir = state();
        loopLock(dir, LOOP_PID);
        const h = harness(dir, { signal: (pid) => void h.signals.push(pid) });
        expect(await restartLoop(h.io)).toBe(1);
        expect(h.out).toEqual([
            "autonomous 2.7.0 is current",
            "loop restart: the loop did not stop within 9 minutes; nothing started",
        ]);
        expect(h.waits).toHaveLength(RESTART_WAIT_MS / RESTART_POLL_MS);
        expect(h.signals).toEqual([LOOP_PID]);
    });

    it("goes on to the start line when the process is gone before the signal", async () => {
        const dir = state();
        loopLock(dir, LOOP_PID);
        const h = harness(dir, {
            signal: (pid) => {
                h.signals.push(pid);
                rmSync(LOCK(dir));
                throw errno("ESRCH", "kill ESRCH");
            },
        });
        expect(await restartLoop(h.io)).toBe(0);
        expect(h.out).toEqual([
            "autonomous 2.7.0 is current",
            "loop stopped",
            "start: bun '/plugins/2.7.0/src/run.ts' --loop --apply",
        ]);
        expect(h.err).toEqual([]);
        expect(h.signals).toEqual([LOOP_PID]);
    });

    it("reports a refused signal on stderr and exits 1, starting nothing", async () => {
        const dir = state();
        loopLock(dir, LOOP_PID);
        const h = harness(dir, {
            signal: (pid) => {
                h.signals.push(pid);
                throw errno("EPERM", "kill EPERM");
            },
        });
        expect(await restartLoop(h.io)).toBe(1);
        expect(h.err).toEqual([`cannot restart the loop (pid ${LOOP_PID}): kill EPERM`]);
        expect(h.out).toEqual(["autonomous 2.7.0 is current"]);
        expect(h.signals).toEqual([LOOP_PID]);
        expect(h.waits).toEqual([]);
    });

    it("quotes a root with a space and a quote", async () => {
        const dir = state();
        loopLock(dir, LOOP_PID);
        const root = "/plugins/it's here/2.8.0";
        const h = harness(dir, {}, undefined, check({ root }));
        expect(await restartLoop(h.io)).toBe(0);
        expect(started(h)).toBe(
            "start: bun '/plugins/it'\\''s here/2.8.0/src/run.ts' --loop --apply",
        );
    });
});
