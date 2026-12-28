// `--restart-loop` (spec autonomous-loop, "Restarting the loop"; design D9): checks for an
// update, sends the live loop one SIGTERM, waits for it to end, checks again when the run lock
// kept the first check from running, and prints the line that starts it again, on the loop's
// previous copy when that check found a hold, read no installed version, or the 9 minutes leave
// no room for it. It starts nothing itself: the command runs the `start:` line. Like
// `--stop-loop` it signals once, never twice, and leaves a stale lock for the next loop.

import { join } from "node:path";

import { parseArgs } from "../args.ts";
import { isLoopAlive, readLoopLock } from "../attempts/lock.ts";
import { taskKey } from "../attempts/record.ts";
import { CLI_TIMEOUT_MS } from "../exec.ts";
import { shellQuote } from "../shell-quote.ts";
import { rootHeldLine } from "../update/check.ts";
import { pendingHolds, readAcceptedHolds, readDeclaredHolds } from "../update/holds.ts";
import type { UpdateCheck } from "../update/types.ts";
import { readLoopArgs, readLoopRoot } from "./files.ts";
import { loopFlags, type LoopFlags } from "./loop-args.ts";
import type { Wait } from "./signals.ts";

export const RESTART_POLL_MS = 250;
export const RESTART_WAIT_MS = 9 * 60_000;

// The longest second check: an --apply check makes at most four `claude` calls.
const RECHECK_MS = 4 * CLI_TIMEOUT_MS;

// The runner's "wait" code: the command stopped or started nothing; the loop may still be running.
const WAIT_EXIT_CODE = 2;
const FAILED_EXIT_CODE = 1;

export interface RestartIo {
    state: string; // the loop's directory: a task loop's with a task (design D8 of add-task-loop)
    stateDir?: string; // the state directory, where accepted holds are recorded; absent, state
    now: () => Date;
    wait: Wait;
    stdout: (text: string) => void;
    stderr: (text: string) => void;
    signal: (pid: number) => void; // the real one is process.kill(pid, "SIGTERM"); it throws like it
    given: LoopFlags; // apply, force and json are true only when given; the valued flags are undefined when not
    updateCheck: () => Promise<UpdateCheck>; // one check with --apply, under the run lock
    recheck?: () => Promise<UpdateCheck | null>; // once the loop has ended: the check again when the first found the run lock held, else null
    recheckDue?: () => boolean; // whether recheck runs a check, after the first one; absent, it runs after any skipped first check
}

function failed(io: RestartIo, message: string): number {
    io.stderr(message);
    return FAILED_EXIT_CODE;
}

function notRunning(io: RestartIo): number {
    const { task } = io.given;
    const only = task === undefined ? "" : ` --task ${taskKey(task.source, task.id)}`;
    io.stdout("loop stopped: not running");
    io.stdout(`start one with /autonomous:loop --apply${only}`);
    return WAIT_EXIT_CODE;
}

function ownerless(io: RestartIo): number {
    return failed(
        io,
        "cannot restart the loop: its lock names no owner (a loop still starting, or a damaged lock)",
    );
}

// A missing or unparsable record leaves only the always-on `--apply`.
async function recordedFlags(state: string): Promise<LoopFlags> {
    const recorded = await readLoopArgs(state);
    const parsed = recorded === null ? null : parseArgs(["--loop", ...recorded]);
    return parsed?.ok === true
        ? parsed.args
        : {
              apply: true,
              force: false,
              json: false,
              grills: undefined,
              parallel: undefined,
              interval: undefined,
          };
}

// The given valued flags replace the recorded ones; a recorded `--force` or `--json` stays.
function mergedFlags(recorded: LoopFlags, given: LoopFlags): LoopFlags {
    return {
        apply: true,
        force: recorded.force || given.force,
        json: recorded.json || given.json,
        grills: given.grills ?? recorded.grills,
        parallel: given.parallel ?? recorded.parallel,
        interval: given.interval ?? recorded.interval,
        sessionManager: given.sessionManager ?? recorded.sessionManager,
        task: given.task ?? recorded.task,
    };
}

// Undefined when the signal was sent or the loop was already gone, otherwise the exit code.
function send(pid: number, io: RestartIo): number | undefined {
    try {
        io.signal(pid);
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ESRCH") {
            const message = Error.isError(error) ? error.message : String(error);
            return failed(io, `cannot restart the loop (pid ${pid}): ${message}`);
        }
    }
    return undefined;
}

// Polls from the signal on; the last look is at what is left of the wait.
async function hasLoopEnded(io: RestartIo, left: number): Promise<boolean> {
    for (let waited = 0; ; waited += RESTART_POLL_MS) {
        if (!(await isLoopAlive(io.state, io.now()))) {
            return true;
        }
        if (waited >= left) {
            return false;
        }
        await io.wait(RESTART_POLL_MS);
    }
}

// The line is run in a shell: a word with a character the shell reads (a GitHub id's `#`) is quoted.
function startLine(root: string, flags: LoopFlags): string {
    const script = shellQuote(join(root, "src", "run.ts"));
    const words = loopFlags(flags).map((word) =>
        /^[\w.:/=@-]+$/.test(word) ? word : shellQuote(word),
    );
    return `start: bun ${script} --loop ${words.join(" ")}`;
}

// The wait counts from the restart's start: `deadline` is 9 minutes after it, the update check
// included.
async function stopAndStart(
    pid: number,
    check: UpdateCheck,
    flags: LoopFlags,
    io: RestartIo,
    deadline: number,
) {
    const sent = send(pid, io);
    if (sent !== undefined) {
        return sent;
    }
    if (!(await hasLoopEnded(io, deadline - io.now().getTime()))) {
        io.stdout("loop restart: the loop did not stop within 9 minutes; nothing started");
        return FAILED_EXIT_CODE;
    }
    return startAfterStop(check, flags, io, deadline);
}

// A pending hold waits for a person whatever the outcome: an off, skipped or failed check that
// carries one prints its held text before its own line.
function doesWaitForYou(check: UpdateCheck): boolean {
    return check.outcome === "held" || check.holds.length > 0;
}

function printCheck(check: UpdateCheck, io: RestartIo): void {
    if (check.outcome !== "held" && check.holds.length > 0) {
        io.stdout(rootHeldLine(check));
    }
    io.stdout(check.line);
}

async function checkAgain(io: RestartIo): Promise<UpdateCheck | null> {
    const again = (await io.recheck?.()) ?? null;
    if (again !== null) {
        printCheck(again, io);
    }
    return again;
}

// A file read, as withRootHolds does: the holds the copy declares and this machine has not accepted.
async function doesDeclarePendingHold(io: RestartIo, root: string): Promise<boolean> {
    const declared = await readDeclaredHolds(root);
    return pendingHolds(declared, await readAcceptedHolds(io.stateDir ?? io.state)).length > 0;
}

// A hold found by the second check starts the loop again on the copy it ran from, recorded with
// its arguments, else this copy. When that copy declares a pending hold too, nothing starts:
// /autonomous:loop --apply asks it.
async function startPrevious(check: UpdateCheck, flags: LoopFlags, io: RestartIo) {
    const root = (await readLoopRoot(io.state)) ?? check.running.directory;
    if (await doesDeclarePendingHold(io, root)) {
        io.stdout("loop restart: waiting for you; the loop stopped and nothing started");
        return WAIT_EXIT_CODE;
    }
    io.stdout(startLine(root, flags));
    return 0;
}

const READ_NO_INSTALL: ReadonlySet<UpdateCheck["outcome"]> = new Set(["off", "skipped", "failed"]);

// An off or skipped check, or one that failed before it read the install, saw no other version:
// the loop starts again on the copy it recorded, not on this one, which can be older.
async function startFrom(check: UpdateCheck, flags: LoopFlags, io: RestartIo) {
    if (READ_NO_INSTALL.has(check.outcome) && check.installed === null) {
        return startPrevious(check, flags, io);
    }
    io.stdout(startLine(check.root, flags));
    return 0;
}

function isRecheckDue(check: UpdateCheck, io: RestartIo): boolean {
    return io.recheck !== undefined && (io.recheckDue?.() ?? check.outcome === "skipped");
}

// The second check, due when the first found the run lock held, runs only when what is left of
// the 9 minutes holds its longest run, so the command ends within the Bash limit.
function hasNoTimeToCheckAgain(check: UpdateCheck, io: RestartIo, deadline: number): boolean {
    return isRecheckDue(check, io) && deadline - io.now().getTime() < RECHECK_MS;
}

async function startAfterStop(
    check: UpdateCheck,
    flags: LoopFlags,
    io: RestartIo,
    deadline: number,
) {
    io.stdout("loop stopped");
    if (hasNoTimeToCheckAgain(check, io, deadline)) {
        io.stdout("loop restart: no time left to check again; starting the previous version");
        return startPrevious(check, flags, io);
    }
    const again = await checkAgain(io);
    return again !== null && doesWaitForYou(again)
        ? startPrevious(check, flags, io)
        : startFrom(again ?? check, flags, io);
}

async function restartOwner(pid: number, io: RestartIo): Promise<number> {
    const started = io.now().getTime();
    const flags = mergedFlags(await recordedFlags(io.state), io.given);
    const check = await io.updateCheck();
    printCheck(check, io);
    if (doesWaitForYou(check)) {
        io.stdout("loop restart: waiting for you; nothing stopped");
        return WAIT_EXIT_CODE;
    }
    return stopAndStart(pid, check, flags, io, started + RESTART_WAIT_MS);
}

export async function restartLoop(io: RestartIo): Promise<number> {
    const lock = await readLoopLock(io.state);
    switch (lock.kind) {
        case "alive": {
            return restartOwner(lock.pid, io);
        }
        case "ownerless": {
            return ownerless(io);
        }
        default: {
            return notRunning(io);
        }
    }
}
