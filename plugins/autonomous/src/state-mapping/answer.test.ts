import { describe, expect, it } from "vitest";

import type { StageMapping } from "../config.ts";
import type { StageLabel } from "../label-contract/contract.ts";
import {
    CUSTOMIZE,
    LEAVE_UNCHANGED,
    parseMappingAnswer,
    parseStageAnswers,
    PROPOSED,
} from "./answer.ts";

const DOT = ["Backlog", "Todo", "In Progress", "In Review"];

const PROPOSAL: StageMapping = {
    "grill-me": "Todo",
    proposal: "Todo",
    implement: "In Progress",
    verify: "In Review",
    "code-review": "In Review",
    qa: "In Review",
    "external-review": "In Review",
    "wrap-up": "In Review",
    "ready-to-merge": "In Review",
};

const parse = (answer: string) => parseMappingAnswer(answer, DOT, PROPOSAL);

describe("How a mapping answer reads", () => {
    it("Valid answer", () => {
        expect(parse("implement=3 code-review=4")).toEqual({
            ok: true,
            mapping: { ...PROPOSAL, implement: "In Progress", "code-review": "In Review" },
        });
        expect(parse("implement=2 code-review=3")).toEqual({
            ok: true,
            mapping: { ...PROPOSAL, implement: "Todo", "code-review": "In Progress" },
        });
    });

    it("Unknown number", () => {
        expect(parse("implement=9")).toEqual({
            ok: false,
            error: "9 is not one of the numbered states (1 to 4)",
        });
    });

    it("Use this mapping", () => {
        expect(parse(PROPOSED)).toEqual({ ok: true, mapping: PROPOSAL });
    });

    it("Edit through Other", () => {
        const withoutQa = Object.fromEntries(
            Object.entries(PROPOSAL).filter(([stage]) => stage !== "qa"),
        );
        expect(parse("qa=none verify=in review")).toEqual({
            ok: true,
            mapping: { ...withoutQa, verify: "In Review" },
        });
    });

    it("Customize", () => {
        expect(parse(CUSTOMIZE)).toEqual({ ok: true, mapping: null });
    });

    it("reads the Leave unchanged value as a mapping of no stage", () => {
        expect(parse(LEAVE_UNCHANGED)).toEqual({ ok: true, mapping: {} });
    });

    it("keeps the stages in pipeline order whatever order the answer gives", () => {
        const parsed = parseMappingAnswer("qa=4 grill-me=1 implement=3", DOT, {});
        expect(parsed.ok && Object.keys(parsed.mapping ?? {})).toEqual([
            "grill-me",
            "implement",
            "qa",
        ]);
    });

    it("maps a stage the proposal left out", () => {
        expect(parseMappingAnswer("verify=IN PROGRESS", DOT, { implement: "Todo" })).toEqual({
            ok: true,
            mapping: { implement: "Todo", verify: "In Progress" },
        });
    });

    it.each([
        ["implement=3 reviewing=4", "reviewing is not a stage label"],
        ["implement=3 implement=4", "implement is given more than once"],
        ["implement=0", "0 is not one of the numbered states (1 to 4)"],
        ["implement=03", "03 is not one of the numbered states (1 to 4)"],
        [
            "implement=3,code-review=4",
            '"3,code-review=4" is neither a numbered state (1 to 4) nor a state\'s name',
        ],
        ["implement=Testing", '"Testing" is neither a numbered state (1 to 4) nor a state\'s name'],
        ["implement=", '"implement=" is not a <stage>=<value> pair'],
        ["", '"" is not a <stage>=<value> pair'],
    ])("rejects %j whole", (answer, error) => {
        expect(parse(answer)).toEqual({ ok: false, error });
    });
});

describe("Customize asks one question per stage", () => {
    const answers = (entries: [StageLabel, string][]) => new Map(entries);

    it("Stage answers saved", () => {
        const parsed = parseStageAnswers(
            answers([
                ["grill-me", "Backlog"],
                ["proposal", "2"],
                ["implement", "in progress"],
                ["verify", LEAVE_UNCHANGED],
                ["code-review", "In Review"],
                ["qa", "In Review"],
                ["external-review", "In Review"],
            ]),
            DOT,
            PROPOSAL,
        );
        expect(parsed).toEqual({
            ok: true,
            mapping: {
                "grill-me": "Backlog",
                proposal: "Todo",
                implement: "In Progress",
                "code-review": "In Review",
                qa: "In Review",
                "external-review": "In Review",
                "wrap-up": "In Review",
                "ready-to-merge": "In Review",
            },
            unanswered: ["wrap-up", "ready-to-merge"],
        });
    });

    it("Unanswered stage takes the proposal", () => {
        expect(parseStageAnswers(new Map(), DOT, PROPOSAL)).toMatchObject({
            ok: true,
            mapping: PROPOSAL,
        });
        expect(parseStageAnswers(new Map(), DOT, { implement: "Todo" })).toMatchObject({
            ok: true,
            mapping: { implement: "Todo" },
        });
    });

    it("rejects the scope whole when one stage answer is wrong", () => {
        expect(parseStageAnswers(answers([["qa", "7"]]), DOT, PROPOSAL)).toEqual({
            ok: false,
            error: "qa: 7 is not one of the numbered states (1 to 4)",
        });
    });
});
