// The session recommendation a launch uses (design D6 and D8 of recommend-next-session-model-and-
// effort; spec session-recommendation, "Which recommendation a launch uses"): the newest one of the
// task for the stage it launches, among those persist mode saved.

import { stat } from "node:fs/promises";
import { basename } from "node:path";

import { ADVICE_REASON_MAX, normaliseReason } from "../sessions/advice.ts";
import { parseRecommendation, recommendableStages } from "../sessions/recommendation.ts";
import type { StageId } from "../stages/stage.ts";
import { type AttemptId, type AttemptRecord, isTaskRecord, type TaskRef } from "./record.ts";
import { attemptDir, readRegularFile, receiptPath, recommendationPath } from "./state.ts";

const RECEIVED_SCHEMA = "autonomous.received-recommendation.v1";

// What the report shows and the launched attempt keeps.
export interface KeptRecommendation {
    from: AttemptId; // the attempt that left it
    model: string;
    effort: string;
    reason: string;
}

export type ReceivedRecommendation = KeptRecommendation & { leftBy: StageId };

// `fault` is why the lookup ended without one, for the advice's input errors; null when there was
// none to use.
export interface Lookup {
    recommendation: ReceivedRecommendation | null;
    fault: string | null;
}

export const NO_RECOMMENDATION: Lookup = { recommendation: null, fault: null };

// One line without control characters, cut as the judgement's reason is: a parser's fault quotes
// what the file holds.
function lookupFault(text: string): string {
    return normaliseReason(text, ADVICE_REASON_MAX);
}

type Settled<T> = { found: true; value: T } | { found: false; error: string | null };

// `error` is null when the file does not exist. It gives the error's code alone, since the message
// holds the absolute path.
async function settle<T>(read: Promise<T>): Promise<Settled<T>> {
    try {
        return { found: true, value: await read };
    } catch (error) {
        const { code } = error as NodeJS.ErrnoException;
        return { found: false, error: code === "ENOENT" ? null : (code ?? "unknown error") };
    }
}

function launchedAt(record: AttemptRecord): number {
    return Date.parse(record.history[0]?.at ?? "") || 0;
}

// From the last launched to the first, by the record's first state; a tie by attempt number.
function newestFirst(a: AttemptRecord, b: AttemptRecord): number {
    return launchedAt(b) - launchedAt(a) || b.attempt - a.attempt;
}

// Null when the attempt left no recommendation that counts for `stage`, so the walk goes on.
async function lookIn(
    state: string,
    record: AttemptRecord,
    stage: StageId,
): Promise<Lookup | null> {
    const dir = attemptDir(state, record.id);
    const fault = (file: string, why: string): Lookup => ({
        recommendation: null,
        fault: lookupFault(
            `the recommendation of ${record.id} is not used: ${basename(file)} ${why}`,
        ),
    });
    const receipt = await settle(stat(receiptPath(dir)));
    if (!receipt.found && receipt.error === null) {
        return null;
    }
    const file = recommendationPath(dir);
    const text = await settle(readRegularFile(file));
    if (!text.found) {
        return text.error === null ? null : fault(file, `cannot be read (${text.error})`);
    }
    const parsed = parseRecommendation(text.value, record.stage);
    if (!parsed.ok) {
        return fault(file, `is invalid: ${parsed.faults.join("; ")}`);
    }
    const { stage: madeFor, model, effort, reason } = parsed.value;
    if (madeFor !== stage) {
        return null;
    }
    // Nobody can tell whether it was saved, so an older one must not pass for the newest.
    if (!receipt.found) {
        return fault(receiptPath(dir), `cannot be read (${receipt.error})`);
    }
    return {
        recommendation: { from: record.id, leftBy: record.stage, model, effort, reason },
        fault: null,
    };
}

// An attempt's state does not matter: a blocked one is discarded before its retry, which needs its
// recommendation. One whose stage cannot recommend for `stage` is passed over unread.
export async function findRecommendation(
    state: string,
    records: readonly AttemptRecord[],
    task: TaskRef,
    stage: StageId,
): Promise<Lookup> {
    const candidates = records
        .filter(
            (record) =>
                isTaskRecord(record, task) && recommendableStages(record.stage).includes(stage),
        )
        .sort(newestFirst);
    for (const record of candidates) {
        const found = await lookIn(state, record, stage);
        if (found !== null) {
            return found;
        }
    }
    return NO_RECOMMENDATION;
}

export function keptRecommendation(
    received: ReceivedRecommendation | null,
): KeptRecommendation | null {
    if (received === null) {
        return null;
    }
    const { from, model, effort, reason } = received;
    return { from, model, effort, reason };
}

// The content of `received-recommendation.json`. Nothing reads it yet.
export function receivedFile(kept: KeptRecommendation): KeptRecommendation & { schema: string } {
    return { schema: RECEIVED_SCHEMA, ...kept };
}
