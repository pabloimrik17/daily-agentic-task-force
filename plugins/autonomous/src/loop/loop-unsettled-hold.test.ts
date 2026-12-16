import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { tempState as temporaryState } from "../attempts/test-fixtures.ts";
import { renderText, runUpdate } from "../report.ts";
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

const COPY = {
    version: "2.8.0",
    directory: "/home/user/.claude/plugins/cache/datf/autonomous/2.8.0",
};
const QA_HOLD = { id: "qa-stage", reason: "the QA stage needs a person to set it up" };
const WAITS = "waits for you: the QA stage needs a person to set it up";

// Claude Code's auto-update installed the held 2.8.0; the marketplace cannot be refreshed, so
// the check fails, and reports the pending hold of the copy at its root.
const failedWithHold = updateResult("failed", "2.8.0", {
    installed: COPY,
    root: COPY.directory,
    holds: [QA_HOLD],
});

describe("an unsettled check that carries a pending hold", () => {
    it("records the held line in the loop's notices (failed check)", async () => {
        const h = ticking(2, [ran(failedWithHold)]);
        expect(await runLoop(h.io)).toBe(0);
        expect(notices(h.dir).some((line) => line.includes(WAITS))).toBe(true);
    });

    it("shows the hold's reason in the run's text report (failed check)", () => {
        const text = renderText({ ...report("wait"), update: runUpdate(failedWithHold) }, []);
        expect(text).toContain(WAITS);
    });

    it("shows the hold's reason in the run's text report (skipped check)", () => {
        const skipped = updateResult("skipped", RUNNING, { holds: [QA_HOLD] });
        const text = renderText({ ...report("wait"), update: runUpdate(skipped) }, []);
        expect(text).toContain(WAITS);
    });
});
