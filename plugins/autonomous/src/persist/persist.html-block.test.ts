import { rmSync } from "node:fs";

import { afterAll, describe, expect, it } from "vitest";

import { tempState as temporaryState } from "../attempts/test-fixtures.ts";
import { config } from "../label-triage/test-fixtures.ts";
import { headerOf, runPersist } from "./persist.ts";
import { fakeDocuments, startAttempt, trackersWith } from "./test-fixtures.ts";

const STARTED = new Date("2026-11-03T10:00:00.000Z");
const HEADING = "## Session recommendation";
const REASON = "One path of the recovery is tested.";
const LINE = `For \`verify\`: model \`sonnet\`, effort \`high\`. ${REASON}`;

const STATES: string[] = [];
afterAll(() => {
    for (const dir of STATES) {
        rmSync(dir, { recursive: true, force: true });
    }
});

async function commentFor(summary: string): Promise<{ header: string; body: string }> {
    const state = temporaryState();
    STATES.push(state);
    const { id } = await startAttempt(state, {
        stage: "verify",
        definition: null,
        summary,
        recommendation: JSON.stringify({
            schema: "autonomous.recommendation.v1",
            stage: "verify",
            model: "sonnet",
            effort: "high",
            reason: REASON,
        }),
    });
    const fake = fakeDocuments("linear");
    const dependencies = { config: config(), trackers: trackersWith(fake), state };
    expect((await runPersist(id, dependencies, STARTED)).outcome).toBe("advance");
    expect(fake.comments()).toHaveLength(1);
    return { header: headerOf(id), body: fake.comments()[0] ?? "" };
}

// The blank line ends each HTML block, so the fence marker inside it is raw text and opens nothing.
describe("persist: a fence marker inside an HTML block that a blank line ends", () => {
    it.each([
        ["<div>", "<div>\n```\n</div>\n\nAfter."],
        ["<details>", "<details>\n<summary>Log</summary>\n```\nboom\n</details>\n\nDone."],
    ])("in %s: the summary is posted unchanged, with the section last", async (_tag, summary) => {
        const { header, body } = await commentFor(summary);
        expect(body).toBe(`${header}\n\n${summary}\n\n${HEADING}\n\n${LINE}\n`);
    });
});
