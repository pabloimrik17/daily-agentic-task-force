// `grill-me` is added and read back before `proposal` is removed, so a return cut short leaves both
// labels and a second run removes `proposal`. No run lock: beside the attempt it writes only
// `transition.json`, never the record; the rest are the task's stage labels and mapped state, and the
// labels of its pull request, with any label its repository lacks.

import { readOpenAttempt } from "../attempts/open.ts";
import type { AttemptId, AttemptRecord } from "../attempts/record.ts";
import { receiptPath } from "../attempts/state.ts";
import type { AutonomousConfig, Source } from "../config.ts";
import { GROUPS } from "../label-contract/contract.ts";
import type { Tracker, TrackerResult, Trackers } from "../label-triage/trackers/tracker.ts";
import { labelCheckFor, missingLabelDetail, READ_BACK_MISMATCH } from "../label-triage/write.ts";
import { wantedLabels } from "../pull-request/labels.ts";
import type { PullRequestsFactory } from "../pull-request/port.ts";
import { READ_BACK_TRIES, readUntil, type Wait } from "../read-back.ts";
import { followStage } from "../state-mapping/follow.ts";
import { labelBranch, list } from "./apply.ts";
import { doesFileExist } from "./receipt.ts";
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
    outcome: "advance" | "not-evaluable";
    attempt: AttemptId;
    task: ReturnTask | null;
    reasons: string[];
    // Only when the configuration failed to load.
    config?: { path: string; error: string };
}

export interface ReturnDeps {
    config: AutonomousConfig;
    trackers: Trackers;
    state: string;
    pullRequests: PullRequestsFactory;
    wait?: Wait;
    now?: () => Date;
}

interface Returning {
    tracker: Tracker;
    record: AttemptRecord;
    dir: string;
    task: ReturnTask;
    bug: boolean;
    wait?: Wait;
}

const NOTHING_REMOVED = `; ${FROM} was not removed`;

const CUT_SHORT = `; ${FROM} may remain beside ${TO}, running return mode again completes the return`;

const messageOf = (error: unknown) => (Error.isError(error) ? error.message : String(error));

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
    dependencies: ReturnDeps,
    startedAt: Date,
): Promise<ReturnReport> {
    const report = blank(attempt, startedAt);
    const checked = await check(attempt, dependencies);
    if (!checked.ok) {
        return { ...report, task: checked.task, reasons: [checked.reason] };
    }
    const returning = checked.value;
    const moved = await moveLabels(returning);
    if (!moved.ok) {
        return { ...report, task: returning.task, reasons: [moved.error] };
    }
    const task = { ...returning.task, labels: moved.value };
    const notice = await followStage(
        dependencies.config,
        returning.tracker,
        returning.record.task,
        TO,
    );
    const { source } = returning.record.task;
    const warnings = await labelBranch(
        dependencies.pullRequests,
        returning.record.workspace,
        wantedLabels(
            { labels: moved.value, bug: returning.bug },
            dependencies.config.sources[source].aliases,
        ),
    );
    const at = (dependencies.now ?? (() => new Date()))();
    const failure = await recordReturn(returning.dir, at);
    // Neither a record that cannot be written, nor a state or a pull request left as it was, undoes
    // the return.
    const reasons = [notice, ...warnings, failure].filter((reason) => reason !== null);
    return { ...report, outcome: "advance", task, reasons };
}

type Checked =
    | { ok: true; value: Returning }
    | { ok: false; reason: string; task: ReturnTask | null };

const refused = (reason: string, task: ReturnTask | null = null): Checked => ({
    ok: false,
    reason,
    task,
});

// Nothing is written before every precondition holds, so the
// reason for the return is on the task before the task moves.
async function check(attempt: AttemptId, dependencies: ReturnDeps): Promise<Checked> {
    const found = await readOpenAttempt(dependencies.state, attempt, dependencies.config);
    if (!found.ok) {
        return refused(found.error);
    }
    const { record, dir } = found.value;
    if (record.stage !== FROM) {
        return refused(
            `attempt ${record.id} is of stage ${record.stage}: return mode takes only ${FROM} attempts`,
        );
    }
    const tracker = dependencies.trackers[record.task.source];
    const read = await tracker.readTask(record.task.id);
    if (!read.ok) {
        return refused(read.error);
    }
    const { source, id, title, labels, closed, bug } = read.value;
    const task: ReturnTask = { source, id, title, labels: [...labels] };
    const unfit = closed ? `${source} ${id} is closed` : stageProblem(task);
    if (unfit !== null) {
        return refused(unfit, task);
    }
    const receipt = receiptPath(dir);
    return (await doesFileExist(receipt))
        ? { ok: true, value: { tracker, record, dir, task, bug, wait: dependencies.wait } }
        : refused(
              `${FROM} attempt ${record.id} has no persistence receipt at ${receipt}; run persist mode first with --apply --persist ${record.id}, so the reason for the return is on the task before it moves`,
              task,
          );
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

async function moveLabels(returning: Returning): Promise<TrackerResult<string[]>> {
    const added = await addGrillMe(returning);
    return added.ok ? removeProposal(returning, added.value) : added;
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
    const read = await readUntil(readLabels, (labels) => areSameLabels(labels, expected), wait);
    if (!read.ok || areSameLabels(read.value, expected)) {
        return read;
    }
    return {
        ok: false,
        error: `${READ_BACK_MISMATCH}: before ${list(task.labels)}, expected ${list(expected)} → after ${list(read.value)} (${READ_BACK_TRIES})`,
    };
}

function areSameLabels(labels: readonly string[], expected: readonly string[]): boolean {
    const found = new Set(labels);
    const wanted = new Set(expected);
    return found.size === wanted.size && wanted.isSubsetOf(found);
}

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
    return task === null
        ? "task: unreadable"
        : `task: ${task.source} ${task.id} → "${task.title}" → labels ${list(task.labels)}`;
}
