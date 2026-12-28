import { describe, expect, it } from "vitest";

import { ADVICE_EFFORTS, ADVICE_MODELS } from "../sessions/advice.ts";
import { parseRecommendation } from "../sessions/recommendation.ts";
import {
    closingTarget,
    recommendationLines,
    writeRecommendation,
} from "./recommendation-prompt.ts";
import { isInOrder } from "./test-fixtures.ts";

const PATH = "/state/attempts/linear/DOT-121/verify/1/recommendation.json";
const text = recommendationLines(PATH, { stage: "verify" }, null).join("\n");

const shape = /```json\n(.*?)\n```/s.exec(text)?.[1] ?? "";

const cases = (lines: readonly string[]) => lines.filter((line) => line.startsWith("    - "));

describe("The recommendation file", () => {
    it("Path and shape in the prompt: names the file and shows the five keys", () => {
        expect(text).toContain(`Write it to \`${PATH}\` before you run persist mode`);
        expect(JSON.parse(shape)).toEqual({
            schema: "autonomous.recommendation.v1",
            stage: "<stage>",
            model: "<model>",
            effort: "<effort>",
            reason: "<reason>",
        });
    });

    it("the shape, filled with any value the text lists, is one persist mode accepts", () => {
        for (const model of ADVICE_MODELS) {
            for (const effort of ADVICE_EFFORTS) {
                const filled = shape
                    .replace("<stage>", "code-review")
                    .replace("<model>", model)
                    .replace("<effort>", effort);
                expect(parseRecommendation(filled, "verify")).toMatchObject({ ok: true });
            }
        }
    });
});

describe("The recommendation's choice space", () => {
    it("Wording: lists every model and effort, any combination, and no pair as a reference", () => {
        expect(text).toContain("- `model`: `haiku`, `sonnet`, `opus` or `fable`.");
        expect(text).toContain("- `effort`: `low`, `medium`, `high`, `xhigh` or `max`.");
        expect(text).toContain("Any model may be combined with any effort");
        expect(text).toContain(
            "neither your own model and effort nor the stage's usual ones are a reference",
        );
    });
});

describe("What the reason holds", () => {
    it("asks for what the session learnt, within the limit, by the stage summary's public rule", () => {
        expect(text).toContain("600 characters at most");
        expect(text).toContain(
            "what you learnt that the task's text and the size of its change do not show: how risky the change turned out, what is still open, whether the next session only checks",
        );
        expect(text).toContain("Persist mode shows the recommendation on the task");
        expect(text).toContain("no absolute path and no other detail of this machine");
    });
});

describe("A refused recommendation never blocks a stage", () => {
    it("correct and rerun, then delete and run once more, never a blocker nor a failed run", () => {
        expect(
            isInOrder(text, [
                "correct the file as the report says and run persist mode again",
                "a second time, delete the file and run persist mode once more",
                "never a blocker and never counts as a failed run of persist mode",
                "Any other failure, one left after these runs included, falls under the rule of the step you came from.",
                "Once persist mode has posted the stage summary, even in a run that then failed, the recommendation is final",
            ]),
        ).toBe(true);
    });

    it("the human is asked nothing about it", () => {
        expect(text).toContain("settle any refusal of it, without asking the human");
    });
});

describe("The session a recommendation is for", () => {
    it("a stage that only closes: the next stage", () => {
        expect(cases(recommendationLines(PATH, { stage: "verify" }, null))).toEqual([
            "    - `code-review`, for the next stage, when you close this one.",
        ]);
        expect(closingTarget({ stage: "verify" })).toBe("`code-review`");
    });

    it("a stage with rounds: its own after a round that acted, the next after the quiet round", () => {
        const recommends = { stage: "wrap-up", rounds: true } as const;
        expect(cases(recommendationLines(PATH, recommends, null))).toEqual([
            "    - `wrap-up`, for the next round, after a round that acted.",
            "    - `ready-to-merge`, for the next stage, after the quiet round.",
        ]);
        expect(writeRecommendation(PATH, closingTarget(recommends))).toBe(
            `Beside it, write your recommendation for \`wrap-up\` after a round that acted, or for \`ready-to-merge\` after the quiet round, to \`${PATH}\`, as "Session recommendation" in the stage summary section says.`,
        );
    });

    it("a stage that may return its task and end blocked: both, after the next stage", () => {
        const recommends = { stage: "proposal", returnsTo: "grill-me" } as const;
        expect(cases(recommendationLines(PATH, recommends, "If you are blocked"))).toEqual([
            "    - `implement`, for the next stage, when you close this one.",
            "    - `grill-me`, when you return the task to it.",
            '    - `proposal`, for a new attempt of this stage, when you follow the section "If you are blocked".',
        ]);
    });
});
