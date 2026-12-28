import { chmodSync, readFileSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { lockWhenFree } from "./lock-wait.ts";
import { LOCK_POLL_MS, tempState as temporaryState } from "./test-fixtures.ts";

const DEAD = 2 ** 22;
const NOW = new Date("2026-10-17T12:00:00.000Z");

let state: string;

beforeEach(() => {
    state = temporaryState();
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
            wait: async (ms: number) => {
                waits.push(ms);
                return Promise.resolve();
            },
        };

        const lock = await lockWhenFree(state, io, { limitMs: 2000, heldAs: "a discard" });

        expect(lock).toEqual({
            ok: false,
            error: `another run holds ${file} (pid ${process.pid}, started ${startedAt})`,
            stopped: false,
        });
        expect(waits).toEqual(Array.from({ length: 8 }, () => LOCK_POLL_MS));
    });

    it("reports at once, with the error, a dead process's lock that it cannot reclaim (state directory not writable)", async () => {
        const file = join(state, "run.lock");
        const startedAt = "2026-10-17T11:59:00.000Z";
        writeFileSync(file, JSON.stringify({ pid: DEAD, startedAt }));
        const waits: number[] = [];
        const io = {
            now: () => NOW,
            wait: async (ms: number) => {
                waits.push(ms);
                return Promise.resolve();
            },
        };
        chmodSync(state, 0o500);
        try {
            const lock = await lockWhenFree(state, io, { limitMs: 2000, heldAs: "a discard" });

            expect(waits).toEqual([]);
            expect(lock).toMatchObject({ ok: false, stopped: false });
            expect(lock).toHaveProperty(
                "error",
                expect.stringContaining(`cannot take ${file}: EACCES`),
            );
        } finally {
            chmodSync(state, 0o700);
        }
    });

    it("waits for a fresh lock without an owner as for a live holder, and leaves it as it is (lock being written)", async () => {
        const file = join(state, "run.lock");
        writeFileSync(file, "");
        const waits: number[] = [];
        const seen = new Set<string>();
        const io = {
            now: () => NOW,
            wait: async (ms: number) => {
                waits.push(ms);
                seen.add(readFileSync(file, "utf8"));
                return Promise.resolve();
            },
        };

        const lock = await lockWhenFree(state, io, { limitMs: 2000, heldAs: "a discard" });

        expect(lock).toEqual({
            ok: false,
            error: `another run holds ${file}`,
            stopped: false,
        });
        expect(waits).toEqual(Array.from({ length: 8 }, () => LOCK_POLL_MS));
        expect([...seen]).toEqual([""]);
    });

    it("gives the stop signal to the sleep between two polls, so a stop ends it at once", async () => {
        const startedAt = "2026-10-17T11:59:00.000Z";
        writeFileSync(join(state, "run.lock"), JSON.stringify({ pid: process.pid, startedAt }));
        const controller = new AbortController();
        const slept: (AbortSignal | undefined)[] = [];
        const io = {
            now: () => NOW,
            wait: async (_ms: number, stop?: AbortSignal) => {
                slept.push(stop);
                controller.abort("received SIGTERM");
                return Promise.resolve();
            },
        };

        const lock = await lockWhenFree(state, io, {
            limitMs: 2000,
            heldAs: "the loop",
            stop: controller.signal,
        });

        expect(lock).toMatchObject({ ok: false, stopped: true });
        expect(slept).toHaveLength(1);
        expect(slept[0]).toBe(controller.signal);
    });
});
