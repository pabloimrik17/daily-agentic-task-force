import { rmSync } from "node:fs";

import { afterEach, beforeEach, expect, it } from "vitest";

import { tempState as temporaryState } from "../attempts/test-fixtures.ts";
import { trackers, triageContext } from "../label-triage/test-fixtures.ts";
import type { RunContext, Step } from "../runner.ts";
import { observeSteps, type StepObserver } from "./step-observer.ts";

let state: string;

beforeEach(() => {
    state = temporaryState();
});

afterEach(() => {
    rmSync(state, { recursive: true, force: true });
});

it("rethrows the step's own error when the observer fails to record the end", async () => {
    const failure = new Error("step failed");
    const step: Step = {
        id: "quota-gate",
        run: async () => Promise.reject(failure),
        render: () => "",
    };
    const observer: StepObserver = {
        started: async () => Promise.resolve(),
        ended: async () => Promise.reject(new Error("log write failed")),
    };
    const base = triageContext({ trackers: trackers([], {}), args: {} });
    const ctx: RunContext = { ...base, results: [], io: { ...base.io, state } };
    const [observed] = observeSteps([step], observer, () => new Date(0));
    await expect(observed?.run(ctx)).rejects.toBe(failure);
});
