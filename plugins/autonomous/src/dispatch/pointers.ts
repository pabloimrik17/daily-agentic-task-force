// What the loop keeps of an attempt that another host holds: one file per launch it asked for,
// apart from the attempt records and never deleted.

import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

import {
    ATTEMPT_STATES,
    isTaskRecord,
    parseAttemptId,
    type AttemptId,
    type AttemptRecord,
    type AttemptState,
    type AttemptTask,
    type TaskRef,
} from "../attempts/record.ts";
import { listRecords, parseTask, writeJsonAtomic } from "../attempts/state.ts";
import type { Result } from "../result.ts";
import { STAGE_IDS, type StageId } from "../stages/stage.ts";
import {
    choice,
    isFieldTrue,
    object,
    ParseError,
    rejectUnknownKeys,
    string,
    type Json,
} from "../validate.ts";

const SCHEMA = "autonomous.dispatched.v1";

export interface Pointer {
    launch: string; // the launch's identifier, which names the file
    host: string;
    task: AttemptTask;
    stage: StageId;
    at: string; // when the loop asked, by its own clock
    attempt: AttemptId | null; // null until the host named it
    open: boolean;
    session: boolean; // the attempt had a session, which ties the task to the host
    state: AttemptState | null; // as the host last answered
}

const KEYS = ["schema", "host", "task", "stage", "at", "attempt", "open", "session", "state"];

function parseAttempt(root: Json, task: AttemptTask, stage: StageId): AttemptId | null {
    if (root.attempt === null) {
        return null;
    }
    const parsed = parseAttemptId(string(root, "attempt", "$"));
    if (
        parsed === null ||
        parsed.task.source !== task.source ||
        parsed.task.id !== task.id ||
        parsed.stage !== stage
    ) {
        throw new ParseError("$.attempt must be an attempt of the task at the stage");
    }
    return parsed.id;
}

function parsePointer(launch: string, input: unknown): Pointer {
    const root = object(input, "$");
    rejectUnknownKeys(root, KEYS, "$");
    if (string(root, "schema", "$") !== SCHEMA) {
        throw new ParseError(`$.schema must be ${SCHEMA}`);
    }
    const task = parseTask(object(root.task, "$.task"), "$.task");
    const stage = choice(root, "stage", "$", STAGE_IDS);
    const attempt = parseAttempt(root, task, stage);
    const isSession = isFieldTrue(root, "session", "$");
    if (isSession && attempt === null) {
        throw new ParseError("$.session needs $.attempt");
    }
    const at = string(root, "at", "$");
    if (Number.isNaN(Date.parse(at))) {
        throw new ParseError("$.at must be a time");
    }
    return {
        launch,
        host: string(root, "host", "$"),
        task,
        stage,
        at,
        attempt,
        open: isFieldTrue(root, "open", "$"),
        session: isSession,
        state: root.state === null ? null : choice(root, "state", "$", ATTEMPT_STATES),
    };
}

function directory(state: string): string {
    return join(state, "dispatched");
}

// Parsed before it is written: a file the reader rejects would stop every later run.
async function write(state: string, pointer: Pointer): Promise<Pointer> {
    const { launch, ...rest } = pointer;
    const file = { schema: SCHEMA, ...rest };
    const checked = parsePointer(launch, file);
    await writeJsonAtomic(join(directory(state), `${launch}.json`), file);
    return checked;
}

export async function createPointer(
    state: string,
    asked: Pick<Pointer, "host" | "task" | "stage">,
    dependencies: { newId: () => string; now: () => Date },
): Promise<Pointer> {
    const { host, task, stage } = asked;
    return write(state, {
        launch: dependencies.newId(),
        host,
        task: { source: task.source, id: task.id, title: task.title },
        stage,
        at: dependencies.now().toISOString(),
        attempt: null,
        open: true,
        session: false,
        state: null,
    });
}

// An error names the file by its base name: these reasons travel to reports.
async function readPointer(state: string, name: string): Promise<Pointer> {
    let text: string;
    try {
        text = await readFile(join(directory(state), name), "utf8");
    } catch (error) {
        const { code } = error as NodeJS.ErrnoException;
        throw new Error(`cannot read dispatched pointer ${name}: ${code}`, { cause: error });
    }
    try {
        return parsePointer(name.slice(0, -".json".length), JSON.parse(text));
    } catch (error) {
        const reason = Error.isError(error) ? error.message : String(error);
        throw new Error(`dispatched pointer ${name} does not match ${SCHEMA}: ${reason}`, {
            cause: error,
        });
    }
}

// A session and a closing are never undone.
export async function updatePointer(
    state: string,
    launch: string,
    changes: { attempt?: AttemptId; session?: true; state?: AttemptState; open?: false },
): Promise<Pointer> {
    const pointer = await readPointer(state, `${launch}.json`);
    return write(state, { ...pointer, ...changes });
}

// Every pointer, in file name order; one that cannot be read fails them all, so that nothing
// is launched without knowing what is open.
export async function readPointers(state: string): Promise<Result<Pointer[]>> {
    let names: string[];
    try {
        names = await readdir(directory(state));
    } catch (error) {
        const { code } = error as NodeJS.ErrnoException;
        return code === "ENOENT"
            ? { ok: true, value: [] }
            : { ok: false, error: `cannot list the dispatched pointers: ${code}` };
    }
    const files = names.filter((name) => name.endsWith(".json")).sort();
    const settled = await Promise.allSettled(files.map(async (name) => readPointer(state, name)));
    const [first, ...others] = settled.filter((result) => result.status === "rejected");
    if (first !== undefined) {
        const more = others.length === 0 ? "" : `; ${others.length} more cannot be read`;
        return { ok: false, error: `${(first.reason as Error).message}${more}` };
    }
    return {
        ok: true,
        value: settled.flatMap((result) => (result.status === "fulfilled" ? [result.value] : [])),
    };
}

export function openPointers(pointers: readonly Pointer[]): Pointer[] {
    return pointers.filter((pointer) => pointer.open);
}

export type HostRef = { kind: "local" } | { kind: "host"; label: string };

interface Held {
    at: string; // when its attempt was made
    host: HostRef;
}

// The holder of the task's latest attempt that had a session; null when none had one.
export function taskHost(
    task: TaskRef,
    records: readonly AttemptRecord[],
    pointers: readonly Pointer[],
): HostRef | null {
    const local = records
        .filter((record) => isTaskRecord(record, task) && (record.session?.id ?? null) !== null)
        .map((record): Held => ({ at: record.history[0]?.at ?? "", host: { kind: "local" } }));
    const remote = pointers
        .filter(
            (pointer) =>
                pointer.task.source === task.source &&
                pointer.task.id === task.id &&
                pointer.session,
        )
        .map((pointer): Held => ({ at: pointer.at, host: { kind: "host", label: pointer.host } }));
    const [latest] = [...local, ...remote].sort((a, b) => b.at.localeCompare(a.at));
    return latest?.host ?? null;
}

// The other machine that holds a task, with a launch still open there or as the task's host; null when
// none does. The records are read only for a task that was dispatched.
export async function otherHost(ref: TaskRef, state: string): Promise<Result<string | null>> {
    const read = await readPointers(state);
    if (!read.ok) {
        return read;
    }
    const pointers = read.value.filter(
        ({ task }) => task.source === ref.source && task.id === ref.id,
    );
    if (pointers.length === 0) {
        return { ok: true, value: null };
    }
    const [open] = openPointers(pointers);
    if (open !== undefined) {
        return { ok: true, value: open.host };
    }
    try {
        const records = (await listRecords(state)).filter((record) => isTaskRecord(record, ref));
        const host = taskHost(ref, records, pointers);
        return { ok: true, value: host?.kind === "host" ? host.label : null };
    } catch (error) {
        return { ok: false, error: Error.isError(error) ? error.message : String(error) };
    }
}
