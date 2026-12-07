// Close mode (spec autonomous-run, "Close mode", "Close preconditions"; design D5 of
// add-obsolescence-check). Only a grill closes a task, and only after the human confirms it in
// the session. The comment goes first, so a close that fails leaves the reason on the task; a
// rerun finds the comment by its first line, posts nothing twice and retries the close. It writes
// one file beside the attempt record and never the record, so it takes no run lock.

import { writeFile } from "node:fs/promises";
import { join } from "node:path";

import type { CloseAs } from "../args.ts";
import { readOpenAttempt } from "../attempts/open.ts";
import { type AttemptRecord, parseAttemptId } from "../attempts/record.ts";
import type { AutonomousConfig } from "../config.ts";
import type { Tracker, TrackerTask, Trackers } from "../label-triage/trackers/tracker.ts";
import { READ_BACK_TRIES, readUntil } from "../read-back.ts";
import {
    blankClose,
    closeHeader,
    type CloseReport,
    type CloseRequest,
    type CloseTaskRead,
} from "./report.ts";

// Not persist mode's comment.md, which the same grill-me attempt directory already holds.
const COMMENT_FILE = "close-comment.md";

const STAGE = "grill-me";

export interface CloseDeps {
    config: AutonomousConfig;
    trackers: Trackers;
    state: string; // where the attempt is read and the comment's file is written, without the run lock
}

interface Closing {
    request: CloseRequest;
    record: AttemptRecord;
    dir: string;
    tracker: Tracker;
    task: TrackerTask; // as last read
    commented: boolean; // the task already holds this attempt's close comment
    report: CloseReport;
}

type Checked = { ok: true; closing: Closing } | { ok: false; reason: string };

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

const OTHER: Readonly<Record<CloseAs, CloseAs>> = { done: "cancelled", cancelled: "done" };

export async function runClose(
    request: CloseRequest,
    deps: CloseDeps,
    startedAt: Date,
): Promise<CloseReport> {
    const report = blankClose(request, startedAt);
    const checked = await check(request, deps, report);
    if (!checked.ok) {
        return { ...report, reasons: [checked.reason] };
    }
    const { closing } = checked;
    const failure = (await saveComment(closing)) ?? (await closeTask(closing));
    if (failure !== null) {
        report.reasons.push(failure);
        return report;
    }
    report.outcome = "advance";
    return report;
}

// Spec autonomous-run, "Close preconditions": nothing is written before every one holds.
async function check(
    request: CloseRequest,
    deps: CloseDeps,
    report: CloseReport,
): Promise<Checked> {
    const stage = parseAttemptId(request.attempt)?.stage;
    if (stage !== STAGE) {
        return {
            ok: false,
            reason: `attempt ${request.attempt} is a ${stage ?? "malformed"} attempt: only a grill closes a task, so close mode takes only ${STAGE} attempts`,
        };
    }
    const found = await readOpenAttempt(deps.state, request.attempt, deps.config);
    if (!found.ok) {
        return { ok: false, reason: found.error };
    }
    const { record, dir } = found.value;
    const tracker = deps.trackers[record.task.source];
    const read = await tracker.readTask(record.task.id);
    if (!read.ok) {
        return { ok: false, reason: read.error };
    }
    report.task = taskOf(read.value);
    const closing = { request, record, dir, tracker, task: read.value, commented: false, report };
    const refused = refuseTask(closing) ?? (await readCloseComments(closing));
    return refused === null ? { ok: true, closing } : { ok: false, reason: refused };
}

function taskOf({ source, id, title, labels }: TrackerTask): CloseTaskRead {
    return { source, id, title, labels: [...labels] };
}

function refuseTask({ record, task }: Closing): string | null {
    if (task.labels.includes(STAGE)) {
        return null;
    }
    const carries = task.labels.length === 0 ? "no labels" : task.labels.join(", ");
    return `${record.task.source} ${record.task.id} does not carry ${STAGE} (it carries ${carries}): close mode closes only a task in ${STAGE}`;
}

function firstLine(body: string): string {
    return body.trimStart().split("\n", 1)[0]?.trimEnd() ?? "";
}

function hasHeader(comments: readonly string[], header: string): boolean {
    return comments.some((body) => firstLine(body) === header);
}

// One attempt never records two outcomes; its own outcome already recorded posts nothing.
async function readCloseComments(closing: Closing): Promise<string | null> {
    const { request, record, tracker } = closing;
    const listed = await tracker.readComments(record.task.id);
    if (!listed.ok) {
        return listed.error;
    }
    const other = OTHER[request.as];
    if (hasHeader(listed.value, closeHeader(request.attempt, other))) {
        return `${record.task.source} ${record.task.id} already has the comment closing it as ${other} for attempt ${request.attempt}: one attempt records one outcome, not ${request.as} as well`;
    }
    closing.commented = hasHeader(listed.value, closeHeader(request.attempt, request.as));
    return null;
}

async function saveComment(closing: Closing): Promise<string | null> {
    if (closing.commented) {
        closing.report.comment.written = "existing";
        closing.report.comment.readBack = true;
        return null;
    }
    return (await postComment(closing)) ?? (await confirmComment(closing));
}

async function postComment({ record, dir, tracker, report }: Closing): Promise<string | null> {
    const file = join(dir, COMMENT_FILE);
    try {
        await writeFile(file, report.comment.text);
    } catch (error) {
        return `cannot write ${file}: ${messageOf(error)}`;
    }
    const added = await tracker.addComment(record.task.id, file);
    if (!added.ok) {
        return added.error;
    }
    report.comment.written = "posted";
    return null;
}

async function confirmComment({
    request,
    record,
    tracker,
    report,
}: Closing): Promise<string | null> {
    const header = closeHeader(request.attempt, request.as);
    const back = await readUntil(
        () => tracker.readComments(record.task.id),
        (comments) => hasHeader(comments, header),
    );
    if (!back.ok) {
        return back.error;
    }
    if (!hasHeader(back.value, header)) {
        return `${record.task.source} ${record.task.id}: the comment headed "${header}" was not found when read back (${READ_BACK_TRIES})`;
    }
    report.comment.readBack = true;
    return null;
}

// A task someone already closed is not closed again, whichever way they closed it.
async function closeTask(closing: Closing): Promise<string | null> {
    const { request, record, tracker, report } = closing;
    const read = await tracker.readTask(record.task.id);
    if (!read.ok) {
        return read.error;
    }
    closing.task = read.value;
    report.task = taskOf(read.value);
    const refused = refuseTask(closing);
    if (refused !== null) {
        return refused;
    }
    if (read.value.closed) {
        report.closed = { written: "already-closed", readBack: true };
        return null;
    }
    const { id } = record.task;
    const closed =
        request.as === "done"
            ? await tracker.closeTask(id)
            : await tracker.cancelTask(id, request.reason);
    if (!closed.ok) {
        return closed.error;
    }
    report.closed.written = "closed";
    return confirmClosed(closing);
}

async function confirmClosed({ record, tracker, report }: Closing): Promise<string | null> {
    const back = await readUntil(
        () => tracker.readTask(record.task.id),
        (read) => read.closed,
    );
    if (!back.ok) {
        return back.error;
    }
    report.task = taskOf(back.value);
    if (!back.value.closed) {
        return `${record.task.source} ${record.task.id} does not read as closed after the close (${READ_BACK_TRIES})`;
    }
    report.closed.readBack = true;
    return null;
}
