import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

// SKILL.md is hard-wrapped, so compare with whitespace collapsed.
const SKILL_TEXT = readFileSync(
    new URL("../../skills/labelling-new-tasks/SKILL.md", import.meta.url),
    "utf8",
).replaceAll(/\s+/g, " ");

describe("the labelling-new-tasks skill", () => {
    it("leaves the parent's by-autonomous out of a new subtask's labels", () => {
        expect(SKILL_TEXT).toContain(
            "include them, except `by-autonomous`, which only a launch sets.",
        );
    });
});
