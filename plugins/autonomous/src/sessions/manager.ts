// The session manager contract (spec stage-sessions, "Session identity",
// "Observed session state", "Session removal"; design D2, D3). Nothing outside
// `sessions/` sees the tool's own vocabulary.

import type { AutonomousConfig } from "../config.ts";
import type { Result } from "../result.ts";
import type { SessionManagerName } from "./names.ts";

export type SessionTool = "claude" | "codex";

// What the integration reduces a session to (design D3).
export type SessionState = "open" | "exited" | "gone";

export interface SessionSpec {
    path: string; // the workspace the agent runs in
    title: string;
    project: string; // the repository directory's name; the manager places the session
    attempt: string; // the attempt id: Rex labels the terminal and keys the creation with it
    tool: SessionTool;
    binary: string | null; // the agent binary or wrapper, or null for the tool's own
    args: string[]; // the stage's agent arguments, in front of the instruction
    instruction: string; // one sentence naming the prompt file; never task text
}

export interface Observed {
    state: SessionState;
    status: string; // the manager's own status word, for the report
    busy: boolean; // the agent is working, or may be: never finalise it (design D3)
    needsHuman: boolean; // open and waiting for a person
    agentSessionId: string | null; // the agent's own conversation id, when known
    silent?: "not-working" | "unknown"; // an open agent that reported no status, unless it is seen working
}

// A recovery candidate of a pending attempt, as its manager found it.
export interface ListedSession {
    id: string;
}

// What a pending attempt's recovery knows about the session it may have created.
export interface SessionQuery {
    path: string; // the attempt's workspace
    title: string; // recorded before the creation
    attempt: string;
}

export interface SessionManager {
    placement: (project: string) => Promise<Result<string>>; // the group the session would land in; read-only
    create: (spec: SessionSpec) => Promise<Result<{ id: string; group: string }>>; // in Rex the agent already starts here
    start: (id: string) => Promise<Result<void>>;
    observe: (id: string) => Promise<Result<Observed>>; // a missing session is `gone`, not an error
    find: (query: SessionQuery) => Promise<Result<ListedSession[]>>; // recovery candidates, already narrowed
    capture: (id: string, lines: number) => Promise<Result<string>>;
    remove: (id: string) => Promise<Result<void>>; // permanent, workspace kept
}

export type SessionManagerFactory = (config: AutonomousConfig) => SessionManager; // real: one adapter over execs

// An attempt stays with the manager that launched it: the launch asks for the
// selected name, and every later action for the name in the attempt's record.
export type SessionManagerResolver = (name: SessionManagerName) => SessionManager;

export type SessionResolverFactory = (config: AutonomousConfig) => SessionManagerResolver; // tests: fakes
