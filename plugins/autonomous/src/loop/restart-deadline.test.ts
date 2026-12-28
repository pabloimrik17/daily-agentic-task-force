import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { tempState as temporaryState } from "../attempts/test-fixtures.ts";
import { CLI_TIMEOUT_MS } from "../exec.ts";
import type { UpdateCheck } from "../update/types.ts";
import { writeLoopArgs } from "./files.ts";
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

describe("restartLoop deadline", () => {
    it("counts a slow update check in its 9 minutes and gives up within the Bash tool's limit", async () => {
        const dir = temporaryState();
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
            wait: async (ms) => {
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
            updateCheck: async () => {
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

const NO_TIME = "loop restart: no time left to check again; starting the previous version";

function startOf(root: string): string {
    return `start: bun '${join(root, "src", "run.ts")}' --loop --apply`;
}

// A live loop that recorded its own copy and ends `endsAt` after the restart began; the first
// check returns `first` at once.
async function lateRestart(
    endsAt: number,
    first: UpdateCheck,
    rest: Partial<RestartIo>,
    clock = fakeClock(),
) {
    const dir = temporaryState();
    const recorded = temporaryState(); // the loop's copy, which declares no hold
    STATES.push(dir, recorded);
    const lock = join(dir, "loop.lock");
    writeFileSync(lock, JSON.stringify({ pid: process.pid, startedAt: NOW.toISOString() }));
    await writeLoopArgs(dir, ["--apply"], recorded);
    const out: string[] = [];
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
        updateCheck: async () => Promise.resolve(first),
        ...rest,
    };
    return { code: await restartLoop(io), out, recorded, clock };
}

// Spec autonomous-loop, "No time left for the check after an iteration": the second check runs
// only when 8 minutes of the 9 are left, its longest run with four `claude` calls.
describe("restartLoop second check within the 9 minutes", () => {
    const LONGEST_CHECK_MS = 4 * CLI_TIMEOUT_MS;

    it("starts the recorded copy without a second check when the loop ends at 8:50", async () => {
        let rechecks = 0;
        const r = await lateRestart(RESTART_WAIT_MS - 10_000, updateResult("skipped"), {
            recheck: async () => {
                rechecks += 1;
                return Promise.resolve(updateResult("installed"));
            },
            recheckDue: () => true,
        });

        expect(r.code).toBe(0);
        expect(rechecks).toBe(0);
        expect(r.out.slice(-3)).toEqual(["loop stopped", NO_TIME, startOf(r.recorded)]);
    });

    it("runs the second check and starts its copy when 8 minutes are left", async () => {
        let rechecks = 0;
        const again = updateResult("installed");
        const clock = fakeClock();
        const endsAt = RESTART_WAIT_MS - LONGEST_CHECK_MS;
        const r = await lateRestart(
            endsAt,
            updateResult("skipped"),
            {
                recheck: async () => {
                    rechecks += 1;
                    clock.advance(LONGEST_CHECK_MS);
                    return Promise.resolve(again);
                },
                recheckDue: () => true,
            },
            clock,
        );

        expect(r.code).toBe(0);
        expect(rechecks).toBe(1);
        expect(r.out).not.toContain(NO_TIME);
        expect(r.out.at(-1)).toBe(startOf(again.root));
        expect(r.clock.elapsed()).toBeLessThan(BASH_TIMEOUT_MS);
    });

    it("starts the recorded copy when the first check was skipped for another reason and no second is due", async () => {
        const first = updateResult("skipped"); // not an installed copy: the run lock was free
        const r = await lateRestart(RESTART_WAIT_MS - 10_000, first, {
            recheck: async () => Promise.resolve(null),
            recheckDue: () => false,
        });

        expect(r.code).toBe(0);
        expect(r.out).not.toContain(NO_TIME);
        expect(r.out.at(-1)).toBe(startOf(r.recorded));
    });
});
