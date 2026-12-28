import { rmSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { attemptDir, listRecords, recordPath, writeRecord } from "../attempts/state.ts";
import { record, tempState as temporaryState } from "../attempts/test-fixtures.ts";
import type { AttemptRecord, AttemptState } from "../attempts/record.ts";
import { trackers, triageContext } from "../label-triage/test-fixtures.ts";
import type { RunArgs } from "../args.ts";
import { dispatched } from "../dispatch/test-fixtures.ts";
import { updatePointer } from "../dispatch/pointers.ts";
import { runSteps, type RunContext, type Step, type StepOutcome } from "../runner.ts";
import type { SelectData } from "../select/types.ts";
import { stageFor } from "../stages/registry.ts";
import {
    observeSteps,
    stepFact,
    type ObservedOutcome,
    type StepFact,
    type StepObserver,
} from "./step-observer.ts";

let state: string;

beforeEach(() => {
    state = temporaryState();
});

afterEach(() => {
    rmSync(state, { recursive: true, force: true });
});

function contextOf(args: Partial<RunArgs> = {}, results: RunContext["results"] = []): RunContext {
    const base = triageContext({ trackers: trackers([], {}), args });
    return { ...base, results, io: { ...base.io, state } };
}

function stepResult(step: string, outcome: StepOutcome = "advance") {
    return { step, tier: "code" as const, outcome, reasons: [], data: null };
}

const selectResult = (selected: SelectData["selected"]) => ({
    ...stepResult("select"),
    data: { selected } as SelectData,
});

const unit = (overrides: Partial<NonNullable<SelectData["selected"]>> = {}) =>
    ({
        source: "linear",
        id: "DOT-227",
        title: "Report the loop's activity",
        stage: "grill-me",
        autonomy: null,
        scope: "machine",
        explanation: "",
        ...overrides,
    }) as NonNullable<SelectData["selected"]>;

// Records one attempt of a task per state, so a task can hold several.
async function given(
    taskId: string,
    states: readonly AttemptState[],
    source: "linear" | "beads" = "linear",
): Promise<void> {
    for (const [index, each] of states.entries()) {
        const overrides: Partial<AttemptRecord> = {
            id: `${source}:${taskId}:test:${index + 1}`,
            task: { source, id: taskId, title: taskId },
            attempt: index + 1,
            state: each,
        };
        await writeRecord(state, record(overrides));
    }
}

type Event =
    | { at: "started"; step: string; fact: StepFact | undefined }
    | { at: "ended"; step: string; outcome: ObservedOutcome; ms: number };

function recorder(events: unknown[]): StepObserver {
    return {
        async started(step, fact) {
            events.push({ at: "started", step, fact } satisfies Event);
            return Promise.resolve();
        },
        async ended(step, outcome, ms) {
            events.push({ at: "ended", step, outcome, ms } satisfies Event);
            return Promise.resolve();
        },
    };
}

// A clock that moves only when a step moves it.
function clock() {
    let ms = Date.parse("2026-12-12T10:00:00.000Z");
    return { now: () => new Date(ms), advance: (by: number) => void (ms += by) };
}

describe("observeSteps", () => {
    it("reports the start before the step runs and the end after it, with outcome and duration", async () => {
        const events: unknown[] = [];
        const time = clock();
        const step: Step = {
            id: "capacity",
            async run() {
                events.push("ran");
                time.advance(7400);
                return Promise.resolve(stepResult("capacity", "wait"));
            },
            render: () => "rendered",
        };
        const [observed] = observeSteps([step], recorder(events), time.now);
        await observed?.run(contextOf());
        expect(events).toEqual([
            { at: "started", step: "capacity", fact: undefined },
            "ran",
            { at: "ended", step: "capacity", outcome: "wait", ms: 7400 },
        ]);
    });

    it("keeps the id, the render and the other fields of the step", () => {
        const answer = async () => Promise.resolve([]);
        const step: Step = {
            id: "label-triage",
            run: async () => Promise.resolve(stepResult("label-triage")),
            render: () => "rendered",
            answer,
            runsDespite: ["select", "launch"],
        };
        const [observed] = observeSteps([step], recorder([]), clock().now);
        expect(observed?.id).toBe("label-triage");
        expect(observed?.render(stepResult("label-triage"))).toBe("rendered");
        expect(observed).toHaveProperty("answer", answer);
        expect(observed?.runsDespite).toEqual(["select", "launch"]);
    });

    it("ends with error and rethrows the original error of a step that throws", async () => {
        const events: unknown[] = [];
        const time = clock();
        const failure = new Error("boom");
        const step: Step = {
            id: "quota-gate",
            async run() {
                time.advance(300);
                return Promise.reject(failure);
            },
            render: () => "",
        };
        const [observed] = observeSteps([step], recorder(events), time.now);
        await expect(observed?.run(contextOf())).rejects.toBe(failure);
        expect(events).toEqual([
            { at: "started", step: "quota-gate", fact: undefined },
            { at: "ended", step: "quota-gate", outcome: "error", ms: 300 },
        ]);
    });

    it("gives runSteps the same order and result as the steps alone", async () => {
        const events: unknown[] = [];
        const make = (id: string, outcome: StepOutcome): Step => ({
            id,
            run: async () => Promise.resolve(stepResult(id, outcome)),
            render: () => id,
        });
        const steps = [make("one", "advance"), make("two", "wait"), make("three", "advance")];
        const plain = await runSteps(steps, contextOf());
        const observed = await runSteps(
            observeSteps(steps, recorder(events), clock().now),
            contextOf(),
        );
        expect(observed).toEqual(plain);
        expect(events.map((event) => (event as Event).step)).toEqual(["one", "one", "two", "two"]);
    });

    it("hands the observer the fact of the step, computed from the context the step gets", async () => {
        const events: unknown[] = [];
        await given("DOT-1", ["started"]);
        const step: Step = {
            id: "reconcile",
            run: async () => Promise.resolve(stepResult("reconcile")),
            render: () => "",
        };
        const [observed] = observeSteps([step], recorder(events), clock().now);
        await observed?.run(contextOf());
        expect(events[0]).toEqual({
            at: "started",
            step: "reconcile",
            fact: { text: "1 open attempt", separator: " · " },
        });
    });
});

describe("stepFact", () => {
    it("counts the attempts that hold their task for reconcile", async () => {
        await given("DOT-1", [
            "started",
            "started",
            "started",
            "retained",
            "completed",
            "completed",
        ]);
        expect(await stepFact("reconcile", contextOf())).toEqual({
            text: "4 open attempts",
            separator: " · ",
        });
    });

    it("counts pending and created attempts too, and says zero open attempts", async () => {
        await given("DOT-1", ["pending", "created"]);
        expect((await stepFact("reconcile", contextOf()))?.text).toBe("2 open attempts");
        rmSync(state, { recursive: true, force: true });
        state = temporaryState();
        expect((await stepFact("reconcile", contextOf()))?.text).toBe("0 open attempts");
    });

    it("counts only the task's attempts in a task loop", async () => {
        await given("DOT-120", ["started"]);
        await given("DOT-109", ["started", "started"]);
        await given("X-12", ["started"], "beads");
        const args = { loop: true, task: { source: "linear" as const, id: "DOT-120" } };
        expect(await stepFact("reconcile", contextOf(args))).toEqual({
            text: "1 open attempt",
            separator: " · ",
        });
    });

    it("gives no count when the records cannot be read", async () => {
        await given("DOT-1", ["started"]);
        const [only] = await listRecords(state);
        await writeFile(recordPath(attemptDir(state, only!.id)), "not json");
        await expect(stepFact("reconcile", contextOf())).resolves.toBeUndefined();
    });

    it("names the emoji, the stage and the task of select's choice for launch", async () => {
        const ctx = contextOf({}, [selectResult(unit())]);
        const emoji = stageFor("grill-me")?.emoji;
        expect(emoji).toBeTruthy();
        expect(await stepFact("launch", ctx)).toEqual({
            text: `${emoji} grill-me linear:DOT-227`,
            separator: " ",
        });
    });

    it.each([
        ["Launch on another host", { kind: "host", label: "studio" }, " on studio"],
        ["a launch that dispatch keeps on this machine", { kind: "local" }, ""],
    ])("%s", async (_name, host, there) => {
        const dispatch = { ...stepResult("dispatch"), data: { task: "linear:DOT-227", host } };
        const fact = await stepFact("launch", contextOf({}, [selectResult(unit()), dispatch]));
        expect(fact?.text).toBe(`${stageFor("grill-me")?.emoji} grill-me linear:DOT-227${there}`);
    });

    it("leaves out the emoji of a stage that declares none", async () => {
        const ctx = contextOf({}, [selectResult(unit({ stage: "no-such-stage" as never }))]);
        expect(await stepFact("launch", ctx)).toEqual({
            text: "no-such-stage linear:DOT-227",
            separator: " ",
        });
    });

    it("gives no launch fact when select chose nothing or did not run", async () => {
        expect(await stepFact("launch", contextOf({}, [selectResult(null)]))).toBeUndefined();
        expect(await stepFact("launch", contextOf())).toBeUndefined();
    });

    it("names the supplied task alone for the launch of a task loop", async () => {
        const args = { loop: true, task: { source: "linear" as const, id: "DOT-120" } };
        expect(await stepFact("launch", contextOf(args))).toEqual({
            text: "linear:DOT-120",
            separator: " ",
        });
    });

    it("gives no fact for any other step", async () => {
        for (const step of ["capacity", "quota-gate", "label-triage", "select"]) {
            expect(await stepFact(step, contextOf())).toBeUndefined();
        }
    });
});

describe("The open dispatched attempts in the reconcile fact", () => {
    it("counts the open pointers with the open attempts of this machine", async () => {
        await given("DOT-1", ["started", "completed"]);
        await dispatched(state);
        await dispatched(state, { launch: "launch-2", attempt: null });
        await dispatched(state, { launch: "launch-3" });
        await updatePointer(state, "launch-3", { open: false });
        expect(await stepFact("reconcile", contextOf())).toEqual({
            text: "3 open attempts",
            separator: " · ",
        });
    });

    it("counts only those of its task in a task loop", async () => {
        await dispatched(state);
        const other = contextOf({ loop: true, task: { source: "linear", id: "DOT-1" } });
        expect((await stepFact("reconcile", other))?.text).toBe("0 open attempts");
        const own = contextOf({ loop: true, task: { source: "linear", id: "DOT-9" } });
        expect((await stepFact("reconcile", own))?.text).toBe("1 open attempt");
    });

    it("carries no count when a pointer cannot be read", async () => {
        await dispatched(state);
        await writeFile(join(state, "dispatched", "launch-2.json"), "{ not json");
        expect(await stepFact("reconcile", contextOf())).toBeUndefined();
    });
});
