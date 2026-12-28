import { rmSync } from "node:fs";

import { afterAll, describe, expect, it } from "vitest";

import { tempState as temporaryState } from "../attempts/test-fixtures.ts";
import { config } from "../label-triage/test-fixtures.ts";
import { startAttempt } from "../persist/test-fixtures.ts";
import { runQaComment } from "./mode.ts";
import { readQaReceipt } from "./receipt.ts";
import {
    fakeQaPort,
    HOME,
    pushedGit,
    THREE,
    THREE_FILES,
    writeQaFiles,
    type PortScript,
} from "./test-fixtures.ts";

const STARTED = new Date("2026-11-29T10:00:00.000Z");

const STATES: string[] = [];
afterAll(() => {
    for (const dir of STATES) {
        rmSync(dir, { recursive: true, force: true });
    }
});

async function setup(script: PortScript = {}) {
    const state = temporaryState();
    STATES.push(state);
    const { id, dir } = await startAttempt(state, { stage: "qa", number: 1, status: "started" });
    writeQaFiles(dir, THREE, THREE_FILES);
    const log: string[] = [];
    const port = fakeQaPort(log, script);
    const dependencies = {
        config: config(),
        state,
        pullRequests: () => port,
        git: pushedGit([]),
        home: HOME,
        wait: async () => Promise.resolve(),
    };
    return { id, dir, log, run: async () => runQaComment(id, dependencies, STARTED) };
}

const posts = (log: readonly string[]) => log.filter((call) => call.startsWith("commentAttached"));

describe("A posted QA comment that failed its read-back", () => {
    it("names discarding the attempt as the only recovery, on the first run and on a rerun", async () => {
        const { run, log, dir } = await setup({ keepReference: 2 });
        const first = await run();
        expect(first).toMatchObject({ outcome: "not-evaluable", write: "unconfirmed" });
        const again = await run();
        expect(again).toMatchObject({ outcome: "not-evaluable", write: "unconfirmed" });
        expect(posts(log)).toHaveLength(1);
        expect(await readQaReceipt(dir)).toEqual({ ok: true, value: null });
        expect(first.reasons.join("\n")).toMatch(/discard/u);
        expect(again.reasons.join("\n")).toMatch(/discard/u);
    });
});
