import { rmSync } from "node:fs";

import { afterAll, describe, expect, it } from "vitest";

import { tempState } from "../attempts/test-fixtures.ts";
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
    const state = tempState();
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
    const deps = { config: config(), trackers: trackersWith(fake), state };
    expect((await runPersist(id, deps, STARTED)).outcome).toBe("advance");
    expect(fake.comments()).toHaveLength(1);
    return { header: headerOf(id), body: fake.comments()[0] ?? "" };
}

type Open = "nothing" | "code fence" | "HTML comment";

const opensFence = (line: string) => /^ {0,3}(`{3,}(?=[^`]*$)|~{3,})/u.exec(line)?.[1];

function closesFence(line: string, fence: string): boolean {
    const run = /^ {0,3}(`{3,}|~{3,})[ \t]*$/u.exec(line)?.[1];
    return run !== undefined && run.startsWith(fence);
}

// What CommonMark still holds open where `target` begins: a fenced code block, or an HTML block
// that a comment started. Either one takes the following lines as its own.
function openBefore(markdown: string, target: number): Open {
    let fence: string | undefined;
    let comment = false;
    for (const line of markdown.split("\n").slice(0, target)) {
        if (fence !== undefined) {
            fence = closesFence(line, fence) ? undefined : fence;
        } else if (comment || /^ {0,3}<!--/u.test(line)) {
            comment = !line.includes("-->");
        } else {
            fence = opensFence(line);
        }
    }
    if (fence !== undefined) {
        return "code fence";
    }
    return comment ? "HTML comment" : "nothing";
}

function expectShownLast({ header, body }: { header: string; body: string }): void {
    const lines = body.trimEnd().split("\n");
    const at = lines.lastIndexOf(HEADING);
    expect(lines[0]).toBe(header);
    expect(lines.slice(at)).toEqual([HEADING, "", LINE]);
    expect(openBefore(body, at)).toBe("nothing");
}

describe("persist: the section after a summary that leaves Markdown open", () => {
    it("is outside a code fence that the summary never closes", async () => {
        expectShownLast(await commentFor("Done:\n\n```sh\nls\n"));
    });

    it("is outside an HTML comment that the summary never closes", async () => {
        expectShownLast(await commentFor("Done.\n\n<!-- note\n"));
    });

    it("follows a well-formed summary that is posted unchanged", async () => {
        const summary = "Done.\n\n```sh\necho '<!--'\n```\n\n<!-- closed -->\n";
        const comment = await commentFor(summary);
        expectShownLast(comment);
        expect(comment.body).toBe(`${comment.header}\n\n${summary}\n${HEADING}\n\n${LINE}\n`);
    });
});
