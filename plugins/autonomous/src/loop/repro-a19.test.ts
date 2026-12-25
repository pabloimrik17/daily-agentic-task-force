import { describe, expect, it } from "vitest";

import type { Excluded } from "../select/types.ts";
import { taskLoopEnd } from "./task-loop-end.ts";
import { launchWaited, reconciled, report } from "./test-fixtures.ts";

const TASK = { source: "linear" as const, id: "DOT-120" };

// What launch reports for a split parent whose subtasks are all closed: candidates.ts gives the
// split exclusion no detail when no child is open (readyToClose).
const ALL_CLOSED: Excluded = {
    source: "linear",
    id: "DOT-120",
    title: "Task DOT-120",
    reason: "split",
    detail: null,
    stuck: false,
    scope: "personal",
};

describe("A19: a split parent whose subtasks are all closed", () => {
    it("does not end with a line that sends the person to its subtasks", () => {
        const launch = launchWaited("linear:DOT-120 is excluded: split", {
            waited: "excluded",
            excluded: ALL_CLOSED,
        });

        const line = taskLoopEnd(report("wait", [reconciled([]), launch]), TASK, {
            unreadable: false,
        });

        expect(line).not.toBe("linear:DOT-120 split into its subtasks");
        expect(line).toMatch(/^linear:DOT-120 /);
    });
});
