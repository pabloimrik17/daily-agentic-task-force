import { describe, expect, it } from "vitest";

import { CONFIG_SCHEMA, parseConfig, shippedAdvice } from "./config.ts";

const input = (judge: Record<string, unknown>) => ({
    schema: CONFIG_SCHEMA,
    sources: {
        linear: { enabled: true, scope: "personal", aliases: {} },
        beads: { enabled: false, directory: "/path/to/repo", aliases: {} },
        github: { enabled: false, repos: [], scope: "personal" },
    },
    judgement: { model: "claude-sonnet-5", effort: "medium", threshold: 0.95, cap: 25, batch: 20 },
    selection: { model: "sonnet", effort: "high" },
    advice: { ...shippedAdvice(), judge },
});

describe("F1 refutation: a mistyped advice.judge.effort", () => {
    it("is rejected naming advice.judge.effort when the judge sets only that key", () => {
        const result = parseConfig(input({ effort: "fast" }));
        expect(result.ok).toBe(false);
        expect(result.ok === false && result.error).toContain("$.advice.judge.effort");
    });
});
