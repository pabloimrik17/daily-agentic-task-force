import { appendFile, mkdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";

import type { Scope } from "../label-contract/contract.ts";

function logPath(state: string): string {
    return join(state, "loop.log");
}

function noticesPath(state: string): string {
    return join(state, "loop.notices");
}

function stuckPath(state: string): string {
    return join(state, "loop.stuck");
}

function argsPath(state: string): string {
    return join(state, "loop.args.json");
}

function isMissing(error: unknown): boolean {
    return (error as NodeJS.ErrnoException).code === "ENOENT";
}

// The previous log becomes `loop.log.1`, so the log is bounded to two loops.
export async function startFiles(state: string): Promise<void> {
    await mkdir(state, { recursive: true });
    await rename(logPath(state), `${logPath(state)}.1`).catch((error: unknown) => {
        if (!isMissing(error)) {
            throw error;
        }
    });
    await writeFile(noticesPath(state), "");
    await writeFile(stuckPath(state), "");
}

export async function appendLog(state: string, entry: string): Promise<void> {
    return appendFile(logPath(state), `${entry}\n`);
}

async function readOrEmpty(file: string): Promise<string> {
    try {
        return await readFile(file, "utf8");
    } catch (error) {
        if (isMissing(error)) {
            return "";
        }
        throw error;
    }
}

// The file is replaced, never appended in place: a reader sees it before or after these lines,
// not in between. The loop is its only writer.
export async function appendNotices(state: string, notices: readonly string[]): Promise<void> {
    if (notices.length === 0) {
        return;
    }
    const file = noticesPath(state);
    const lines = notices.map((line) => `${line}\n`).join("");
    await writeFile(`${file}.tmp`, (await readOrEmpty(file)) + lines);
    await rename(`${file}.tmp`, file);
}

// A file last written before `since` belongs to an earlier loop and counts as empty.
export async function readNotices(state: string, since: Date | null = null): Promise<string[]> {
    try {
        const file = noticesPath(state);
        if (since !== null && (await stat(file)).mtimeMs < since.getTime()) {
            return [];
        }
        const text = await readFile(file, "utf8");
        return text.split("\n").filter((line) => line !== "");
    } catch (error) {
        if (isMissing(error)) {
            return [];
        }
        throw error;
    }
}

// A task that cannot launch, one JSON object per line; `task` is `<source>:<id>`. The scope is part
// of the identity: a task that moves into another scope with the same reason is a new entry.
// A damaged line is skipped, so at worst a notice is told again or a prerequisite is checked again.
export interface StuckEntry {
    task: string;
    exclusion: string;
    detail: string;
    scope?: Scope | null;
}

// The exclusion of an entry that is only a memory: the task's prerequisites could not be read
// once, and no task was excluded for it.
export const UNREAD_ONCE = "unreadable-once";

// As above, for a task whose read met a forge failure.
export const UNREAD_FORGE = "forge-unread";

// A forge failure this loop told: `task` holds what it reaches, which names no task, and `detail`
// its cause. An older version finds no meaning in the exclusion.
export const TOLD_FORGE = "forge-told";

export async function appendStuck(state: string, entry: StuckEntry): Promise<void> {
    return appendFile(stuckPath(state), `${JSON.stringify(entry)}\n`);
}

function isStuckEntry(value: unknown): value is StuckEntry {
    const entry = value as Record<string, unknown> | null;
    return (
        typeof entry?.task === "string" &&
        typeof entry.exclusion === "string" &&
        typeof entry.detail === "string" &&
        (entry.scope === undefined || entry.scope === null || typeof entry.scope === "string")
    );
}

function parseStuck(line: string): StuckEntry[] {
    try {
        const entry: unknown = JSON.parse(line);
        return isStuckEntry(entry) ? [entry] : [];
    } catch {
        return [];
    }
}

export async function readStuck(state: string): Promise<StuckEntry[]> {
    try {
        const text = await readFile(stuckPath(state), "utf8");
        return text
            .split("\n")
            .filter((line) => line.trim() !== "")
            .flatMap(parseStuck);
    } catch (error) {
        if (isMissing(error)) {
            return [];
        }
        throw error;
    }
}

// The flags of the live loop and the plugin directory it runs from (design D10), written once it
// holds the loop lock and read only by --restart-loop. The file is replaced, never edited in place.
export async function writeLoopArgs(
    state: string,
    args: readonly string[],
    root?: string,
): Promise<void> {
    const file = argsPath(state);
    await writeFile(`${file}.tmp`, `${JSON.stringify({ args, root })}\n`);
    await rename(`${file}.tmp`, file);
}

async function readArgsFile(state: string): Promise<{ args?: unknown; root?: unknown } | null> {
    try {
        const parsed: unknown = JSON.parse(await readFile(argsPath(state), "utf8"));
        return parsed as { args?: unknown; root?: unknown } | null;
    } catch {
        return null;
    }
}

// True while the file does not exist: a loop writes it only after it takes its lock.
export async function isLoopArgsFileMissing(state: string): Promise<boolean> {
    try {
        await stat(argsPath(state));
        return false;
    } catch (error) {
        if (isMissing(error)) {
            return true;
        }
        throw error;
    }
}

// Null when the file is missing or damaged: a restart then starts from `--apply` alone.
export async function readLoopArgs(state: string): Promise<string[] | null> {
    const args = (await readArgsFile(state))?.args;
    return Array.isArray(args) && args.every((arg) => typeof arg === "string") ? args : null;
}

// Null when the file is missing, damaged or names no directory, as a loop from before roots.
export async function readLoopRoot(state: string): Promise<string | null> {
    const root = (await readArgsFile(state))?.root;
    return typeof root === "string" && root !== "" ? root : null;
}
