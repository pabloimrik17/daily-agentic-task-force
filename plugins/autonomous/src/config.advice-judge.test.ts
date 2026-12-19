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

describe("advice.judge strictness", () => {
    it("rejects an unknown key, naming its path", () => {
        const result = parseConfig(input({ model: "sonnet", effort: "medium", extra: true }));
        expect(result.ok).toBe(false);
        expect(result.ok === false && result.error).toContain("$.advice.judge.extra");
    });
});
