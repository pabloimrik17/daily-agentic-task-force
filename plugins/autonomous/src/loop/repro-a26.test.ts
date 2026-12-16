import { rmSync } from "node:fs";

import { afterAll, describe, expect, it, vi } from "vitest";

import { tempState as temporaryState } from "../attempts/test-fixtures.ts";
import { runLoop, type LoopIo } from "./loop.ts";
import { taskLoopDir, type TaskLoops } from "./task-loops.ts";
import { NOW, report, RUNNING } from "./test-fixtures.ts";

// What `liveTaskLoops` reads of the state directory right after a task loop takes its lock. The
// lock records the real time it is taken, so `ps` never reads its pid as reused.
const probe = vi.hoisted(() => ({ root: "", seen: [] as TaskLoops[] }));

vi.mock("../attempts/lock.ts", async (importOriginal) => {
    const actual = await importOriginal<typeof import("../attempts/lock.ts")>();
    return {
        ...actual,
        acquireLoopLock: async (...args: Parameters<typeof actual.acquireLoopLock>) => {
            const [state, pid, , holder] = args;
            const lock = await actual.acquireLoopLock(state, pid, new Date(), holder);
            if (lock.ok) {
                const { liveTaskLoops } = await import("./task-loops.ts");
                probe.seen.push(await liveTaskLoops(probe.root));
            }
            return lock;
        },
    };
});

const STATES: string[] = [];
afterAll(() => {
    for (const dir of STATES) {
        rmSync(dir, { recursive: true, force: true });
    }
});

const TASK = { source: "linear" as const, id: "DOT-120" };

function taskLoopIo(dir: string): LoopIo {
    const controller = new AbortController();
    return {
        state: dir,
        json: false,
        now: () => NOW,
        wait: async () => {
            controller.abort("received SIGTERM");
            return Promise.resolve();
        },
        stopSignal: () => controller.signal,
        iterate: async () => Promise.resolve(report("wait")),
        render: (done) => `outcome: ${done.outcome}`,
        intervalMs: () => 600_000,
        formatTime: (date) => date.toISOString().slice(11, 16),
        stdout: () => undefined,
        stderr: () => undefined,
        args: ["--apply", "--task", "linear:DOT-120"],
        version: RUNNING,
        updateMinutes: () => 0,
        updateCheck: async () => Promise.reject(new Error("no update check is expected")),
        orphanedAt: async () => Promise.resolve(null),
        holder: "task loop of linear:DOT-120",
    };
}

describe("a task loop that has just taken its lock (A26)", () => {
    it("is read as live and following its task, not as unreadable", async () => {
        const root = temporaryState();
        STATES.push(root);
        probe.root = root;
        const dir = taskLoopDir(root, TASK);

        expect(await runLoop(taskLoopIo(dir))).toBe(0);

        expect(probe.seen).toEqual([
            { live: [{ task: "linear:DOT-120", dir, pid: process.pid }], unreadable: [] },
        ]);
    });
});
