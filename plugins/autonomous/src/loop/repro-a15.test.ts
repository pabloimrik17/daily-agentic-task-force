import { rmSync } from "node:fs";

import { afterEach, describe, expect, it } from "vitest";

import { reconcileStep } from "../attempts/reconcile.ts";
import { writeRecord } from "../attempts/state.ts";
import {
    fakeSessions,
    record,
    resolverOf,
    tempState as temporaryState,
} from "../attempts/test-fixtures.ts";
import { task, trackers, triageContext } from "../label-triage/test-fixtures.ts";
import type { RunContext } from "../runner.ts";
import { taskLoopEnd } from "./task-loop-end.ts";
import { launchWaited, report } from "./test-fixtures.ts";

const TASK = { source: "linear" as const, id: "DOT-109" };
const ID = "linear:DOT-109:test:1";
const REASON = "session stopped; no result marker";

let state: string | undefined;

afterEach(() => {
    if (state !== undefined) {
        rmSync(state, { recursive: true, force: true });
    }
});

function context(dir: string): RunContext {
    const base = triageContext({
        trackers: trackers([], { linear: [task("linear", "DOT-109", ["taken", "test"])] }),
        args: { apply: true },
    });
    return {
        ...base,
        io: { ...base.io, sessions: () => resolverOf(fakeSessions({})), state: dir },
    };
}

describe("A15: the stop line of an attempt retained in an earlier iteration", () => {
    it("names the reason the record keeps (design D3: needs you: <attempt> retained: <reason>)", async () => {
        state = temporaryState();
        await writeRecord(
            state,
            record({
                state: "retained",
                retained: { at: "2026-09-22T12:00:00.000Z", reason: REASON },
            }),
        );
        const reconciled = await reconcileStep.run(context(state));
        const launch = launchWaited(`attempt ${ID} is retained`, { waited: "open-attempt" });

        const line = taskLoopEnd(report("wait", [reconciled, launch]), TASK, { unreadable: false });

        expect(line).toBe(`linear:DOT-109 needs you: ${ID} retained: ${REASON}`);
    });
});
