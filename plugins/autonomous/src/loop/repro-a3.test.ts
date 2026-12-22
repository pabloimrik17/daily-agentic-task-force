import { describe, expect, it } from "vitest";

import type { AttemptId } from "../attempts/record.ts";
import { config } from "../label-triage/test-fixtures.ts";
import { selectCandidates } from "../select/candidates.ts";
import { workTask } from "../select/test-fixtures.ts";
import { taskLoopEnd } from "./task-loop-end.ts";
import { attempt, launchWaited, reconciled, report } from "./test-fixtures.ts";

const TASK = { source: "linear" as const, id: "DOT-120" };
const REF = "linear:DOT-120";
const IMPLEMENT = "linear:DOT-120:implement:1" as AttemptId;

// Spec task-loop, "Stage still running" and "A task loop keeps waiting": an open attempt of the
// task that is not retained is a wait. Transition mode takes no run lock and adds the next stage
// before it removes the one left, so an iteration can read the task in both stages while the
// task's own implement session moves it on.
describe("taskLoopEnd: a stage label conflict while the task's own attempt runs", () => {
    it("waits while the implement attempt is started and the task carries implement and verify", async () => {
        const moving = workTask("linear", "DOT-120", [
            "personal",
            "AFK",
            "implement",
            "verify",
            "taken",
        ]);
        const checked = await selectCandidates([moving], {
            config: config(),
            labelledThisRun: new Set(),
            details: (listed) => Promise.resolve({ ok: true, value: [...listed] }),
        });
        if (!checked.ok) {
            throw new Error(checked.error);
        }
        const [excluded] = checked.value.excluded;
        expect(excluded).toMatchObject({ reason: "classification", detail: "stage" });
        const launch = launchWaited(`${REF} is excluded: classification`, {
            waited: "excluded",
            excluded: excluded ?? null,
        });
        const running = attempt({ id: IMPLEMENT, before: "started", state: "started" });
        const iteration = report("wait", [reconciled([running]), launch]);
        expect(taskLoopEnd(iteration, TASK, { unreadable: false })).toBeNull();
    });
});
