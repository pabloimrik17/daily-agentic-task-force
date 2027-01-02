// The record that this machine has Beads writes to push. Its token changes with each write, so a
// push clears only the writes it carried.

import { randomUUID } from "node:crypto";
import { link, readFile, rename, rm } from "node:fs/promises";
import path from "node:path";

import { writeJsonAtomic } from "../attempts/state.ts";

const UNPUSHED_FILE = "beads-unpushed.json";
const UNPUSHED_SCHEMA = "autonomous.beads-unpushed.v1";

const unpushedPath = (state: string): string => path.join(state, UNPUSHED_FILE);

const hasCode = (error: unknown, code: string): boolean =>
    (error as NodeJS.ErrnoException).code === code;

export async function noteUnpushed(state: string, at: Date): Promise<void> {
    return writeJsonAtomic(unpushedPath(state), {
        schema: UNPUSHED_SCHEMA,
        token: randomUUID(),
        at: at.toISOString(),
    });
}

// A file with no token to read still says that there is something to push: its text is its token.
function tokenOf(text: string): string {
    try {
        const token = (JSON.parse(text) as { token?: unknown } | null)?.token;
        return typeof token === "string" ? token : text;
    } catch {
        return text;
    }
}

// Null only when there is no record: a state directory that cannot be read may hold one.
export async function readUnpushed(state: string): Promise<string | null> {
    try {
        return tokenOf(await readFile(unpushedPath(state), "utf8"));
    } catch (error) {
        if (hasCode(error, "ENOENT")) {
            return null;
        }
        throw error;
    }
}

// `link` and not `rename`, which would replace a newer record with this one.
async function putBack(claimed: string, file: string): Promise<void> {
    try {
        await link(claimed, file);
    } catch (error) {
        if (!hasCode(error, "EEXIST")) {
            throw error;
        }
    }
}

// The record is claimed before it is compared, so a write noted meanwhile makes a new one and is
// never removed unread.
export async function clearUnpushedIf(state: string, token: string): Promise<void> {
    const file = unpushedPath(state);
    const claimed = `${file}.${process.pid}.${randomUUID()}.claimed`;
    try {
        await rename(file, claimed);
    } catch (error) {
        if (hasCode(error, "ENOENT")) {
            return;
        }
        throw error;
    }
    let isCarried = false;
    try {
        isCarried = tokenOf(await readFile(claimed, "utf8")) === token;
    } finally {
        if (!isCarried) {
            await putBack(claimed, file);
        }
    }
    await rm(claimed, { force: true });
}
