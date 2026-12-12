import { describe, expect, it } from "vitest";

import { LEAVE_UNCHANGED, parseMappingAnswer } from "./answer.ts";

const DOT = ["Backlog", "Todo", "In Progress", "In Review"];

describe("How a mapping answer reads", () => {
    it("Valid answer", () => {
        expect(parseMappingAnswer("implement=3 code-review=4", DOT)).toEqual({
            ok: true,
            mapping: { implement: "In Progress", "code-review": "In Review" },
        });
    });

    it("Unknown number", () => {
        expect(parseMappingAnswer("implement=9", DOT)).toEqual({
            ok: false,
            error: "9 is not one of the numbered states (1 to 4)",
        });
    });

    it("keeps the stages in pipeline order whatever order the answer gives", () => {
        const parsed = parseMappingAnswer("qa=4 grill-me=1 implement=3", DOT);
        expect(parsed.ok && Object.keys(parsed.mapping)).toEqual(["grill-me", "implement", "qa"]);
    });

    it("lets several stages share a state", () => {
        expect(parseMappingAnswer("verify=4 code-review=4", DOT)).toEqual({
            ok: true,
            mapping: { verify: "In Review", "code-review": "In Review" },
        });
    });

    it("reads the Leave unchanged value as a mapping of no stage", () => {
        expect(parseMappingAnswer(LEAVE_UNCHANGED, DOT)).toEqual({ ok: true, mapping: {} });
    });

    it.each([
        ["implement=3 reviewing=4", "reviewing is not a stage label"],
        ["implement=3 implement=4", "implement is given more than once"],
        ["implement=0", "0 is not one of the numbered states (1 to 4)"],
        ["implement=03", "03 is not one of the numbered states (1 to 4)"],
        ["implement=3,code-review=4", '"implement=3,code-review=4" is not a <stage>=<number> pair'],
        ["implement=In Progress", '"implement=In" is not a <stage>=<number> pair'],
        ["", '"" is not a <stage>=<number> pair'],
    ])("rejects %j whole", (answer, error) => {
        expect(parseMappingAnswer(answer, DOT)).toEqual({ ok: false, error });
    });
});
