import { rmSync } from "node:fs";

import { afterAll, expect, it } from "vitest";

import { tempState as temporaryState } from "../attempts/test-fixtures.ts";
import { runLoop, type LoopIo } from "./loop.ts";
import { NOW, report, RUNNING } from "./test-fixtures.ts";

const STATES: string[] = [];
afterAll(() => {
    for (const dir of STATES) {
        rmSync(dir, { recursive: true, force: true });
    }
});

// A termination signal that arrives once the start line tells a reader the loop runs must find
// the stop handlers in place (spec autonomous-loop, "Stopped by the person").
it("installs its stop handlers before it records the start line", async () => {
    const dir = temporaryState();
    STATES.push(dir);
    const controller = new AbortController();
    let areHandlersInstalled = false;
    const atStartLine: boolean[] = [];
    const io: LoopIo = {
        state: dir,
        json: false,
        now: () => NOW,
        wait: async () => {
            controller.abort("received SIGTERM");
            return Promise.resolve();
        },
        stopSignal: () => {
            areHandlersInstalled = true;
            return controller.signal;
        },
        iterate: async () => Promise.resolve(report("wait", [], NOW)),
        render: () => "report",
        intervalMs: () => 600_000,
        formatTime: (date) => date.toISOString().slice(11, 16),
        stdout: (text) => {
            if (text.includes("▷ loop started")) {
                atStartLine.push(areHandlersInstalled);
            }
        },
        stderr: () => undefined,
        args: [],
        version: RUNNING,
        updateMinutes: () => 0,
        updateCheck: async () => Promise.reject(new Error("no update check is expected")),
        orphanedAt: async () => Promise.resolve(null),
    };
    await runLoop(io);
    expect(atStartLine, "stop handlers installed when the start line was written").toEqual([true]);
});
