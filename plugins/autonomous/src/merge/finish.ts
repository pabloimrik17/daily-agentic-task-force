// What follows a merged pull request (design D5 step 4): close the task, remove `ready-to-merge`, read
// the task back. The close comes first: a failed close leaves an open task that still carries the
// label, which the next merge answer, or the merged-by-hand rule of `select` (D9), finishes; a failed
// removal leaves a closed task with the label, which that rule finishes too. Each step is safe to repeat. The first failure is returned naming its step and later steps do not run.

import type { Tracker, TrackerTask } from "../label-triage/trackers/tracker.ts";
import { READ_BACK_TRIES, readUntil, type Wait } from "../read-back.ts";
import type { Result } from "../result.ts";

export const MERGE_LABEL = "ready-to-merge";

export interface Finishing {
    tracker: Tracker;
    id: string; // the task's id in its tracker
    wait?: Wait; // tests pass one that does not sleep
}

const isClosedWithoutLabel = ({ closed, labels }: TrackerTask) =>
    closed && !labels.includes(MERGE_LABEL);

// A closed task that still carries the label: a finish whose removal failed after the close. The
// select readers list it beside the open tasks, so the merged-by-hand rule tries it again.
export const isLeftToFinish = ({ closed, labels }: TrackerTask) =>
    closed && labels.includes(MERGE_LABEL);

export async function finishMergedTask({ tracker, id, wait }: Finishing): Promise<Result<void>> {
    const closing = await tracker.closeTask(id);
    if (!closing.ok) {
        return { ok: false, error: `closing ${id}: ${closing.error}` };
    }
    // Removing a label the task does not carry is tracker-defined, so the task is read first.
    const read = await tracker.readTask(id);
    if (!read.ok) {
        return { ok: false, error: `reading ${id} before removing ${MERGE_LABEL}: ${read.error}` };
    }
    if (read.value.labels.includes(MERGE_LABEL)) {
        const removal = await tracker.removeLabel(id, MERGE_LABEL);
        if (!removal.ok) {
            return { ok: false, error: `removing ${MERGE_LABEL} from ${id}: ${removal.error}` };
        }
    }
    return readBack(tracker, id, wait);
}

async function readBack(tracker: Tracker, id: string, wait?: Wait): Promise<Result<void>> {
    const back = await readUntil(async () => tracker.readTask(id), isClosedWithoutLabel, wait);
    if (!back.ok) {
        return { ok: false, error: `reading ${id} back: ${back.error}` };
    }
    if (isClosedWithoutLabel(back.value)) {
        return { ok: true, value: undefined };
    }
    const { closed, labels } = back.value;
    const state = `${closed ? "closed" : "open"} with labels [${labels.join(", ")}]`;
    return {
        ok: false,
        error: `read back of ${id}: ${state}, expected closed without ${MERGE_LABEL} (${READ_BACK_TRIES})`,
    };
}
