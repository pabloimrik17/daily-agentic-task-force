// The GitHub tasks with no stage label whose text a stranger may have written (spec label-triage,
// "A GitHub task whose text is not trusted goes to the grill" and "A failed read of the writers
// leaves the task undecided").

import { taskKey, type TaskKey } from "../attempts/record.ts";
import type { TextTrustReader } from "../context/types.ts";
import type { Detection } from "../label-contract/detect.ts";
import { whyNotTrusted } from "../trust.ts";
import type { Derivation } from "./rules.ts";

export interface NotJudgedTask {
    source: Detection["task"]["source"];
    taskId: string;
    reason: string;
}

interface Settled {
    detections: Detection[]; // to decide from: the autonomy of a settled task is deferred
    derivations: Derivation[]; // the `grill-me` of each task whose text is not trusted
    notJudged: NotJudgedTask[]; // the tasks whose writers could not be read
}

const needsRead = ({ task, groups }: Detection): boolean =>
    task.source === "github" && groups.stage.status === "missing";

// No rule, judgement, question or `proposal` starts from a deferred autonomy, whatever labels or
// aliases the task has.
const deferAutonomy = (detection: Detection): Detection => ({
    ...detection,
    groups: { ...detection.groups, autonomy: { status: "deferred" } },
});

const grill = ({ task }: Detection, reason: string): Derivation => ({
    source: task.source,
    taskId: task.id,
    title: task.title,
    group: "stage",
    labels: ["grill-me"],
    confidence: 1,
    reason,
    tier: "code",
});

export const settleByWriters = async (
    detections: readonly Detection[],
    reader: TextTrustReader,
): Promise<Settled> => {
    const settled: Settled = { detections: [], derivations: [], notJudged: [] };
    for (const detection of detections) {
        if (!needsRead(detection)) {
            settled.detections.push(detection);
            continue;
        }
        const { task } = detection;
        const read = await reader.read(task);
        if (!read.ok) {
            settled.detections.push(deferAutonomy(detection));
            settled.notJudged.push({
                source: task.source,
                taskId: task.id,
                reason: `autonomy and stage left undecided, who wrote its text could not be read: ${read.error}`,
            });
            continue;
        }
        const why = whyNotTrusted(read.value);
        settled.detections.push(why === null ? detection : deferAutonomy(detection));
        if (why !== null) {
            settled.derivations.push(grill(detection, why));
        }
    }
    return settled;
};

// One entry per task, since the report counts the entries as tasks.
export const mergeNotJudged = (entries: readonly NotJudgedTask[]): NotJudgedTask[] => {
    const byTask = new Map<TaskKey, NotJudgedTask>();
    for (const entry of entries) {
        const key = taskKey(entry.source, entry.taskId);
        const earlier = byTask.get(key);
        byTask.set(
            key,
            earlier === undefined
                ? entry
                : { ...earlier, reason: `${earlier.reason}; ${entry.reason}` },
        );
    }
    return byTask.values().toArray();
};
