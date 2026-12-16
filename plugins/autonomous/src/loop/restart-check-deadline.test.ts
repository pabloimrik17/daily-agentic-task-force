import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { tempState as temporaryState } from "../attempts/test-fixtures.ts";
import { CLI_TIMEOUT_MS } from "../exec.ts";
import { RESTART_WAIT_MS, restartLoop, type RestartIo } from "./restart.ts";
import { NOW, updateResult } from "./test-fixtures.ts";

const STATES: string[] = [];
afterAll(() => {
    for (const dir of STATES) {
        rmSync(dir, { recursive: true, force: true });
    }
});

const BASH_TIMEOUT_MS = 600_000;
const GIVEN: RestartIo["given"] = {
    apply: false,
    force: false,
    json: false,
    grills: undefined,
    parallel: undefined,
    interval: undefined,
};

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

function liveLoop(): { dir: string; lock: string } {
    const dir = temporaryState();
    STATES.push(dir);
    const lock = join(dir, "loop.lock");
    writeFileSync(lock, JSON.stringify({ pid: process.pid, startedAt: NOW.toISOString() }));
    return { dir, lock };
}

// Design D9 step 5: the whole command, update checks included, fits within the Bash tool's
// 10-minute limit. Step 6's second check runs after the wait, which may last until minute 9.
describe("restartLoop deadline with a second check", () => {
    it("keeps the second check, run once the loop ends near minute 9, within the Bash tool's limit", async () => {
        const { dir, lock } = liveLoop();
        const clock = fakeClock();
        const out: string[] = [];
        const endsAt = RESTART_WAIT_MS - 10_000; // the iteration ends at 8:50
        const io: RestartIo = {
            state: dir,
            now: clock.now,
            wait: async (ms) => {
                clock.advance(ms);
                if (clock.elapsed() >= endsAt) {
                    rmSync(lock, { force: true });
                }
                return Promise.resolve();
            },
            stdout: (text) => out.push(text),
            stderr: () => undefined,
            signal: () => undefined,
            given: GIVEN,
            // The iteration holds the run lock: the first check is refused at once.
            updateCheck: async () => Promise.resolve(updateResult("skipped")),
            // A slow marketplace fetch: the refresh and the update each use one CLI timeout.
            recheck: async () => {
                clock.advance(2 * CLI_TIMEOUT_MS);
                return Promise.resolve(updateResult("installed"));
            },
        };

        const code = await restartLoop(io);

        expect(out).toContain("loop stopped");
        expect(code).toBe(0);
        expect(clock.elapsed()).toBeLessThan(BASH_TIMEOUT_MS);
    });
});
