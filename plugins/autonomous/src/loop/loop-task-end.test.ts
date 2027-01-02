import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { acquireLoopLock } from "../attempts/lock.ts";
import { tempState as temporaryState } from "../attempts/test-fixtures.ts";
import { beadsPull } from "../beads-pull/test-fixtures.ts";
import type { RunReport } from "../report.ts";
import { runLoop, type LoopIo } from "./loop.ts";
import { taskLoopDir as taskDirectory } from "./task-loops.ts";
import { afterStart, NOW, report, RUNNING } from "./test-fixtures.ts";
import type { FormatTime } from "./time.ts";

// The task loop's members of LoopIo (design D1, D6 of add-task-loop): `ended`, `waitAfter` and
// `holder`. The loop's own behaviour without them is loop.test.ts's.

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

const INTERVAL_MS = 600_000;
const formatTime: FormatTime = (date) => date.toISOString().slice(11, 16);
const NOT_OPEN = "linear:DOT-120 is not an open task";
const HELD = {
    error: "another run holds /state/run.lock (pid 7, started 2026-11-14T08:59:00.000Z)",
};

// The loop stops in the wait after `iterations` waits, unless an iteration ends it first.
function harness(
    dir: string,
    reports: RunReport[],
    iterations: number,
    overrides: Partial<LoopIo>,
) {
    const controller = new AbortController();
    const waits: number[] = [];
    const err: string[] = [];
    let count = 0;
    const io: LoopIo = {
        state: dir,
        json: false,
        now: () => NOW,
        wait: async (ms) => {
            waits.push(ms);
            if (waits.length >= iterations) {
                controller.abort("received SIGTERM");
            }
            return Promise.resolve();
        },
        stopSignal: () => controller.signal,
        iterate: async () => Promise.resolve(reports[count++] ?? report("wait")),
        render: (done) => `outcome: ${done.outcome}`,
        intervalMs: () => INTERVAL_MS,
        formatTime,
        stdout: () => undefined,
        stderr: (text) => err.push(text),
        args: [],
        version: RUNNING,
        updateMinutes: () => 0,
        updateCheck: async () => Promise.reject(new Error("no update check is expected")),
        orphanedAt: async () => Promise.resolve(null),
        ...overrides,
    };
    return { io, waits, err, controller, iterations: () => count };
}

const notices = (dir: string) =>
    afterStart(readFileSync(join(dir, "loop.notices"), "utf8").split("\n").filter(Boolean));

// Ends on the iteration whose report is `last`.
const endsOn =
    (last: RunReport) =>
    (done: RunReport): string | null =>
        done === last ? NOT_OPEN : null;

describe("runLoop of a task loop", () => {
    it("records the ending iteration's lines, then the stop line, exits 0 and releases its lock", async () => {
        const dir = state();
        const last = report("wait");
        const h = harness(dir, [report("wait"), last], 9, { ended: endsOn(last) });
        expect(await runLoop(h.io)).toBe(0);
        expect(h.iterations()).toBe(2);
        expect(h.waits).toEqual([INTERVAL_MS]);
        expect(notices(dir)).toEqual([
            "09:00 ⏸ nothing to launch · next 09:10",
            "09:00 ⏸ nothing to launch · next 09:10",
            `09:00 ■ loop stopped: ${NOT_OPEN}`,
        ]);
        expect(readFileSync(join(dir, "loop.log"), "utf8")).toContain("outcome: wait");
        expect(existsSync(join(dir, "loop.lock"))).toBe(false);
    });

    it("writes the lines about the Beads pull in its own notices", async () => {
        const root = state();
        const directory = taskDirectory(root, { source: "beads", id: "X-12" });
        const error = "cannot reach the remote";
        const failed = report("not-evaluable", [
            beadsPull({ result: "failed", kind: "pull", error }, "not-evaluable"),
        ]);
        const pulled = report("wait", [beadsPull({ result: "pulled" })]);
        const looping = harness(directory, [failed, pulled], 2, {
            holder: "task loop of beads:X-12",
        });
        expect(await runLoop(looping.io)).toBe(0);
        expect(notices(directory)).toEqual([
            `09:00 ✖ not evaluable: beads-pull: the pull failed: ${error} · next 09:10`,
            `  ⚠ Beads: the pull failed: ${error} · no Beads task is launched until a pull works`,
            "09:00 ⏸ nothing to launch · next 09:10",
            "  ✔ Beads: the pull no longer fails · its tasks can be launched again",
            "09:00 ■ loop stopped: received SIGTERM",
        ]);
        expect(existsSync(join(root, "loop.notices"))).toBe(false);
    });

    it("runs no update check in the iteration that ends it", async () => {
        const dir = state();
        const last = report("wait");
        const h = harness(dir, [last], 9, { ended: endsOn(last), updateMinutes: () => 60 });
        expect(await runLoop(h.io)).toBe(0);
        expect(notices(dir).at(-1)).toBe(`09:00 ■ loop stopped: ${NOT_OPEN}`);
    });

    it("stops with its reason before the stop before removal", async () => {
        const dir = state();
        const last = report("wait");
        const replaced = new Date(NOW.getTime() - 14 * 24 * 60 * 60_000);
        const h = harness(dir, [last], 9, {
            ended: endsOn(last),
            orphanedAt: async () => Promise.resolve(replaced),
        });
        expect(await runLoop(h.io)).toBe(0);
        expect(notices(dir).at(-1)).toBe(`09:00 ■ loop stopped: ${NOT_OPEN}`);
    });

    it("keeps a stop asked during the ending iteration as the stop line's reason", async () => {
        const dir = state();
        const last = report("wait");
        const h = harness(dir, [last], 9, {});
        h.io.ended = (done) => {
            h.controller.abort("received SIGINT");
            return endsOn(last)(done);
        };
        expect(await runLoop(h.io)).toBe(0);
        expect(notices(dir).at(-1)).toBe("09:00 ■ loop stopped: received SIGINT");
    });

    it("waits a minute after a held run lock, and says so on the summary line", async () => {
        const dir = state();
        const held = { ...report("not-evaluable"), lock: HELD };
        const h = harness(dir, [held, report("wait")], 2, {
            waitAfter: (done) => (done.lock === undefined ? INTERVAL_MS : 60_000),
        });
        expect(await runLoop(h.io)).toBe(0);
        expect(h.waits).toEqual([60_000, INTERVAL_MS]);
        expect(notices(dir)).toEqual([
            `09:00 ✖ not evaluable: ${HELD.error} · next 09:01`,
            "09:00 ⏸ nothing to launch · next 09:10",
            "09:00 ■ loop stopped: received SIGTERM",
        ]);
    });

    it("names its holder when a second task loop of the task is refused", async () => {
        const dir = state();
        const first = await acquireLoopLock(dir, process.pid, NOW, "task loop of linear:DOT-120");
        expect(first.ok).toBe(true);
        const h = harness(dir, [], 9, { holder: "task loop of linear:DOT-120" });
        try {
            expect(await runLoop(h.io)).toBe(3);
            expect(h.iterations()).toBe(0);
            expect(h.err).toEqual([
                expect.stringMatching(
                    /^another task loop of linear:DOT-120 holds .*loop\.lock \(pid \d+, started /,
                ),
            ]);
        } finally {
            if (first.ok) {
                await first.release();
            }
        }
    });

    it("names the loop as the holder when none is given", async () => {
        const dir = state();
        const first = await acquireLoopLock(dir, process.pid, NOW);
        const h = harness(dir, [], 9, {});
        try {
            expect(await runLoop(h.io)).toBe(3);
            expect(h.err[0]).toMatch(/^another loop holds /);
        } finally {
            if (first.ok) {
                await first.release();
            }
        }
    });
});
