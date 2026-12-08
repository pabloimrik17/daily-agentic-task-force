import { describe, expect, it } from "vitest";

import { comparableName } from "./comparable-name.ts";

describe("comparableName", () => {
    it("folds case, separators, accents and punctuation", () => {
        expect(comparableName("Daily_agentic-task/Force")).toBe("daily agentic task force");
        expect(comparableName("Café (v2)!")).toBe("cafe v2");
        expect(comparableName("  a   b ")).toBe("a b");
    });
});
