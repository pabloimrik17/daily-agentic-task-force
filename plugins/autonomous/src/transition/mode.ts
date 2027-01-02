// Transition mode (spec autonomous-run, "Transition mode", "Transition question", "Approval
// question", "Transition report"). It writes only for an AFK task leaving a stage left on
// approval, proposal, implement, verify, code-review, qa, external-review or wrap-up; every other
// answer comes back through answer mode (./answer.ts). The merge question is asked whatever the
// autonomy.

import { isSource, taskKey, type TaskRef } from "../attempts/record.ts";
import type { AutonomousConfig, Source } from "../config.ts";
import { MEANINGS, type AutonomyLabel } from "../label-contract/contract.ts";
import { plural } from "../label-triage/render.ts";
import type { Trackers } from "../label-triage/trackers/tracker.ts";
import type { Wait } from "../read-back.ts";
import { buildHandoff, renderHandoffLine, type Handoff } from "../report.ts";
import type { Result } from "../result.ts";
import type { HandoffOption, HandoffQuestion } from "../runner.ts";
import { mergeFacts, mergeQuestion } from "../merge/question.ts";
import { applyTransition, list } from "./apply.ts";
import { guardsOnLeaving, uncheckedOnLeaving, type GuardTools } from "./guards.ts";
import { awaitedDetails } from "./receipt.ts";
import { failedChecksOnEntry } from "./ready.ts";
import {
    AUTONOMY_OPTIONS,
    rowOf,
    stageAutonomy,
    TRANSITION_STAGES,
    type StageRow,
    type TransitionRow,
    type TransitionStage,
} from "./table.ts";
import { recordTransition } from "./transitioned.ts";

export const TRANSITION = "transition";

const TRANSITION_SCHEMA = "autonomous.transition.v1";

interface TransitionTask {
    source: Source;
    id: string;
    title: string;
    labels: string[];
}

export interface TransitionReport {
    schema: typeof TRANSITION_SCHEMA;
    startedAt: string;
    // advance exactly when a handoff is emitted or the transition was applied
    outcome: "advance" | "not-evaluable";
    applied: boolean; // true only for an AFK task the mode moved out of a stage left on approval
    task: TransitionTask | null; // null when the task was not read
    reasons: string[];
    handoff?: Handoff;
    // Present only when the configuration failed to load, leaving nothing to read.
    config?: { path: string; error: string };
}

export interface TransitionDeps extends GuardTools {
    config: AutonomousConfig;
    trackers: Trackers;
    state: string; // where the attempts are read, without the run lock
    wait?: Wait;
    now?: () => Date;
}

const MAX_HEADER = 12;

const later = (from: TransitionStage): HandoffOption => ({
    label: "Later",
    value: null,
    description: `Leave the task in ${from}`,
});

const CURRENT = "current · ";

// Task ids carry no `:`.
export function transitionQuestionId(ref: TaskRef): string {
    return `${TRANSITION}:${taskKey(ref.source, ref.id)}`;
}

export function parseTransitionId(
    id: string,
): { ok: true; ref: TaskRef } | { ok: false; error: string } {
    const prefix = `${TRANSITION}:`;
    const rest = id.startsWith(prefix) ? id.slice(prefix.length) : "";
    const colon = rest.indexOf(":");
    if (colon === -1) {
        return {
            ok: false,
            error: `malformed transition id ${id}: expected ${TRANSITION}:<source>:<task>`,
        };
    }
    const source = rest.slice(0, colon);
    const taskId = rest.slice(colon + 1);
    if (!isSource(source)) {
        return { ok: false, error: `unknown source ${source} in ${id}` };
    }
    if (taskId === "") {
        return { ok: false, error: `malformed transition id ${id}: no task` };
    }
    return { ok: true, ref: { source, id: taskId } };
}

export function blankTransition(startedAt: Date): TransitionReport {
    return {
        schema: TRANSITION_SCHEMA,
        startedAt: startedAt.toISOString(),
        outcome: "not-evaluable",
        applied: false,
        task: null,
        reasons: [],
    };
}

// `from` is the stage the caller expects the task to leave: a second run after a read-back that
// failed once the stage was removed must not leave the stage the first run reached.
export async function runTransition(
    ref: TaskRef,
    dependencies: TransitionDeps,
    startedAt: Date,
    from?: TransitionStage,
): Promise<TransitionReport> {
    const report = blankTransition(startedAt);
    if (!dependencies.config.sources[ref.source].enabled) {
        return { ...report, reasons: [`${ref.source} is not enabled`] };
    }
    const read = await dependencies.trackers[ref.source].readTask(ref.id);
    if (!read.ok) {
        return { ...report, reasons: [read.error] };
    }
    const { source, id, title, labels, bug } = read.value;
    const task: TransitionTask = { source, id, title, labels: [...labels] };
    const leaving = rowToLeave(task, from);
    if (!leaving.ok) {
        return { ...report, task, reasons: [leaving.error] };
    }
    const row = leaving.value;
    const awaited = await awaitedDetails(dependencies.state, ref, row.from);
    if (!awaited.ok) {
        return { ...report, task, reasons: [awaited.error] };
    }
    if (awaited.value !== null) {
        return { ...report, task, reasons: [awaited.value] };
    }
    if (row.asks === "autonomy") {
        return asking(report, task, transitionQuestion(ref, task, row));
    }
    if (row.asks === "merge") {
        return askMerge({ ...report, task }, ref, dependencies);
    }
    return leaveStage({ ...report, task }, { ref, row, task, bug }, dependencies);
}

function rowToLeave(
    task: TransitionTask,
    from: TransitionStage | undefined,
): Result<TransitionRow> {
    const row = rowOf(task.labels);
    const where = `${task.source} ${task.id} is in`;
    const labels = `(labels ${list(task.labels)})`;
    if (row === null) {
        return { ok: false, error: `${where} none of ${STAGE_LIST} ${labels}` };
    }
    if (from !== undefined && row.from !== from) {
        return { ok: false, error: `${where} ${row.from}, not ${from} ${labels}` };
    }
    return { ok: true, value: row };
}

// "grill-me, proposal, implement, verify, code-review, qa, external-review, wrap-up and ready-to-merge"
const STAGE_LIST = `${TRANSITION_STAGES.slice(0, -1).join(", ")} and ${TRANSITION_STAGES.at(-1)}`;

function asking(
    report: TransitionReport,
    task: TransitionTask,
    question: HandoffQuestion,
): TransitionReport {
    return { ...report, outcome: "advance", task, handoff: buildHandoff([question]) };
}

// Unfinished work, and for a task about to enter external-review a failed check of its pull request
// (spec autonomous-run, "Entering external-review needs no failed check"); a running check refuses
// nothing.
async function refusals(
    row: StageRow,
    ref: TaskRef,
    autonomy: AutonomyLabel,
    dependencies: TransitionDeps,
): Promise<string[]> {
    const unfinished = await guardsOnLeaving(
        row.from,
        ref,
        dependencies.state,
        dependencies,
        autonomy,
    );
    return unfinished.length > 0 || row.to !== "external-review"
        ? unfinished
        : failedChecksOnEntry(dependencies.state, ref, dependencies);
}

async function leaveStage(
    report: TransitionReport,
    { ref, row, task, bug }: { ref: TaskRef; row: StageRow; task: TransitionTask; bug: boolean },
    dependencies: TransitionDeps,
): Promise<TransitionReport> {
    const autonomy = stageAutonomy(ref, task.labels, row.from);
    if (!autonomy.ok) {
        return { ...report, reasons: [autonomy.error] };
    }
    // Unfinished work is refused before the human is asked to approve it, and before a write.
    const unfinished = await refusals(row, ref, autonomy.value, dependencies);
    if (unfinished.length > 0) {
        return { ...report, reasons: unfinished };
    }
    if (autonomy.value === "HITL") {
        // The guards let an unchecked task through; the human is told which and vouches for them.
        const unchecked = await uncheckedOnLeaving(row.from, ref, dependencies.state, dependencies);
        return unchecked.ok
            ? asking(report, task, approvalQuestion(ref, task, row, unchecked.value))
            : { ...report, reasons: [unchecked.error] };
    }
    const tracker = dependencies.trackers[ref.source];
    const settled = await applyTransition({
        tracker,
        ref,
        row,
        before: task.labels,
        bug,
        wait: dependencies.wait,
        state: dependencies.state,
        tools: dependencies,
        config: dependencies.config,
    });
    if (settled.status !== "applied") {
        return { ...report, reasons: [settled.detail] };
    }
    const failure = await recordTransition({
        state: dependencies.state,
        ref,
        from: row.from,
        answer: [row.to],
        by: "agent",
        at: (dependencies.now ?? (() => new Date()))(),
    });
    // A record that cannot be written costs the logbook its answer, not the transition; what the
    // transition left undone is said too.
    const reasons = [...(settled.notes ?? []), ...(failure === null ? [] : [failure])];
    // The read-back confirmed exactly these labels, so the report shows the task as it is now.
    const labels = [
        ...task.labels.filter((label) => label !== row.from && label !== row.to),
        row.to,
    ];
    return { ...report, task: { ...task, labels }, outcome: "advance", applied: true, reasons };
}

// The merge guards and the change reading, read again (design D2), reach the question; a guard that
// fails is the reason, and nothing is asked or written.
async function askMerge(
    report: TransitionReport & { task: TransitionTask },
    ref: TaskRef,
    dependencies: TransitionDeps,
): Promise<TransitionReport> {
    const facts = await mergeFacts(dependencies.state, ref, dependencies);
    if (!facts.ok) {
        return { ...report, reasons: [facts.error] };
    }
    const { task } = report;
    return asking(report, task, {
        id: transitionQuestionId(ref),
        step: TRANSITION,
        header: header(task, "merge"),
        ...mergeQuestion(task, facts.value, dependencies.config.merge.method),
    });
}

// With --json a configuration that fails to load still yields one document;
// the error itself goes to stderr.
export function unconfiguredTransition(
    path: string,
    error: string,
    startedAt: Date,
): TransitionReport {
    return { ...blankTransition(startedAt), config: { path, error } };
}

function header(task: TransitionTask, beyond: string): string {
    return task.id.length <= MAX_HEADER ? task.id : beyond;
}

const labelsLine = (task: TransitionTask) => `Labels: ${list(task.labels)}`;

// Only the autonomy is asked: the scope is a property the grill does not change,
// and the stage follows the answer.
function transitionQuestion(
    ref: TaskRef,
    task: TransitionTask,
    row: TransitionRow,
): HandoffQuestion {
    const options = AUTONOMY_OPTIONS.map((label): HandoffOption => {
        const current = task.labels.includes(label) ? CURRENT : "";
        return { label, value: label, description: `${current}${MEANINGS[label]}` };
    });
    return {
        id: transitionQuestionId(ref),
        step: TRANSITION,
        header: header(task, "autonomy"),
        question: [
            `${task.source} ${task.id} "${task.title}": ${row.ready}. Which autonomy does the task keep?`,
            labelsLine(task),
        ].join("\n"),
        options: [...options, later(row.from)],
        multiSelect: false,
    };
}

// `Approve` vouches that the unchecked tasks are for after the merge (ADR 0012).
function uncheckedLines(unchecked: readonly string[]): string[] {
    return unchecked.length === 0
        ? []
        : [
              `${plural(unchecked.length, "unchecked task")} of the change; approving vouches that they are for after the merge:`,
              ...unchecked.map((text) => `  - ${text}`),
          ];
}

// The approval changes no autonomy and no scope: it only lets the task leave the stage.
function approvalQuestion(
    ref: TaskRef,
    task: TransitionTask,
    row: StageRow,
    unchecked: readonly string[],
): HandoffQuestion {
    const { from, to, ready } = row;
    return {
        id: transitionQuestionId(ref),
        step: TRANSITION,
        header: header(task, "approval"),
        question: [
            `${task.source} ${task.id} "${task.title}": ${ready}. Approve it to move the task to ${to}?`,
            labelsLine(task),
            ...uncheckedLines(unchecked),
        ].join("\n"),
        options: [
            { label: "Approve", value: to, description: `Move the task to ${to}` },
            later(from),
        ],
        multiSelect: false,
    };
}

export function renderTransitionJson(report: TransitionReport): string {
    return JSON.stringify(report, null, 2);
}

// The handoff line, when present, is the last line.
export function renderTransitionText(report: TransitionReport): string {
    const header = [
        `autonomous transition — started ${report.startedAt}`,
        `outcome: ${report.outcome}`,
    ];
    if (report.config !== undefined) {
        return header.join("\n");
    }
    return [
        ...header,
        ...(report.applied ? ["applied: true"] : []),
        taskLine(report.task),
        ...(report.reasons.length === 0
            ? []
            : ["reasons:", ...report.reasons.map((reason) => `  - ${reason}`)]),
        ...(report.handoff === undefined ? [] : [renderHandoffLine(report.handoff)]),
    ].join("\n");
}

function taskLine(task: TransitionTask | null): string {
    return task === null
        ? "task: unreadable"
        : `task: ${task.source} ${task.id} → "${task.title}" → labels ${list(task.labels)}`;
}
