import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

const SKILL_FILE = readFileSync(
    new URL("../../skills/labelling-new-tasks/SKILL.md", import.meta.url),
    "utf8",
);

// SKILL.md is hard-wrapped, so compare with whitespace collapsed.
const SKILL_TEXT = SKILL_FILE.replaceAll(/\s+/g, " ");

describe("the labelling-new-tasks skill", () => {
    it("leaves the parent's by-autonomous out of a new subtask's labels", () => {
        expect(SKILL_TEXT).toContain(
            "include them, except `by-autonomous`, which only a launch sets.",
        );
    });

    it("lets the skill run the labelling CLI and nothing else", () => {
        expect(SKILL_FILE.split("\n").find((line) => line.startsWith("allowed-tools:"))).toBe(
            "allowed-tools: Bash(bun --config=/dev/null --env-file=/dev/null --tsconfig-override=/dev/null ${CLAUDE_PLUGIN_ROOT}/src/label-at-creation/cli.ts *)",
        );
    });
});
