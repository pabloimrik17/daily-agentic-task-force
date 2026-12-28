import { rmSync } from "node:fs";

import { afterAll, describe, expect, it } from "vitest";

import { tempState as temporaryState } from "../attempts/test-fixtures.ts";
import type { LoopFlags } from "./loop-args.ts";
import { restartLoop, type RestartIo } from "./restart.ts";
import { NOW } from "./test-fixtures.ts";

const STATES: string[] = [];
afterAll(() => {
    for (const dir of STATES) {
        rmSync(dir, { recursive: true, force: true });
    }
});

const NONE: LoopFlags = {
    apply: false,
    force: false,
    json: false,
    grills: undefined,
    parallel: undefined,
    interval: undefined,
};

describe("restartLoop with no live loop (DOT-182 decision 8)", () => {
    it("points to /autonomous:loop --apply, exits 2 and installs, signals and starts nothing", async () => {
        const state = temporaryState();
        STATES.push(state);
        const out: string[] = [];
        const err: string[] = [];
        const signals: number[] = [];
        const checks: number[] = [];
        const io: RestartIo = {
            state,
            now: () => NOW,
            wait: async () => Promise.resolve(),
            stdout: (text) => out.push(text),
            stderr: (text) => err.push(text),
            signal: (pid) => {
                signals.push(pid);
            },
            given: NONE,
            updateCheck: async () => {
                checks.push(1);
                return Promise.reject(new Error("no update check expected"));
            },
        };
        expect(await restartLoop(io)).toBe(2);
        expect(out).toEqual([
            "loop stopped: not running",
            "start one with /autonomous:loop --apply",
        ]);
        expect(err).toEqual([]);
        expect(checks).toEqual([]);
        expect(signals).toEqual([]);
    });
});
