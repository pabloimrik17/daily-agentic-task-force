// Transition mode and the answer to its question for a task whose attempts are on another host:
// that host carries both out.

import type { AnswerHandler } from "../answer-mode.ts";
import type { Answer } from "../args.ts";
import { isTaskRecord, taskKey, type TaskRef } from "../attempts/record.ts";
import { listRecords } from "../attempts/state.ts";
import { HOST_REQUEST_SCHEMA } from "../hosts/request.ts";
import type { Result } from "../result.ts";
import type { AnswerRecord } from "../runner.ts";
import { blankTransition, parseTransitionId, type TransitionReport } from "../transition/mode.ts";
import type { TransitionStage } from "../transition/table.ts";
import { askFor, type Asking, type HostedReport } from "./ask-for.ts";
import { openPointers, readPointers, taskHost } from "./pointers.ts";

// null when the task is this machine's. The records are read only for a task that was dispatched.
async function otherHost(ref: TaskRef, state: string): Promise<Result<string | null>> {
    const read = await readPointers(state);
    if (!read.ok) {
        return read;
    }
    const pointers = read.value.filter(
        ({ task }) => task.source === ref.source && task.id === ref.id,
    );
    if (pointers.length === 0) {
        return { ok: true, value: null };
    }
    const [open] = openPointers(pointers);
    if (open !== undefined) {
        return { ok: true, value: open.host };
    }
    try {
        const records = (await listRecords(state)).filter((record) => isTaskRecord(record, ref));
        const host = taskHost(ref, records, pointers);
        return { ok: true, value: host?.kind === "host" ? host.label : null };
    } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
}

// The id of a question a host asked: `transition:<source>:<task>:<host>`. Task ids carry no `:`.
const HOSTS_QUESTION = /^(?<question>[^:]+:[^:]+:[^:]+):(?<host>.+)$/;

// A label is free text: `=` would end the id in `--answer`, `'` the quotes around it in a shell.
function inId(host: string): string {
    return host.replaceAll("%", "%25").replaceAll("=", "%3D").replaceAll("'", "%27");
}

// The question an id asks, and the host it names: undefined for none, null for one that does not
// decode.
function readId(id: string): { question: string; host: string | null | undefined } {
    const named = HOSTS_QUESTION.exec(id)?.groups;
    if (named?.question === undefined || named.host === undefined) {
        return { question: id, host: undefined };
    }
    try {
        return { question: named.question, host: decodeURIComponent(named.host) };
    } catch {
        return { question: named.question, host: null };
    }
}

// The answer finds the host in the id, when the pointers may no longer name it.
function namingHost(report: TransitionReport, host: string): TransitionReport {
    const { handoff } = report;
    if (handoff === undefined) {
        return report;
    }
    const questions = handoff.questions.map((asked) => ({
        ...asked,
        id: `${asked.id}:${inId(host)}`,
    }));
    return { ...report, handoff: { ...handoff, questions } };
}

// Repeated as typed, a transition that was done moves the task on from the stage it reached. The
// open attempt's stage is no help: a person may have put the task back in an earlier one.
function mayHaveMoved(host: string, ref: TaskRef, from: TransitionStage | undefined): string {
    const key = taskKey(ref.source, ref.id);
    const moved = `${host} may have moved ${key} all the same`;
    const repeat = `--apply --transition ${key} --from`;
    return from === undefined
        ? `${moved}: look at its stage label first, since there is nothing to repeat if it has already moved; if it has not: ${repeat} <the stage it was in before this command>`
        : `${moved}: repeat it only with the stage the task was in, which refuses a task that has moved: ${repeat} ${from}`;
}

// null when the transition is this machine's own.
export async function transitionOnHost(
    ref: TaskRef,
    from: TransitionStage | undefined,
    { state, ask }: Asking,
    startedAt: Date,
): Promise<HostedReport<TransitionReport> | null> {
    const host = await otherHost(ref, state);
    if (!host.ok) {
        return { host: null, report: { ...blankTransition(startedAt), reasons: [host.error] } };
    }
    if (host.value === null) {
        return null;
    }
    const label = host.value;
    const asked = await askFor(ask, label, {
        schema: HOST_REQUEST_SCHEMA,
        op: "transition",
        action: "leave",
        task: { source: ref.source, id: ref.id },
        from: from ?? null,
    });
    if (!asked.ok) {
        const warning = asked.mayHaveDone ? [mayHaveMoved(label, ref, from)] : [];
        const reasons = [...asked.reasons, ...warning];
        return { host: label, report: { ...blankTransition(startedAt), reasons } };
    }
    const report =
        asked.answer.action === "leave"
            ? namingHost(asked.answer.report, label)
            : blankTransition(startedAt);
    return { host: label, report };
}

// An answer goes to the host its id names; with none, to the host the task is on now.
export function answeringOnHost(local: AnswerHandler, asking: Asking): AnswerHandler {
    return {
        id: local.id,
        async answer(answers, ctx) {
            const records: AnswerRecord[] = [];
            for (const answer of answers) {
                const settled = await settleOnHost(answer, asking);
                records.push(...(settled === null ? await local.answer([answer], ctx) : [settled]));
            }
            return records;
        },
    };
}

async function settleOnHost(answer: Answer, { state, ask }: Asking): Promise<AnswerRecord | null> {
    const { question, host: named } = readId(answer.id);
    const parsed = parseTransitionId(question);
    if (!parsed.ok) {
        return null;
    }
    const unsent = (status: "failed" | "rejected", detail: string): AnswerRecord => ({
        id: answer.id,
        labels: [...answer.values],
        status,
        detail,
    });
    if (named === null) {
        return unsent("rejected", `malformed transition id ${answer.id}: its host does not decode`);
    }
    const host: Result<string | null> =
        named === undefined ? await otherHost(parsed.ref, state) : { ok: true, value: named };
    if (!host.ok) {
        return unsent("failed", host.error);
    }
    if (host.value === null) {
        return null;
    }
    const record = await answeredBy(host.value, { ...answer, id: question }, ask);
    return { ...record, id: answer.id };
}

async function answeredBy(host: string, answer: Answer, ask: Asking["ask"]): Promise<AnswerRecord> {
    const failed = (detail: string): AnswerRecord => ({
        id: answer.id,
        labels: [...answer.values],
        status: "failed",
        detail,
    });
    const asked = await askFor(ask, host, {
        schema: HOST_REQUEST_SCHEMA,
        op: "transition",
        action: "answer",
        answer,
    });
    if (!asked.ok) {
        // Each value answers one stage's question, so a repeated answer never moves a task on.
        const warning = `${host} may have applied it all the same: the same --answer can be given again, and leaves alone a task that has moved on`;
        return failed([...asked.reasons, ...(asked.mayHaveDone ? [warning] : [])].join("; "));
    }
    const report = asked.answer.action === "answer" ? asked.answer.report : null;
    const record = report?.answers.find(({ id }) => id === answer.id);
    return record === undefined
        ? failed(`${host}: ${report?.config?.error ?? "it says nothing of this answer"}`)
        : { ...record, detail: `${host}: ${record.detail}` };
}
