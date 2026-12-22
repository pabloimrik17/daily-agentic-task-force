import { describe, expect, it } from "vitest";

import { STAGE_IDS, type StageId } from "../stages/stage.ts";
import {
    parseRecommendation,
    recommendableStages,
    RECOMMENDATION_SCHEMA,
} from "./recommendation.ts";

const VALID = {
    schema: "autonomous.recommendation.v1",
    stage: "code-review",
    model: "sonnet",
    effort: "high",
    reason: "The change rewrites the lock's recovery, which the tests cover on one path.",
};

const MODELS = "one of haiku, sonnet, opus, fable";
const EFFORTS = "one of low, medium, high, xhigh, max";
const FIELDS = "the fields are schema, stage, model, effort, reason";

function parse(file: unknown, stage: StageId = "verify") {
    return parseRecommendation(JSON.stringify(file), stage);
}

function faultsOf(file: unknown, stage: StageId = "verify"): string[] {
    const parsed = parse(file, stage);
    return parsed.ok ? [] : parsed.faults;
}

function reasonOf(reason: string): string | null {
    const parsed = parse({ ...VALID, reason });
    return parsed.ok ? parsed.value.reason : null;
}

describe("recommendableStages", () => {
    it.each<[StageId, StageId[]]>([
        ["grill-me", ["grill-me", "proposal"]],
        ["proposal", ["proposal", "implement", "grill-me"]],
        ["implement", ["implement", "verify"]],
        ["verify", ["verify", "code-review"]],
        ["code-review", ["code-review", "qa"]],
        ["qa", ["qa", "external-review"]],
        ["external-review", ["external-review", "wrap-up"]],
        ["wrap-up", ["wrap-up", "ready-to-merge"]],
        ["ready-to-merge", ["ready-to-merge"]],
        ["test", ["test"]],
    ])("for %s", (stage, stages) => {
        expect(recommendableStages(stage)).toEqual(stages);
    });

    it("answers for every stage an attempt may name", () => {
        for (const stage of STAGE_IDS) {
            expect(recommendableStages(stage)[0]).toBe(stage);
        }
    });
});

describe("parseRecommendation", () => {
    it("reads a valid file", () => {
        const { schema, ...value } = VALID;
        expect(schema).toBe(RECOMMENDATION_SCHEMA);
        expect(parse(VALID)).toEqual({ ok: true, value });
    });

    it("refuses a file that is not JSON", () => {
        const parsed = parseRecommendation("{ model: opus", "verify");
        expect(parsed).toEqual({
            ok: false,
            faults: [expect.stringMatching(/^\$ is not valid JSON: \S/)],
        });
    });

    it.each(["null", "[]", '"opus"'])("refuses %s, which is not an object", (text) => {
        expect(parseRecommendation(text, "verify")).toEqual({
            ok: false,
            faults: ["$ must be an object"],
        });
    });

    it("refuses another schema", () => {
        expect(faultsOf({ ...VALID, schema: "autonomous.advice.v1" })).toEqual([
            '$.schema must be autonomous.recommendation.v1 (got "autonomous.advice.v1")',
        ]);
    });

    it("refuses a missing key and an unknown one", () => {
        const { effort, ...rest } = VALID;
        expect(faultsOf({ ...rest, efort: effort })).toEqual([
            `$.efort is not a recognised field: ${FIELDS}`,
            `$.effort must be ${EFFORTS} (it is missing)`,
        ]);
    });

    it("names every fault of an empty object", () => {
        expect(faultsOf({})).toEqual([
            "$.schema must be autonomous.recommendation.v1 (it is missing)",
            "$.stage must be one of verify, code-review (it is missing)",
            `$.model must be ${MODELS} (it is missing)`,
            `$.effort must be ${EFFORTS} (it is missing)`,
            "$.reason must be a non-empty string (it is missing)",
        ]);
    });

    it("names an unknown model, effort and stage at once", () => {
        expect(faultsOf({ ...VALID, stage: "review", model: "gpt-5", effort: "extreme" })).toEqual([
            '$.stage must be one of verify, code-review (got "review")',
            `$.model must be ${MODELS} (got "gpt-5")`,
            `$.effort must be ${EFFORTS} (got "extreme")`,
        ]);
    });

    it.each(["", " \n\t ", "\u0007\u009B"])("refuses the empty reason %j", (reason) => {
        expect(faultsOf({ ...VALID, reason })).toEqual([
            `$.reason must be a non-empty string (got ${JSON.stringify(reason)})`,
        ]);
    });

    it("refuses a reason that is not a string", () => {
        expect(faultsOf({ ...VALID, reason: 3 })).toEqual([
            "$.reason must be a non-empty string (got 3)",
        ]);
    });

    // Too deep to be quoted by recursion. The numeric key is on purpose: Node 26 writes plain nested
    // arrays without recursion, while Bun, which runs the plugin, and earlier Nodes do not.
    it.each([
        ["shallow", 10],
        ["deep", 50_000],
    ])("refuses a %s nested value of any key, naming every key", (_, depth) => {
        const nested = `${'{"0":'.repeat(depth)}1${"}".repeat(depth)}`;
        const keys = ["schema", "stage", "model", "effort", "reason"];
        const text = `{${keys.map((key) => `"${key}":${nested}`).join(",")}}`;

        const parsed = parseRecommendation(text, "verify");

        expect(parsed.ok ? [] : parsed.faults).toEqual([
            expect.stringContaining("$.schema must be autonomous.recommendation.v1"),
            expect.stringContaining("$.stage must be one of verify, code-review"),
            expect.stringContaining(`$.model must be ${MODELS}`),
            expect.stringContaining(`$.effort must be ${EFFORTS}`),
            expect.stringContaining("$.reason must be a non-empty string"),
        ]);
    });

    it("refuses a known stage that cannot come next, naming the accepted ones", () => {
        expect(faultsOf({ ...VALID, stage: "qa" }, "proposal")).toEqual([
            '$.stage must be one of proposal, implement, grill-me (got "qa")',
        ]);
    });

    it("accepts wrap-up recommending for ready-to-merge", () => {
        expect(parse({ ...VALID, stage: "ready-to-merge" }, "wrap-up")).toMatchObject({
            ok: true,
            value: { stage: "ready-to-merge" },
        });
    });

    it("reads a reason as one line without control characters", () => {
        expect(reasonOf("  Two\r\nlines,\u001B[31m one\u0000\ttab\u007F. \n")).toBe(
            "Two lines,[31m one tab.",
        );
    });

    it("cuts a reason at 600 characters, counted by code point", () => {
        expect(reasonOf("😀".repeat(601))).toBe("😀".repeat(600));
        expect(reasonOf("a".repeat(600))).toBe("a".repeat(600));
    });
});
