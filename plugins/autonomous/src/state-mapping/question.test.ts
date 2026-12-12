import { describe, expect, it } from "vitest";

import { STAGE_ORDER } from "../label-contract/contract.ts";
import { stageQuestions } from "./question.ts";
import { mappingId } from "./scope.ts";

const DIGEST = "0123456789";

const DOT = ["Backlog", "Todo", "In Progress", "In Review"];

const target = {
    source: "linear" as const,
    scope: "DOT",
    offered: DOT,
    proposal: { "grill-me": "Todo", implement: "In Progress", qa: "In Review" },
    digest: DIGEST,
};

const optionsOf = (stage: string) =>
    stageQuestions(target)
        .find((question) => question.id.endsWith(`:${stage}`))
        ?.options.map((option) => [option.label, option.value]);

describe("Customize asks one question per stage", () => {
    it("Stage question options", () => {
        const question = stageQuestions(target).find((entry) => entry.id.endsWith(":implement"));
        expect(question).toEqual({
            id: `${mappingId("linear", "DOT", DIGEST)}:implement`,
            step: "state-mapping",
            header: "implement",
            question: [
                "When a DOT task enters implement, move it to which state?",
                "Proposed: In Progress.",
                "DOT states: 1 Backlog · 2 Todo · 3 In Progress · 4 In Review",
                "Through Other: a number, a state name, or none to leave the state unchanged.",
            ].join("\n"),
            options: [
                { label: "In Progress", value: "In Progress", description: "The proposed state" },
                { label: "Todo", value: "Todo", description: "Move it to Todo" },
                { label: "In Review", value: "In Review", description: "Move it to In Review" },
                {
                    label: "Leave unchanged",
                    value: "none",
                    description: "The state is never written for this stage",
                },
            ],
            multiSelect: false,
        });
    });

    it("asks the nine stages in pipeline order, each header within 12 characters", () => {
        const questions = stageQuestions(target);
        expect(questions.map((question) => question.id.split(":").at(-1))).toEqual(STAGE_ORDER);
        expect(questions.map((question) => question.header)).toEqual([
            "grill-me",
            "proposal",
            "implement",
            "verify",
            "code-review",
            "qa",
            "ext-review",
            "wrap-up",
            "ready-merge",
        ]);
        expect(questions.every((question) => question.options.every((o) => o.value !== null))).toBe(
            true,
        );
    });

    it("takes the neighbours of a proposed state at either end of the order", () => {
        expect(optionsOf("grill-me")).toEqual([
            ["Todo", "Todo"],
            ["Backlog", "Backlog"],
            ["In Progress", "In Progress"],
            ["Leave unchanged", "none"],
        ]);
        expect(optionsOf("qa")).toEqual([
            ["In Review", "In Review"],
            ["In Progress", "In Progress"],
            ["Todo", "Todo"],
            ["Leave unchanged", "none"],
        ]);
    });

    it("offers the first states when the stage has no proposed state", () => {
        const question = stageQuestions(target).find((entry) => entry.id.endsWith(":verify"));
        expect(question?.question).toContain("Proposed: unchanged, no state of its phase.");
        expect(optionsOf("verify")).toEqual([
            ["Backlog", "Backlog"],
            ["Todo", "Todo"],
            ["In Progress", "In Progress"],
            ["Leave unchanged", "none"],
        ]);
    });

    it("names Beads by its own name", () => {
        const [question] = stageQuestions({
            source: "beads",
            scope: "beads",
            offered: ["open", "in_progress"],
            proposal: { "grill-me": "open" },
            digest: DIGEST,
        });
        expect(question?.question.split("\n")).toEqual([
            "When a Beads task enters grill-me, move it to which state?",
            "Proposed: open.",
            "Beads states: 1 open · 2 in_progress",
            "Through Other: a number, a state name, or none to leave the state unchanged.",
        ]);
        expect(question?.options.map((option) => option.label)).toEqual([
            "open",
            "in_progress",
            "Leave unchanged",
        ]);
    });
});
