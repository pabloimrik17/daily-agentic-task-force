// Answers to the transition question (spec autonomous-run, "Transition answers"); the
// transition itself is ./apply.ts, the merge ../merge/apply.ts. The task is read again: its stage
// says which transition the answer is for.

import type { Answer } from "../args.ts";
import type { AnswerHandler } from "../answer-mode.ts";
import type { TaskRef } from "../attempts/record.ts";
import { isAutonomyLabel, isStageLabel } from "../label-contract/contract.ts";
import type { AutonomousConfig, MergeMethod } from "../config.ts";
import type { Tracker } from "../label-triage/trackers/tracker.ts";
import { answerMerge } from "../merge/apply.ts";
import { isMergeAnswer, LATER } from "../merge/value.ts";
import type { Wait } from "../read-back.ts";
import type { AnswerContext, AnswerRecord } from "../runner.ts";
import { applyTransition, list, type Settlement } from "./apply.ts";
import { guardsOnLeaving, type GuardTools } from "./guards.ts";
import { parseTransitionId, TRANSITION } from "./mode.ts";
import {
    APPROVAL_VALUES,
    AUTONOMY_OPTIONS,
    doesRowAccept,
    rowOf,
    stageAutonomy,
    type StageRow,
    type TransitionStage,
} from "./table.ts";
import { awaitedDetails } from "./receipt.ts";
import { recordTransition } from "./transitioned.ts";

const VALUES: readonly string[] = [...AUTONOMY_OPTIONS, ...APPROVAL_VALUES];

const INVALID_VALUE = `invalid for the transition: expected one of ${VALUES.join(", ")}, merge@<head>, ${LATER}`;

// Only the merge question's values answer a task in ready-to-merge, whatever another stage takes.
const INVALID_MERGE = `invalid for the merge: expected merge@<head> or ${LATER}`;

// The merge's values answer the stage after wrap-up, not wrap-up itself.
const INVALID_WRAP_UP = "invalid for wrap-up: expected ready-to-merge";

interface Handling {
    state: string;
    wait: Wait | undefined;
    now: () => Date;
    tools: GuardTools;
}

interface Routing extends Handling {
    tracker: Tracker;
    ref: TaskRef;
    before: string[];
    bug: boolean;
    value: string;
    method: MergeMethod;
    config: AutonomousConfig;
}

interface Answering extends Routing {
    row: StageRow;
}

export function transitionHandler(
    state: string,
    tools: GuardTools,
    wait?: Wait,
    now: () => Date = () => new Date(),
): AnswerHandler {
    return {
        id: TRANSITION,
        async answer(answers: readonly Answer[], ctx: AnswerContext): Promise<AnswerRecord[]> {
            const records: AnswerRecord[] = [];
            for (const answer of answers) {
                const { status, detail } = await settle(answer, ctx, { state, tools, wait, now });
                records.push({ id: answer.id, labels: [...answer.values], status, detail });
            }
            return records;
        },
    };
}

async function settle(answer: Answer, ctx: AnswerContext, handling: Handling): Promise<Settlement> {
    const parsed = parseTransitionId(answer.id);
    if (!parsed.ok) {
        return { status: "rejected", detail: parsed.error };
    }
    const value = answeredValue(answer.values);
    if (value === null) {
        return { status: "rejected", detail: INVALID_VALUE };
    }
    const { ref } = parsed;
    if (!ctx.config.sources[ref.source].enabled) {
        return { status: "rejected", detail: `${ref.source} is not enabled` };
    }
    const tracker = ctx.trackers[ref.source];
    const read = await tracker.readTask(ref.id);
    if (!read.ok) {
        return { status: "failed", detail: read.error };
    }
    const before = [...read.value.labels];
    return route({
        tracker,
        ref,
        before,
        bug: read.value.bug,
        value,
        method: ctx.config.merge.method,
        config: ctx.config,
        ...handling,
    });
}

// A merge value answers only the merge question, and only its values answer a task in ready-to-merge.
function invalidFor(from: TransitionStage, value: string): string | null {
    if (from === "ready-to-merge") {
        return isMergeAnswer(value) ? null : INVALID_MERGE;
    }
    return from === "wrap-up" && isMergeAnswer(value) ? INVALID_WRAP_UP : null;
}

function route(routing: Routing): Promise<Settlement> | Settlement {
    const { ref, before, value, config } = routing;
    const row = rowOf(before);
    const invalid = row === null ? null : invalidFor(row.from, value);
    if (invalid !== null) {
        return { status: "rejected", detail: invalid };
    }
    if (row === null || !doesRowAccept(row, value)) {
        return { status: "skipped", detail: `already moved on: stage ${list(stageOf(before))}` };
    }
    return row.asks === "merge"
        ? answerMerge({ ...routing, aliases: config.sources[ref.source].aliases })
        : transition({ ...routing, row });
}

async function transition(answering: Answering): Promise<Settlement> {
    const { tracker, ref, row, before, bug, value, state, wait, tools, config } = answering;
    const awaited = await awaitedDetails(state, ref, row.from);
    if (!awaited.ok) {
        return { status: "failed", detail: awaited.error };
    }
    if (awaited.value !== null) {
        return { status: "rejected", detail: awaited.value };
    }
    const refused = await refusal(answering);
    if (refused !== null) {
        return { status: "rejected", detail: refused };
    }
    const autonomy = isAutonomyLabel(value) ? value : undefined;
    const settled = await applyTransition({
        tracker,
        ref,
        row,
        before,
        bug,
        autonomy,
        wait,
        state,
        tools,
        config,
    });
    return leaveRecord(settled, answering);
}

// A task in a stage left on approval whose autonomy is missing or in conflict is not
// transitioned, whoever asks; nor is one whose work is unfinished, which the workspace may have
// become since the question was asked.
async function refusal({ ref, row, before, state, tools }: Answering): Promise<string | null> {
    if (row.asks !== "approval") {
        return null;
    }
    const autonomy = stageAutonomy(ref, before, row.from);
    if (!autonomy.ok) {
        return autonomy.error;
    }
    const unfinished = await guardsOnLeaving(row.from, ref, state, tools, autonomy.value);
    return unfinished.length === 0 ? null : `${row.from} is not finished: ${unfinished.join("; ")}`;
}

// A failure to list or write the record is the settlement's detail, never its status.
async function leaveRecord(settled: Settlement, answering: Answering): Promise<Settlement> {
    if (settled.status !== "applied") {
        return settled;
    }
    const { state, ref, row, value, now } = answering;
    const failure = await recordTransition({
        state,
        ref,
        from: row.from,
        answer: [value],
        by: "human",
        at: now(),
    });
    return failure === null ? settled : { ...settled, detail: `${settled.detail}; ${failure}` };
}

function answeredValue(values: readonly string[]): string | null {
    const [value] = values;
    const isValid = value !== undefined && (VALUES.includes(value) || isMergeAnswer(value));
    return values.length === 1 && isValid ? value : null;
}

const stageOf = (labels: readonly string[]) => labels.filter(isStageLabel);
