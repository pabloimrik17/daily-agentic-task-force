import { writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { lockWhenFree } from "./lock-wait.ts";
import { LOCK_POLL_MS, tempState } from "./test-fixtures.ts";

const NOW = new Date("2026-10-17T12:00:00.000Z");

let state: string;

beforeEach(() => {
    state = tempState();
});

afterEach(async () => {
    await rm(state, { recursive: true, force: true });
});

describe("lockWhenFree", () => {
    // The other tests of the wait move a clock in coarse steps; this one counts the real polls, with
    // a short limit because each is a real try of the lock.
    it("polls every 250 ms, and ends by its polls when the clock stands still", async () => {
        const file = join(state, "run.lock");
        const startedAt = "2026-10-17T11:59:00.000Z";
        writeFileSync(file, JSON.stringify({ pid: process.pid, startedAt }));
        const waits: number[] = [];
        const io = {
            now: () => NOW,
            wait: (ms: number) => {
                waits.push(ms);
                return Promise.resolve();
            },
        };

        const lock = await lockWhenFree(state, io, { limitMs: 2_000, heldAs: "a discard" });

        expect(lock).toEqual({
            ok: false,
            error: `another run holds ${file} (pid ${process.pid}, started ${startedAt})`,
            stopped: false,
        });
        expect(waits).toEqual(Array.from({ length: 8 }, () => LOCK_POLL_MS));
    });
});
