// The run lock (spec stage-sessions, "Run lock"; design D12) and the loop lock
// (spec autonomous-loop, "Loop lock"), which differ by file name, and by the run lock
// naming its holder. A live holder refuses the lock, and whether to wait for the run lock
// is the caller's choice; a lock whose process is gone is reclaimed by renaming it aside,
// as ghd-aoe does.

import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

import { number, object, string } from "../validate.ts";

// Who holds a lock that refused; `since` is null when the lock does not say.
interface LockHolder {
    name: string;
    since: Date | null;
}

// `held` is null when the refusal is not a held lock, which no wait fixes.
export type LockResult =
    | { ok: true; release: () => Promise<void> }
    | { ok: false; error: string; held: LockHolder | null };

interface LockOwner {
    pid: number;
    startedAt: string;
    holder?: string;
}

interface Seen {
    text: string;
    owner: LockOwner | null; // null when the file does not parse
    mtimeMs: number;
    ino: number;
}

const OWNERLESS_GRACE_MS = 10_000;

const RUN_LOCK = "run.lock";
const LOOP_LOCK = "loop.lock";

function lockFile(state: string, name: string): string {
    return join(state, name);
}

function isAlive(pid: number): boolean {
    try {
        process.kill(pid, 0);
        return true;
    } catch (error) {
        return (error as NodeJS.ErrnoException).code === "EPERM";
    }
}

function parseOwner(text: string): LockOwner | null {
    try {
        const json = object(JSON.parse(text), "$");
        const pid = number(json, "pid", "$");
        const startedAt = string(json, "startedAt", "$");
        if (!Number.isInteger(pid) || pid <= 0) {
            return null;
        }
        // Read leniently: a holder that is no name leaves the owner valid.
        const { holder } = json;
        return typeof holder === "string" && holder !== ""
            ? { pid, startedAt, holder }
            : { pid, startedAt };
    } catch {
        return null;
    }
}

// null when the file is gone.
async function look(file: string): Promise<Seen | null> {
    try {
        const { mtimeMs, ino } = await stat(file);
        const text = await readFile(file, "utf8");
        return { text, owner: parseOwner(text), mtimeMs, ino };
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") {
            return null;
        }
        throw error;
    }
}

// True when this call created the file.
async function didCreate(file: string, owner: LockOwner): Promise<boolean> {
    try {
        await writeFile(file, `${JSON.stringify(owner)}\n`, { flag: "wx" });
        return true;
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "EEXIST") {
            return false;
        }
        throw error;
    }
}

// Renames a stale lock aside; false when what moved was not what was observed
// (another run took the lock in between), after putting it back. Contents
// alone cannot tell: a replacement still being created is as empty as a stale
// ownerless lock, so the file itself and its mtime must match too.
async function didReclaim(file: string, observed: Seen): Promise<boolean> {
    const aside = `${file}.${process.pid}.${randomUUID()}.stale`;
    try {
        await rename(file, aside);
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") {
            return true;
        }
        throw error;
    }
    const moved = await readFile(aside, "utf8").catch(() => "");
    const movedStat = await stat(aside).catch(() => null);
    if (
        moved === observed.text &&
        movedStat?.ino === observed.ino &&
        movedStat.mtimeMs === observed.mtimeMs
    ) {
        await rm(aside, { force: true });
        return true;
    }
    await rename(aside, file).catch(async () => rm(aside, { force: true }));
    return false;
}

// A parsed owner holds the lock while its process lives; no owner means a
// creator that may still be writing, until the grace period has passed.
function isHeld(seen: Seen, now: Date): boolean {
    return seen.owner
        ? isAlive(seen.owner.pid)
        : now.getTime() - seen.mtimeMs <= OWNERLESS_GRACE_MS;
}

function lockHolder(owner: LockOwner | null): LockHolder {
    if (!owner) {
        return { name: "another run", since: null };
    }
    const since = new Date(owner.startedAt);
    return {
        name: owner.holder ?? `another run (pid ${owner.pid})`,
        since: Number.isNaN(since.getTime()) ? null : since,
    };
}

function heldBy(file: string, seen: Seen | null, holder: string): LockResult {
    const owner = seen?.owner ?? null;
    const who = owner ? ` (pid ${owner.pid}, started ${owner.startedAt})` : "";
    return {
        ok: false,
        error: `another ${holder} holds ${file}${who}`,
        held: lockHolder(owner),
    };
}

function releaser(file: string, pid: number): () => Promise<void> {
    return async () => {
        const seen = await look(file);
        if (seen?.owner?.pid === pid) {
            await rm(file, { force: true });
        }
    };
}

async function acquire(
    file: string,
    pid: number,
    now: Date,
    holder: string,
    heldAs?: string,
): Promise<LockResult> {
    const owner = { pid, startedAt: now.toISOString(), ...(heldAs && { holder: heldAs }) };
    await mkdir(dirname(file), { recursive: true });
    if (await didCreate(file, owner)) {
        return { ok: true, release: releaser(file, pid) };
    }
    const seen = await look(file);
    if (seen && isHeld(seen, now)) {
        return heldBy(file, seen, holder);
    }
    if (seen !== null && !(await didReclaim(file, seen))) {
        return heldBy(file, await look(file), holder);
    }
    if (await didCreate(file, owner)) {
        return { ok: true, release: releaser(file, pid) };
    }
    return heldBy(file, await look(file), holder);
}

export async function acquireLockAt(
    file: string,
    pid: number = process.pid,
    now: Date = new Date(),
    holder = "run",
    heldAs?: string,
): Promise<LockResult> {
    try {
        return await acquire(file, pid, now, holder, heldAs);
    } catch (error) {
        const message = Error.isError(error) ? error.message : String(error);
        return { ok: false, error: `cannot take ${file}: ${message}`, held: null };
    }
}

// `heldAs` is written into the lock, for whoever it refuses to name.
export async function acquireLock(
    state: string,
    pid?: number,
    now?: Date,
    heldAs?: string,
): Promise<LockResult> {
    return acquireLockAt(lockFile(state, RUN_LOCK), pid, now, undefined, heldAs);
}

interface Refusal {
    error: string;
    held?: LockHolder | null; // null when the refusal is not a held lock
    stopped?: boolean; // a stop ended the wait, so nothing refused the lock
}

interface Taken {
    release: () => Promise<void>;
    waited?: boolean; // the first try did not take it
}

// How a caller takes the run lock: whether it waits for it, and the name it holds it under.
export type Acquire = (
    state: string,
) => Promise<({ ok: true } & Taken) | ({ ok: false } & Refusal)>;

export const atOnce =
    (heldAs: string): Acquire =>
    async (state) =>
        acquireLock(state, undefined, undefined, heldAs);

// Design D12: one run at a time reads or writes attempts.
export async function withLock<T>(
    state: string,
    acquire: Acquire,
    held: (lock: Taken) => Promise<T>,
    refused: (refusal: Refusal) => T | Promise<T>,
): Promise<T> {
    const lock = await acquire(state);
    if (!lock.ok) {
        return refused(lock);
    }
    try {
        return await held(lock);
    } finally {
        await lock.release();
    }
}

// `holder` names who holds it in a refusal: a task loop is "task loop of <source>:<id>" (design D2
// of add-task-loop).
export async function acquireLoopLock(
    state: string,
    pid?: number,
    now?: Date,
    holder = "loop",
): Promise<LockResult> {
    return acquireLockAt(lockFile(state, LOOP_LOCK), pid, now, holder);
}

// True while a live process holds the loop lock; never writes.
export async function isLoopAlive(state: string, now: Date = new Date()): Promise<boolean> {
    const seen = await look(lockFile(state, LOOP_LOCK));
    return seen !== null && isHeld(seen, now);
}

export type LoopLockRead =
    | { kind: "none" }
    | { kind: "alive"; pid: number; startedAt: string }
    | { kind: "dead"; pid: number }
    | { kind: "ownerless" };

// What the loop lock says about its owner; never writes. An owner that does not parse
// is reported as such whatever the file's age, unlike `isLoopAlive`'s grace period.
export async function readLoopLock(state: string): Promise<LoopLockRead> {
    const seen = await look(lockFile(state, LOOP_LOCK));
    if (seen === null) {
        return { kind: "none" };
    }
    if (seen.owner === null) {
        return { kind: "ownerless" };
    }
    const { pid, startedAt } = seen.owner;
    return isAlive(pid) ? { kind: "alive", pid, startedAt } : { kind: "dead", pid };
}
