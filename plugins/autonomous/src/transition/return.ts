// Return mode (spec autonomous-run, "Return mode", "Return preconditions" and "Return and close
// reports"; spec label-contract, "The return to the grill"; design D4 of add-obsolescence-check):
// moves the task of a `proposal` attempt back to `grill-me`. It adds `grill-me`, reads it back,
// then removes `proposal` and reads the task back, so a return cut short leaves both labels and a
// second run removes `proposal`. It changes no autonomy, asks nothing and emits no handoff. It
// writes only the task's stage labels and the attempt's `transition.json`, never the record, so it
// takes no run lock.

import { readOpenAttempt } from "../attempts/open.ts";
import type { AttemptId, AttemptRecord } from "../attempts/record.ts";
import { receiptPath } from "../attempts/state.ts";
import type { AutonomousConfig, Source } from "../config.ts";
import { GROUPS } from "../label-contract/contract.ts";
import type { Tracker, TrackerResult, Trackers } from "../label-triage/trackers/tracker.ts";
import { labelCheckFor, missingLabelDetail, READ_BACK_MISMATCH } from "../label-triage/write.ts";
import { READ_BACK_TRIES, readUntil, type Wait } from "../read-back.ts";
import { list } from "./apply.ts";
import { exists } from "./receipt.ts";
import { writeTransitioned } from "./transitioned.ts";

const RETURN_SCHEMA = "autonomous.return.v1";

// What `transition.json` records as the attempt's answer, so the logbook says how it ended.
export const RETURN_ANSWER = "return";

const FROM = "proposal";
const TO = "grill-me";

interface ReturnTask {
    source: Source;
    id: string;
    title: string;
    labels: string[];
}

export interface ReturnReport {
    schema: typeof RETURN_SCHEMA;
    startedAt: string;
    outcome: "advance" | "not-evaluable"; // advance exactly when the task carries grill-me and no proposal
    attempt: AttemptId;
    task: ReturnTask | null; // null when the task was not read
    reasons: string[];
    // Present only when the configuration failed to load, leaving nothing to read.
    config?: { path: string; error: string };
}

export interface ReturnDeps {
    config: AutonomousConfig;
    trackers: Trackers;
    state: string; // where the attempt is read and its transition record written, without the run lock
    wait?: Wait;
    now?: () => Date;
}

interface Returning {
    tracker: Tracker;
    record: AttemptRecord;
    dir: string;
    task: ReturnTask; // as read before any write
    wait?: Wait;
}

const NOTHING_REMOVED = `; ${FROM} was not removed`;

const CUT_SHORT = `; ${FROM} may remain beside ${TO}, running return mode again completes the return`;

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

function blank(attempt: AttemptId, startedAt: Date): ReturnReport {
    return {
        schema: RETURN_SCHEMA,
        startedAt: startedAt.toISOString(),
        outcome: "not-evaluable",
        attempt,
        task: null,
        reasons: [],
    };
}

export async function runReturn(
    attempt: AttemptId,
    deps: ReturnDeps,
    startedAt: Date,
): Promise<ReturnReport> {
    const report = blank(attempt, startedAt);
    const checked = await check(attempt, deps);
    if (!checked.ok) {
        return { ...report, task: checked.task, reasons: [checked.reason] };
    }
    const returning = checked.value;
    const moved = await moveLabels(returning);
    if (!moved.ok) {
        return { ...report, task: returning.task, reasons: [moved.error] };
    }
    const task = { ...returning.task, labels: moved.value };
    const at = (deps.now ?? (() => new Date()))();
    const failure = await recordReturn(returning.dir, at);
    // A record that cannot be written costs the logbook its answer, not the return.
    return { ...report, outcome: "advance", task, reasons: failure === null ? [] : [failure] };
}

type Checked =
    | { ok: true; value: Returning }
    | { ok: false; reason: string; task: ReturnTask | null };

const refused = (reason: string, task: ReturnTask | null = null): Checked => ({
    ok: false,
    reason,
    task,
});

// Spec autonomous-run, "Return preconditions": nothing is written before every one holds, so the
// reason for the return is on the task before the task moves.
async function check(attempt: AttemptId, deps: ReturnDeps): Promise<Checked> {
    const found = await readOpenAttempt(deps.state, attempt, deps.config);
    if (!found.ok) {
        return refused(found.error);
    }
    const { record, dir } = found.value;
    if (record.stage !== FROM) {
        return refused(
            `attempt ${record.id} is of stage ${record.stage}: return mode takes only ${FROM} attempts`,
        );
    }
    const tracker = deps.trackers[record.task.source];
    const read = await tracker.readTask(record.task.id);
    if (!read.ok) {
        return refused(read.error);
    }
    const { source, id, title, labels, closed } = read.value;
    const task: ReturnTask = { source, id, title, labels: [...labels] };
    const unfit = closed ? `${source} ${id} is closed` : stageProblem(task);
    if (unfit !== null) {
        return refused(unfit, task);
    }
    const receipt = receiptPath(dir);
    if (!(await exists(receipt))) {
        return refused(
            `${FROM} attempt ${record.id} has no persistence receipt at ${receipt}; run persist mode first with --apply --persist ${record.id}, so the reason for the return is on the task before it moves`,
            task,
        );
    }
    return { ok: true, value: { tracker, record, dir, task, wait: deps.wait } };
}

// The task carries proposal, grill-me or both, and no other stage label: a task that also carries a
// later stage was moved on by a transition cut short, which return mode does not undo.
function stageProblem({ source, id, labels }: ReturnTask): string | null {
    const stages = GROUPS.stage.filter((label) => labels.includes(label));
    const others = stages.filter((label) => label !== FROM && label !== TO);
    const where = `${source} ${id}`;
    if (stages.length === 0) {
        return `${where} carries no stage label, not ${FROM} (labels ${list(labels)})`;
    }
    return others.length === 0
        ? null
        : `${where} is in ${others.join(", ")}, not ${FROM} (labels ${list(labels)})`;
}

// The labels read back once the task carries grill-me and no proposal.
async function moveLabels(returning: Returning): Promise<TrackerResult<string[]>> {
    const added = await addGrillMe(returning);
    if (!added.ok) {
        return added;
    }
    return removeProposal(returning, added.value);
}

async function addGrillMe(returning: Returning): Promise<TrackerResult<string[]>> {
    const { tracker, record, task } = returning;
    if (task.labels.includes(TO)) {
        return { ok: true, value: task.labels };
    }
    const checkable = await labelCheckFor(tracker);
    if (!checkable.ok) {
        return checkable;
    }
    if (!checkable.value(TO, record.task.id)) {
        return { ok: false, error: missingLabelDetail(TO, record.task.source) };
    }
    const write = await tracker.addLabel(record.task.id, TO);
    if (!write.ok) {
        return { ok: false, error: `${write.error}${NOTHING_REMOVED}` };
    }
    const read = await readBack(returning, [...task.labels, TO]);
    return read.ok ? read : { ok: false, error: `${read.error}${NOTHING_REMOVED}` };
}

async function removeProposal(
    returning: Returning,
    labels: readonly string[],
): Promise<TrackerResult<string[]>> {
    const { tracker, record } = returning;
    if (!labels.includes(FROM)) {
        return { ok: true, value: [...labels] };
    }
    const write = await tracker.removeLabel(record.task.id, FROM);
    if (!write.ok) {
        return { ok: false, error: `${write.error}${CUT_SHORT}` };
    }
    const read = await readBack(
        returning,
        labels.filter((label) => label !== FROM),
    );
    return read.ok ? read : { ok: false, error: `${read.error}${CUT_SHORT}` };
}

// The read-back is read again while the labels differ: the tracker's reads can lag its writes.
async function readBack(
    { tracker, record, task, wait }: Returning,
    expected: readonly string[],
): Promise<TrackerResult<string[]>> {
    const readLabels = async (): Promise<TrackerResult<string[]>> => {
        const read = await tracker.readTask(record.task.id);
        return read.ok ? { ok: true, value: read.value.labels } : read;
    };
    const read = await readUntil(readLabels, (labels) => sameLabels(labels, expected), wait);
    if (!read.ok || sameLabels(read.value, expected)) {
        return read;
    }
    return {
        ok: false,
        error: `${READ_BACK_MISMATCH}: before ${list(task.labels)}, expected ${list(expected)} → after ${list(read.value)} (${READ_BACK_TRIES})`,
    };
}

function sameLabels(labels: readonly string[], expected: readonly string[]): boolean {
    const found = new Set(labels);
    const wanted = new Set(expected);
    return found.size === wanted.size && [...wanted].every((label) => found.has(label));
}

// Returns why the record could not be written, or null.
async function recordReturn(dir: string, at: Date): Promise<string | null> {
    try {
        await writeTransitioned(dir, [RETURN_ANSWER], at, "agent");
        return null;
    } catch (error) {
        return `the task was returned, but its transition record could not be written in ${dir}: ${messageOf(error)}`;
    }
}

// With --json a configuration that fails to load still yields one document;
// the error itself goes to stderr.
export function unconfiguredReturn(
    attempt: AttemptId,
    path: string,
    error: string,
    startedAt: Date,
): ReturnReport {
    return { ...blank(attempt, startedAt), config: { path, error } };
}

export function renderReturnJson(report: ReturnReport): string {
    return JSON.stringify(report, null, 2);
}

export function renderReturnText(report: ReturnReport): string {
    const header = [
        `autonomous return — started ${report.startedAt}`,
        `outcome: ${report.outcome}`,
        `attempt: ${report.attempt}`,
    ];
    if (report.config !== undefined) {
        return header.join("\n");
    }
    return [
        ...header,
        ...(report.outcome === "advance" ? [`returned: ${FROM} → ${TO}`] : []),
        taskLine(report.task),
        ...(report.reasons.length === 0
            ? []
            : ["reasons:", ...report.reasons.map((reason) => `  - ${reason}`)]),
    ].join("\n");
}

function taskLine(task: ReturnTask | null): string {
    if (task === null) {
        return "task: unreadable";
    }
    return `task: ${task.source} ${task.id} → "${task.title}" → labels ${list(task.labels)}`;
}
