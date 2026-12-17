// Answers to triage questions (spec label-triage, "Apply answers to triage
// questions"): the task is read again and each answer is checked against the
// options for the task's stage, so only a group still missing is written, through
// the step's own additive write. The answer wins over the evidence and the
// judgement the run had, and whether the task is still open is never checked.
// A marked task the answer completes loses `triage-me` in the same write (spec
// label-triage, "An answer removes the mark").

import type { Answer } from "../args.ts";
import { taskKey, type TaskKey } from "../attempts/record.ts";
import { isValidDecision, TRIAGE_LABEL, type Group } from "../label-contract/contract.ts";
import { detect, type Detection, type GroupState } from "../label-contract/detect.ts";
import type { AnswerContext, AnswerRecord, AnswerStatus } from "../runner.ts";
import { violation } from "./decide.ts";
import { parseQuestionId } from "./question-id.ts";
import { recordsForAutonomy, type Derivation } from "./rules.ts";
import type { TrackerTask } from "./trackers/tracker.ts";
import {
    applyDerivations,
    followStages,
    READ_BACK_MISMATCH,
    type MarkRecord,
    type TriageRecord,
    type WriteFailure,
} from "./write.ts";

// `derivations` holds the answered decision first, then the stage that follows it.
type Checked =
    | { record: AnswerRecord }
    | { answer: Answer; derivations: Derivation[]; task: TrackerTask };

interface Writes {
    byKey: ReadonlyMap<string, TriageRecord>;
    failures: readonly WriteFailure[];
    missing: readonly string[];
    unmarked: ReadonlyMap<TaskKey, MarkRecord>;
}

export async function answerLabelTriage(
    answers: readonly Answer[],
    ctx: AnswerContext,
): Promise<AnswerRecord[]> {
    const checked: Checked[] = [];
    for (const answer of answers) {
        checked.push(await check(answer, ctx));
    }
    const derivations: Derivation[] = [];
    const tasks = new Map<TaskKey, TrackerTask>();
    for (const entry of checked) {
        if (!("derivations" in entry)) {
            continue;
        }

        derivations.push(...entry.derivations);
        tasks.set(taskKey(entry.task.source, entry.task.id), entry.task);
    }
    const written = await applyDerivations(derivations, tasks, ctx.trackers, true);
    const records = await followStages(ctx.config, ctx.trackers, written.records);
    // Records come back grouped by source and task; at most one answer per question id,
    // so a task and group name one record.
    const writes: Writes = {
        byKey: new Map(records.map((record) => [recordKey(record), record])),
        failures: written.failures,
        missing: written.missing,
        unmarked: new Map(
            written.unmarked.map((record) => [taskKey(record.source, record.taskId), record]),
        ),
    };
    return checked.map((entry) => ("record" in entry ? entry.record : fromWrites(entry, writes)));
}

async function check(answer: Answer, ctx: AnswerContext): Promise<Checked> {
    const settle = (status: AnswerStatus, detail: string): Checked => ({
        record: { id: answer.id, labels: [...answer.values], status, detail },
    });
    const parsed = parseQuestionId(answer.id);
    if (!parsed.ok) {
        return settle("rejected", parsed.error);
    }
    const { source, taskId, group } = parsed.target;
    const rules = ctx.config.sources[source];
    if (!rules.enabled) {
        return settle("rejected", `${source} is not enabled`);
    }
    const read = await ctx.trackers[source].readTask(taskId);
    if (!read.ok) {
        return settle("failed", read.error);
    }
    const task = read.value;
    const detection = detect(task, rules);
    const settled = settledByTask(group, answer.values, detection);
    if (settled !== undefined) {
        return settle(settled.status, settled.detail);
    }
    const decision: Derivation = {
        source,
        taskId,
        title: task.title,
        group,
        labels: [...answer.values],
        confidence: 1,
        reason: "answered by the user",
        tier: "human",
    };
    const derivations =
        group === "autonomy" ? recordsForAutonomy(decision, task.labels) : [decision];
    return { answer, derivations, task };
}

// Validity depends on the task's stage: a `grill-me` answer that only the stage set since
// the question makes invalid is skipped, naming the stage; any other invalid answer is
// rejected.
function settledByTask(
    group: Group,
    values: readonly string[],
    detection: Detection,
): { status: AnswerStatus; detail: string } | undefined {
    const taskLabels = detection.task.labels;
    if (!isValidDecision(group, values, taskLabels)) {
        return isValidDecision(group, values, [])
            ? { status: "skipped", detail: found("stage", detection.groups.stage) }
            : {
                  status: "rejected",
                  detail: `invalid for ${group}: ${violation(group, values, taskLabels)}`,
              };
    }
    const state = detection.groups[group];
    return state.status === "missing"
        ? undefined
        : { status: "skipped", detail: found(group, state) };
}

// Never called for a missing group.
function found(group: Group, state: GroupState): string {
    if (state.status === "conflict") {
        return `${group} in conflict: ${state.labels.join(", ")}`;
    }
    if (state.status === "present") {
        return `${group} already present: ${state.labels.join(", ")}`;
    }
    return `${group} deferred to the grill (grill-me)`;
}

function recordKey(derivation: Derivation): string {
    return `${taskKey(derivation.source, derivation.taskId)}:${derivation.group}`;
}

// A label the tracker lacks fails the answer without stopping the source.
function fromWrites(
    entry: { answer: Answer; derivations: Derivation[]; task: TrackerTask },
    writes: Writes,
): AnswerRecord {
    const records = entry.derivations.map((derivation) => lookUp(writes.byKey, derivation));
    const base = { id: entry.answer.id, labels: [...entry.answer.values] };
    const unapplied = records.find((record) => record.status !== "applied");
    if (unapplied === undefined) {
        const added = records.flatMap((record) => record.labels).join(", ");
        const unmarked = writes.unmarked.get(taskKey(entry.task.source, entry.task.id));
        // An applied record carries a detail only for a state left unwritten.
        const notices = records.flatMap((record) =>
            record.detail === null ? [] : [`; ${record.detail}`],
        );
        return {
            ...base,
            status: "applied",
            detail: `added ${added} to ${entry.task.source} ${entry.task.id}, read back${unmarkedDetail(unmarked)}${notices.join("")}`,
        };
    }
    return { ...base, status: "failed", detail: unappliedDetail(unapplied, writes) };
}

// The answer stays applied whatever the removal of `triage-me` did; the next run retries it.
function unmarkedDetail(record: MarkRecord | undefined): string {
    if (record === undefined) {
        return "";
    }
    return record.status === "applied"
        ? `, removed ${TRIAGE_LABEL}`
        : `; ${TRIAGE_LABEL} not removed: ${record.detail ?? record.status}`;
}

// applyDerivations returns one record per derivation, so a missing one is a bug here.
function lookUp(byKey: ReadonlyMap<string, TriageRecord>, derivation: Derivation): TriageRecord {
    const record = byKey.get(recordKey(derivation));
    if (record === undefined) {
        throw new Error(`no write record for ${recordKey(derivation)}`);
    }
    return record;
}

function unappliedDetail(record: TriageRecord, writes: Writes): string {
    if (record.status === "failed") {
        return failedDetail(record, writes.failures);
    }
    if (record.detail !== null && writes.missing.includes(record.detail)) {
        return record.detail;
    }
    // `proposed`: an earlier write to the same source failed, so this one never ran.
    return `not written after a write failure on ${record.source}`;
}

// A read-back mismatch already names both label sets; any other error gets them appended.
function failedDetail(record: TriageRecord, failures: readonly WriteFailure[]): string {
    const error = record.detail ?? "";
    const failure = failures.find(
        (item) => item.source === record.source && item.taskId === record.taskId,
    );
    if (failure === undefined || error.startsWith(READ_BACK_MISMATCH)) {
        return error;
    }
    const after = failure.after === null ? "" : ` → after [${failure.after.join(", ")}]`;
    return `${error} (before [${failure.before.join(", ")}]${after})`;
}
