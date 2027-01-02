// The record that this machine has Beads writes to push. Its token changes with each write, and a
// push writes the token it carried to a second file, so it clears only the writes it carried. A note
// made before a write is marked: a push that read it cannot tell whether it carries that write.

import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";

import { writeJsonAtomic } from "../attempts/state.ts";
import { CLI_TIMEOUT_MS, WATCHDOG_GRACE_MS } from "../exec.ts";

const UNPUSHED_FILE = "beads-unpushed.json";
const UNPUSHED_SCHEMA = "autonomous.beads-unpushed.v1";
const PUSHED_FILE = "beads-pushed.json";
const PUSHED_SCHEMA = "autonomous.beads-pushed.v1";

// The `bd` call of a write has ended by then, so the mark of a process that was killed stops counting.
const LONGEST_WRITE_MS = CLI_TIMEOUT_MS + WATCHDOG_GRACE_MS;

const unpushedPath = (state: string): string => path.join(state, UNPUSHED_FILE);
const pushedPath = (state: string): string => path.join(state, PUSHED_FILE);

const hasCode = (error: unknown, code: string): boolean =>
    (error as NodeJS.ErrnoException).code === code;

interface Note {
    schema: typeof UNPUSHED_SCHEMA;
    token: string;
    at: string;
}

const noteAt = (at: Date): Note => ({
    schema: UNPUSHED_SCHEMA,
    token: randomUUID(),
    at: at.toISOString(),
});

export const noteUnpushed = async (state: string, at: Date): Promise<void> =>
    writeJsonAtomic(unpushedPath(state), noteAt(at));

// The note made before a write, which the one made after it replaces.
export const noteWriting = async (state: string, at: Date): Promise<void> =>
    writeJsonAtomic(unpushedPath(state), { ...noteAt(at), writing: true });

type Parsed = { token?: unknown; at?: unknown; writing?: unknown } | null;

const parsed = (text: string): Parsed => {
    try {
        return JSON.parse(text) as Parsed;
    } catch {
        return null;
    }
};

// A mark with no date to read, or dated in the future, does not count: it might never expire.
const isBeingWritten = (note: Parsed, now: Date): boolean => {
    if (note?.writing !== true || typeof note.at !== "string") {
        return false;
    }
    const age = now.getTime() - Date.parse(note.at);
    return age >= 0 && age <= LONGEST_WRITE_MS;
};

// Null only when there is no record: a state directory that cannot be read may hold one.
const readRecorded = async (state: string): Promise<string | null> => {
    try {
        return await readFile(unpushedPath(state), "utf8");
    } catch (error) {
        if (hasCode(error, "ENOENT")) {
            return null;
        }
        throw error;
    }
};

// A file that is missing or cannot be read counts as no push, which costs at most one more.
const readPushed = async (state: string): Promise<unknown> => {
    let text: string;
    try {
        text = await readFile(pushedPath(state), "utf8");
    } catch {
        return undefined;
    }
    return parsed(text)?.token;
};

export interface UnpushedNote {
    token: string;
    isWriting: boolean; // the write may still be running, so a push may not carry it
}

// The note of what there is to push, or null. The pushed token is read first, so a write noted
// between the two reads is seen. `now` is asked after both, or a note made meanwhile would seem to
// be dated in the future.
export const readUnpushedNote = async (
    state: string,
    now: () => Date,
): Promise<UnpushedNote | null> => {
    const pushed = await readPushed(state);
    const text = await readRecorded(state);
    if (text === null) {
        return null;
    }
    const note = parsed(text);
    // A file with no token to read still says that there is something to push: its text is its token.
    const token = typeof note?.token === "string" ? note.token : text;
    return token === pushed ? null : { token, isWriting: isBeingWritten(note, now()) };
};

// The token alone.
export const readUnpushed = async (state: string): Promise<string | null> => {
    const note = await readUnpushedNote(state, () => new Date());
    return note?.token ?? null;
};

// It leaves the record: removing it could take a write noted meanwhile.
export const clearUnpushedIf = async (state: string, token: string): Promise<void> =>
    writeJsonAtomic(pushedPath(state), { schema: PUSHED_SCHEMA, token });
