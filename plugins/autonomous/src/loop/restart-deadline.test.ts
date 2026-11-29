import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { tempState } from "../attempts/test-fixtures.ts";
import { RESTART_POLL_MS, RESTART_WAIT_MS, restartLoop, type RestartIo } from "./restart.ts";
import { NOW, updateResult } from "./test-fixtures.ts";

// design D9 step 5: --restart-loop gives up so that the whole command, update check
// included, fits within the Bash tool's 10-minute limit (commands/loop-restart.md runs it
// with timeout 600000). The 9-minute budget counts from the start of the restart.

const STATES: string[] = [];
afterAll(() => {
    for (const dir of STATES) {
        rmSync(dir, { recursive: true, force: true });
    }
});

const BASH_TIMEOUT_MS = 600_000;
const CHECK_MS = 5 * 60_000;

function fakeClock() {
    let elapsed = 0;
    return {
        now: () => new Date(NOW.getTime() + elapsed),
        advance: (ms: number) => {
            elapsed += ms;
        },
        elapsed: () => elapsed,
    };
}

describe("restartLoop deadline", () => {
    it("counts a slow update check in its 9 minutes and gives up within the Bash tool's limit", async () => {
        const dir = tempState();
        STATES.push(dir);
        // The live loop is this test's own process: it never ends.
        writeFileSync(
            join(dir, "loop.lock"),
            JSON.stringify({ pid: process.pid, startedAt: NOW.toISOString() }),
        );
        const clock = fakeClock();
        const out: string[] = [];
        const signals: number[] = [];
        const io: RestartIo = {
            state: dir,
            now: clock.now,
            wait: (ms) => {
                clock.advance(ms);
                return Promise.resolve();
            },
            stdout: (text) => out.push(text),
            stderr: () => undefined,
            signal: (pid) => void signals.push(pid),
            given: {
                apply: false,
                force: false,
                json: false,
                grills: undefined,
                parallel: undefined,
                interval: undefined,
            },
            updateCheck: () => {
                clock.advance(CHECK_MS);
                return Promise.resolve(updateResult("current"));
            },
        };

        expect(await restartLoop(io)).toBe(1);
        expect(out.at(-1)).toBe(
            "loop restart: the loop did not stop within 9 minutes; nothing started",
        );
        expect(signals).toEqual([process.pid]);
        expect(clock.elapsed()).toBeLessThanOrEqual(RESTART_WAIT_MS + RESTART_POLL_MS);
        expect(clock.elapsed()).toBeLessThan(BASH_TIMEOUT_MS);
    });
});
