import type { AutonomousConfig } from "../config.ts";
import { openPointers, readPointers } from "../dispatch/pointers.ts";
import type { Result } from "../result.ts";
import { doesHoldTask, type AttemptId, type AttemptRecord } from "./record.ts";
import { attemptDir, readRecord, recordPath } from "./state.ts";

export interface OpenAttempt {
    record: AttemptRecord;
    dir: string;
}

const messageOf = (error: unknown) => (Error.isError(error) ? error.message : String(error));

// `error`, unless only another host holds the attempt. Ids can repeat across hosts, so a pointer
// that is closed says nothing of an attempt that this machine has a record of.
async function notHeld(
    state: string,
    attempt: AttemptId,
    error: string,
    isRecorded: boolean,
): Promise<{ ok: false; error: string }> {
    const read = await readPointers(state);
    if (!read.ok) {
        return { ok: false, error: `${error}; ${read.error}` };
    }
    const named = read.value.filter((pointer) => pointer.attempt === attempt);
    const pointer = openPointers(named)[0] ?? (isRecorded ? undefined : named[0]);
    return {
        ok: false,
        error: pointer === undefined ? error : `attempt ${attempt} is on ${pointer.host}`,
    };
}

export async function readOpenAttempt(
    state: string,
    attempt: AttemptId,
    config: AutonomousConfig,
): Promise<Result<OpenAttempt>> {
    const dir = attemptDir(state, attempt);
    let record: AttemptRecord;
    try {
        record = await readRecord(recordPath(dir));
    } catch (error) {
        const isMissing = (error as { cause?: NodeJS.ErrnoException }).cause?.code === "ENOENT";
        return isMissing
            ? notHeld(
                  state,
                  attempt,
                  `unknown attempt ${attempt}: no record at ${recordPath(dir)}`,
                  false,
              )
            : { ok: false, error: messageOf(error) };
    }
    if (!doesHoldTask(record)) {
        return notHeld(state, attempt, `attempt ${record.id} is ${record.state}, not open`, true);
    }
    const { source } = record.task;
    return config.sources[source].enabled
        ? { ok: true, value: { record, dir } }
        : { ok: false, error: `${source} is not enabled` };
}
