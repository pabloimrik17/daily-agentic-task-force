import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { afterEach, expect, it, vi } from "vitest";

import type { TaskRef } from "../attempts/record.ts";
import { digestOf } from "../publish/receipt.ts";
import { QA_FILE } from "../qa-comment/receipt.ts";
import { uncommentedReasons } from "./receipt.ts";
import { QA_RECORD, qaScenario, stateInReview } from "./test-fixtures.ts";

// Runs once, just after the next read of a qa.json: the window between the digest check of the QA
// comment receipt and the read of the verdicts.
const hook = vi.hoisted(() => ({ afterQaRead: null as (() => void) | null }));

vi.mock("node:fs/promises", async (importOriginal) => {
    const actual = await importOriginal<typeof import("node:fs/promises")>();
    return {
        ...actual,
        readFile: async (...args: Parameters<typeof actual.readFile>) => {
            const bytes = await actual.readFile(...args);
            if (typeof args[0] === "string" && args[0].endsWith(`/${QA_FILE}`)) {
                const run = hook.afterQaRead;
                hook.afterQaRead = null;
                run?.();
            }
            return bytes;
        },
    };
});

const TASK: TaskRef = { source: "linear", id: "DOT-121" };

const kept: string[] = [];

afterEach(() => {
    hook.afterQaRead = null;
    for (const directory of kept.splice(0)) {
        rmSync(directory, { recursive: true, force: true });
    }
});

const withScenarios = (...scenarios: unknown[]) =>
    `${JSON.stringify({ ...JSON.parse(QA_RECORD), scenarios })}\n`;

it("leaving qa judges the verdicts of the qa.json bytes whose digest its QA comment receipt names", async () => {
    // The published record, whose comment shows s6 failed.
    const published = withScenarios(qaScenario("failed", "s6"));
    const made = await stateInReview(TASK, {
        stage: "qa",
        qa: published,
        commented: digestOf(published),
    });
    kept.push(made.state, made.workspace);
    // A passed record replaces it after the digest check has read it.
    hook.afterQaRead = () => {
        writeFileSync(join(made.dir, QA_FILE), withScenarios(qaScenario("passed", "s6")));
    };

    const reasons = await uncommentedReasons(made.state, TASK);

    expect(reasons.ok).toBe(true);
    expect(reasons.ok ? reasons.value : []).toHaveLength(1);
    expect(hook.afterQaRead).toBeNull();
});
