// What follows a merged pull request (design D5 step 4): close the task, remove `ready-to-merge`, read
// the task back. The close comes first: a failed close leaves an open task that still carries the
// label, which the next merge answer, or the merged-by-hand rule of `select` (D9), finishes; a failed
// removal leaves a closed task with the label, which that rule finishes too. Each step is safe to repeat. The first failure is returned naming its step and later steps do not run.

import type { SourceRules } from "../config.ts";
import { isStageLabel } from "../label-contract/contract.ts";
import type { ReadTask, Tracker, TrackerTask } from "../label-triage/trackers/tracker.ts";
import { updateLabels, wantedLabels } from "../pull-request/labels.ts";
import type { PullRequests } from "../pull-request/port.ts";
import { READ_BACK_TRIES, readUntil, type Wait } from "../read-back.ts";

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

// `task`: read before the label was removed, when only the read-back failed: its read failed, or never
// showed the writes. A later run may not find that task, so the caller still labels its pull request.
type Finished = { ok: true; value: ReadTask } | { ok: false; error: string; task?: ReadTask };

/** Returns the task as it was read back. */
export async function finishMergedTask({ tracker, id, wait }: Finishing): Promise<Finished> {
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
    return readBack({ tracker, id, wait }, read.value);
}

async function readBack({ tracker, id, wait }: Finishing, task: ReadTask): Promise<Finished> {
    const back = await readUntil(async () => tracker.readTask(id), isClosedWithoutLabel, wait);
    if (!back.ok) {
        return { ok: false, error: `reading ${id} back: ${back.error}`, task };
    }
    if (isClosedWithoutLabel(back.value)) {
        return back;
    }
    const { closed, labels } = back.value;
    const state = `${closed ? "closed" : "open"} with labels [${labels.join(", ")}]`;
    return {
        ok: false,
        error: `read back of ${id}: ${state}, expected closed without ${MERGE_LABEL} (${READ_BACK_TRIES})`,
        task,
    };
}

/** The merged pull request brought in line with its finished task; returns the warnings. */
export const labelMerged = async (
    pullRequests: PullRequests,
    pullNumber: number,
    { labels, bug }: ReadTask,
    aliases: SourceRules["aliases"],
): Promise<string[]> => {
    // No later moment corrects a merged pull request, so a stage label the task still carries
    // would stay on it.
    const lasting = labels.filter((label) => !isStageLabel(label));
    const wanted = wantedLabels({ labels: lasting, bug }, aliases);
    const { warnings } = await updateLabels(pullRequests, pullNumber, wanted);
    return warnings;
};
