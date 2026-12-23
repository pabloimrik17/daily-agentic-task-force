import { describe, expect, it } from "vitest";

import { capacityStep } from "./step.ts";
import { attempt, capacityContext, holding } from "./test-fixtures.ts";

const DISPATCHED = "linear:DOT-9:implement:1";

async function capacity(options: Parameters<typeof capacityContext>[0]) {
    const result = await capacityStep.run(capacityContext(options));
    return { result, text: capacityStep.render(result) };
}

describe("What occupies a slot", () => {
    it("Dispatched attempt in the loop", async () => {
        const { result } = await capacity({ hosts: [holding(DISPATCHED)] });
        expect(result.data?.work).toMatchObject({
            occupied: 1,
            attempts: [],
            dispatched: [{ host: "studio", attempt: DISPATCHED }],
        });
    });

    it.each([
        ["grill-me", "grill"],
        ["qa", "work"],
        ["ready-to-merge", "merge"],
    ] as const)("counts a launch at %s with no attempt known as a %s slot", async (stage, kind) => {
        const { result, text } = await capacity({ hosts: [holding(null, stage)] });
        expect(result.data?.[kind].occupied).toBe(1);
        expect(text).toContain(`    linear:DOT-9 ${stage} on studio`);
    });
});

describe("Capacity report", () => {
    it("Limits across hosts", async () => {
        const { result, text } = await capacity({
            args: { loop: true, parallel: 3 },
            attempts: [attempt("linear:DOT-1:test:1"), attempt("linear:DOT-2:test:1")],
            hosts: [holding(DISPATCHED)],
        });
        expect(result.data?.work.full).toBe(true);
        expect(text).toMatch(/work slots\s+3\/3 {2}limit from flag {2}full/);
        expect(text).toContain(
            `    linear:DOT-1:test:1\n    linear:DOT-2:test:1\n    ${DISPATCHED} on studio\n`,
        );
    });

    it("counts one on another host apart from a local one with the same id", async () => {
        const { result } = await capacity({
            attempts: [attempt(DISPATCHED), { ...attempt(DISPATCHED), host: "studio" }],
            named: [DISPATCHED],
            hosts: [holding(DISPATCHED)],
        });
        expect(result.data?.work).toMatchObject({
            occupied: 1,
            attempts: [],
            named: [DISPATCHED],
            dispatched: [{ host: "studio" }],
        });
    });
});
