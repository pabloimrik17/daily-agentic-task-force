import { describe, expect, it } from "vitest";

import { context } from "./quota-gate/test-fixtures.ts";
import { runSteps, type HandoffQuestion, type Step, type StepOutcome } from "./runner.ts";

function step(id: string, outcome: StepOutcome, ran: string[], questions?: string[]): Step {
    return {
        id,
        run: async () => {
            ran.push(id);
            return Promise.resolve({
                step: id,
                tier: "code",
                outcome,
                reasons: [],
                data: null,
                ...(questions !== undefined && { questions: questions.map(question(id)) }),
            });
        },
        render: () => id,
    };
}

const question =
    (stepId: string) =>
    (target: string): HandoffQuestion => ({
        id: `${stepId}:${target}`,
        step: stepId,
        header: target,
        question: `Which ${target}?`,
        options: [
            { label: "Yes", value: "yes", description: "" },
            { label: "Later", value: null, description: "" },
        ],
        multiSelect: false,
    });

const ctx = context(async () => Promise.resolve({ ok: false, error: "unused" }));

describe("runSteps", () => {
    it("runs every step and advances when all advance", async () => {
        const ran: string[] = [];
        const run = await runSteps([step("a", "advance", ran), step("b", "advance", ran)], ctx);
        expect(ran).toEqual(["a", "b"]);
        expect(run.outcome).toBe("advance");
        expect(run.results.map((r) => r.step)).toEqual(["a", "b"]);
        expect(run.questions).toEqual([]);
    });

    it.each<StepOutcome>(["wait", "not-evaluable"])("stops at the first %s", async (outcome) => {
        const ran: string[] = [];
        const run = await runSteps([step("a", outcome, ran), step("b", "advance", ran)], ctx);
        expect(ran).toEqual(["a"]);
        expect(run.outcome).toBe(outcome);
        expect(run.results).toHaveLength(1);
    });

    describe("with a step that names earlier steps in runsDespite", () => {
        const closing = (
            outcome: StepOutcome,
            ran: string[],
            questions?: string[],
            runsDespite: string[] = ["a", "b"],
        ): Step => ({ ...step("last", outcome, ran, questions), runsDespite });

        it.each<StepOutcome>(["wait", "not-evaluable"])(
            "runs it after a named %s, and skips the step between them",
            async (outcome) => {
                const ran: string[] = [];
                const steps = [
                    step("a", outcome, ran),
                    step("b", "advance", ran),
                    closing("advance", ran),
                ];
                const run = await runSteps(steps, ctx);
                expect(ran).toEqual(["a", "last"]);
                expect(run.results.map((r) => r.step)).toEqual(["a", "last"]);
                expect(run.outcome).toBe(outcome);
            },
        );

        it("does not run it after a step it does not name", async () => {
            const ran: string[] = [];
            const steps = [step("gate", "wait", ran), closing("advance", ran)];
            const run = await runSteps(steps, ctx);
            expect(ran).toEqual(["gate"]);
            expect(run.results.map((r) => r.step)).toEqual(["gate"]);
            expect(run.outcome).toBe("wait");
        });

        it("does not run it when only one of two non-advances is named", async () => {
            const ran: string[] = [];
            const steps = [
                step("a", "wait", ran),
                { ...step("b", "wait", ran), runsDespite: ["a"] },
                closing("advance", ran, undefined, ["a"]),
            ];
            await runSteps(steps, ctx);
            expect(ran).toEqual(["a", "b"]);
        });

        it("keeps the first non-advance's outcome when the later step is not evaluable", async () => {
            const steps = [step("a", "wait", []), closing("not-evaluable", [])];
            expect((await runSteps(steps, ctx)).outcome).toBe("wait");
        });

        it("takes the later step's outcome when it alone does not advance", async () => {
            const steps = [
                step("a", "advance", []),
                step("b", "advance", []),
                closing("not-evaluable", []),
            ];
            expect((await runSteps(steps, ctx)).outcome).toBe("not-evaluable");
        });

        it("moves its questions into the run", async () => {
            const steps = [step("a", "wait", [], ["x"]), closing("advance", [], ["y"])];
            const run = await runSteps(steps, ctx);
            expect(run.questions.map((q) => q.id)).toEqual(["a:x", "last:y"]);
        });
    });

    it("moves every step's questions into the run in step order, out of the step results", async () => {
        const ran: string[] = [];
        const run = await runSteps(
            [step("a", "advance", ran, ["x", "y"]), step("b", "advance", ran, ["z"])],
            ctx,
        );
        expect(run.questions.map((q) => q.id)).toEqual(["a:x", "a:y", "b:z"]);
        expect(run.results.map((r) => "questions" in r)).toEqual([false, false]);
    });

    it("gives each step the results of the steps before it", async () => {
        const seen: Record<string, string[]> = {};
        const spy = (id: string): Step => ({
            id,
            run: async (context) => {
                seen[id] = context.results.map((r) => r.step);
                return Promise.resolve({
                    step: id,
                    tier: "code",
                    outcome: "advance",
                    reasons: [],
                    data: null,
                });
            },
            render: () => id,
        });
        await runSteps([spy("a"), spy("b"), spy("c")], ctx);

        expect(seen).toEqual({ a: [], b: ["a"], c: ["a", "b"] });
    });
});
