// The attempt record (spec stage-sessions, "An attempt", "The attempt record", "Stages an attempt
// names", "Attempt states"; design D1): one launch of a managed session for one stage of one task,
// kept as a JSON file in the local state directory, never in a tracker and
// never in the workspace.

import type { Source } from "../config.ts";
import type { AdviceInputs, SessionAdvice } from "../sessions/advice.ts";
import type { SessionState, SessionTool } from "../sessions/manager.ts";
import type { SessionManagerName } from "../sessions/names.ts";
import { isStageId, type StageId } from "../stages/stage.ts";

export const ATTEMPT_SCHEMA = "autonomous.attempt.v1";

export const ATTEMPT_STATES = [
    "pending", // record written, no session yet
    "created", // session exists, not started
    "started",
    "completed",
    "retained", // its session exited without completing; kept for the user
    "aborted", // no session was ever created
    "discarded",
] as const;

export type AttemptState = (typeof ATTEMPT_STATES)[number];

export type TaskKey = `${Source}:${string}`;

export type AttemptId = `${TaskKey}:${StageId}:${number}`;

// The states in which an attempt still holds its task (spec "The launch step").
export const OPEN_STATES: readonly AttemptState[] = ["pending", "created", "started", "retained"];

const SOURCES: readonly Source[] = ["linear", "beads", "github"];

export const ATTEMPT_NUMBER = /^[1-9]\d*$/;

export function isSource(value: string): value is Source {
    return (SOURCES as readonly string[]).includes(value);
}

export interface AttemptTask {
    source: Source;
    id: string;
    title: string;
}

export interface AttemptWorkspace {
    manager: "worktrunk";
    repository: string; // absolute path of the repository
    inferredFrom: string; // the signal that matched, for the report
    branch: string;
    path: string; // absolute path of the worktree
}

export interface AttemptSession {
    manager: SessionManagerName; // the manager that launched the attempt keeps it
    profile: string | null;
    id: string | null; // null until the creation command's output was parsed
    group: string;
    title: string;
    titleSource: "llm" | "llm-retry" | "fallback";
    tool: SessionTool;
    agentSessionId: string | null; // saved before the session is removed
}

export interface AttemptObservation {
    status: string;
    state: SessionState;
    needsHuman: boolean;
    at: string;
}

export interface AttemptRecord {
    schema: typeof ATTEMPT_SCHEMA;
    id: AttemptId;
    task: AttemptTask;
    stage: StageId;
    attempt: number; // n, from 1
    state: AttemptState;
    history: { state: AttemptState; at: string }[];
    taken: { added: string | null; removed: string | null }; // when the label was written and removed
    workspace: AttemptWorkspace;
    session: AttemptSession | null;
    observed: AttemptObservation | null;
    cleanup: { pending: true; error: string } | null; // completed, session or taken still to remove
    retained: { at: string; reason: string } | null;
    agentArgs: string[] | null; // null in records written before the field existed
    named: boolean | null; // kept in launch.json, not record.json; null for older attempts
    advice: AttemptAdvice | null; // kept in advice.json, not record.json; null when none was made
    dispatch?: Dispatch; // kept in dispatch.json, not record.json; absent unless another machine's loop asked
    outsideLoop?: true; // kept in outside-loop.json, not record.json; a run without --task launched it, not the loop
}

// What another machine's loop said when it asked for the launch.
export interface Dispatch {
    launch: string; // the launch's identifier, made by that loop
    loopMachine: string;
}

// The session advice the launch settled and what its judgement was given (design D7).
export type AttemptAdvice = SessionAdvice & { inputs: AdviceInputs };

export function isTaskRecord(record: AttemptRecord, ref: TaskRef): boolean {
    return record.task.source === ref.source && record.task.id === ref.id;
}

// Every stage of a task shares one workspace, so the latest record of any stage names its branch. The
// latest is by creation time: `attempt` counts per stage.
export function latestRecord(
    records: readonly AttemptRecord[],
    ref: TaskRef,
): AttemptRecord | null {
    const created = (record: AttemptRecord) => record.history[0]?.at ?? "";
    const [latest] = records
        .filter((record) => isTaskRecord(record, ref))
        .sort((a, b) => created(b).localeCompare(created(a)));
    return latest ?? null;
}

// Whatever its state: a launch asked for again is answered with its attempt even once it ended.
export function attemptOfLaunch(
    records: readonly AttemptRecord[],
    launch: string,
): AttemptRecord | null {
    return records.find((record) => record.dispatch?.launch === launch) ?? null;
}

// Open, or completed with a cleanup still owed (spec "Open attempts"); a stale
// cleanup on a discarded or aborted record (legacy data) never holds the task.
export function holdsTask(record: AttemptRecord): boolean {
    return (
        OPEN_STATES.includes(record.state) ||
        (record.state === "completed" && record.cleanup !== null)
    );
}

export interface TaskRef {
    source: Source;
    id: string;
}

export function taskKey(source: Source, id: string): TaskKey {
    return `${source}:${id}`;
}

export function attemptId(task: TaskRef, stage: StageId, attempt: number): AttemptId {
    return `${taskKey(task.source, task.id)}:${stage}:${attempt}`;
}

// `<source>:<id>`, split at the first `:`; task ids carry no `:`.
export function parseTaskRef(value: string): TaskRef | null {
    const colon = value.indexOf(":");
    if (colon === -1) {
        return null;
    }
    const source = value.slice(0, colon);
    const id = value.slice(colon + 1);
    if (!isSource(source) || id === "") {
        return null;
    }
    return { source, id };
}

// `<source>:<task>:<stage>:<n>`; null when the value is a task reference or malformed.
export function parseAttemptId(
    value: string,
): { id: AttemptId; task: TaskRef; stage: StageId; attempt: number } | null {
    const parts = value.split(":");
    if (parts.length !== 4) {
        return null;
    }
    const [source = "", id = "", stage = "", n = ""] = parts;
    if (!isSource(source) || id === "" || !isStageId(stage) || !ATTEMPT_NUMBER.test(n)) {
        return null;
    }
    const task = { source, id };
    // The id is kept as given: `Number` does not give back the digits of a very long one.
    return { id: value as AttemptId, task, stage, attempt: Number(n) };
}
