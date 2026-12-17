import { rmSync } from "node:fs";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { afterAll, expect, it } from "vitest";

import { tempState as temporaryState } from "../attempts/test-fixtures.ts";
import { runLoop, type LoopIo } from "./loop.ts";
import type { StepObserver } from "./step-observer.ts";
import { NOW, report, RUNNING } from "./test-fixtures.ts";

const STATES: string[] = [];
afterAll(() => {
    for (const dir of STATES) {
        rmSync(dir, { recursive: true, force: true });
    }
});

const clock = { now: NOW };
const minutes = (offset: number) => new Date(NOW.getTime() + offset * 60_000);

it("stamps the start line, each step line and the summary line with their own times", async () => {
    const dir = temporaryState();
    STATES.push(dir);
    const controller = new AbortController();
    const out: string[] = [];
    const io: LoopIo = {
        state: dir,
        json: false,
        now: () => clock.now,
        wait: async () => {
            controller.abort("received SIGTERM");
            return Promise.resolve();
        },
        stopSignal: () => controller.signal,
        iterate: async (observer: StepObserver) => {
            clock.now = minutes(5);
            await observer.started("reconcile", undefined);
            clock.now = minutes(6);
            await observer.ended("reconcile", "advance", 60_000);
            clock.now = minutes(41);
            await observer.started("select", undefined);
            clock.now = minutes(43);
            await observer.ended("select", "wait", 120_000);
            return report("wait", [], NOW);
        },
        render: () => "report",
        intervalMs: () => 600_000,
        formatTime: (date) => date.toISOString().slice(11, 16),
        stdout: (text) => out.push(text),
        stderr: () => undefined,
        args: [],
        version: RUNNING,
        updateMinutes: () => 0,
        updateCheck: async () => Promise.reject(new Error("no update check is expected")),
        orphanedAt: async () => Promise.resolve(null),
    };
    await runLoop(io);
    const notices = readFileSync(join(dir, "loop.notices"), "utf8").split("\n").filter(Boolean);
    expect(notices.slice(0, 4).map((line) => line.slice(0, 5))).toEqual([
        "09:00",
        "09:05",
        "09:41",
        "09:43",
    ]);
    expect(out.slice(0, 4).map((line) => line.slice(0, 5))).toEqual([
        "09:00",
        "09:05",
        "09:41",
        "09:43",
    ]);
});
