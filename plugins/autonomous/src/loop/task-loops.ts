// Task loops (spec task-loop; design D2, D5): each one keeps the loop's files in a directory of
// its own under the state directory, and every other run reads which tasks the live ones follow.

import { readdir } from "node:fs/promises";
import { join } from "node:path";
import type { RunArgs } from "../args.ts";
import { readLoopLock } from "../attempts/lock.ts";
import { parseTaskRef, type TaskKey, type TaskRef, taskKey } from "../attempts/record.ts";
import { readLoopArgs } from "./files.ts";

const TASK_LOOPS = "task-loops";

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
export function inTaskLoop(args: Pick<RunArgs, "loop" | "task">): boolean {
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

async function listDirs(root: string): Promise<string[]> {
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

type Seen = { live: LiveTaskLoop } | { unreadable: string } | null;

// A lock whose owner is gone, or no lock, excludes nothing.
async function look(dir: string): Promise<Seen> {
    const lock = await readLoopLock(dir);
    if (lock.kind === "none" || lock.kind === "dead") {
        return null;
    }
    if (lock.kind === "ownerless") {
        return { unreadable: `${dir}: the loop lock names no owner` };
    }
    const task = recordedTask(await readLoopArgs(dir));
    if (task === null) {
        return { unreadable: `${dir}: the recorded arguments name no task` };
    }
    return { live: { task: taskKey(task.source, task.id), dir, pid: lock.pid } };
}

// A lock or arguments file that exists but cannot be read (EACCES, EISDIR) is unreadable.
async function lookSafely(dir: string): Promise<Seen> {
    try {
        return await look(dir);
    } catch (error) {
        return { unreadable: `${dir}: ${error instanceof Error ? error.message : String(error)}` };
    }
}

// Design D5: the tasks the live task loops follow. Nothing here throws for one directory: an
// unreadable one is listed and excludes nothing.
export async function liveTaskLoops(state: string): Promise<TaskLoops> {
    const found: TaskLoops = { live: [], unreadable: [] };
    let dirs: string[];
    try {
        dirs = await listDirs(join(state, TASK_LOOPS));
    } catch (error) {
        found.unreadable.push(error instanceof Error ? error.message : String(error));
        return found;
    }
    for (const dir of dirs) {
        const seen = await lookSafely(dir);
        if (seen !== null && "live" in seen) {
            found.live.push(seen.live);
        } else if (seen !== null) {
            found.unreadable.push(seen.unreadable);
        }
    }
    return found;
}
