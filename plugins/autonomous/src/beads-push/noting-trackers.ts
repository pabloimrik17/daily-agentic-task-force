// Every mode gets its trackers through this wrapper, so a write to a Beads task that another machine
// reads is recorded as unpushed whichever mode makes it: a task that another machine's loop dispatched
// here, or one that this machine's loop dispatched to a host that holds it.

import { existsSync } from "node:fs";
import { readdir } from "node:fs/promises";
import path from "node:path";

import { ATTEMPT_NUMBER } from "../attempts/record.ts";
import { dispatchPath, readRecord, recordPath } from "../attempts/state.ts";
import { otherHost } from "../dispatch/pointers.ts";
import type {
    Tracker,
    TrackerFactory,
    TrackerResult,
    Trackers,
} from "../label-triage/trackers/tracker.ts";
import { STAGE_IDS } from "../stages/stage.ts";
import { noteUnpushed, noteWriting } from "./record.ts";

type Write = () => Promise<TrackerResult<void>>;
type Noting = (id: string, write: Write) => Promise<TrackerResult<void>>;

// Who reads the writes on the other machine: the loop that dispatched the task here, or its host.
export type Reader = "the loop" | "the task's host";

export interface NotingTrackers {
    trackers: TrackerFactory;
    wrote: () => boolean; // whether this process wrote to such a task
    reader: () => Reader; // of the last such write
}

const attemptsIn = async (directory: string): Promise<string[]> => {
    try {
        const names = await readdir(directory);
        return names
            .filter((name) => ATTEMPT_NUMBER.test(name))
            .map((name) => path.join(directory, name));
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") {
            return [];
        }
        throw error;
    }
};

// A record that cannot be read counts as dispatched when it has a dispatch file beside it: at worst
// one push carries nothing.
const hasDispatch = async (directory: string): Promise<boolean> => {
    try {
        const record = await readRecord(recordPath(directory));
        return record.dispatch !== undefined;
    } catch {
        return existsSync(recordPath(directory)) && existsSync(dispatchPath(directory));
    }
};

// Only this task's records are read: one of another task that cannot be read says nothing of it.
const isDispatched = async (state: string, id: string): Promise<boolean> => {
    const task = path.join(state, "attempts", "beads", id);
    const attempts = await Promise.all(
        STAGE_IDS.map(async (stage) => attemptsIn(path.join(task, stage))),
    );
    const dispatched = await Promise.all(
        attempts.flat().map(async (directory) => hasDispatch(directory)),
    );
    return dispatched.includes(true);
};

// Pointers that cannot be read count as a host that holds the task, and so do the attempt records, which
// are all read for a task with a pointer: at worst one push carries nothing.
const isHeldElsewhere = async (state: string, id: string): Promise<boolean> => {
    const host = await otherHost({ source: "beads", id }, state);
    return !host.ok || host.value !== null;
};

const readerOf = async (state: string, id: string): Promise<Reader | null> => {
    if (await isDispatched(state, id)) {
        return "the loop";
    }
    return (await isHeldElsewhere(state, id)) ? "the task's host" : null;
};

// The reader of the write that is noted; null when none waits for it.
const notedFor = async (state: string, id: string, now: () => Date): Promise<Reader | null> => {
    const reader = await readerOf(state, id);
    if (reader !== null) {
        await noteWriting(state, now());
    }
    return reader;
};

// The mark of the first note keeps a push from clearing it. This note has no mark, so the next push
// that succeeds clears the record. The write stands by now, so a note that cannot be made does not
// fail it.
const noteAgain = async (state: string, at: Date): Promise<void> => {
    try {
        await noteUnpushed(state, at);
    } catch {
        // The first note still counts, and a push can clear it once its mark has expired.
    }
};

const notingWrites = (tracker: Tracker, noting: Noting): Tracker => ({
    ...tracker,
    addLabel: async (id, label) => noting(id, async () => tracker.addLabel(id, label)),
    removeLabel: async (id, label) => noting(id, async () => tracker.removeLabel(id, label)),
    closeTask: async (id) => noting(id, async () => tracker.closeTask(id)),
    cancelTask: async (id, reason) => noting(id, async () => tracker.cancelTask(id, reason)),
    updateDescription: async (id, file) =>
        noting(id, async () => tracker.updateDescription(id, file)),
    addComment: async (id, file) => noting(id, async () => tracker.addComment(id, file)),
    writeState: async (id, state) => noting(id, async () => tracker.writeState(id, state)),
});

export const notingTrackers = (
    trackers: TrackerFactory,
    state: string,
    now: () => Date,
): NotingTrackers => {
    let hasWritten = false;
    let lastReader: Reader = "the loop";
    const noting: Noting = async (id, write) => {
        let reader: Reader | null;
        try {
            reader = await notedFor(state, id, now);
        } catch (error) {
            const why = Error.isError(error) ? error.message : String(error);
            return {
                ok: false,
                error: `not written: the record of what to push to Beads could not be made: ${why}`,
            };
        }
        if (reader === null) {
            return write();
        }
        // Whatever the write answers: one that failed may still have reached the database.
        hasWritten = true;
        lastReader = reader;
        try {
            return await write();
        } finally {
            await noteAgain(state, now());
        }
    };
    return {
        trackers: (config): Trackers => {
            const made = trackers(config);
            return { ...made, beads: notingWrites(made.beads, noting) };
        },
        wrote: () => hasWritten,
        reader: () => lastReader,
    };
};
