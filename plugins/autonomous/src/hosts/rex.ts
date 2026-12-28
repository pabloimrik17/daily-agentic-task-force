// A command answers through files that `rex cp` copies back, never through the screen or `rex
// wait`'s status: a block can close before it is read, and a long line wraps on screen.

import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { hostname, tmpdir } from "node:os";
import { join } from "node:path";

import type { Exec } from "../exec.ts";
import { parseError } from "../label-triage/trackers/cli-json.ts";
import { shellQuote } from "../shell-quote.ts";
import { object, string } from "../validate.ts";
import type { CopyResult, HostContract, HostFailure, HostRunResult } from "./contract.ts";

type RexExec = (timeoutMs: number) => Exec;

interface Clock {
    now: () => number;
}

const CLOCK: Clock = { now: () => Date.now() };

const TERMINAL = "com.superlogical.terminal.shell";

// Under the host's home, not its temporary directory: `rex cp` resolves a remote path from home.
const WORK_ROOT = ".cache/autonomous-hosts";

const RESULT_FILES = ["out", "err", "code"] as const;

// `--for` ends the wait; the margin only keeps the process alive until it does.
const WAIT_MARGIN_MS = 5000;

// Each cleanup call has its own bound, so it still runs once the caller's limit has passed.
const CLEANUP_MS = 10_000;

// A refused, unknown or silent host: Rex exits 4 with one of these. An address it cannot reach at
// all says `connecting to Rex server`; a known host whose network is gone says
// `host "<label>" could not be reached:`.
const UNREACHABLE = /connecting to Rex server|host ".*" could not be reached:/;

// A block or session already gone answers 404 not_found.
const GONE = /\b404\b|\bnot_found\b|\bnot found\b/;

// A block that closes while a call is attached to it answers this instead. Only the cleanup reads
// it as gone.
const CLOSED = /\bblock \S+ closed$/;

// For a host whose startup files add neither: `bun` lives in `~/.bun/bin` and `claude` in
// `~/.local/bin`. The second goes last, so nothing the host already resolves changes.
export const PRELUDE = 'PATH="$HOME/.bun/bin:$PATH:$HOME/.local/bin"; export PATH;';

interface Dependencies {
    exec: RexExec;
    clock: Clock;
    newId: () => string;
    machine: string;
}

interface Operation {
    deps: Dependencies;
    label: string;
    name: string; // in every reason: "run claude", "copy <path> to the host"
    limitMs: number;
    deadline: number;
}

type Got<T> = { ok: true; value: T } | { ok: false; failure: HostFailure };

type Step = { ok: true; stdout: string } | { ok: false; error: string; failure: HostFailure };

interface Answer {
    out: string | undefined;
    err: string | undefined;
    code: string | undefined;
}

function operation(
    dependencies: Dependencies,
    label: string,
    name: string,
    limitMs: number,
): Operation {
    return {
        deps: dependencies,
        label,
        name,
        limitMs,
        deadline: dependencies.clock.now() + limitMs,
    };
}

// `-S` and the label as two words: a label can hold a space. With no Rex server a call fails
// instead of starting one.
function rexArgv(label: string, args: readonly string[]): string[] {
    return ["--autostart=false", "--color", "never", "-S", label, ...args];
}

function plain(error: string): string {
    return error
        .replace(/^rex failed: /, "")
        .replace(/^Error: /, "")
        .replaceAll(/\s+/g, " ")
        .trim();
}

function timedOut(op: Operation): HostFailure {
    return {
        kind: "timed-out",
        reason: `${op.label}: ${op.name} did not end within its limit of ${op.limitMs / 1000} s`,
    };
}

function failed(op: Operation, detail: string): HostFailure {
    return { kind: "error", reason: `${op.label}: ${op.name}: ${detail}` };
}

function left(op: Operation): number {
    return op.deadline - op.deps.clock.now();
}

// A call that fails after the caller's limit has passed failed because of it, unless it is a
// cleanup call, which has its own bound.
async function call(
    op: Operation,
    command: string,
    args: readonly string[],
    timeoutMs: number,
    isCleanup = false,
): Promise<Step> {
    const result = await op.deps.exec(timeoutMs)(rexArgv(op.label, args));
    if (result.ok) {
        return { ok: true, stdout: result.stdout };
    }
    const { error } = result;
    if (UNREACHABLE.test(error)) {
        const reason = `${op.label} could not be reached: ${plain(error)}`;
        return { ok: false, error, failure: { kind: "unreachable", reason } };
    }
    const failure =
        !isCleanup && left(op) <= 0 ? timedOut(op) : failed(op, `${command}: ${plain(error)}`);
    return { ok: false, error, failure };
}

async function bounded(
    op: Operation,
    command: string,
    args: readonly string[],
    marginMs = 0,
): Promise<Step> {
    const ms = left(op);
    return ms <= 0
        ? Promise.resolve({ ok: false, error: "", failure: timedOut(op) })
        : call(op, command, args, ms + marginMs);
}

function parsed<T>(
    op: Operation,
    command: string,
    step: Step,
    parse: (value: unknown) => T,
): Got<T> {
    if (!step.ok) {
        return step;
    }
    try {
        return { ok: true, value: parse(JSON.parse(step.stdout)) };
    } catch (error) {
        return { ok: false, failure: failed(op, parseError(command, error)) };
    }
}

function parseCreated(value: unknown): string {
    return string(object(value, "$"), "session_id", "$");
}

function parseBlockId(value: unknown): string {
    return string(object(value, "$"), "block_id", "$");
}

async function createSession(op: Operation): Promise<Got<string>> {
    const create = "rex api call session.create";
    const label = `⌂ autonomous · desde ${op.deps.machine}`;
    const payload = JSON.stringify({ label, initial_windows: [] });
    return parsed(
        op,
        create,
        await bounded(op, create, ["api", "call", "session.create", payload]),
        parseCreated,
    );
}

const NEW_BLOCK = "rex api call session.new_block";

// A shell block created through the API is in no window (`"placement":"detached"`).
// `isInteractive` reads the shell's startup files, so the command sees what the person's own
// terminal has on that host.
function newBlockArgs(sessionId: string, script: string, isInteractive?: true): string[] {
    const payload = {
        flavor: TERMINAL,
        options: { command: ["sh", "-c", script], interactive: isInteractive },
    };
    return ["api", "call", "-s", sessionId, "session.new_block", JSON.stringify(payload)];
}

// `argv` runs as a command, never inside a group that could exit the shell, so `code` is
// written whatever the command exits with. The shell then exits 0 and its block closes.
function script(argv: readonly string[], dir: string): string {
    const command = argv.map((word) => shellQuote(word)).join(" ");
    return `${PRELUDE} d="$HOME/${dir}"; mkdir -p "$d"; ${command} >"$d/out" 2>"$d/err"; echo $? >"$d/code"`;
}

function waitArgs(sessionId: string, block: string, ms: number): string[] {
    return ["wait", "-s", sessionId, block, "--for", `${Math.ceil(ms / 1000)}s`];
}

// Only blocks until the command ends: a block that closed first answers "not found".
async function waitFor(op: Operation, sessionId: string, block: string): Promise<Step> {
    return bounded(op, "rex wait", waitArgs(sessionId, block, left(op)), WAIT_MARGIN_MS);
}

function isGoneAtCleanup(error: string): boolean {
    return GONE.test(error) || CLOSED.test(error.trim());
}

async function close(op: Operation, sessionId: string, block: string): Promise<Got<void>> {
    const payload = JSON.stringify({ block_id: block });
    const step = await call(
        op,
        "rex api call block.close",
        ["api", "call", "-s", sessionId, "block.close", payload],
        CLEANUP_MS,
        true,
    );
    return step.ok || isGoneAtCleanup(step.error) ? { ok: true, value: undefined } : step;
}

// A second detached block removes the work directory; the session's end closes it.
async function removeDir(
    op: Operation,
    sessionId: string,
    dir: string,
    blocks: string[],
): Promise<Got<void>> {
    const made = parsed(
        op,
        NEW_BLOCK,
        await call(
            op,
            NEW_BLOCK,
            newBlockArgs(sessionId, `d="$HOME/${dir}"; rm -rf "$d"`),
            CLEANUP_MS,
            true,
        ),
        parseBlockId,
    );
    if (!made.ok) {
        return made;
    }
    blocks.push(made.value);
    const waited = await call(
        op,
        "rex wait",
        waitArgs(sessionId, made.value, CLEANUP_MS),
        CLEANUP_MS + WAIT_MARGIN_MS,
        true,
    );
    return waited.ok || isGoneAtCleanup(waited.error) ? { ok: true, value: undefined } : waited;
}

async function readLocal(path: string): Promise<string | undefined> {
    try {
        return await readFile(path, "utf8");
    } catch {
        return undefined;
    }
}

async function readAnswer(local: string): Promise<Answer> {
    const [out, err, code] = await Promise.all(
        RESULT_FILES.map(async (file) => readLocal(join(local, file))),
    );
    return { out, err, code };
}

function outcome(op: Operation, answer: Answer & { code: string }): HostRunResult {
    const code = answer.code.trim();
    if (!/^\d+$/.test(code)) {
        return failed(op, `the exit code file holds ${JSON.stringify(code)}, not an exit code`);
    }
    const stdout = answer.out ?? "";
    const stderr = answer.err ?? "";
    const exit = Number(code);
    return exit === 0
        ? { kind: "succeeded", stdout, stderr }
        : { kind: "failed", code: exit, stdout, stderr };
}

function detail(step: Step, command: string): string {
    return step.ok || step.error === "" ? "" : ` (${command}: ${plain(step.error)})`;
}

// With no exit code, a limit that has passed means the command had not ended.
async function settle(
    op: Operation,
    sessionId: string,
    block: string,
    dir: string,
    local: string,
): Promise<HostRunResult> {
    const waited = await waitFor(op, sessionId, block);
    if (!waited.ok && waited.failure.kind === "unreachable") {
        return waited.failure;
    }
    const sources = RESULT_FILES.map((file) => `:${dir}/${file}`);
    const copied = await bounded(op, "rex cp", ["cp", "-s", sessionId, ...sources, `${local}/`]);
    if (!copied.ok && copied.failure.kind !== "error") {
        return copied.failure;
    }
    const answer = await readAnswer(local);
    if (answer.code !== undefined) {
        if (!copied.ok) {
            return copied.failure;
        }
        const missing = RESULT_FILES.filter((file) => answer[file] === undefined);
        return missing.length > 0
            ? failed(op, `rex cp did not copy back ${missing.join(", ")}`)
            : outcome(op, { ...answer, code: answer.code });
    }
    if (left(op) <= 0) {
        return timedOut(op);
    }
    const why = `${detail(waited, "rex wait")}${detail(copied, "rex cp")}`;
    return failed(op, `the exit code file is missing${why}`);
}

interface Worked {
    result: HostRunResult;
    leftover: HostFailure | undefined;
}

// Every block it creates is added to `blocks`.
async function work(
    op: Operation,
    sessionId: string,
    argv: readonly string[],
    blocks: string[],
): Promise<Worked> {
    if (left(op) <= 0) {
        return { result: { ...timedOut(op), started: false }, leftover: undefined };
    }
    const dir = `${WORK_ROOT}/${op.deps.newId()}`;
    const made = parsed(
        op,
        NEW_BLOCK,
        await bounded(op, NEW_BLOCK, newBlockArgs(sessionId, script(argv, dir), true)),
        parseBlockId,
    );
    if (!made.ok) {
        return { result: made.failure, leftover: undefined };
    }
    blocks.push(made.value);
    const local = await mkdtemp(join(tmpdir(), "autonomous-hosts-"));
    try {
        const result = await settle(op, sessionId, made.value, dir, local);
        const removed = await removeDir(op, sessionId, dir, blocks);
        return { result, leftover: removed.ok ? undefined : removed.failure };
    } finally {
        await rm(local, { recursive: true, force: true });
    }
}

async function killSession(
    op: Operation,
    sessionId: string,
    blocks: readonly string[],
): Promise<HostFailure | undefined> {
    const step = await call(op, "rex kill", ["kill", sessionId], CLEANUP_MS, true);
    if (step.ok || GONE.test(step.error)) {
        return undefined;
    }
    if (step.failure.kind !== "unreachable") {
        await Promise.all(blocks.map(async (block) => close(op, sessionId, block)));
    }
    return step.failure;
}

async function run(
    dependencies: Dependencies,
    label: string,
    argv: readonly string[],
    limitMs: number,
): Promise<HostRunResult> {
    const op = operation(dependencies, label, `run ${argv[0] ?? ""}`.trim(), limitMs);
    const created = await createSession(op);
    if (!created.ok) {
        return { ...created.failure, started: false };
    }
    const blocks: string[] = [];
    let worked: Worked;
    let killed: HostFailure | undefined;
    try {
        worked = await work(op, created.value, argv, blocks);
    } finally {
        killed = await killSession(op, created.value, blocks);
    }
    const leftover = worked.leftover ?? killed;
    // A cleanup failure replaces an answer, never another failure.
    const isAnswered = worked.result.kind === "succeeded" || worked.result.kind === "failed";
    return isAnswered && leftover !== undefined ? leftover : worked.result;
}

async function copy(
    dependencies: Dependencies,
    label: string,
    name: string,
    args: readonly string[],
    limitMs: number,
): Promise<CopyResult> {
    const op = operation(dependencies, label, name, limitMs);
    const created = await createSession(op);
    if (!created.ok) {
        return created.failure;
    }
    let step: Step;
    let killed: HostFailure | undefined;
    try {
        step = await bounded(op, "rex cp", ["cp", "-s", created.value, ...args]);
    } finally {
        killed = await killSession(op, created.value, []);
    }
    // A cleanup failure replaces a success, never another failure.
    return step.ok ? (killed ?? { kind: "succeeded" }) : step.failure;
}

export function shortHostname(): string {
    return hostname().split(".", 1)[0] ?? "";
}

export function rexHostContract(
    exec: RexExec,
    clock: Clock = CLOCK,
    newId: () => string = randomUUID,
    machine: string = shortHostname(),
): HostContract {
    const dependencies: Dependencies = { exec, clock, newId, machine };
    return {
        run: async (label, argv, limitMs) => run(dependencies, label, argv, limitMs),
        copyTo: async (label, local, remote, limitMs) =>
            copy(dependencies, label, `copy ${local} to the host`, [local, `:${remote}`], limitMs),
        copyFrom: async (label, remote, local, limitMs) =>
            copy(
                dependencies,
                label,
                `copy ${remote} from the host`,
                [`:${remote}`, local],
                limitMs,
            ),
    };
}
