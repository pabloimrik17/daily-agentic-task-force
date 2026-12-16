import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { tempState as temporaryState } from "../attempts/test-fixtures.ts";
import type { UpdateCheck } from "../update/types.ts";
import { runLoop, type LoopIo, type LoopUpdate } from "./loop.ts";
import { afterStart, NOW, report, RUNNING } from "./test-fixtures.ts";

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
        wait: (ms) => {
            clock.now = new Date(clock.now.getTime() + ms);
            waits += 1;
            if (waits >= iterations) {
                controller.abort("received SIGTERM");
            }
            return Promise.resolve();
        },
        stopSignal: () => controller.signal,
        iterate: () => {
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
        updateCheck: () => {
            calls += 1;
            const next = checks[Math.min(calls, checks.length) - 1];
            return next === undefined
                ? Promise.reject(new Error("no answer"))
                : Promise.resolve(next);
        },
        orphanedAt: () => Promise.resolve(null),
        ...overrides,
    };
    return { dir, io, started };
}

const ran = (check: UpdateCheck): LoopUpdate => ({ ran: true, check });

// eslint-disable-next-line @typescript-eslint/no-meaningless-void-operator -- marks the spare helper as used; its fix leaves a bare expression
void ran;

describe("runLoop with an interval longer than a day", () => {
    it("starts no iteration after Claude Code removes its files (14 days after the mark)", async () => {
        const mark = new Date(NOW.getTime() - 12 * DAY_MS);
        const h = ticking(9, [], {
            intervalMs: () => 2 * DAY_MS, // intervalMinutes 2880: config and --interval allow any value >= 1
            updateMinutes: () => 0,
            orphanedAt: () => Promise.resolve(mark),
        });
        expect(await runLoop(h.io)).toBe(0);
        const agesInDays = h.started.map((at) => (at.getTime() - mark.getTime()) / DAY_MS);
        expect(Math.max(...agesInDays)).toBeLessThan(14);
        expect(notices(h.dir).at(-1)).toContain("was replaced");
    });
});
