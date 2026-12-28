import { describe, expect, it } from "vitest";

import { parseRecommendation } from "./recommendation.ts";

// ZERO WIDTH SPACE, ZERO WIDTH JOINER and WORD JOINER: none of them draws anything.
const INVISIBLE = "\u{200B}\u{200D}\u{2060}";

const file = (reason: string) =>
    JSON.stringify({
        schema: "autonomous.recommendation.v1",
        stage: "code-review",
        model: "sonnet",
        effort: "high",
        reason,
    });

describe("parseRecommendation: a reason that shows nothing", () => {
    it("is refused as empty when it holds only zero-width characters", () => {
        const parsed = parseRecommendation(file(INVISIBLE), "verify");
        expect(parsed).toEqual({
            ok: false,
            faults: [expect.stringContaining("$.reason must be a non-empty string")],
        });
    });
});
