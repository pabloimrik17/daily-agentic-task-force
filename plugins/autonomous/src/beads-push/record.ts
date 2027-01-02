// The record that this machine has Beads writes to push. Its token changes with each write, and a
// push writes the token it carried to a second file, so it clears only the writes it carried.

import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";

import { writeJsonAtomic } from "../attempts/state.ts";

const UNPUSHED_FILE = "beads-unpushed.json";
const UNPUSHED_SCHEMA = "autonomous.beads-unpushed.v1";
const PUSHED_FILE = "beads-pushed.json";
const PUSHED_SCHEMA = "autonomous.beads-pushed.v1";

const unpushedPath = (state: string): string => path.join(state, UNPUSHED_FILE);
const pushedPath = (state: string): string => path.join(state, PUSHED_FILE);

const hasCode = (error: unknown, code: string): boolean =>
    (error as NodeJS.ErrnoException).code === code;

export const noteUnpushed = async (state: string, at: Date): Promise<void> =>
    writeJsonAtomic(unpushedPath(state), {
        schema: UNPUSHED_SCHEMA,
        token: randomUUID(),
        at: at.toISOString(),
    });

const parsedToken = (text: string): unknown =>
    (JSON.parse(text) as { token?: unknown } | null)?.token;

// A file with no token to read still says that there is something to push: its text is its token.
const tokenOf = (text: string): string => {
    let token: unknown;
    try {
        token = parsedToken(text);
    } catch {
        return text;
    }
    return typeof token === "string" ? token : text;
};

// Null only when there is no record: a state directory that cannot be read may hold one.
const readRecorded = async (state: string): Promise<string | null> => {
    try {
        return tokenOf(await readFile(unpushedPath(state), "utf8"));
    } catch (error) {
        if (hasCode(error, "ENOENT")) {
            return null;
        }
        throw error;
    }
};

// A file that is missing or cannot be read counts as no push, which costs at most one more.
const readPushed = async (state: string): Promise<unknown> => {
    try {
        return parsedToken(await readFile(pushedPath(state), "utf8"));
    } catch {
        return undefined;
    }
};

// The token of what there is to push, or null. The pushed token is read first, so a write noted
// between the two reads is seen.
export const readUnpushed = async (state: string): Promise<string | null> => {
    const pushed = await readPushed(state);
    const recorded = await readRecorded(state);
    return recorded === pushed ? null : recorded;
};

// It leaves the record: removing it could take a write noted meanwhile.
export const clearUnpushedIf = async (state: string, token: string): Promise<void> =>
    writeJsonAtomic(pushedPath(state), { schema: PUSHED_SCHEMA, token });
