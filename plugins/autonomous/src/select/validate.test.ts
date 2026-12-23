import { describe, expect, it } from "vitest";

import { candidate, workTask } from "./test-fixtures.ts";
import type { SelectionAnswer } from "./types.ts";
import { validateSelection } from "./validate.ts";

function answer(overrides: Partial<SelectionAnswer> = {}): SelectionAnswer {
    return {
        source: "linear",
        id: "TEST-1",
        explanation: "Unblocks two tasks with little effort.",
        ...overrides,
    };
}

describe("validateSelection", () => {
    it("returns the selected candidate's metadata and explanation, with no exception", () => {
        const chosen = candidate({
            task: workTask("linear", "TEST-1", undefined, { title: "Synthetic task" }),
            autonomy: "HITL",
        });

        expect(validateSelection(answer(), [chosen])).toEqual({
            ok: true,
            selected: {
                source: "linear",
                id: "TEST-1",
                title: "Synthetic task",
                stage: "grill-me",
                autonomy: "HITL",
                scope: "personal",
                explanation: "Unblocks two tasks with little effort.",
            },
        });
    });

    it("trims the explanation", () => {
        expect(
            validateSelection(answer({ explanation: "  An urgent blocker.  " }), [candidate()]),
        ).toMatchObject({ ok: true, selected: { explanation: "An urgent blocker." } });
    });

    it("selects a candidate of the second scope tier with no exception (personal on a work machine)", () => {
        const result = validateSelection(answer(), [candidate({ scope: "personal" })]);

        expect(result).toMatchObject({ ok: true, selected: { scope: "personal" } });
        expect(result.ok && "exception" in result.selected).toBe(false);
    });

    it("rejects an id outside the candidates before validating the explanation", () => {
        expect(
            validateSelection(answer({ id: "TEST-99", explanation: "" }), [candidate()]),
        ).toEqual({
            ok: false,
            error: "selection linear:TEST-99 is not a candidate",
        });
    });

    it("Other scope without a reason: rejects a candidate that was not compared", () => {
        const compared = candidate({
            task: workTask("linear", "W-1", ["work", "grill-me"]),
            scope: "work",
        });

        expect(validateSelection(answer({ id: "P-1" }), [compared])).toEqual({
            ok: false,
            error: "selection linear:P-1 is not a candidate",
        });
    });

    it("matches both source and id", () => {
        expect(validateSelection(answer({ source: "beads" }), [candidate()])).toEqual({
            ok: false,
            error: "selection beads:TEST-1 is not a candidate",
        });
    });

    it.each(["", " \n\t "])("rejects an empty explanation (%j)", (explanation) => {
        expect(validateSelection(answer({ explanation }), [candidate()])).toEqual({
            ok: false,
            error: "selection explanation must be non-empty",
        });
    });
});
