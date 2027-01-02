import { describe, expect, it } from "vitest";

import { latestRecord } from "./latest.ts";
import type { AttemptRecord } from "./record.ts";
import { record } from "./test-fixtures.ts";

const TASK = { source: "linear", id: "DOT-7" } as const;

const made = (stage: AttemptRecord["stage"], attempt: number, at: string): AttemptRecord =>
    record({
        id: `linear:DOT-7:${stage}:${attempt}`,
        task: { ...TASK, title: "Task" },
        stage,
        attempt,
        history: [{ state: "pending", at }],
    });

describe("latestRecord", () => {
    const proposal = made("proposal", 3, "2026-12-01T10:00:00.000Z");
    const first = made("implement", 1, "2026-12-02T10:00:00.000Z");
    const second = made("implement", 2, "2026-12-03T10:00:00.000Z");
    const other: AttemptRecord = {
        ...made("implement", 9, "2026-12-09T10:00:00.000Z"),
        task: { source: "linear", id: "DOT-8", title: "Another" },
    };
    const records = [second, other, proposal, first];

    it("is the task's last one created, of any stage", () => {
        expect(latestRecord(records, TASK)).toBe(second);
        expect(latestRecord([first, proposal], TASK)).toBe(first);
    });

    it("is the last one of the stage, when one is given", () => {
        expect(latestRecord(records, TASK, "proposal")).toBe(proposal);
        expect(latestRecord(records, TASK, "verify")).toBeUndefined();
    });

    it("is none for a task with no attempt here", () => {
        expect(latestRecord([other], TASK)).toBeUndefined();
    });
});
