// Repro of A14: the start line of a task loop's restart is run as printed in a shell (step 4 of
// commands/loop-restart.md), so a GitHub task, whose id holds `#`, is quoted as the script
// path is (design D9 of add-task-loop).

import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { tempState as temporaryState } from "../attempts/test-fixtures.ts";
import { UPDATE_SCHEMA, type UpdateCheck } from "../update/types.ts";
import { writeLoopArgs } from "./files.ts";
import { restartLoop, type RestartIo } from "./restart.ts";
import { taskLoopDir } from "./task-loops.ts";
import { NOW } from "./test-fixtures.ts";

const STATES: string[] = [];
afterAll(() => {
    for (const dir of STATES) {
        rmSync(dir, { recursive: true, force: true });
    }
});

const TASK = { source: "github", id: "o/r#228" } as const;

const current: UpdateCheck = {
    schema: UPDATE_SCHEMA,
    outcome: "current",
    running: { version: "2.7.0", directory: "/plugins/2.7.0" },
    installed: null,
    offered: null,
    holds: [],
    line: "autonomous 2.7.0 is current",
    root: "/plugins/2.7.0",
};

describe("restartLoop of a GitHub task's task loop", () => {
    it("prints the task in single quotes on the start line", async () => {
        const state = temporaryState();
        STATES.push(state);
        const at = taskLoopDir(state, TASK);
        const lock = join(at, "loop.lock");
        mkdirSync(at, { recursive: true });
        writeFileSync(lock, JSON.stringify({ pid: process.pid, startedAt: NOW.toISOString() }));
        await writeLoopArgs(at, ["--apply", "--task", "github:o/r#228"]);
        const out: string[] = [];
        const io: RestartIo = {
            state: at,
            now: () => NOW,
            wait: async () => Promise.resolve(),
            stdout: (text) => out.push(text),
            stderr: () => undefined,
            signal: () => {
                rmSync(lock, { force: true });
            },
            given: {
                apply: false,
                force: false,
                json: false,
                grills: undefined,
                parallel: undefined,
                interval: undefined,
                task: TASK,
            },
            updateCheck: async () => Promise.resolve(current),
        };

        expect(await restartLoop(io)).toBe(0);
        expect(out.at(-1)).toContain("--task 'github:o/r#228'");
    });
});
