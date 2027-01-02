// The Rex adapter over the `rex` CLI (1.0.1, API revision 31). A managed session is one tab
// holding one terminal, identified by the terminal's block id.
// Every error names the rex command that failed.

import { homedir } from "node:os";
import { basename } from "node:path";

import { comparableName, humanise } from "../comparable-name.ts";
import { expandHome } from "../config.ts";
import { execCommand, type Exec } from "../exec.ts";
import { run, runJson } from "../label-triage/trackers/cli-json.ts";
import { sleep, type Wait } from "../loop/signals.ts";
import type { Result } from "../result.ts";
import {
    array,
    choice,
    isFieldTrue,
    number,
    object,
    optional,
    ParseError,
    string,
    stringArray,
    type Json,
} from "../validate.ts";
import type {
    ListedSession,
    Observed,
    SessionManager,
    SessionManagerFactory,
    SessionQuery,
    SessionSpec,
    SessionTool,
} from "./manager.ts";

// What `observe` knows of the agent: the configured tool and its binary or wrapper.
interface Agent {
    tool: SessionTool;
    binary: string | null;
}

// The time `start` reads while it waits for the agent; tests pass one that does not sleep.
interface Clock {
    now: () => number;
    sleep: Wait;
}

const CLOCK: Clock = { now: () => Date.now(), sleep };

// The interactive shell held the foreground for 2.5 to 5.3 s after a creation.
const START_POLL_MS = 500;
const START_LIMIT_MS = 20_000;

const TERMINAL = "com.superlogical.terminal.shell";

// A call on a closed block exits 3 with `Error: block target "<id>" not found`. Matched on the
// text, never on "not found" alone: a missing `rex` is "rex CLI not found on PATH".
const NOT_FOUND = /block target "[^"]*" not found/;

// The workspace's project MCP servers enabled, in front of the stage's arguments. Never the
// tool's permission bypass.
const TRUST: Readonly<Record<SessionTool, readonly string[]>> = {
    claude: ["--settings", JSON.stringify({ enableAllProjectMcpServers: true })],
    codex: [],
};

// The first character of Claude Code's title, recorded with 2.1.358 when it reports no status.
const NOT_WORKING = "✳";
const WORKING = ["◐", "◑"] as const;

const GONE: Observed = {
    state: "gone",
    status: "not found",
    busy: false,
    needsHuman: false,
    agentSessionId: null,
};

const RESOLVE_STATUSES = ["resolved", "ambiguous", "not_found"] as const;

interface RexSession {
    id: string;
    label: string | null; // a Rex session may have none
}

type Labelled = RexSession & { label: string };

interface Foreground {
    pid: number;
    names: string[]; // basenames of the process's name, path, invoked path and argv0
}

interface Process {
    exited: boolean; // `last_exit` is set
    foreground: Foreground | null; // left out once the program has exited
}

interface StatusRecord {
    root: boolean; // the root record carries no `id`
    state: string; // idle, working, done, blocked, error, or one Rex adds later
    owner: number | null; // the pid of the foreground process when the report arrived
}

interface Title {
    text: string; // empty when none is set
    owner: { pid: number; name: string } | null; // the process that set it, when Rex can tell
}

interface Readings {
    program: Process;
    records: StatusRecord[];
    silent: Observed["silent"];
    agentSessionId: string | null;
}

// Global flags every call carries. With no Rex server a command fails instead of starting a
// headless one, where nobody would see the agent.
function argv(...args: string[]): string[] {
    return ["--autostart=false", "--color", "never", ...args];
}

// A call on a block carries `-s <id>`: Rex resolves a block id to the session that holds it, so
// the call reaches the block whatever `REX_BLOCK` and `REX_SESSION` the runner inherited.
function blockArgv(words: readonly string[], id: string, ...rest: string[]): string[] {
    return argv(...words, "-s", id, ...rest);
}

function isGone(result: Result<unknown>): boolean {
    return !result.ok && NOT_FOUND.test(result.error);
}

function nullable<T>(
    parent: Json,
    key: string,
    path: string,
    read: (parent: Json, key: string, path: string) => T,
): T | null {
    return parent[key] === undefined || parent[key] === null ? null : read(parent, key, path);
}

function parseSessions(value: unknown): RexSession[] {
    return array(object(value, "$").sessions, "$.sessions").map((item, index) => {
        const path = `$.sessions[${index}]`;
        const entry = object(item, path);
        return {
            id: string(entry, "session_id", path),
            label: nullable(entry, "label", path, string),
        };
    });
}

async function listSessions(exec: Exec): Promise<Result<RexSession[]>> {
    return runJson(exec, "rex ls --json", argv("ls", "--json"), parseSessions);
}

// The first session, in Rex's own order, whose label matches the project's name or the
// humanised name an earlier launch created it with (`someNewRepo` -> "Some new repo").
function pickSession(sessions: readonly RexSession[], project: string): Labelled | undefined {
    const names = [project, humanise(project)];
    // A name with no ASCII letter or digit normalises to "", and so would any other such label.
    const targets = new Set(
        names.map((name) => comparableName(name)).filter((target) => target !== ""),
    );
    return sessions.find(
        (session): session is Labelled =>
            session.label !== null &&
            (names.includes(session.label) || targets.has(comparableName(session.label))),
    );
}

async function placement(exec: Exec, project: string): Promise<Result<string>> {
    const listed = await listSessions(exec);
    return listed.ok
        ? { ok: true, value: pickSession(listed.value, project)?.label ?? humanise(project) }
        : listed;
}

// Rex runs the command without a shell, so a `~` in the binary is expanded here, as AoE's shell does.
function command(spec: SessionSpec): string[] {
    const binary = spec.binary === null ? spec.tool : expandHome(spec.binary, homedir());
    return [binary, ...TRUST[spec.tool], ...spec.args, spec.instruction];
}

// One terminal labelled with the attempt id, running the agent as an argument list (never a
// shell string), kept open after it exits. `interactive` reads the shell's startup files,
// where the person's hooks find `node`.
function layout(spec: SessionSpec): Json {
    return {
        block: {
            flavor: TERMINAL,
            label: spec.attempt,
            options: {
                command: command(spec),
                cwd: spec.path,
                exit: { on_completion: false },
                interactive: true,
            },
        },
    };
}

function firstBlock(entry: Json, path: string): string | undefined {
    return stringArray(entry, "block_ids", path)[0];
}

function parseWindow(value: unknown): string | undefined {
    return firstBlock(object(value, "$"), "$");
}

function parseCreated(value: unknown): string | undefined {
    const [first] = array(object(value, "$").initial_windows, "$.initial_windows");
    return first === undefined
        ? undefined
        : firstBlock(object(first, "$.initial_windows[0]"), "$.initial_windows[0]");
}

async function apiCall(
    exec: Exec,
    method: string,
    payload: Json,
    parse: (value: unknown) => string | undefined,
): Promise<Result<string>> {
    const name = `rex api call ${method}`;
    const result = await runJson(
        exec,
        name,
        argv("api", "call", method, JSON.stringify(payload)),
        parse,
    );
    if (!result.ok) {
        return result;
    }
    return result.value === undefined
        ? { ok: false, error: `${name}: no block id in output` }
        : { ok: true, value: result.value };
}

// A tab in an existing Rex session; the person's active tab stays active.
async function newWindow(exec: Exec, session: string, spec: SessionSpec): Promise<Result<string>> {
    return apiCall(
        exec,
        "session.new_window",
        {
            session_id: session,
            window_label: spec.title,
            focus: false,
            idempotency_key: spec.attempt,
            layout: layout(spec),
        },
        parseWindow,
    );
}

// A new Rex session with the tab as its first window; `session.create` takes no `focus`.
async function newSession(exec: Exec, label: string, spec: SessionSpec): Promise<Result<string>> {
    return apiCall(
        exec,
        "session.create",
        {
            label,
            idempotency_key: spec.attempt,
            initial_windows: [{ window_label: spec.title, layout: layout(spec) }],
        },
        parseCreated,
    );
}

async function inspect(exec: Exec, id: string): Promise<Result<void>> {
    return run(exec, `rex block inspect ${id}`, blockArgv(["block", "inspect"], id, id));
}

async function open(exec: Exec, spec: SessionSpec): Promise<Result<{ id: string; group: string }>> {
    const listed = await listSessions(exec);
    if (!listed.ok) {
        return listed;
    }
    const existing = pickSession(listed.value, spec.project);
    const group = existing?.label ?? humanise(spec.project);
    const id =
        existing === undefined
            ? await newSession(exec, group, spec)
            : await newWindow(exec, existing.id, spec);
    return id.ok ? { ok: true, value: { id: id.value, group } } : id;
}

async function create(
    exec: Exec,
    spec: SessionSpec,
): Promise<Result<{ id: string; group: string }>> {
    const opened = await open(exec, spec);
    if (!opened.ok) {
        return opened;
    }
    const confirmed = await inspect(exec, opened.value.id);
    return confirmed.ok ? opened : confirmed;
}

const PROCESS_NAMES = ["path", "invoked_path", "argv0"] as const;

function parseForeground(value: unknown, path: string): Foreground {
    const entry = object(value, path);
    const names = [string(entry, "name", path)];
    for (const key of PROCESS_NAMES) {
        const name = optional(entry, key, path, string);
        if (name !== undefined) {
            names.push(name);
        }
    }
    return { pid: number(entry, "pid", path), names: names.map((name) => basename(name)) };
}

function parseProcess(value: unknown): Process {
    const root = object(value, "$");
    if (!("last_exit" in root)) {
        throw new ParseError("$.last_exit must be present");
    }
    const exit = nullable(root, "last_exit", "$", (parent, key, path) =>
        object(parent[key], `${path}.${key}`),
    );
    const foreground = nullable(root, "foreground", "$", (parent, key, path) =>
        parseForeground(parent[key], `${path}.${key}`),
    );
    return { exited: exit !== null, foreground };
}

function records(value: unknown): { entry: Json; path: string }[] {
    return array(object(value, "$").records, "$.records").map((item, index) => {
        const path = `$.records[${index}]`;
        return { entry: object(item, path), path };
    });
}

function parseStatus(value: unknown): StatusRecord[] {
    return records(value).map(({ entry, path }) => ({
        root: entry.id === undefined,
        state: string(entry, "state", path),
        owner: nullable(entry, "owner", path, (parent, key, at) =>
            number(object(parent[key], `${at}.${key}`), "pid", `${at}.${key}`),
        ),
    }));
}

const parseTitle = (value: unknown): Title => {
    const root = object(value, "$");
    return {
        text: string(root, "title", "$"),
        owner: nullable(root, "owner", "$", (parent, key, path) => {
            const at = `${path}.${key}`;
            const entry = object(parent[key], at);
            return { pid: number(entry, "pid", at), name: string(entry, "name", at) };
        }),
    };
};

// Claude Code's conversation id is the argument after `--resume` in the chosen record.
function parseResume(value: unknown): string | null {
    const chosen = records(value).find(
        ({ entry, path }) => optional(entry, "chosen", path, isFieldTrue) === true,
    );
    if (chosen === undefined) {
        return null;
    }
    const resume = stringArray(chosen.entry, "command", chosen.path);
    const at = resume.indexOf("--resume");
    return at === -1 ? null : (resume[at + 1] ?? null);
}

async function blockCall<T>(
    exec: Exec,
    id: string,
    method: string,
    parse: (value: unknown) => T,
): Promise<Result<T>> {
    return runJson(
        exec,
        `rex block call -b ${id} ${method}`,
        blockArgv(["block", "call"], id, "-b", id, method),
        parse,
    );
}

// The foreground program is the agent's when it is named after the configured tool or binary,
// or when it reported the status records: Claude Code's process is named after its version,
// and after a restart Rex resumes it without the wrapper. `foreground`, never `child`: after a
// restore the child is `login`.
function doesRunAgent(
    agent: Agent,
    { exited, foreground }: Process,
    found: StatusRecord[],
): boolean {
    if (exited || foreground === null) {
        return false;
    }
    const names = agent.binary === null ? [agent.tool] : [agent.tool, basename(agent.binary)];
    return (
        foreground.names.some((name) => names.includes(name)) ||
        found.some((record) => record.owner === foreground.pid)
    );
}

// A pid is reused, so the owner's name has to match too.
const isSetBy = ({ owner }: Title, foreground: Foreground | null): boolean =>
    owner !== null &&
    owner.pid === foreground?.pid &&
    foreground.names.includes(basename(owner.name));

// The state of an agent that reported no status, from the symbol Claude Code puts first in its
// title. A failed call is no error: unknown, and so busy, is a safe answer, and a closed
// terminal fails the next call too.
const readSilent = async (
    exec: Exec,
    agent: Agent,
    id: string,
    program: Process,
    found: StatusRecord[],
): Promise<Observed["silent"]> => {
    if (found.length > 0 || !doesRunAgent(agent, program, found)) {
        return undefined;
    }
    if (agent.tool !== "claude") {
        return "unknown";
    }
    const title = await blockCall(exec, id, "title", parseTitle);
    if (!title.ok || !isSetBy(title.value, program.foreground)) {
        return "unknown";
    }
    if (title.value.text.startsWith(NOT_WORKING)) {
        return "not-working";
    }
    return WORKING.some((symbol) => title.value.text.startsWith(symbol)) ? undefined : "unknown";
};

// The resume records even once the agent exited: they outlive it, and reconcile and discard
// save the conversation id from the observation.
async function read(exec: Exec, agent: Agent, id: string): Promise<Result<Readings>> {
    const program = await blockCall(exec, id, "process", parseProcess);
    if (!program.ok) {
        return program;
    }
    const status = await blockCall(exec, id, "program_status", parseStatus);
    if (!status.ok) {
        return status;
    }
    const current = await recheck(exec, id, program.value, status.value);
    if (!current.ok) {
        return current;
    }
    const silent = await readSilent(exec, agent, id, current.value, status.value);
    const resume = await blockCall(exec, id, "program_resume_records", parseResume);
    if (!resume.ok) {
        return resume;
    }
    return {
        ok: true,
        value: {
            program: current.value,
            records: status.value,
            silent,
            agentSessionId: resume.value,
        },
    };
}

// A record owned by another process than the foreground one may come from an agent that
// resumed after `process` was read, as Rex restores a terminal: the foreground is read again.
async function recheck(
    exec: Exec,
    id: string,
    program: Process,
    found: StatusRecord[],
): Promise<Result<Process>> {
    const pid = program.foreground?.pid;
    const isStale = found.some((record) => record.owner !== null && record.owner !== pid);
    return isStale
        ? blockCall(exec, id, "process", parseProcess)
        : Promise.resolve({ ok: true, value: program });
}

function observed(
    agent: Agent,
    { program, records: found, silent, agentSessionId }: Readings,
): Observed {
    const status = found.find((record) => record.root)?.state ?? "no status";
    if (!doesRunAgent(agent, program, found)) {
        return { state: "exited", status, busy: false, needsHuman: false, agentSessionId };
    }
    return {
        state: "open",
        status,
        busy:
            found.length === 0
                ? silent !== "not-working"
                : found.some((record) => record.state === "working"),
        needsHuman: found.some((record) => record.state === "blocked"),
        agentSessionId,
        ...(silent !== undefined && { silent }),
    };
}

async function observe(exec: Exec, agent: Agent, id: string): Promise<Result<Observed>> {
    const readings = await read(exec, agent, id);
    if (isGone(readings)) {
        return { ok: true, value: GONE };
    }
    return readings.ok ? { ok: true, value: observed(agent, readings.value) } : readings;
}

// The agent holds the foreground, or has already exited. No status records are read here, so
// the agent is known by its process's names only.
function isSettled(agent: Agent, program: Process): boolean {
    return program.exited || program.foreground === null || doesRunAgent(agent, program, []);
}

// Until the shell hands the foreground to the agent, `observe` would read `exited`, and a
// reconcile would retain an attempt whose agent is starting. A shell slower than the limit is
// no failure: the terminal exists, and `observe` reads it as it is.
async function awaitAgent(
    exec: Exec,
    agent: Agent,
    clock: Clock,
    id: string,
): Promise<Result<void>> {
    const deadline = clock.now() + START_LIMIT_MS;
    for (;;) {
        const program = await blockCall(exec, id, "process", parseProcess);
        if (!program.ok) {
            return program;
        }
        if (isSettled(agent, program.value) || clock.now() >= deadline) {
            return { ok: true, value: undefined };
        }
        await clock.sleep(START_POLL_MS);
    }
}

// The agent starts in `create`; `start` confirms the terminal and waits for the agent.
async function start(exec: Exec, agent: Agent, clock: Clock, id: string): Promise<Result<void>> {
    const confirmed = await inspect(exec, id);
    return confirmed.ok ? awaitAgent(exec, agent, clock, id) : confirmed;
}

function target(value: unknown, path: string): ListedSession & { label: string } {
    const entry = object(value, path);
    return { id: string(entry, "block_id", path), label: string(entry, "label", path) };
}

function parseTargets(value: unknown): (ListedSession & { label: string })[] {
    return array(object(value, "$").results, "$.results").flatMap((item, index) => {
        const path = `$.results[${index}]`;
        const result = object(item, path);
        const status = choice(result, "status", path, RESOLVE_STATUSES);
        if (status === "resolved") {
            return [target(result.target, `${path}.target`)];
        }
        if (status === "ambiguous") {
            const candidates = array(result.candidates, `${path}.candidates`);
            return candidates.map((candidate, at) =>
                target(candidate, `${path}.candidates[${at}]`),
            );
        }
        return [];
    });
}

// Without `context` Rex searches every session. Its label match ignores case, so only an
// exact label is a candidate.
async function find(exec: Exec, { attempt }: SessionQuery): Promise<Result<ListedSession[]>> {
    const payload = JSON.stringify({ kinds: ["block"], queries: [attempt] });
    const resolved = await runJson(
        exec,
        "rex api call target.resolve",
        argv("api", "call", "target.resolve", payload),
        parseTargets,
    );
    if (!resolved.ok) {
        return resolved;
    }
    return {
        ok: true,
        value: resolved.value.filter(({ label }) => label === attempt).map(({ id }) => ({ id })),
    };
}

// The last `lines` lines of the screen and scrollback, ending with a newline as Rex prints it.
function lastLines(text: string, lines: number): string {
    if (lines <= 0) {
        return "";
    }
    const doesEndWithNewline = text.endsWith("\n");
    const all = (doesEndWithNewline ? text.slice(0, -1) : text).split("\n");
    const kept = all.slice(Math.max(all.length - lines, 0)).join("\n");
    return doesEndWithNewline ? `${kept}\n` : kept;
}

async function capture(exec: Exec, id: string, lines: number): Promise<Result<string>> {
    const result = await exec(blockArgv(["capture"], id, "-b", id, "--trim"));
    return result.ok
        ? { ok: true, value: lastLines(result.stdout, lines) }
        : { ok: false, error: `rex capture -b ${id} --trim: ${result.error}` };
}

// The block is alone in its tab, so the tab closes with it; never `rex kill`, never a session.
async function remove(exec: Exec, id: string): Promise<Result<void>> {
    const closed = await run(exec, `rex block close ${id}`, blockArgv(["block", "close"], id, id));
    return isGone(closed) ? { ok: true, value: undefined } : closed;
}

export function rexManager(exec: Exec, agent: Agent, clock: Clock = CLOCK): SessionManager {
    return {
        placement: async (project) => placement(exec, project),
        create: async (spec) => create(exec, spec),
        start: async (id) => start(exec, agent, clock, id),
        observe: async (id) => observe(exec, agent, id),
        find: async (query) => find(exec, query),
        capture: async (id, lines) => capture(exec, id, lines),
        remove: async (id) => remove(exec, id),
    };
}

// `sessions.profile` is AoE's; Rex takes none.
export const rexSessions: SessionManagerFactory = (config) =>
    rexManager(execCommand("rex"), config.sessions);
