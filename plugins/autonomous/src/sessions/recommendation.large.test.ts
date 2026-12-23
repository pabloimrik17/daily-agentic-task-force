import { describe, expect, it } from "vitest";

import { ADVICE_EFFORTS, ADVICE_MODELS } from "./advice.ts";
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

describe("parseRecommendation: a large string where an accepted value goes", () => {
    it.each([
        ["schema", RECOMMENDATION_SCHEMA],
        ["stage", "verify, code-review"],
        ["model", ADVICE_MODELS.join(", ")],
        ["effort", ADVICE_EFFORTS.join(", ")],
    ])("$.%s: one short fault names the key and the accepted values", (key, accepted) => {
        const text = JSON.stringify({ ...VALID, [key]: "x".repeat(10_000) });

        const parsed = parseRecommendation(text, "verify");

        const faults = parsed.ok ? [] : parsed.faults;
        expect(faults).toEqual([expect.stringContaining(`$.${key} `)]);
        expect(faults.join("")).toContain(accepted);
        expect(faults.join("").length).toBeLessThan(500);
    });
});

describe("parseRecommendation: a large unknown key", () => {
    it("one short fault starts to name the key and lists the accepted fields", () => {
        const text = JSON.stringify({ ...VALID, ["k".repeat(100_000)]: 1 });

        const parsed = parseRecommendation(text, "verify");

        const faults = parsed.ok ? [] : parsed.faults;
        expect(faults).toEqual([expect.stringContaining("k".repeat(20))]);
        expect(faults.join("")).toContain(KEYS.join(", "));
        expect(faults.join("").length).toBeLessThan(500);
    });
});
