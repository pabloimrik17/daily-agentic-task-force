// A stage summary counts only when a trusted author posted it, read as a GitHub task's context is:
// through the reader, from what `gh` prints.

import { describe, expect, it } from "vitest";

import type { AttemptId } from "../attempts/record.ts";
import { githubContext } from "../context/github.ts";
import { execPrinting, githubTask, valueOf } from "../context/test-fixtures.ts";
import type { TaskContext } from "../context/types.ts";
import { resultPath } from "../attempts/state.ts";
import {
    LAST_DEFINITION_KEY,
    obsolescenceContext,
    RETURN_REASON_KEY,
} from "../obsolescence/definition.ts";
import { headerOf } from "../persist/persist.ts";
import { briefingLines } from "./briefing-prompt.ts";
import { CONTEXT_KEY } from "./openspec-stage.ts";
import { stageEnv, startedAttempt } from "./test-fixtures.ts";

// The run's account posts the summaries, so a trusted one is the repository's owner.
const readWith = async (attempt: AttemptId, association: string): Promise<TaskContext> => {
    const printed = {
        createdAt: "2026-11-01T00:00:00Z",
        comments: [
            {
                author: { login: "demo-user" },
                authorAssociation: association,
                body: `${headerOf(attempt)}\n\nThe summary.`,
                createdAt: "2026-11-20T00:00:00Z",
            },
        ],
        subIssues: { nodes: [] },
        parent: null,
        closedByPullRequestsReferences: [],
    };
    return valueOf(await githubContext(execPrinting(printed)).read(githubTask));
};

describe.each([
    ["NONE", false],
    ["OWNER", true],
])("a stage summary by an author who is %s", (association, isTrusted) => {
    it("sets the last definition only when trusted", async () => {
        const read = await readWith("github:demo/one#10:grill-me:1", association);

        const result = obsolescenceContext(stageEnv(), read, "proposal");

        const value = result.ok ? result.value[LAST_DEFINITION_KEY] : undefined;
        expect(JSON.parse(value ?? "null")).toMatchObject(
            isTrusted
                ? { from: "grill", at: "2026-11-20T00:00:00.000Z" }
                : { from: "creation", at: "2026-11-01T00:00:00.000Z" },
        );
    });

    it("gives the return reason only when trusted", async () => {
        const read = await readWith("github:demo/one#10:proposal:1", association);

        const result = obsolescenceContext(stageEnv(), read, "grill-me");

        expect(result.ok).toBe(true);
        expect(result.ok && result.value[RETURN_REASON_KEY] !== undefined).toBe(isTrusted);
    });

    // Not grill-me, where a return reason alone makes the attempt a repeated one.
    it("makes the attempt a repeated one only when trusted", async () => {
        const read = await readWith("github:demo/one#10:verify:1", association);
        const id: AttemptId = "github:demo/one#10:verify:1";

        const lines = briefingLines(
            {
                attempt: {
                    ...startedAttempt(id, "verify", 1, "feature/demo"),
                    task: { source: "github", id: "demo/one#10", title: "Demo" },
                },
                task: githubTask,
                resultPath: resultPath("/state"),
                context: { [CONTEXT_KEY]: JSON.stringify(read) },
            },
            "short",
        );

        expect(lines.some((line) => line.startsWith("- This is another attempt"))).toBe(isTrusted);
    });
});
