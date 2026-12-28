import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { tempState as temporaryState } from "../attempts/test-fixtures.ts";
import { writeLoopArgs } from "./files.ts";
import { liveTaskLoops, taskLoopDir } from "./task-loops.ts";

const STATES: string[] = [];
afterAll(() => {
    for (const dir of STATES) {
        rmSync(dir, { recursive: true, force: true });
    }
});

// Spec work-selection "A task a task loop follows is excluded" and stage-sessions "Which
// attempts reconcile takes": a task loop whose process no longer exists excludes nothing. The
// lock below was taken in 2020, so the process that took it started no later than that; the
// process that holds its pid now started after it and cannot be that task loop.
const TAKEN_LONG_AGO = "2020-01-01T00:00:00.000Z";

describe("liveTaskLoops after the task loop's pid is reused", () => {
    it("lists nothing live for a lock whose pid now belongs to a later process", async () => {
        const state = temporaryState();
        STATES.push(state);
        const at = taskLoopDir(state, { source: "linear", id: "DOT-120" });
        mkdirSync(at, { recursive: true });
        writeFileSync(
            join(at, "loop.lock"),
            JSON.stringify({ pid: process.pid, startedAt: TAKEN_LONG_AGO }),
        );
        await writeLoopArgs(at, ["--loop", "--apply", "--task", "linear:DOT-120"]);
        expect((await liveTaskLoops(state)).live).toEqual([]);
    });
});
