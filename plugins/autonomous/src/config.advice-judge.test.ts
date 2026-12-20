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

    it("is rejected naming advice.judge.effort when the judge sets only that key", () => {
        const result = parseConfig(input({ effort: "fast" }));
        expect(result.ok).toBe(false);
        expect(result.ok === false && result.error).toContain("$.advice.judge.effort");
    });
});

describe("advice.judge fills key by key", () => {
    const defaultedJudge = (result: ReturnType<typeof parseConfig>) =>
        result.ok ? result.defaulted.filter((key) => key.startsWith("advice.judge")) : [];

    it("keeps the shipped effort when the file sets the model alone", () => {
        const result = parseConfig(input({ model: "haiku" }));
        expect(result.ok && result.value.advice.judge).toEqual({
            model: "haiku",
            effort: "medium",
        });
        expect(defaultedJudge(result)).toEqual(["advice.judge.effort"]);
    });

    it("keeps the shipped model when the file sets the effort alone", () => {
        const result = parseConfig(input({ effort: "high" }));
        expect(result.ok && result.value.advice.judge).toEqual({
            model: "sonnet",
            effort: "high",
        });
        expect(defaultedJudge(result)).toEqual(["advice.judge.model"]);
    });

    it("lists no judge key when the file sets both", () => {
        expect(defaultedJudge(parseConfig(input({ model: "haiku", effort: "high" })))).toEqual([]);
    });

    it("still rejects a present model that is empty, naming its path", () => {
        const result = parseConfig(input({ model: "" }));
        expect(result.ok === false && result.error).toContain("$.advice.judge.model");
    });
});
