// The loop (spec autonomous-loop; design D5 to D7): holds the loop lock for its whole
// life and repeats an iteration, the interval apart. Every outcome of an iteration
// goes on; only a stop request, its own directory about to be removed, a task loop's task that
// cannot advance (spec task-loop), or a thrown error ends it. The log gets the start line, each
// step's start and end lines as they happen and each full report; the notices get what the agent
// must hear: the start line, the first iteration's step lines, each one written as its step
// starts, and per iteration one summary line, its detail lines and the update check's lines,
// written together at its end. The standard output repeats every notice and gets a step line for
// every step of every iteration (change report-loop-activity, design D3, D6). With hosts listed,
// the host inventory's lines follow the start line in a record of their own, and the update
// check's lines in the iteration's record. An iteration that has waited a minute for the run lock
// records its waiting line then, in the notices, the output and the log; one whose wait a stop ends
// records nothing else.

import { acquireLoopLock } from "../attempts/lock.ts";
import { exitCodeFor, type RunReport } from "../report.ts";
import { rootHeldLine } from "../update/check.ts";
import type { UpdateCheck } from "../update/types.ts";
import { beadsPullNotices, type PullFailing } from "./beads-pull-notices.ts";
import { beadsPushNotices, NO_PUSH_TOLD, type ToldPushes } from "./beads-push-notices.ts";
import { failingAttemptNotices, type FailingAttempts } from "./failing-attempts.ts";
import {
    appendLog,
    appendNotices,
    appendStuck,
    readStuck,
    startFiles,
    writeLoopArgs,
    type StuckEntry,
} from "./files.ts";
import {
    areHostsListed,
    hostMemory,
    takeInventory,
    type HostMemory,
    type LoopHosts,
} from "./host-inventory.ts";
import {
    heldNotice,
    inventoryLogEntry,
    inventoryNotices,
    iterationNotices,
    noLoopNotice,
    replacedReason,
    restartNotice,
    startLogLine,
    startNotice,
    stepEndedLogLine,
    stepNotice,
    stepStartedLogLine,
    stopNotice,
    stuckNotices,
    updateFailedDetail,
    updateSkippedDetail,
    waitingLogLine,
    waitingNotice,
    type LockWait,
} from "./notices.ts";
import type { Wait } from "./signals.ts";
import { silentHostNotices, type SilentHosts } from "./silent-hosts.ts";
import type { StepObserver } from "./step-observer.ts";
import type { FormatTime } from "./time.ts";

export type LoopUpdate = { ran: true; check: UpdateCheck } | { ran: false; reason: string }; // ran false: the run lock was held

export interface LoopIo {
    state: string;
    json: boolean;
    now: () => Date;
    wait: Wait;
    stopSignal: () => AbortSignal; // called once the loop lock is held
    // One pipeline run, with the run lock: `stop` ends its wait for the lock and nothing after it,
    // `onBusy` hears of a wait that lasts a minute, and `memory` is what the loop knows of the other
    // hosts. null when the stop ended the wait.
    iterate: (
        observer: StepObserver,
        stop: AbortSignal,
        onBusy: (wait: LockWait) => Promise<void>,
        memory: HostMemory,
    ) => Promise<RunReport | null>;
    render: (report: RunReport) => string; // the text report
    intervalMs: () => number;
    formatTime: FormatTime; // the user's locale and time zone
    stdout: (text: string) => void; // one line
    stderr: (text: string) => void;
    args: string[]; // loopFlags(...) of the loop, written once the loop lock is held
    root?: string; // the plugin directory of the copy that runs, written with args
    version: string | null; // the version of the copy that runs, for the stop before removal
    updateMinutes: () => number; // read after each iteration; 0 = no check
    updateCheck: () => Promise<LoopUpdate>; // one check with --apply, under the run lock
    orphanedAt: () => Promise<Date | null>; // the replacement mark of the loop's own directory
    // Design D1, D6 of add-task-loop, given only by a task loop: the reason its task can no longer
    // advance, else null; the wait after an iteration, else the interval; who holds the loop lock.
    ended?: (report: RunReport) => string | null;
    waitAfter?: (report: RunReport) => number;
    holder?: string;
    hosts?: LoopHosts;
}

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;
const REPLACED_STOP_MS = 13 * DAY_MS;

interface Announcement {
    kind: "restart" | "held";
    installed: string | null;
    at: Date;
}

// Design D6: one per loop, so a restarted loop starts from nothing.
interface LoopMemory extends HostMemory {
    lastCheck: Date | null; // the last check that ran
    announced: Announcement | null;
    failed: boolean; // whether the last check that ran failed
    skippedTold: boolean;
    noLoopTold: boolean; // whether a select step has read every source, so the no-loop line is settled
    firstOther: Date | null; // the first check that found another installed version
    firstIteration: boolean; // until the process's first iteration ends, even with no step run
    silent: SilentHosts; // the hosts told as not answering
    failing: FailingAttempts; // the dispatched attempts their host could not reconcile
    pullFailing: PullFailing;
    pushesTold: ToldPushes;
    withheld: readonly StuckEntry[]; // the stuck tasks recorded and not told yet
}

// Every notice reaches the standard output once, after it is recorded.
async function tell(io: LoopIo, lines: readonly string[]): Promise<void> {
    await appendNotices(io.state, lines);
    for (const line of lines) {
        io.stdout(line);
    }
}

// Each step line of the first iteration is its own notices write, so the relay shows it while the
// step runs; later iterations put it on the standard output alone.
function stepObserver(io: LoopIo, memory: LoopMemory): StepObserver {
    return {
        async started(step, fact) {
            const at = io.now();
            await appendLog(io.state, stepStartedLogLine(at, step, fact, io.json));
            const line = stepNotice(io.formatTime(at), step, fact);
            if (memory.firstIteration) {
                await tell(io, [line]);
            } else {
                io.stdout(line);
            }
        },
        ended: async (step, outcome, ms) =>
            appendLog(io.state, stepEndedLogLine(io.now(), step, outcome, ms, io.json)),
    };
}

async function tellWaiting(io: LoopIo, wait: LockWait): Promise<void> {
    const at = io.now();
    await appendLog(io.state, waitingLogLine(at, wait, io.json));
    await tell(io, [waitingNotice(io.formatTime(at), wait, io.formatTime)]);
}

function messageOf(error: unknown): string {
    return Error.isError(error) ? error.message : String(error);
}

function isDue(io: LoopIo, memory: LoopMemory, now: Date): boolean {
    const minutes = io.updateMinutes();
    return minutes <= 0
        ? false
        : memory.lastCheck === null ||
              now.getTime() - memory.lastCheck.getTime() >= minutes * MINUTE_MS;
}

function updateEntry(io: LoopIo, update: LoopUpdate): string {
    if (io.json) {
        return JSON.stringify(update.ran ? update.check : update);
    }
    return `${update.ran ? update.check.line : `update check skipped: ${update.reason}`}\n`;
}

// A check that did not run (the run lock was held) leaves the last-check time, so the next
// iteration tries again.
async function runCheck(io: LoopIo, memory: LoopMemory): Promise<UpdateCheck | null> {
    const started = io.now();
    if (!isDue(io, memory, started)) {
        return null;
    }
    const update = await io.updateCheck();
    await appendLog(io.state, updateEntry(io, update));
    if (!update.ran) {
        return null;
    }
    memory.lastCheck = started;
    return update.check;
}

function failureLines(check: UpdateCheck, memory: LoopMemory): string[] {
    const hasFailed = check.outcome === "failed";
    const shouldTell = hasFailed && !memory.failed;
    memory.failed = hasFailed;
    return shouldTell ? [updateFailedDetail(check.line)] : [];
}

function skippedLines(check: UpdateCheck, memory: LoopMemory): string[] {
    if (check.outcome !== "skipped" || memory.skippedTold) {
        return [];
    }
    memory.skippedTold = true;
    return [updateSkippedDetail(check.line)];
}

function noteOther(check: UpdateCheck, memory: LoopMemory, at: Date): void {
    if (check.installed === null) {
        return;
    }
    if (check.installed.version === check.running.version) {
        memory.firstOther = null;
        return;
    }
    memory.firstOther ??= at;
}

function isRepeat(last: Announcement | null, next: Announcement): boolean {
    return (
        last !== null &&
        last.kind === next.kind &&
        last.installed === next.installed &&
        next.at.getTime() - last.at.getTime() < DAY_MS
    );
}

const ANNOUNCED: Partial<Record<UpdateCheck["outcome"], Announcement["kind"]>> = {
    installed: "restart",
    held: "held",
};

// A pending hold waits for a person whatever the outcome: an off, skipped or failed check that
// carries one is told with its root's held text.
function hasUnsettledHold(check: UpdateCheck): boolean {
    return check.outcome !== "held" && check.holds.length > 0;
}

function kindOf(check: UpdateCheck): Announcement["kind"] | undefined {
    return hasUnsettledHold(check) ? "held" : ANNOUNCED[check.outcome];
}

function heldText(check: UpdateCheck): string {
    return hasUnsettledHold(check) ? rootHeldLine(check) : check.line;
}

// Told again only for another kind or installed version, or a day after the last time.
function announcement(check: UpdateCheck, memory: LoopMemory, at: Date, time: string): string[] {
    const kind = kindOf(check);
    if (kind === undefined) {
        return [];
    }
    const next = { kind, installed: check.installed?.version ?? null, at };
    if (isRepeat(memory.announced, next)) {
        return [];
    }
    memory.announced = next;
    return [
        kind === "held"
            ? heldNotice(time, heldText(check))
            : restartNotice(time, check.running.version ?? "unknown", next.installed ?? "unknown"),
    ];
}

interface CheckNotices {
    details: string[];
    announced: string[]; // the restart or held line, recorded after every detail line
}

const NO_CHECK: CheckNotices = { details: [], announced: [] };

function checkNotices(
    check: UpdateCheck,
    memory: LoopMemory,
    at: Date,
    time: string,
): CheckNotices {
    noteOther(check, memory, at);
    return {
        details: [...failureLines(check, memory), ...skippedLines(check, memory)],
        announced: announcement(check, memory, at, time),
    };
}

// Design D1, D6 of add-task-loop: a task loop's reason to end, which goes before the stop before
// removal, and its wait after the iteration; the loop passes neither.
async function after(
    io: LoopIo,
    memory: LoopMemory,
    at: Date,
    report: RunReport,
    end: string | null,
): Promise<Removal> {
    const next = await removal(io, memory, at, io.waitAfter?.(report) ?? io.intervalMs());
    return end === null ? next : { ...next, reason: end };
}

// Told once per loop process, after a select step has read every source.
function noLoopLines(report: RunReport, memory: LoopMemory): string[] {
    if (memory.noLoopTold) {
        return [];
    }
    const lines = noLoopNotice(report);
    memory.noLoopTold = lines !== null;
    return lines ?? [];
}

function silentLines(report: RunReport, memory: LoopMemory): string[] {
    const { notices, silent } = silentHostNotices(report, memory.silent);
    memory.silent = silent;
    return notices;
}

function failingLines(report: RunReport, memory: LoopMemory): string[] {
    const { notices, failing } = failingAttemptNotices(report, memory.failing);
    memory.failing = failing;
    return notices;
}

const beadsPullLines = (report: RunReport, memory: LoopMemory): string[] => {
    const { notices, failing } = beadsPullNotices(report, memory.pullFailing);
    memory.pullFailing = failing;
    return notices;
};

const beadsPushLines = (memory: LoopMemory): string[] => {
    const { notices, told } = beadsPushNotices(memory, memory.pushesTold);
    memory.pushesTold = told;
    return notices;
};

// The inventory's lines, timed when it ended, go to the log here and to the notices with the
// record they belong to; a stop during it leaves none.
async function inventory(
    io: LoopIo,
    memory: LoopMemory,
    check: UpdateCheck | null,
    stop: AbortSignal,
): Promise<string[]> {
    const hosts = await takeInventory(io.hosts, memory, check, io.version, stop);
    if (hosts === null) {
        return [];
    }
    const ended = io.now();
    const runner = io.hosts?.runner ?? null;
    await appendLog(io.state, inventoryLogEntry(ended, hosts, runner, io.json));
    return inventoryNotices(io.formatTime(ended), hosts, runner);
}

interface Checked {
    check: UpdateCheck | null; // null: no check ran
    hosts: string[]; // the lines of the inventory made after it
}

// An iteration that ends a task loop, or during which a stop was asked, runs no check. The
// inventory follows only a check that ran.
async function checkAndInventory(
    io: LoopIo,
    memory: LoopMemory,
    stop: AbortSignal,
    end: string | null,
): Promise<Checked> {
    if (stop.aborted || end !== null) {
        return { check: null, hosts: [] };
    }
    const check = await runCheck(io, memory);
    return { check, hosts: check === null ? [] : await inventory(io, memory, check, stop) };
}

// Returns the wait that follows, and the stop reason (a task loop's end, or the stop before
// removal), if any: the summary line's next time is read from the same wait, taken after the
// update check. An iteration that ends a task loop runs no check, so no restart line follows it.
// null when a stop ended the wait for the run lock: the iteration never started.
async function iteration(
    io: LoopIo,
    stop: AbortSignal,
    memory: LoopMemory,
): Promise<Removal | null> {
    const report = await io.iterate(
        stepObserver(io, memory),
        stop,
        async (wait) => tellWaiting(io, wait),
        memory,
    );
    if (report === null) {
        return null;
    }
    memory.firstIteration = false;
    await appendLog(io.state, io.json ? JSON.stringify(report) : `${io.render(report)}\n`);
    const stuck = stuckNotices(report, await readStuck(io.state), memory.withheld);
    memory.withheld = stuck.withheld ?? memory.withheld;
    for (const entry of stuck.entries) {
        await appendStuck(io.state, entry);
    }
    const end = io.ended?.(report) ?? null;
    const { check, hosts } = await checkAndInventory(io, memory, stop, end);
    const ended = io.now();
    const time = io.formatTime(ended);
    const updates = check === null ? NO_CHECK : checkNotices(check, memory, ended, time);
    const next = await after(io, memory, ended, report, end);
    const times = { ended: time, next: io.formatTime(new Date(ended.getTime() + next.waitMs)) };
    // A stop asked during the check or the inventory records none of their lines: a restart line
    // would have the relay start the stopping loop again. The next start checks anew.
    const told: CheckNotices & { hosts: string[] } = stop.aborted
        ? { ...NO_CHECK, hosts: [] }
        : { ...updates, hosts };
    const last = [
        ...told.details,
        ...noLoopLines(report, memory),
        ...silentLines(report, memory),
        ...failingLines(report, memory),
        ...beadsPushLines(memory),
        ...beadsPullLines(report, memory),
    ];
    const lines = iterationNotices(report, stuck.notices, times, last);
    await tell(io, [...lines, ...told.announced, ...told.hosts]);
    return next;
}

// Design D11: a mark that cannot be read counts as none.
async function readMark(io: LoopIo): Promise<Date | null> {
    try {
        return await io.orphanedAt();
    } catch {
        return null;
    }
}

interface Removal {
    reason: string | null;
    waitMs: number;
}

// The stop reason once the loop's directory is 13 days replaced, else null, and the wait after
// the iteration, cut to the time left until then. Without a mark the date is the loop's own first
// sighting of another version, so the reason is hedged.
async function removal(
    io: LoopIo,
    memory: LoopMemory,
    at: Date,
    interval: number,
): Promise<Removal> {
    const mark = await readMark(io);
    const replaced = mark ?? memory.firstOther;
    const leftMs =
        replaced === null ? Infinity : replaced.getTime() + REPLACED_STOP_MS - at.getTime();
    return leftMs > 0
        ? { reason: null, waitMs: Math.min(interval, leftMs) }
        : { reason: replacedReason(io.version, mark !== null), waitMs: interval };
}

// A stop request ends the wait at once, and an iteration's wait for the run lock too; once an
// iteration has the lock, the stop is seen when it ends.
// The wait ends early when the stop before removal falls within it, so no interval outlasts it.
async function repeat(io: LoopIo, stop: AbortSignal): Promise<string> {
    const memory: LoopMemory = {
        ...hostMemory(),
        lastCheck: null,
        announced: null,
        failed: false,
        skippedTold: false,
        noLoopTold: false,
        firstOther: null,
        firstIteration: true,
        silent: new Set(),
        failing: new Map(),
        pullFailing: null,
        pushesTold: NO_PUSH_TOLD,
        withheld: [],
    };
    await tell(io, await inventory(io, memory, null, stop));
    while (!stop.aborted) {
        const next = await iteration(io, stop, memory);
        if (next === null || stop.aborted) {
            break;
        }
        if (next.reason !== null) {
            return next.reason;
        }
        await io.wait(next.waitMs, stop);
    }
    return String(stop.reason);
}

async function run(io: LoopIo): Promise<number> {
    try {
        await startFiles(io.state);
        await writeLoopArgs(io.state, io.args, io.root);
        const stop = io.stopSignal();
        const started = io.now();
        await tell(io, [startNotice(io.formatTime(started), areHostsListed(io.hosts))]);
        await appendLog(io.state, startLogLine(started, io.json));
        const reason = await repeat(io, stop);
        await tell(io, [stopNotice(io.formatTime(io.now()), reason)]);
        return 0;
    } catch (error) {
        const message = messageOf(error);
        io.stderr(`autonomous loop failed: ${message}`);
        await tell(io, [stopNotice(io.formatTime(io.now()), `runner error: ${message}`)]);
        return 1;
    }
}

export async function runLoop(io: LoopIo): Promise<number> {
    const lock = await acquireLoopLock(io.state, process.pid, io.now(), io.holder);
    if (!lock.ok) {
        io.stderr(lock.error);
        return exitCodeFor("not-evaluable");
    }
    try {
        return await run(io);
    } finally {
        await lock.release();
    }
}
