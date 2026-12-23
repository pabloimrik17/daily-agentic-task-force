// The record of unpushed answers (spec triage-sync, "Record of unpushed answers"; design D5): a
// file in the state directory that says answer mode saved a triage answer to a Beads task since
// the triage phase started. The rounds of a phase are separate processes, so this is how the
// triage push learns there is something to push. Only the file's existence counts, never its text.

import { access, rm } from "node:fs/promises";
import { join } from "node:path";

import { writeJsonAtomic } from "../attempts/state.ts";
import type { AnswerRecord } from "../runner.ts";
import { parseQuestionId } from "./question-id.ts";

const UNPUSHED_FILE = "triage-unpushed.json";

function unpushedPath(state: string): string {
    return join(state, UNPUSHED_FILE);
}

export async function setUnpushed(state: string, at: Date): Promise<void> {
    return writeJsonAtomic(unpushedPath(state), {
        schema: "autonomous.triage-unpushed.v1",
        at: at.toISOString(),
    });
}

export async function clearUnpushed(state: string): Promise<void> {
    return rm(unpushedPath(state), { force: true });
}

export async function hasUnpushed(state: string): Promise<boolean> {
    try {
        await access(unpushedPath(state));
        return true;
    } catch (error) {
        // Only a missing file means no record: a state directory that cannot be read may hold one.
        if ((error as NodeJS.ErrnoException).code === "ENOENT") {
            return false;
        }
        throw error;
    }
}

// A transition answer or an answer to another source never counts: the push is for what the
// label triage wrote to the Beads database.
function hasAppliedBeadsAnswer(records: readonly AnswerRecord[]): boolean {
    return records.some((record) => {
        const parsed = parseQuestionId(record.id);
        return parsed.ok && parsed.target.source === "beads" && record.status === "applied";
    });
}

// The answers are applied whether or not the record can be written, so a failed write only
// warns: the answers then wait for the next push of any kind, as after an interrupted phase.
export async function recordUnpushedAnswers(
    records: readonly AnswerRecord[],
    state: string,
    at: Date,
    warn: (text: string) => void,
): Promise<void> {
    if (!hasAppliedBeadsAnswer(records)) {
        return;
    }
    try {
        await setUnpushed(state, at);
    } catch (error) {
        warn(
            `could not record the Beads answers as unpushed: ${Error.isError(error) ? error.message : String(error)}; the answers are saved on this machine only and will not be pushed by this phase's push (they go out with the next push of any kind); another machine may ask the same questions`,
        );
    }
}
