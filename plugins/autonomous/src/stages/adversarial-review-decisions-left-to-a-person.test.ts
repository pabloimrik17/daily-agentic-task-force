import { beforeAll, describe, expect, it } from "vitest";

import { ADVERSARIAL_REVIEW_SKILL, loadPluginSkill } from "./plugin-skill.ts";

// SKILL.md is hard-wrapped, so compare with whitespace collapsed.
function collapse(text: string): string {
    return text.replaceAll(/\s+/g, " ");
}

let body: string;

beforeAll(async () => {
    const loaded = await loadPluginSkill(ADVERSARIAL_REVIEW_SKILL);
    if (!loaded.ok) {
        throw new Error(loaded.error);
    }
    body = collapse(loaded.value);
});

describe("the adversarial review skill: decisions a caller leaves to a person", () => {
    it("No human follows: the skill exempts a decision the caller leaves to a person from the assumption", () => {
        expect(body).toContain("except a decision the caller leaves to a person");
    });

    it("Contested finding left to the person: the skill leaves it with its options and recommendation, as no assumption", () => {
        expect(body).toMatch(/decisions? (?:that )?(?:only )?a person makes/i);
        expect(body).toContain("Never settle such a decision as an assumption");
    });

    it("Decision applied: a later round applies the person's decision as a human's change, whatever the severity", () => {
        expect(body).toMatch(/person's decision[^.]*whatever (?:its|the finding's) severity/i);
    });
});
