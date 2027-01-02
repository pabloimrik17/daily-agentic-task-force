// Discard mode for an attempt that another host holds: that host discards it, and its pointer here
// is closed.

import { existsSync } from "node:fs";

import { blankDiscard, type DiscardReport, type ToldDiscard } from "../attempts/discard.ts";
import {
    doesHoldTask,
    isTaskRecord,
    parseAttemptId,
    parseTaskRef,
    taskKey,
    type AttemptId,
} from "../attempts/record.ts";
import { attemptDir, listRecords, recordPath } from "../attempts/state.ts";
import { HOST_REQUEST_SCHEMA, type DiscardAnswer } from "../hosts/request.ts";
import { askFor, pushAfter, type Asking, type HostedReport } from "./ask-for.ts";
import { openPointers, readPointers, updatePointer, type Pointer } from "./pointers.ts";

interface Named {
    id: AttemptId | null; // null when the reference is a task
    task: { source: string; id: string };
}

const messageOf = (error: unknown) => (Error.isError(error) ? error.message : String(error));

function parseNamed(reference: string): Named | null {
    const attempt = parseAttemptId(reference);
    if (attempt !== null) {
        return { id: attempt.id, task: attempt.task };
    }
    const task = parseTaskRef(reference);
    return task === null ? null : { id: null, task };
}

function doesNamePointer({ id, task }: Named, pointer: Pointer): boolean {
    return id === null
        ? pointer.task.source === task.source && pointer.task.id === task.id
        : pointer.attempt === id;
}

const placeOf = ({ attempt, stage, host }: Pointer) =>
    `${attempt ?? `a launch of ${stage} whose attempt is not known yet`} on ${host}`;

// Why an attempt id that no open pointer names is a host's all the same; null when the discard is
// this machine's own. An unanswered launch has no known attempt, so the id is never taken for it.
function notHere(reference: string, pointers: readonly Pointer[], state: string): string | null {
    const named = parseAttemptId(reference);
    // Ids can repeat across hosts, so a record of this machine wins.
    if (named === null || existsSync(recordPath(attemptDir(state, named.id)))) {
        return null;
    }
    const { id, task, stage } = named;
    const ended = pointers.find((pointer) => pointer.attempt === id);
    if (ended !== undefined) {
        return `attempt ${id} is on ${ended.host}`;
    }
    const unanswered = openPointers(pointers).find(
        (pointer) =>
            pointer.attempt === null &&
            pointer.stage === stage &&
            doesNamePointer({ id: null, task }, pointer),
    );
    if (unanswered === undefined) {
        return null;
    }
    const key = taskKey(task.source, task.id);
    return `the launch of ${key} ${stage} on ${unanswered.host} has no answer yet; --discard ${key} discards it`;
}

// null when the discard is this machine's own. Called with the run lock held, since the loop's
// iteration writes the pointers too.
export async function discardOnHost(
    reference: string,
    shouldReleaseWorkspace: boolean,
    asking: Asking,
    startedAt: Date,
): Promise<HostedReport<ToldDiscard> | null> {
    const { state } = asking;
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
    const pointers = openPointers(read.value).filter((pointer) => doesNamePointer(named, pointer));
    const [pointer] = pointers;
    if (pointer === undefined) {
        const reason = notHere(reference, read.value, state);
        return reason === null ? null : refused([reason]);
    }
    let local: AttemptId[];
    try {
        local = (await listRecords(state))
            .filter((record) => isTaskRecord(record, pointer.task) && doesHoldTask(record))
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
    return askDiscard(pointer, shouldReleaseWorkspace, asking, startedAt);
}

const noneOpen = (host: string) =>
    `${host} has no such open attempt; the loop's next iteration settles it here`;

// The repeat names the attempt: by then the task may have a new one.
function mayBeDone({ host, attempt }: Pointer, shouldReleaseWorkspace: boolean): string {
    const what = `${host} may have discarded it all the same, so what was removed is not known: the loop's next iteration settles it here`;
    const release = shouldReleaseWorkspace ? " --release-workspace" : "";
    return attempt === null
        ? what
        : `${what}; to repeat it: --apply --discard ${attempt}${release}`;
}

const settle = async (
    state: string,
    pointer: Pointer,
    { session, report }: Extract<DiscardAnswer, { outcome: "reported" }>,
): Promise<DiscardReport> => {
    if (report.outcome === "advance") {
        return close(state, pointer, session, report);
    }
    // The pointer stays open: the attempt may have ended there all the same, which the loop's next
    // iteration learns. A report that names no attempt found none to discard.
    return report.attempt === null && report.config?.error === undefined
        ? { ...report, reasons: [...report.reasons, noneOpen(pointer.host)] }
        : report;
};

async function askDiscard(
    pointer: Pointer,
    shouldReleaseWorkspace: boolean,
    asking: Asking,
    startedAt: Date,
): Promise<HostedReport<ToldDiscard>> {
    const { host, launch, attempt, task } = pointer;
    const undone = (reasons: string[]): DiscardReport => ({
        ...blankDiscard(startedAt),
        attempt,
        task: { source: task.source, id: task.id },
        reasons,
    });
    const asked = await askFor(asking.ask, host, {
        schema: HOST_REQUEST_SCHEMA,
        op: "discard",
        launch,
        releaseWorkspace: shouldReleaseWorkspace,
    });
    if (!asked.ok) {
        const report = undone(asked.reasons);
        const reasons = [...asked.reasons, mayBeDone(pointer, shouldReleaseWorkspace)];
        return { host, report: asked.mayHaveDone ? { ...report, removed: null, reasons } : report };
    }
    const { answer } = asked;
    const report =
        answer.outcome === "busy"
            ? undone([`${host} is busy: another run holds its run lock`])
            : await settle(asking.state, pointer, answer);
    return { host, report, ...(await pushAfter(host, answer, asking)) };
}

// The attempt is discarded whether or not the pointer can be written, so a failure is a note.
async function close(
    state: string,
    { launch }: Pointer,
    hasSession: boolean,
    report: DiscardReport,
): Promise<DiscardReport> {
    const { attempt } = report;
    try {
        await updatePointer(state, launch, {
            ...(attempt !== null && { attempt }),
            ...(hasSession && { session: true }),
            state: "discarded",
            open: false,
        });
        return report;
    } catch (error) {
        const note = `the pointer to the attempt is still open: ${messageOf(error)}`;
        return { ...report, notes: [...report.notes, note] };
    }
}
