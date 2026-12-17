import { rmSync } from "node:fs";
import { dirname } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { tempState as temporaryState } from "../attempts/test-fixtures.ts";
import { config } from "../label-triage/test-fixtures.ts";
import { startAttempt } from "../persist/test-fixtures.ts";
import { runQaComment } from "./mode.ts";
import type { QaRecord } from "./record.ts";
import {
    COMMIT,
    fakeQaPort,
    pushedGit,
    qaRecord,
    scenario,
    screenshot,
    writeQaFiles,
} from "./test-fixtures.ts";

// The state directory sits under the home directory and the workspace does not (the fixture's
// workspace is under /home/me, the state under the temporary directory, taken here as the home).
// The body's evidence reference then climbs to / and back down through the home directory.
let HOME_OF_STATE = "";

const STARTED = new Date("2026-11-29T10:00:00.000Z");

const STATES: string[] = [];
afterAll(() => {
    for (const dir of STATES) {
        rmSync(dir, { recursive: true, force: true });
    }
});

async function setup(qa: QaRecord, files: Record<string, number>) {
    const state = temporaryState();
    STATES.push(state);
    const { id, dir } = await startAttempt(state, { stage: "qa" });
    writeQaFiles(dir, qa, files);
    const log: string[] = [];
    const port = fakeQaPort(log, {});
    const dependencies = {
        config: config(),
        state,
        pullRequests: () => port,
        git: pushedGit([]),
        home: HOME_OF_STATE,
        wait: async () => Promise.resolve(),
    };
    const run = async () => runQaComment(id, dependencies, STARTED);
    return { id, dir, state, run, log };
}

const posts = (log: readonly string[]) => log.filter((call) => call.startsWith("commentAttached"));

const ONE = qaRecord({
    scenarios: [scenario({ evidence: [screenshot({ commit: COMMIT, role: "after" })] })],
});

describe("QA comment with the workspace outside the home directory", () => {
    it("publishes a clean record whose evidence lives in a state directory under the home directory", async () => {
        const probe = temporaryState();
        STATES.push(probe);
        HOME_OF_STATE = dirname(probe);
        const { run, log } = await setup(ONE, { "evidence/login-after.png": 10 });
        const report = await run();
        expect(report.reasons).toEqual([]);
        expect(report.outcome).toBe("advance");
        expect(posts(log)).toEqual(["commentAttached 1"]);
    });
});
