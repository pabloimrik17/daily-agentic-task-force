import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { tempState as temporaryState } from "../attempts/test-fixtures.ts";
import type { UpdateCheck } from "../update/types.ts";
import { runLoop, type LoopIo, type LoopUpdate } from "./loop.ts";
import { afterStart, NOW, report, RUNNING, updateResult } from "./test-fixtures.ts";

const STATES: string[] = [];
afterAll(() => {
    for (const dir of STATES) {
        rmSync(dir, { recursive: true, force: true });
    }
});

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;

const notices = (dir: string) =>
    afterStart(readFileSync(join(dir, "loop.notices"), "utf8").split("\n").filter(Boolean));

// A loop on a ticking clock: each wait moves the clock by its length, and the loop is asked
// to stop in the wait after `iterations` iterations. The checks answer in turn, the last
// one again once they run out.
function ticking(iterations: number, checks: LoopUpdate[], overrides: Partial<LoopIo> = {}) {
    const dir = temporaryState();
    STATES.push(dir);
    const controller = new AbortController();
    const clock = { now: NOW };
    const started: Date[] = [];
    let waits = 0;
    let calls = 0;
    const io: LoopIo = {
        state: dir,
        json: false,
        now: () => clock.now,
        wait: async (ms) => {
            clock.now = new Date(clock.now.getTime() + ms);
            waits += 1;
            if (waits >= iterations) {
                controller.abort("received SIGTERM");
            }
            return Promise.resolve();
        },
        stopSignal: () => controller.signal,
        iterate: async () => {
            started.push(clock.now);
            return Promise.resolve(report("wait", [], clock.now));
        },
        render: (done) => `outcome: ${done.outcome}`,
        intervalMs: () => 10 * MINUTE_MS,
        formatTime: (date) => date.toISOString(),
        stdout: () => undefined,
        stderr: () => undefined,
        args: [],
        version: RUNNING,
        updateMinutes: () => 1,
        updateCheck: async () => {
            calls += 1;
            const next = checks[Math.min(calls, checks.length) - 1];
            return next === undefined
                ? Promise.reject(new Error("no answer"))
                : Promise.resolve(next);
        },
        orphanedAt: async () => Promise.resolve(null),
        ...overrides,
    };
    return { dir, io, started };
}

const ran = (check: UpdateCheck): LoopUpdate => ({ ran: true, check });

describe("runLoop after the install returns to the version it runs", () => {
    it("does not stop as replaced once a check finds its own version installed again (no mark)", async () => {
        // Day 0: a check installs 2.8.0 and nobody restarts. Day 1 on: the release was
        // reverted, the install holds 2.7.0 again and every check is current.
        const h = ticking(15, [ran(updateResult("installed")), ran(updateResult("current"))], {
            intervalMs: () => DAY_MS,
        });
        expect(await runLoop(h.io)).toBe(0);
        expect(notices(h.dir).at(-1)).toMatch(/■ loop stopped: received SIGTERM$/);
        expect(h.started).toHaveLength(15);
    });
});
