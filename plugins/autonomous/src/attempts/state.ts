// The local state directory (spec stage-sessions, "Local state directory";
// design D1): where attempt records, prompts, result markers and captures
// live, with atomic writes and a strict parser for the records.

import { randomUUID } from "node:crypto";
import type { Dirent } from "node:fs";
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";

import type { Source } from "../config.ts";
import { ADVICE_ORIGINS } from "../sessions/advice.ts";
import { SESSION_MANAGER_NAMES } from "../sessions/names.ts";
import { STAGE_IDS, type StageId } from "../stages/stage.ts";
import {
    array,
    choice,
    isFieldTrue,
    number,
    object,
    ParseError,
    rejectUnknownKeys,
    string,
    stringArray,
    type Json,
} from "../validate.ts";
import {
    ATTEMPT_NUMBER,
    ATTEMPT_SCHEMA,
    ATTEMPT_STATES,
    attemptId,
    isSource,
    parseAttemptId,
    type AttemptAdvice,
    type AttemptId,
    type AttemptObservation,
    type AttemptRecord,
    type AttemptSession,
    type AttemptState,
    type AttemptTask,
    type AttemptWorkspace,
    type Dispatch,
    type TaskRef,
} from "./record.ts";

const RECORD_FILE = "record.json";
const LAUNCH_FILE = "launch.json";
export const LAUNCH_SCHEMA = "autonomous.launch.v1";
const ADVICE_FILE = "advice.json";
export const ADVICE_SCHEMA = "autonomous.advice.v1";
const DISPATCH_FILE = "dispatch.json";
export const DISPATCH_SCHEMA = "autonomous.dispatch.v1";
const OUTSIDE_LOOP_FILE = "outside-loop.json";
export const OUTSIDE_LOOP_SCHEMA = "autonomous.outside-loop.v1";

export function resolveStateDir(env: Record<string, string | undefined>): string {
    const override = env.AUTONOMOUS_STATE;
    if (override !== undefined && override !== "") {
        return override;
    }
    const xdg = env.XDG_STATE_HOME;
    if (xdg !== undefined && xdg !== "") {
        return join(xdg, "autonomous");
    }
    const home = env.HOME ?? homedir();
    return join(home, ".local", "state", "autonomous");
}

// `<state>/attempts/<source>/<task id>/<stage>/<n>`; a GitHub id nests one level deeper.
export function attemptDir(state: string, id: AttemptId): string {
    const parsed = parseAttemptId(id);
    if (parsed === null) {
        throw new Error(`malformed attempt id: ${id}`);
    }
    const { task, stage, attempt } = parsed;
    return join(state, "attempts", task.source, task.id, stage, String(attempt));
}

export function recordPath(dir: string): string {
    return join(dir, RECORD_FILE);
}

export function launchPath(dir: string): string {
    return join(dir, LAUNCH_FILE);
}

export function advicePath(dir: string): string {
    return join(dir, ADVICE_FILE);
}

export function dispatchPath(dir: string): string {
    return join(dir, DISPATCH_FILE);
}

export function outsideLoopPath(dir: string): string {
    return join(dir, OUTSIDE_LOOP_FILE);
}

export function promptPath(dir: string): string {
    return join(dir, "prompt.md");
}

export function resultPath(dir: string): string {
    return join(dir, "result.json");
}

export function capturePath(dir: string): string {
    return join(dir, "capture.txt");
}

// The grill-me stage's files: the agent writes the definition and the stage summary,
// persist mode writes the receipt once both are in the tracker and read back.
export function definitionPath(dir: string): string {
    return join(dir, "definition.md");
}

export function stageSummaryPath(dir: string): string {
    return join(dir, "stage-summary.md");
}

export function receiptPath(dir: string): string {
    return join(dir, "persisted.json");
}

// Neither file is part of the record: readRecord and listRecords never open them.
export function recommendationPath(dir: string): string {
    return join(dir, "recommendation.json");
}

export function receivedRecommendationPath(dir: string): string {
    return join(dir, "received-recommendation.json");
}

export function transitionedPath(dir: string): string {
    return join(dir, "transition.json");
}

export function logbookEntryPath(dir: string): string {
    return join(dir, "logbook-entry.md");
}

export function logbookReceiptPath(dir: string): string {
    return join(dir, "logbook.json");
}

export function logbookLockPath(dir: string): string {
    return join(dir, "logbook.lock");
}

export function publishLockPath(dir: string): string {
    return join(dir, "publish.lock");
}

// A temporary file and a rename, so a reader never sees a partial file.
export async function writeJsonAtomic(file: string, value: unknown): Promise<void> {
    await mkdir(dirname(file), { recursive: true });
    const temporary = `${file}.${process.pid}.${randomUUID()}.tmp`;
    try {
        await writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`);
        await rename(temporary, file);
    } catch (error) {
        await rm(temporary, { force: true });
        throw error;
    }
}

// Kept out of record.json, whose strict parser in earlier builds rejects unknown keys.
// Written before the record, so no record lacks what they say.
export async function writeRecord(state: string, record: AttemptRecord): Promise<void> {
    const dir = attemptDir(state, record.id);
    const { named, advice, dispatch, outsideLoop, ...rest } = record;
    const pendingAt = record.history[0]?.at;
    if (named !== null && pendingAt !== undefined) {
        await writeJsonAtomic(launchPath(dir), { schema: LAUNCH_SCHEMA, named, pendingAt });
    }
    if (advice !== null && pendingAt !== undefined) {
        await writeJsonAtomic(advicePath(dir), { schema: ADVICE_SCHEMA, pendingAt, ...advice });
    }
    if (dispatch !== undefined && pendingAt !== undefined) {
        await writeJsonAtomic(dispatchPath(dir), {
            schema: DISPATCH_SCHEMA,
            launch: dispatch.launch,
            loopMachine: dispatch.loopMachine,
            pendingAt,
        });
    }
    if (outsideLoop === true && pendingAt !== undefined) {
        await writeJsonAtomic(outsideLoopPath(dir), { schema: OUTSIDE_LOOP_SCHEMA, pendingAt });
    }
    await writeJsonAtomic(recordPath(dir), rest);
}

function nullable<T>(
    parent: Json,
    key: string,
    path: string,
    read: (value: Json, path: string) => T,
): T | null {
    const value = parent[key];
    return value === null ? null : read(object(value, `${path}.${key}`), `${path}.${key}`);
}

function nullableString(parent: Json, key: string, path: string): string | null {
    return parent[key] === null ? null : string(parent, key, path);
}

function attemptState(parent: Json, key: string, path: string): AttemptState {
    return choice(parent, key, path, ATTEMPT_STATES);
}

export function parseTask(task: Json, path: string): AttemptTask {
    rejectUnknownKeys(task, ["source", "id", "title"], path);
    return {
        source: choice(task, "source", path, ["linear", "beads", "github"]),
        id: string(task, "id", path),
        title: string(task, "title", path),
    };
}

function parseWorkspace(workspace: Json, path: string): AttemptWorkspace {
    rejectUnknownKeys(workspace, ["manager", "repository", "inferredFrom", "branch", "path"], path);
    return {
        manager: choice(workspace, "manager", path, ["worktrunk"]),
        repository: string(workspace, "repository", path),
        inferredFrom: string(workspace, "inferredFrom", path),
        branch: string(workspace, "branch", path),
        path: string(workspace, "path", path),
    };
}

function parseSession(session: Json, path: string): AttemptSession {
    rejectUnknownKeys(
        session,
        ["manager", "profile", "id", "group", "title", "titleSource", "tool", "agentSessionId"],
        path,
    );
    return {
        manager: choice(session, "manager", path, SESSION_MANAGER_NAMES),
        profile: nullableString(session, "profile", path),
        id: nullableString(session, "id", path),
        group: string(session, "group", path),
        title: string(session, "title", path),
        titleSource: choice(session, "titleSource", path, ["llm", "llm-retry", "fallback"]),
        tool: choice(session, "tool", path, ["claude", "codex"]),
        agentSessionId: nullableString(session, "agentSessionId", path),
    };
}

function parseObservation(observed: Json, path: string): AttemptObservation {
    rejectUnknownKeys(observed, ["status", "state", "needsHuman", "at"], path);
    return {
        status: string(observed, "status", path),
        state: choice(observed, "state", path, ["open", "exited", "gone"]),
        needsHuman: isFieldTrue(observed, "needsHuman", path),
        at: string(observed, "at", path),
    };
}

function parseTaken(taken: Json, path: string): AttemptRecord["taken"] {
    rejectUnknownKeys(taken, ["added", "removed"], path);
    return {
        added: nullableString(taken, "added", path),
        removed: nullableString(taken, "removed", path),
    };
}

function parseCleanup(cleanup: Json, path: string): { pending: true; error: string } {
    rejectUnknownKeys(cleanup, ["pending", "error"], path);
    if (!isFieldTrue(cleanup, "pending", path)) {
        throw new ParseError(`${path}.pending must be true`);
    }
    return { pending: true, error: string(cleanup, "error", path) };
}

function parseRetained(retained: Json, path: string): { at: string; reason: string } {
    rejectUnknownKeys(retained, ["at", "reason"], path);
    return { at: string(retained, "at", path), reason: string(retained, "reason", path) };
}

function parseHistory(parent: Json, path: string): AttemptRecord["history"] {
    return array(parent.history, `${path}.history`).map((entry, index) => {
        const where = `${path}.history[${index}]`;
        const item = object(entry, where);
        rejectUnknownKeys(item, ["state", "at"], where);
        return { state: attemptState(item, "state", where), at: string(item, "at", where) };
    });
}

function parseAttemptNumber(parent: Json, path: string): number {
    const attempt = number(parent, "attempt", path);
    if (!Number.isInteger(attempt) || attempt < 1) {
        throw new ParseError(`${path}.attempt must be a positive integer`);
    }
    return attempt;
}

const RECORD_KEYS = [
    "schema",
    "id",
    "task",
    "stage",
    "attempt",
    "state",
    "history",
    "taken",
    "workspace",
    "session",
    "observed",
    "cleanup",
    "retained",
    "agentArgs",
];

// Absent in records written before the field existed; read as not recorded.
function agentArgs(root: Json, path: string): string[] | null {
    return root.agentArgs === undefined || root.agentArgs === null
        ? null
        : stringArray(root, "agentArgs", path);
}

function requireObject(parent: Json, key: string, path: string): Json {
    return object(parent[key], `${path}.${key}`);
}

// Strict: every field, no unknown key, and an `id` that matches its parts.
export function parseRecord(input: unknown): AttemptRecord {
    const root = object(input, "$");
    rejectUnknownKeys(root, RECORD_KEYS, "$");
    if (string(root, "schema", "$") !== ATTEMPT_SCHEMA) {
        throw new ParseError(`$.schema must be ${ATTEMPT_SCHEMA}`);
    }
    const task = parseTask(requireObject(root, "task", "$"), "$.task");
    const stage = choice(root, "stage", "$", STAGE_IDS);
    const attempt = parseAttemptNumber(root, "$");
    const id = string(root, "id", "$");
    const expected = attemptId(task, stage, attempt);
    if (id !== expected) {
        throw new ParseError(`$.id must equal ${expected}`);
    }
    return {
        schema: ATTEMPT_SCHEMA,
        id: expected,
        task,
        stage,
        attempt,
        state: attemptState(root, "state", "$"),
        history: parseHistory(root, "$"),
        taken: parseTaken(requireObject(root, "taken", "$"), "$.taken"),
        workspace: parseWorkspace(requireObject(root, "workspace", "$"), "$.workspace"),
        session: nullable(root, "session", "$", parseSession),
        observed: nullable(root, "observed", "$", parseObservation),
        cleanup: nullable(root, "cleanup", "$", parseCleanup),
        retained: nullable(root, "retained", "$", parseRetained),
        agentArgs: agentArgs(root, "$"),
        named: null, // read from the launch file by readRecord
        advice: null, // read from the advice file by readRecord
    };
}

function messageOf(error: unknown): string {
    return Error.isError(error) ? error.message : String(error);
}

// Reading a pipe nobody writes to never ends, and keeps the process alive after any time limit, so
// only a regular file is read. A directory goes on to the read for its own EISDIR.
export async function readRegularFile(file: string): Promise<string> {
    const found = await stat(file);
    if (!found.isFile() && !found.isDirectory()) {
        throw Object.assign(new Error("EFTYPE: not a regular file"), { code: "EFTYPE" });
    }
    return readFile(file, "utf8");
}

// An Error whose message names the file, for unreadable, non-JSON or non-matching content.
export async function readRecord(file: string): Promise<AttemptRecord> {
    let text: string;
    try {
        text = await readFile(file, "utf8");
    } catch (error) {
        throw new Error(`cannot read attempt record ${file}: ${messageOf(error)}`, {
            cause: error,
        });
    }
    let json: unknown;
    try {
        json = JSON.parse(text);
    } catch (error) {
        throw new Error(`attempt record ${file} is not valid JSON: ${messageOf(error)}`, {
            cause: error,
        });
    }
    let record: AttemptRecord;
    try {
        record = parseRecord(json);
    } catch (error) {
        throw new Error(
            `attempt record ${file} does not match ${ATTEMPT_SCHEMA}: ${messageOf(error)}`,
            { cause: error },
        );
    }
    const launch = await readLaunch(launchPath(dirname(file)));
    const advice = await readAdvice(advicePath(dirname(file)));
    const dispatch = await readDispatch(dispatchPath(dirname(file)));
    const outsideLoop = await readOutsideLoop(outsideLoopPath(dirname(file)));
    // A file left beside no record by an interrupted launch can sit beside a later one.
    const pendingAt = record.history[0]?.at;
    return {
        ...record,
        named: launch !== null && launch.pendingAt === pendingAt ? launch.named : null,
        advice: advice !== null && advice.pendingAt === pendingAt ? advice.advice : null,
        ...(dispatch !== null &&
            dispatch.pendingAt === pendingAt && { dispatch: dispatch.dispatch }),
        ...(outsideLoop !== null && outsideLoop.pendingAt === pendingAt && { outsideLoop: true }),
    };
}

// The time of the record's first state, which binds a file beside it to that record.
function pendingTime(root: Json): string {
    const pendingAt = string(root, "pendingAt", "$");
    if (Number.isNaN(Date.parse(pendingAt))) {
        throw new ParseError("$.pendingAt must be a time");
    }
    return pendingAt;
}

interface Launch {
    named: boolean;
    pendingAt: string;
}

function parseLaunch(input: unknown): Launch {
    const root = object(input, "$");
    rejectUnknownKeys(root, ["schema", "named", "pendingAt"], "$");
    if (string(root, "schema", "$") !== LAUNCH_SCHEMA) {
        throw new ParseError(`$.schema must be ${LAUNCH_SCHEMA}`);
    }
    const pendingAt = pendingTime(root);
    return { named: isFieldTrue(root, "named", "$"), pendingAt };
}

// Null when there is no such file; an Error naming the file when it cannot be read or parsed.
async function readBeside<T>(
    file: string,
    kind: string,
    schema: string,
    parse: (input: unknown) => T,
): Promise<T | null> {
    let text: string;
    try {
        text = await readFile(file, "utf8");
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") {
            return null;
        }
        throw new Error(`cannot read ${kind} file ${file}: ${messageOf(error)}`, { cause: error });
    }
    try {
        return parse(JSON.parse(text));
    } catch (error) {
        throw new Error(`${kind} file ${file} does not match ${schema}: ${messageOf(error)}`, {
            cause: error,
        });
    }
}

const readLaunch = async (file: string) => readBeside(file, "launch", LAUNCH_SCHEMA, parseLaunch);

const ADVICE_KEYS = [
    "schema",
    "pendingAt",
    "model",
    "effort",
    "origin",
    "reason",
    "error",
    "inputs",
];

function parseAdviceInputs(inputs: Json, path: string): AttemptAdvice["inputs"] {
    rejectUnknownKeys(inputs, ["tasks", "diff", "errors"], path);
    return {
        tasks: nullable(inputs, "tasks", path, (tasks, at) => {
            rejectUnknownKeys(tasks, ["total", "unchecked"], at);
            return { total: number(tasks, "total", at), unchecked: number(tasks, "unchecked", at) };
        }),
        diff: nullable(inputs, "diff", path, (diff, at) => {
            rejectUnknownKeys(diff, ["lines", "files"], at);
            return { lines: number(diff, "lines", at), files: number(diff, "files", at) };
        }),
        errors: stringArray(inputs, "errors", path),
    };
}

function parseAdvice(input: unknown): { advice: AttemptAdvice; pendingAt: string } {
    const root = object(input, "$");
    rejectUnknownKeys(root, ADVICE_KEYS, "$");
    if (string(root, "schema", "$") !== ADVICE_SCHEMA) {
        throw new ParseError(`$.schema must be ${ADVICE_SCHEMA}`);
    }
    const pendingAt = pendingTime(root);
    const advice: AttemptAdvice = {
        model: string(root, "model", "$"),
        effort: string(root, "effort", "$"),
        origin: choice(root, "origin", "$", ADVICE_ORIGINS),
        reason: nullableString(root, "reason", "$"),
        error: nullableString(root, "error", "$"),
        inputs: parseAdviceInputs(requireObject(root, "inputs", "$"), "$.inputs"),
    };
    return { advice, pendingAt };
}

const readAdvice = async (file: string) => readBeside(file, "advice", ADVICE_SCHEMA, parseAdvice);

function parseDispatch(input: unknown): { dispatch: Dispatch; pendingAt: string } {
    const root = object(input, "$");
    rejectUnknownKeys(root, ["schema", "launch", "loopMachine", "pendingAt"], "$");
    if (string(root, "schema", "$") !== DISPATCH_SCHEMA) {
        throw new ParseError(`$.schema must be ${DISPATCH_SCHEMA}`);
    }
    const dispatch = {
        launch: string(root, "launch", "$"),
        loopMachine: string(root, "loopMachine", "$"),
    };
    return { dispatch, pendingAt: pendingTime(root) };
}

const readDispatch = async (file: string) =>
    readBeside(file, "dispatch", DISPATCH_SCHEMA, parseDispatch);

function parseOutsideLoop(input: unknown): { pendingAt: string } {
    const root = object(input, "$");
    rejectUnknownKeys(root, ["schema", "pendingAt"], "$");
    if (string(root, "schema", "$") !== OUTSIDE_LOOP_SCHEMA) {
        throw new ParseError(`$.schema must be ${OUTSIDE_LOOP_SCHEMA}`);
    }
    return { pendingAt: pendingTime(root) };
}

const readOutsideLoop = async (file: string) =>
    readBeside(file, "outside-loop", OUTSIDE_LOOP_SCHEMA, parseOutsideLoop);

// The directory levels a source's task id takes under `<state>/attempts/<source>`; a GitHub id
// (`owner/name#12`) nests one deeper. A directory of any other name is not scanned.
const TASK_ID_LEVELS: Readonly<Record<Source, number>> = { linear: 1, beads: 1, github: 2 };

// A directory that vanishes while the scan lists it (a concurrent discard) is empty.
async function entriesOf(dir: string): Promise<Dirent[]> {
    try {
        return await readdir(dir, { withFileTypes: true });
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") {
            return [];
        }
        throw error;
    }
}

// Real directories only: a symbolic link is not followed.
async function subdirectories(dir: string): Promise<string[]> {
    const entries = await entriesOf(dir);
    return entries.filter((entry) => entry.isDirectory()).map((entry) => join(dir, entry.name));
}

async function below(directories: readonly string[]): Promise<string[]> {
    return (await Promise.all(directories.map(subdirectories))).flat();
}

// `<source>/<task id>/<stage>/<n>` of one source, with the stage named anything.
async function attemptDirectoriesOf(source: string, idLevels: number): Promise<string[]> {
    let directories = [source];
    for (let level = 0; level < idLevels + 1; level++) {
        directories = await below(directories);
    }
    return (await below(directories)).filter((dir) => ATTEMPT_NUMBER.test(basename(dir)));
}

async function attemptDirectories(root: string): Promise<string[]> {
    const found = (await subdirectories(root)).map(async (dir) => {
        const source = basename(dir);
        return isSource(source) ? attemptDirectoriesOf(dir, TASK_ID_LEVELS[source]) : [];
    });
    return (await Promise.all(found)).flat();
}

// Only the entry at the top of an attempt's directory, whatever its file type; nothing below.
async function recordFiles(root: string): Promise<string[]> {
    const directories = await attemptDirectories(root);
    const listed = await Promise.all(
        directories.map(async (dir) =>
            (await entriesOf(dir)).some(isRecordEntry) ? [recordPath(dir)] : [],
        ),
    );
    return listed.flat();
}

function isRecordEntry(entry: Dirent): boolean {
    return entry.name === RECORD_FILE;
}

// The first failure's message in path order, and how many others failed, so the notice does
// not change from one run to the next.
function unreadable(failures: readonly PromiseRejectedResult[]): Error {
    const [first, ...others] = failures;
    const more =
        others.length === 0
            ? ""
            : `; ${others.length} more attempt record${others.length === 1 ? "" : "s"} cannot be read`;
    return new Error(`${messageOf(first?.reason)}${more}`, { cause: first?.reason });
}

// Every record at the top of an attempt's directory under `<state>/attempts`, sorted by id.
// Every one is read before the scan fails; see unreadable.
export async function listRecords(state: string): Promise<AttemptRecord[]> {
    const files = (await recordFiles(join(state, "attempts"))).sort();
    const settled = await Promise.allSettled(files.map(readRecord));
    const failures = settled.filter((result) => result.status === "rejected");
    if (failures.length > 0) {
        throw unreadable(failures);
    }
    const records = settled.flatMap((result) =>
        result.status === "fulfilled" ? [result.value] : [],
    );
    return records.sort((a, b) => Number(a.id > b.id) - Number(a.id < b.id));
}

export function nextAttempt(
    records: readonly AttemptRecord[],
    task: TaskRef,
    stage: StageId,
): number {
    const numbers = records
        .filter(
            (record) =>
                record.task.source === task.source &&
                record.task.id === task.id &&
                record.stage === stage,
        )
        .map((record) => record.attempt);
    return Math.max(0, ...numbers) + 1;
}
