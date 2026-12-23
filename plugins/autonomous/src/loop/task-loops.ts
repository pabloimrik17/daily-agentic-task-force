// Task loops (spec task-loop; design D2, D5): each one keeps the loop's files in a directory of
// its own under the state directory, and every other run reads which tasks the live ones follow.

import { readdir } from "node:fs/promises";
import { basename, join } from "node:path";
import type { RunArgs } from "../args.ts";
import { readLoopLock } from "../attempts/lock.ts";
import { parseTaskRef, taskKey, type TaskKey, type TaskRef } from "../attempts/record.ts";
import { execCommand } from "../exec.ts";
import { isLoopArgsFileMissing, readLoopArgs } from "./files.ts";

const TASK_LOOPS = "task-loops";

const ps = execCommand("ps", 10_000);

// A lock's owner starts before it takes the lock. The slack absorbs `ps`'s whole seconds and a
// small clock step; judging a live task loop gone would let two runners follow its task.
const PID_START_SLACK_MS = 60_000;

// GitHub ids hold `/` and `#`, so the id is encoded; no source holds `-`.
export function taskLoopKey(task: TaskRef): string {
    return `${task.source}-${encodeURIComponent(task.id)}`;
}

export function taskLoopDir(state: string, task: TaskRef): string {
    return join(state, TASK_LOOPS, taskLoopKey(task));
}

// The directory of the loop files a loop mode reads or writes: the task loop's with --task, else
// the state directory's.
export function loopDir(state: string, task: TaskRef | undefined): string {
    return task === undefined ? state : taskLoopDir(state, task);
}

// An iteration of a task loop, the dry one included.
export function isInTaskLoop(args: Pick<RunArgs, "loop" | "task">): boolean {
    return args.loop && args.task !== undefined;
}

export interface LiveTaskLoop {
    task: TaskKey;
    dir: string;
    pid: number;
}

export interface TaskLoops {
    live: LiveTaskLoop[];
    unreadable: string[]; // one per directory whose lock or arguments could not be read
}

function isMissing(error: unknown): boolean {
    return (error as NodeJS.ErrnoException | null)?.code === "ENOENT";
}

async function listDirectories(root: string): Promise<string[]> {
    try {
        const entries = await readdir(root, { withFileTypes: true });
        return entries
            .filter((entry) => entry.isDirectory())
            .map((entry) => join(root, entry.name));
    } catch (error) {
        if (isMissing(error)) {
            return [];
        }
        throw error;
    }
}

function recordedTask(args: readonly string[] | null): TaskRef | null {
    const at = args?.indexOf("--task") ?? -1;
    const value = at === -1 ? undefined : args?.[at + 1];
    return value === undefined ? null : parseTaskRef(value);
}

// The task a task loop's directory is named after, as taskLoopKey encodes it; null for another name.
function namedTask(dir: string): TaskRef | null {
    const [source, ...id] = basename(dir).split("-");
    try {
        return parseTaskRef(`${source}:${decodeURIComponent(id.join("-"))}`);
    } catch {
        return null;
    }
}

// The recorded task, or the directory's while no arguments are recorded: a task loop takes its
// lock before it writes them. Missing is read first, so arguments written in between still count.
async function followedTask(dir: string): Promise<TaskRef | null> {
    const missing = await isLoopArgsFileMissing(dir);
    const task = recordedTask(await readLoopArgs(dir));
    return task ?? (missing ? namedTask(dir) : null);
}

type Seen = { live: LiveTaskLoop } | { unreadable: string } | null;

// `ps -o etime=` prints [[dd-]hh:]mm:ss on macOS and Linux alike; NaN when it does not parse.
function elapsedMs(etime: string): number {
    const match = /^(?:(\d+)-)?(?:(\d+):)?(\d+):(\d+)$/.exec(etime.trim());
    if (match === null) {
        return NaN;
    }
    const [, days = "0", hours = "0", minutes, seconds] = match;
    const total = ((Number(days) * 24 + Number(hours)) * 60 + Number(minutes)) * 60;
    return (total + Number(seconds)) * 1000;
}

// True when the process holding `pid` started after the lock was taken, so it reused the pid of a
// task loop that is gone. Any doubt (`ps` fails, a time does not parse) keeps the lock live.
async function wasPidReused(pid: number, startedAt: string): Promise<boolean> {
    const now = Date.now();
    const result = await ps(["-o", "etime=", "-p", String(pid)]);
    const start = now - (result.ok ? elapsedMs(result.stdout) : NaN);
    return start > Date.parse(startedAt) + PID_START_SLACK_MS;
}

// A lock whose owner is gone, or whose pid a later process holds, or no lock, excludes nothing.
async function look(dir: string): Promise<Seen> {
    const lock = await readLoopLock(dir);
    if (lock.kind === "none" || lock.kind === "dead") {
        return null;
    }
    if (lock.kind === "ownerless") {
        return { unreadable: `${dir}: the loop lock names no owner` };
    }
    if (await wasPidReused(lock.pid, lock.startedAt)) {
        return null;
    }
    const task = await followedTask(dir);
    return task === null
        ? { unreadable: `${dir}: the recorded arguments name no task` }
        : { live: { task: taskKey(task.source, task.id), dir, pid: lock.pid } };
}

// A lock or arguments file that exists but cannot be read (EACCES, EISDIR) is unreadable.
async function lookSafely(dir: string): Promise<Seen> {
    try {
        return await look(dir);
    } catch (error) {
        return { unreadable: `${dir}: ${Error.isError(error) ? error.message : String(error)}` };
    }
}

// Design D5: the tasks the live task loops follow. Nothing here throws for one directory: an
// unreadable one is listed and excludes nothing.
export async function liveTaskLoops(state: string): Promise<TaskLoops> {
    const found: TaskLoops = { live: [], unreadable: [] };
    let directories: string[];
    try {
        directories = await listDirectories(join(state, TASK_LOOPS));
    } catch (error) {
        found.unreadable.push(Error.isError(error) ? error.message : String(error));
        return found;
    }
    for (const dir of directories) {
        const seen = await lookSafely(dir);
        if (seen !== null && "live" in seen) {
            found.live.push(seen.live);
        } else if (seen !== null) {
            found.unreadable.push(seen.unreadable);
        }
    }
    return found;
}
