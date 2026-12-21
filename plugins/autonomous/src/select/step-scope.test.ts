// Accepted scopes in the step (spec work-selection, "Scope not accepted on this machine", "Scope
// tier before stage").

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Exec } from "../exec.ts";
import type { StepResult } from "../runner.ts";
import { grillMeStage } from "../stages/grill-me/stage.ts";
import { proposalStage } from "../stages/proposal/stage.ts";
import { claudeSelection } from "./compare.ts";
import { selectStep } from "./step.ts";
import {
    fakeChezmoi,
    fakeSelection,
    holdPrerequisites,
    locatedReader,
    selectContext,
    selectWorkspace,
    type SelectWorkspace,
    workTask,
} from "./test-fixtures.ts";
import type { SelectData, SelectionExec, WorkTask } from "./types.ts";

let workspace: SelectWorkspace;

beforeEach(() => {
    workspace = selectWorkspace();
    holdPrerequisites();
});

afterEach(async () => {
    vi.restoreAllMocks();
    await workspace.remove();
});

const notExpected = () => fakeSelection(() => ({ ok: false, error: "not expected" }));

async function selectOn(
    machineType: "personal" | "work",
    tasks: WorkTask[],
    options: {
        selection?: SelectionExec;
        args?: Parameters<typeof selectContext>[0]["args"];
        results?: StepResult[];
        calls?: string[];
    } = {},
) {
    const calls = options.calls ?? [];
    return selectStep.run(
        selectContext({
            workspace,
            calls,
            chezmoi: fakeChezmoi({ machineType }, calls),
            readers: [locatedReader("linear", tasks, calls)],
            selection: options.selection ?? notExpected(),
            ...(options.args === undefined ? {} : { args: options.args }),
            ...(options.results === undefined ? {} : { results: options.results }),
        }),
    );
}

const scopeExcluded = (id: string) => ({
    source: "linear",
    id,
    title: `Task ${id}`,
    reason: "scope-not-accepted",
    detail: null,
    stuck: false,
    scope: "work",
});

describe("select: scope not accepted on this machine", () => {
    it("Work task on a personal machine: excluded, nothing selected, and the step waits", async () => {
        const selection = notExpected();
        const result = await selectOn(
            "personal",
            [workTask("linear", "W-1", ["work", "AFK", "proposal"])],
            { selection },
        );

        expect(result.outcome).toBe("wait");
        expect(result.data.selected).toBeNull();
        expect(result.data.excluded).toEqual([scopeExcluded("W-1")]);
        expect(result.reasons).toEqual(["1 scope not accepted on this machine"]);
        expect(selection.requests).toEqual([]);
    });

    it("Work task that is the most advanced: excluded, and the personal task is selected", async () => {
        const result = await selectOn("personal", [
            workTask("linear", "W-1", ["work", "AFK", "implement"]),
            workTask("linear", "P-1", ["personal", "grill-me"]),
        ]);

        expect(result.outcome).toBe("advance");
        expect(result.data.selected).toMatchObject({ id: "P-1", scope: "personal" });
        expect(result.data.excluded).toEqual([scopeExcluded("W-1")]);
        expect(result.data.setAside).toEqual([]);
    });

    it("Another exclusion comes first: a taken work task is reported as taken", async () => {
        const result = await selectOn("personal", [
            workTask("linear", "W-1", ["work", "grill-me", "taken"]),
        ]);

        expect(result.data.excluded).toMatchObject([{ id: "W-1", reason: "taken" }]);
    });

    it("Personal task on a work machine: not excluded for its scope", async () => {
        const result = await selectOn("work", [
            workTask("linear", "P-1", ["personal", "grill-me"]),
        ]);

        expect(result.data.excluded).toEqual([]);
        expect(result.data.selected).toMatchObject({ id: "P-1" });
    });

    it("applies in an iteration, after no free slot (Task of another scope with no free slot)", async () => {
        const kind = { occupied: 1, limit: 1, source: "default", attempts: [], full: true };
        const free = { ...kind, occupied: 0, full: false };
        const result = await selectOn(
            "personal",
            [
                workTask("linear", "W-1", ["work", "grill-me"]),
                workTask("linear", "W-2", ["work", "AFK", "proposal"]),
            ],
            {
                args: { loop: true },
                results: [
                    {
                        step: "capacity",
                        tier: "code",
                        outcome: "advance",
                        reasons: [],
                        data: { grill: kind, work: free, merge: free },
                    },
                ],
            },
        );

        expect(result.data.excluded).toMatchObject([
            { id: "W-1", reason: "no-free-slot" },
            { id: "W-2", reason: "scope-not-accepted" },
        ]);
    });

    it("No tracker write: a run with --apply writes no label for four tasks excluded for their scope", async () => {
        const calls: string[] = [];
        const ids = ["W-1", "W-2", "W-3", "W-4"];
        const result = await selectOn(
            "personal",
            ids.map((id) => workTask("linear", id, ["work", "AFK", "proposal"])),
            { args: { apply: true }, calls },
        );

        expect(result.data.excluded).toEqual(ids.map(scopeExcluded));
        expect(calls.filter((call) => /Label|closeTask|writeState/.test(call))).toEqual([]);
    });
});

describe("select: scope tier before stage", () => {
    it("Work grill before personal implementation: the work candidate is selected, the personal one set aside as lower scope tier", async () => {
        const selection = notExpected();
        const result = await selectOn(
            "work",
            [
                workTask("linear", "P-1", ["personal", "AFK", "implement"]),
                workTask("linear", "W-1", ["work", "grill-me"]),
            ],
            { selection },
        );

        expect(result.outcome).toBe("advance");
        expect(result.tier).toBe("code");
        expect(result.data.selected).toEqual({
            source: "linear",
            id: "W-1",
            title: "Task W-1",
            stage: "grill-me",
            autonomy: null,
            scope: "work",
            explanation: "It was the only candidate.",
        });
        expect(result.data.candidates.map((c) => c.id)).toEqual(["W-1"]);
        expect(result.data.setAside).toEqual([
            {
                source: "linear",
                id: "P-1",
                title: "Task P-1",
                scope: "personal",
                stage: "implement",
                reason: "lower-scope-tier",
            },
        ]);
        expect(selection.requests).toEqual([]);
    });

    it("Both scopes at the same stage: only the work candidate is kept", async () => {
        const result = await selectOn("work", [
            workTask("linear", "P-1", ["personal", "AFK", "proposal"]),
            workTask("linear", "W-1", ["work", "AFK", "proposal"]),
        ]);

        expect(result.data.candidates.map((c) => c.id)).toEqual(["W-1"]);
        expect(result.data.setAside).toMatchObject([{ id: "P-1", reason: "lower-scope-tier" }]);
    });

    it("sets aside a less advanced work candidate for its stage and a personal one for its tier", async () => {
        const result = await selectOn("work", [
            workTask("linear", "W-1", ["work", "grill-me"]),
            workTask("linear", "P-1", ["personal", "grill-me"]),
            workTask("linear", "W-2", ["work", "AFK", "proposal"]),
        ]);

        expect(result.data.selected).toMatchObject({ id: "W-2" });
        expect(result.data.setAside).toMatchObject([
            { id: "W-1", reason: "less-advanced-stage" },
            { id: "P-1", reason: "lower-scope-tier" },
        ]);
    });

    it("gives the LLM the work candidates only", async () => {
        const selection = fakeSelection(() => ({
            ok: true,
            answer: { source: "linear", id: "W-2", explanation: "Sooner." },
        }));
        const result = await selectOn(
            "work",
            [
                workTask("linear", "W-1", ["work", "grill-me"]),
                workTask("linear", "P-1", ["personal", "grill-me"]),
                workTask("linear", "W-2", ["work", "grill-me"]),
            ],
            { selection },
        );

        expect(selection.requests.map((r) => r.candidates.map((c) => c.task.id))).toEqual([
            ["W-1", "W-2"],
        ]);
        expect(selection.requests[0]?.machineScope).toBe("work");
        expect(result.data.selected).toMatchObject({ id: "W-2" });
    });

    it("No work candidate can launch: the personal candidate is selected with no exception marker", async () => {
        const result = await selectOn("work", [
            workTask("linear", "W-1", ["work", "grill-me", "taken"]),
            workTask("linear", "P-1", ["personal", "grill-me"]),
        ]);

        expect(result.outcome).toBe("advance");
        expect(result.data.selected).toMatchObject({ id: "P-1", scope: "personal" });
        expect(result.data.selected).not.toHaveProperty("exception");
        expect(result.data.setAside).toEqual([]);
        expect(selectStep.render(result)).not.toContain("exception");
    });

    it("Work choices failed their prerequisites: the personal candidate is chosen next and no longer set aside", async () => {
        vi.spyOn(grillMeStage, "prerequisites").mockImplementation(({ task }) =>
            Promise.resolve(
                task.id === "W-1"
                    ? { ok: false, reason: "W-1 lacks a skill" }
                    : { ok: true, context: {} },
            ),
        );
        const result = await selectOn("work", [
            workTask("linear", "W-1", ["work", "grill-me"]),
            workTask("linear", "P-1", ["personal", "AFK", "proposal"]),
        ]);

        expect(result.outcome).toBe("advance");
        expect(result.data.selected).toMatchObject({ id: "P-1", scope: "personal" });
        expect(result.data.selected).not.toHaveProperty("exception");
        expect(result.data.candidates.map((c) => c.id)).toEqual(["P-1"]);
        expect(result.data.setAside).toEqual([]);
        expect(result.data.excluded).toMatchObject([
            { id: "W-1", reason: "prerequisites", stuck: true, scope: "work" },
        ]);
    });

    it("A work choice failed but another work candidate remains: the personal tier stays set aside", async () => {
        vi.spyOn(proposalStage, "prerequisites").mockResolvedValue({
            ok: false,
            reason: "W-1 lacks a skill",
        });
        const result = await selectOn("work", [
            workTask("linear", "W-1", ["work", "AFK", "proposal"]),
            workTask("linear", "W-2", ["work", "grill-me"]),
            workTask("linear", "P-1", ["personal", "AFK", "implement"]),
        ]);

        expect(result.outcome).toBe("advance");
        expect(result.data.selected).toMatchObject({ id: "W-2", scope: "work" });
        expect(result.data.candidates.map((c) => c.id)).toEqual(["W-2"]);
        expect(result.data.excluded).toMatchObject([
            { id: "W-1", reason: "prerequisites", scope: "work" },
        ]);
        expect(result.data.setAside).toMatchObject([{ id: "P-1", reason: "lower-scope-tier" }]);
    });

    it("Personal machine: no candidate is set aside as lower scope tier", async () => {
        const selection = fakeSelection(() => ({
            ok: true,
            answer: { source: "linear", id: "P-2", explanation: "Sooner." },
        }));
        const result = await selectOn(
            "personal",
            [
                workTask("linear", "P-1", ["personal", "grill-me"]),
                workTask("linear", "P-2", ["personal", "grill-me"]),
            ],
            { selection },
        );

        expect(result.data.candidates.map((c) => c.id)).toEqual(["P-1", "P-2"]);
        expect(result.data.setAside).toEqual([]);
    });
});

describe("select: the comparison carries no exception", () => {
    // The print call's envelope with `output` as the structured answer.
    const answering =
        (output: unknown): Exec =>
        () =>
            Promise.resolve({
                ok: true,
                stdout: JSON.stringify({
                    type: "result",
                    subtype: "success",
                    is_error: false,
                    structured_output: output,
                }),
            });

    const twoWork = () => [
        workTask("linear", "W-1", ["work", "grill-me"]),
        workTask("linear", "W-2", ["work", "grill-me"]),
    ];

    it("Urgent task from the other scope: an answer that carries an exception is rejected", async () => {
        const output = { source: "linear", id: "W-1", explanation: "Urgent.", exception: "Due." };
        const result = await selectOn("work", twoWork(), {
            selection: claudeSelection(answering(output)),
        });

        expect(result.outcome).toBe("not-evaluable");
        expect(result.tier).toBe("llm");
        expect(result.reasons).toEqual([
            "claude selection does not match the schema: $.exception is not a recognised field",
        ]);
        expect(result.data.selected).toBeNull();
    });

    it("Other scope without a reason: choosing the personal candidate while work ones are compared is rejected", async () => {
        const selection = fakeSelection(() => ({
            ok: true,
            answer: { source: "linear", id: "P-1", explanation: "Sooner." },
        }));
        const result = await selectOn(
            "work",
            [...twoWork(), workTask("linear", "P-1", ["personal", "grill-me"])],
            { selection },
        );

        expect(result.outcome).toBe("not-evaluable");
        expect(result.reasons).toEqual(["selection linear:P-1 is not a candidate"]);
        expect(result.data.selected).toBeNull();
    });
});

describe("select: accepted scopes in the JSON data", () => {
    const json = (data: SelectData) => JSON.parse(JSON.stringify(data)) as SelectData;

    it("Reasons in JSON: a task excluded for its scope carries the exclusion, and no exception", async () => {
        const result = await selectOn(
            "personal",
            [
                workTask("linear", "W-1", ["work", "grill-me"]),
                workTask("linear", "P-1", ["personal", "grill-me"]),
            ],
            { args: { json: true } },
        );
        const data = json(result.data);

        expect(data.excluded).toEqual([scopeExcluded("W-1")]);
        expect(JSON.stringify(data)).not.toContain("exception");
    });

    it("Reasons in JSON: a personal candidate behind a work task carries the set-aside reason", async () => {
        const result = await selectOn(
            "work",
            [
                workTask("linear", "W-1", ["work", "grill-me"]),
                workTask("linear", "P-1", ["personal", "grill-me"]),
            ],
            { args: { json: true } },
        );
        const data = json(result.data);

        expect(data.setAside).toEqual([
            {
                source: "linear",
                id: "P-1",
                title: "Task P-1",
                scope: "personal",
                stage: "grill-me",
                reason: "lower-scope-tier",
            },
        ]);
        expect(JSON.stringify(data)).not.toContain("exception");
    });
});
