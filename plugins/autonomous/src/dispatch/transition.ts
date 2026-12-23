// Transition mode and the answer to its question for a task whose attempts are on another host:
// that host carries both out.

import type { AnswerHandler } from "../answer-mode.ts";
import type { Answer } from "../args.ts";
import { isTaskRecord, type TaskRef } from "../attempts/record.ts";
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
    const asked = await askFor(ask, host.value, {
        schema: HOST_REQUEST_SCHEMA,
        op: "transition",
        action: "leave",
        task: { source: ref.source, id: ref.id },
        from: from ?? null,
    });
    const report =
        asked.ok && asked.answer.action === "leave"
            ? asked.answer.report
            : { ...blankTransition(startedAt), reasons: asked.ok ? [] : asked.reasons };
    return { host: host.value, report };
}

// The question's id names the task, and so the host that asked it.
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
    const parsed = parseTransitionId(answer.id);
    if (!parsed.ok) {
        return null;
    }
    const failed = (detail: string): AnswerRecord => ({
        id: answer.id,
        labels: [...answer.values],
        status: "failed",
        detail,
    });
    const host = await otherHost(parsed.ref, state);
    if (!host.ok) {
        return failed(host.error);
    }
    if (host.value === null) {
        return null;
    }
    const asked = await askFor(ask, host.value, {
        schema: HOST_REQUEST_SCHEMA,
        op: "transition",
        action: "answer",
        answer,
    });
    if (!asked.ok) {
        return failed(asked.reasons.join("; "));
    }
    const report = asked.answer.action === "answer" ? asked.answer.report : null;
    const record = report?.answers.find(({ id }) => id === answer.id);
    return record === undefined
        ? failed(`${host.value}: ${report?.config?.error ?? "it says nothing of this answer"}`)
        : { ...record, detail: `${host.value}: ${record.detail}` };
}
