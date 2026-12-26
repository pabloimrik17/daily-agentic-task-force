import { describe, expect, it } from "vitest";

import { type CapacityData, capacityStep } from "./step.ts";
import { attempt, capacityContext } from "./test-fixtures.ts";

async function render(options: Parameters<typeof capacityContext>[0]) {
    const result = await capacityStep.run(capacityContext(options));
    return capacityStep.render(result);
}

describe("capacity report", () => {
    it("shows occupied/limit, the source and the attempts of each kind", async () => {
        const text = await render({
            attempts: [attempt("linear:DOT-120:grill-me:1"), attempt("linear:DOT-109:test:1")],
        });
        expect(text).toContain("[capacity] advance (code)");
        expect(text).toMatch(/grill slots\s+1\/1 {2}limit from file {2}full/);
        expect(text).toMatch(/work slots\s+1\/2 {2}limit from file\n/);
        expect(text).toMatch(/merge slots\s+0\/2 {2}limit from file\n/);
        expect(text).toContain("    linear:DOT-120:grill-me:1");
        expect(text).toContain("    linear:DOT-109:test:1");
    });

    it("lists the open ready-to-merge attempts under the merge slots", async () => {
        const text = await render({ attempts: [attempt("linear:DOT-121:ready-to-merge:1")] });
        expect(text).toMatch(
            /merge slots\s+1\/2 {2}limit from file\n {4}linear:DOT-121:ready-to-merge:1/,
        );
    });

    it("says a kind is over its limit", async () => {
        const text = await render({
            attempts: [
                attempt("linear:DOT-1:test:1"),
                attempt("linear:DOT-2:test:1"),
                attempt("linear:DOT-3:test:1"),
            ],
        });
        expect(text).toMatch(/work slots\s+3\/2 {2}limit from file {2}over its limit/);
    });

    it("names flag for a limit given as a flag and default for a shipped default", async () => {
        const text = await render({
            args: { loop: true, grills: 2 },
            defaulted: ["runner.parallel"],
        });
        expect(text).toMatch(/grill slots\s+0\/2 {2}limit from flag/);
        expect(text).toMatch(/work slots\s+0\/2 {2}limit from default/);
    });

    it("lists the reasons and shows no kind when it is not evaluable", async () => {
        const ctx = capacityContext();
        const result = await capacityStep.run({
            ...ctx,
            config: { ok: false, path: "/p", error: "/p: missing" },
        });
        const text = capacityStep.render(result);
        expect(text).not.toContain("slots");
        expect(text).toContain("    - /p: missing");
    });

    it("carries the same information in the data for --json", async () => {
        const result = await capacityStep.run(
            capacityContext({
                attempts: [attempt("linear:DOT-120:grill-me:1")],
                args: { loop: true, grills: 2 },
            }),
        );
        expect(JSON.parse(JSON.stringify(result.data))).toEqual({
            grill: {
                occupied: 1,
                limit: 2,
                source: "flag",
                attempts: ["linear:DOT-120:grill-me:1"],
                named: [],
                full: false,
            },
            work: { occupied: 0, limit: 2, source: "file", attempts: [], named: [], full: false },
            merge: { occupied: 0, limit: 2, source: "file", attempts: [], named: [], full: false },
        });
    });

    it("Named attempts listed apart: after the counted ones, marked as not counted", async () => {
        const text = await render({
            attempts: [attempt("linear:DOT-121:implement:1"), attempt("linear:DOT-199:qa:1")],
            named: ["linear:DOT-199:qa:1"],
        });
        expect(text).toMatch(/work slots\s+1\/2 {2}limit from file\n/);
        expect(text).toContain(
            "    linear:DOT-121:implement:1\n    linear:DOT-199:qa:1  named, not counted",
        );
    });

    it("Named attempts in JSON: the named attempt appears only under named", async () => {
        const result = await capacityStep.run(
            capacityContext({
                attempts: [attempt("linear:DOT-121:implement:1"), attempt("linear:DOT-199:qa:1")],
                named: ["linear:DOT-199:qa:1"],
            }),
        );
        const data = JSON.parse(JSON.stringify(result.data)) as CapacityData;
        expect(data.work.occupied).toBe(1);
        expect(data.work.attempts).toEqual(["linear:DOT-121:implement:1"]);
        expect(data.work.named).toEqual(["linear:DOT-199:qa:1"]);
    });

    it("Run on the host: lists the dispatched attempt apart, not counted", async () => {
        const text = await render({
            attempts: [attempt("linear:DOT-9:implement:1"), attempt("linear:DOT-109:test:1")],
            dispatchedHere: [{ attempt: "linear:DOT-9:implement:1", loopMachine: "laptop" }],
        });
        expect(text).toMatch(/work slots\s+1\/2 {2}limit from file\n/);
        expect(text).toContain(
            "    linear:DOT-109:test:1\n    linear:DOT-9:implement:1  dispatched by another machine (laptop), not counted",
        );
    });
});
