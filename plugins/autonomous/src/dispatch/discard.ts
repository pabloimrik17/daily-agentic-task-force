// Discard mode for an attempt that another host holds: that host discards it, and its pointer here
// is closed.

import { blankDiscard, type DiscardReport } from "../attempts/discard.ts";
import {
    type AttemptId,
    holdsTask,
    isTaskRecord,
    parseAttemptId,
    parseTaskRef,
} from "../attempts/record.ts";
import { listRecords } from "../attempts/state.ts";
import { HOST_REQUEST_SCHEMA } from "../hosts/request.ts";
import { askFor, type Asking, type HostedReport } from "./ask-for.ts";
import { openPointers, type Pointer, readPointers, updatePointer } from "./pointers.ts";

interface Named {
    id: AttemptId | null; // null when the reference is a task
    task: { source: string; id: string };
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

function parseNamed(reference: string): Named | null {
    const attempt = parseAttemptId(reference);
    if (attempt !== null) {
        return { id: attempt.id, task: attempt.task };
    }
    const task = parseTaskRef(reference);
    return task === null ? null : { id: null, task };
}

function names({ id, task }: Named, pointer: Pointer): boolean {
    return id === null
        ? pointer.task.source === task.source && pointer.task.id === task.id
        : pointer.attempt === id;
}

const placeOf = ({ attempt, stage, host }: Pointer) =>
    `${attempt ?? `a launch of ${stage} whose attempt is not known yet`} on ${host}`;

// null when no open pointer is named: the discard is this machine's own. Called with the run lock
// held, since the loop's iteration writes the pointers too.
export async function discardOnHost(
    reference: string,
    releaseWorkspace: boolean,
    { state, ask }: Asking,
    startedAt: Date,
): Promise<HostedReport<DiscardReport> | null> {
    const named = parseNamed(reference);
    if (named === null) {
        return null;
    }
    const refused = (reasons: string[], found: AttemptId[] = []) => ({
        host: null,
        report: { ...blankDiscard(startedAt), found, reasons },
    });
    const read = await readPointers(state);
    if (!read.ok) {
        return refused([read.error]);
    }
    const pointers = openPointers(read.value).filter((pointer) => names(named, pointer));
    const [pointer] = pointers;
    if (pointer === undefined) {
        return null;
    }
    let local: AttemptId[];
    try {
        local = (await listRecords(state))
            .filter((record) => isTaskRecord(record, pointer.task) && holdsTask(record))
            .map((record) => record.id)
            .filter((id) => named.id === null || id === named.id);
    } catch (error) {
        return refused([messageOf(error)]);
    }
    const count = local.length + pointers.length;
    if (count > 1) {
        const places = [...local.map((id) => `${id} on this machine`), ...pointers.map(placeOf)];
        const remote = pointers.flatMap(({ attempt }) => (attempt === null ? [] : [attempt]));
        return refused(
            [`${count} open attempts of ${reference}: ${places.join(", ")}`],
            [...local, ...remote],
        );
    }
    const report = await askDiscard(pointer, releaseWorkspace, { state, ask }, startedAt);
    return { host: pointer.host, report };
}

const noneOpen = (host: string) =>
    `${host} has no such open attempt; the loop's next iteration settles it here`;

async function askDiscard(
    pointer: Pointer,
    releaseWorkspace: boolean,
    { state, ask }: Asking,
    startedAt: Date,
): Promise<DiscardReport> {
    const { host, launch, attempt, task } = pointer;
    const undone = (reasons: string[]): DiscardReport => ({
        ...blankDiscard(startedAt),
        attempt,
        task: { source: task.source, id: task.id },
        reasons,
    });
    const asked = await askFor(ask, host, {
        schema: HOST_REQUEST_SCHEMA,
        op: "discard",
        launch,
        releaseWorkspace,
    });
    if (!asked.ok) {
        return undone(asked.reasons);
    }
    const { answer } = asked;
    if (answer.outcome === "busy") {
        return undone([`${host} is busy: another run holds its run lock`]);
    }
    const { report } = answer;
    if (report.outcome === "advance") {
        return close(state, pointer, answer.session, report);
    }
    // The pointer stays open: the attempt may have ended there all the same, which the loop's next
    // iteration learns. A report that names no attempt found none to discard.
    return report.attempt === null && report.config?.error === undefined
        ? { ...report, reasons: [...report.reasons, noneOpen(host)] }
        : report;
}

// The attempt is discarded whether or not the pointer can be written, so a failure is a note.
async function close(
    state: string,
    { launch }: Pointer,
    session: boolean,
    report: DiscardReport,
): Promise<DiscardReport> {
    const { attempt } = report;
    try {
        await updatePointer(state, launch, {
            ...(attempt === null ? {} : { attempt }),
            ...(session ? { session: true } : {}),
            state: "discarded",
            open: false,
        });
        return report;
    } catch (error) {
        const note = `the pointer to the attempt is still open: ${messageOf(error)}`;
        return { ...report, notes: [...report.notes, note] };
    }
}
