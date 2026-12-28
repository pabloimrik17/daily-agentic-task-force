import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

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
        home: "/Users/someone",
        wait: async () => Promise.resolve(),
    };
    const run = async () => runQaComment(id, dependencies, STARTED);
    return { id, dir, state, run, log };
}

const posts = (log: readonly string[]) => log.filter((call) => call.startsWith("commentAttached"));

const ONE = qaRecord({
    scenarios: [scenario({ evidence: [screenshot({ commit: COMMIT, role: "after" })] })],
});

function privateFile(): string {
    const outside = mkdtempSync(join(tmpdir(), "autonomous-private-"));
    STATES.push(outside);
    const file = join(outside, "id_ed25519.png");
    writeFileSync(file, "PRIVATE KEY");
    return file;
}

describe("An evidence file resolved outside the evidence directory publishes nothing", () => {
    it("refuses an evidence file that is a symlink to a file outside the evidence directory", async () => {
        const { run, log, dir } = await setup(ONE, {});
        symlinkSync(privateFile(), join(dir, "evidence/login-after.png"));
        const report = await run();
        expect(posts(log)).toEqual([]);
        expect(report.outcome).toBe("not-evaluable");
        expect(report.reasons.join("\n")).toContain("evidence/login-after.png");
    });

    it("refuses an evidence directory that is a symlink to a directory outside the attempt", async () => {
        const { run, log, dir } = await setup(ONE, {});
        rmSync(join(dir, "evidence"), { recursive: true, force: true });
        const outside = mkdtempSync(join(tmpdir(), "autonomous-private-dir-"));
        STATES.push(outside);
        mkdirSync(outside, { recursive: true });
        writeFileSync(join(outside, "login-after.png"), "PRIVATE");
        symlinkSync(outside, join(dir, "evidence"));
        const report = await run();
        expect(posts(log)).toEqual([]);
        expect(report.outcome).toBe("not-evaluable");
    });
});
