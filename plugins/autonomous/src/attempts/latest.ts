import type { StageId } from "../stages/stage.ts";
import { isTaskRecord, type AttemptRecord, type TaskRef } from "./record.ts";

const createdAt = (record: AttemptRecord): string => record.history[0]?.at ?? "";

// Every stage of a task shares one workspace, so the latest record of any stage names its branch.
// The latest is by creation time: `attempt` counts per stage.
export const latestRecord = (
    records: readonly AttemptRecord[],
    task: TaskRef,
    stage?: StageId,
): AttemptRecord | undefined =>
    records
        .filter((record) => isTaskRecord(record, task))
        .filter((record) => stage === undefined || record.stage === stage)
        .toSorted((a, b) => createdAt(b).localeCompare(createdAt(a)))[0];
