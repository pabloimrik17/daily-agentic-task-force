import { describe, expect, it } from "vitest";

import { parseRecommendation, RECOMMENDATION_SCHEMA } from "./recommendation.ts";

const VALID = {
    schema: RECOMMENDATION_SCHEMA,
    stage: "verify",
    model: "haiku",
    effort: "low",
    reason: "The next session only checks.",
};
const KEYS = Object.keys(VALID);

const MARK = "inner-value";
const ITEMS = Array.from({ length: 1_000 }, (_, index) => `${MARK}-${String(index)}`);

// Serialising a deeply nested value is synchronous, so no time limit of a launch can interrupt it:
// in Bun, which runs the plugin, 12 MB of nested arrays held one for over 60 s. The faults therefore
// say what kind of value they found, not what it holds.
describe.each([
    ["array", ITEMS],
    ["object", Object.fromEntries(ITEMS.map((item) => [item, item]))],
])("parseRecommendation: a large %s where a string goes", (_, value) => {
    it.each(KEYS)("$.%s: one short fault names the key and leaves the content out", (key) => {
        const parsed = parseRecommendation(JSON.stringify({ ...VALID, [key]: value }), "verify");

        const faults = parsed.ok ? [] : parsed.faults;
        expect(faults).toEqual([expect.stringContaining(`$.${key} `)]);
        expect(faults.join("")).not.toContain(MARK);
        expect(faults.join("").length).toBeLessThan(500);
    });
});
