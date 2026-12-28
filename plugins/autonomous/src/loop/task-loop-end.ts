// The end of a task loop (spec task-loop, "A task loop ends when its task cannot advance",
// "A task loop keeps waiting"; design D3, D4, D11 of add-task-loop): read from the iteration's
// report alone, so a run given the same task reports the same reason, except a merge by hand,
// which only a task loop finishes (D7). Each row of D3's table is one predicate, in its order;
// the first that holds gives the why. Anything else is a wait.

import type { LaunchData } from "../attempts/launch.ts";
import type { ReconcileData, ReconciledAttempt } from "../attempts/reconcile.ts";
import { OPEN_STATES, parseAttemptId, taskKey, type TaskRef } from "../attempts/record.ts";
import { dispatchedName, type Dispatched } from "../dispatch/follow.ts";
import type { RunReport } from "../report.ts";
import type { Exclusion } from "../select/types.ts";

// Design D4: whether the last iteration's launch waited on unreadable prerequisites. One per task
// loop process, so a restart starts from nothing.
export interface TaskLoopMemory {
    unreadable: boolean;
}

const HELD_LOCK_WAIT_MS = 60_000;

// What the predicates read: the task's attempts as reconcile left them, here and still open on
// another host, whether reconcile ran through (so they can be trusted to list every open one), what
// it says of a host that is another machine, whether the quota gate stopped the iteration, and the
// launch step's wait.
interface Pass {
    attempts: ReconciledAttempt[];
    elsewhere: (Dispatched & { host: string })[];
    cleanups: readonly string[];
    reconciled: boolean;
    taskHost: ReconcileData["taskHost"];
    stoppedByQuota: boolean;
    launch: Partial<LaunchData>;
    reason: string | null; // launch's reasons[0]
    unreadableTwice: boolean;
}

type Row = (pass: Pass) => string | null;

function isOfTask(id: string, task: TaskRef): boolean {
    const parsed = parseAttemptId(id);
    return parsed !== null && parsed.task.source === task.source && parsed.task.id === task.id;
}

function isExcludedAs(pass: Pass, ...reasons: Exclusion[]): boolean {
    const { waited, excluded } = pass.launch;
    return waited === "excluded" && excluded != null && reasons.includes(excluded.reason);
}

function detailOf(pass: Pass): string | null {
    return pass.launch.excluded?.detail ?? null;
}

// Launch reports a supplied task's retained attempt as an `open-attempt` wait, before the `taken`
// exclusion: the row reads reconcile's attempts instead, so it also catches an attempt retained
// during this iteration.
const retained: Row = ({ attempts, elsewhere }) => {
    const found = attempts.find(({ state }) => state === "retained");
    if (found === undefined) {
        const there = elsewhere.find(({ state }) => state === "retained");
        return there === undefined
            ? null
            : `needs you: ${dispatchedName(there)} retained on ${there.host}`;
    }
    return `needs you: ${found.id} retained${found.detail === null ? "" : `: ${found.detail}`}`;
};

// A merge closes the task while its ready-to-merge session may still run: the task loop ends only
// once reconcile ran through and no attempt of the task is open, so the iteration that finalises
// the attempt still tells it. Until then launch's wait is the task loop's wait.
const notOpen: Row = (pass) =>
    pass.launch.waited === "not-open" && pass.reconciled && !doesHoldOpen(pass)
        ? "is not an open task"
        : null;

// A merge by hand whose finish failed waits, so the next iteration tries the finish again.
const merged: Row = (pass) =>
    isExcludedAs(pass, "merged") && pass.launch.excluded?.retry !== true ? "merged by hand" : null;

// A stage label with no stage behind it is excluded before launch names the stage: the
// exclusion's detail names it, else the stage the iteration's finalised attempt left the task at.
function reachedStage(pass: Pass): string {
    const finalised = pass.attempts.find(
        ({ before, state, stageNow }) =>
            before === "started" &&
            state === "completed" &&
            stageNow !== null &&
            stageNow !== "closed",
    );
    return detailOf(pass) ?? pass.launch.stage ?? finalised?.stageNow ?? "its next stage";
}

const noStage: Row = (pass) =>
    isExcludedAs(pass, "unsupported-stage") || pass.launch.waited === "no-implementation"
        ? `reached ${reachedStage(pass)}, which has no stage yet`
        : null;

// The task's own session can leave two stage labels for a moment while it moves the task on.
const unclassified: Row = (pass) =>
    isExcludedAs(pass, "classification") && pass.reconciled && !doesHoldOpen(pass)
        ? `needs you: ${detailOf(pass) ?? "lacks a label group"}`
        : null;

const marked: Row = (pass) =>
    isExcludedAs(pass, "triage-me") ? "needs you: marked triage-me" : null;

// A split parent names its open subtasks; with none named, every subtask is closed.
const split: Row = (pass) => {
    if (!isExcludedAs(pass, "split")) {
        return null;
    }
    const subtasks = detailOf(pass);
    return subtasks === null
        ? "split; every subtask closed, ready to close"
        : `split into ${subtasks}`;
};

// A task loop asks no host, so `host-out` there only says that the task's host is another machine.
// Only the loop launches there, and it leaves a followed task alone. When the quota gate stopped the
// iteration, `launch` did not run, and reconcile's own word on the host stands in for it.
const hostElsewhere: Row = (pass) => {
    if (isExcludedAs(pass, "host-out")) {
        return detailOf(pass);
    }
    return pass.stoppedByQuota && pass.reconciled && !doesHoldOpen(pass)
        ? (pass.taskHost?.detail ?? null)
        : null;
};

// An open attempt or a pending cleanup of the task holds `taken` too: only one is left to
// someone else.
function doesHoldOpen({ attempts, elsewhere, cleanups }: Pass): boolean {
    return (
        elsewhere.length > 0 ||
        attempts.some(({ id, state }) => OPEN_STATES.includes(state) || cleanups.includes(id))
    );
}

const taken: Row = (pass) =>
    (isExcludedAs(pass, "taken") || pass.launch.waited === "taken") &&
    pass.reconciled &&
    !doesHoldOpen(pass)
        ? "taken by someone else"
        : null;

const STUCK_WAITS: ReadonlySet<LaunchData["waited"] | undefined> = new Set([
    "repository",
    "prerequisites",
]);

const stuck: Row = (pass) =>
    STUCK_WAITS.has(pass.launch.waited)
        ? `needs you: ${detailOf(pass) ?? pass.reason ?? "stuck"}`
        : null;

const unreadableTwice: Row = ({ unreadableTwice: twice, reason }) =>
    twice ? `needs you: ${reason ?? "unreadable prerequisites"}` : null;

const ROWS: readonly Row[] = [
    retained,
    notOpen,
    merged,
    noStage,
    unclassified,
    marked,
    split,
    taken,
    hostElsewhere,
    stuck,
    unreadableTwice,
];

function elsewhereOf(data: ReconcileData | null | undefined, task: TaskRef): Pass["elsewhere"] {
    return (data?.hosts ?? [])
        .flatMap(({ host, open }) => open.map((each) => ({ host, ...each })))
        .filter((each) => each.task === taskKey(task.source, task.id));
}

// Reconcile's attempts count only when it ran through, so a failed listing is never read as no
// open attempt.
function reconciledOf(
    report: RunReport,
    task: TaskRef,
): Pick<Pass, "attempts" | "elsewhere" | "cleanups" | "reconciled" | "taskHost"> {
    const reconcile = report.steps.find(({ step }) => step === "reconcile");
    const data = reconcile?.data as ReconcileData | null | undefined;
    return {
        attempts: (data?.attempts ?? []).filter(({ id }) => isOfTask(id, task)),
        elsewhere: elsewhereOf(data, task),
        cleanups: data?.cleanups ?? [],
        reconciled: reconcile?.outcome === "advance" && data != null,
        taskHost: data?.taskHost,
    };
}

// Only a launch that stopped with `wait` says why.
function launchOf(report: RunReport): Pick<Pass, "launch" | "reason"> {
    const launch = report.steps.find(
        ({ step, outcome }) => step === "launch" && outcome === "wait",
    );
    const data = launch?.data as Partial<LaunchData> | null | undefined;
    return { launch: data ?? {}, reason: launch?.reasons[0] ?? null };
}

function passOf(report: RunReport, task: TaskRef, wasUnreadableBefore: boolean): Pass {
    const launch = launchOf(report);
    const isUnreadable = launch.launch.waited === "unreadable-prerequisites";
    return {
        ...reconciledOf(report, task),
        ...launch,
        stoppedByQuota: report.steps.some(
            ({ step, outcome }) => step === "quota-gate" && outcome !== "advance",
        ),
        unreadableTwice: wasUnreadableBefore && isUnreadable,
    };
}

// The whole stop reason, the task's ref first, or null to keep iterating. Updates `memory` for
// the next iteration: any iteration whose launch did not wait on unreadable prerequisites, a held
// run lock included, resets it.
export function taskLoopEnd(
    report: RunReport,
    task: TaskRef,
    memory: TaskLoopMemory,
): string | null {
    const pass = passOf(report, task, memory.unreadable);
    memory.unreadable = pass.launch.waited === "unreadable-prerequisites";
    const why = ROWS.map((row) => row(pass)).find((found) => found !== null);
    return why === undefined ? null : `${task.source}:${task.id} ${why}`;
}

// Design D6: a held run lock is retried a minute later, anything else the interval later.
export function taskLoopWaitMs(report: RunReport, intervalMs: number): number {
    return report.lock === undefined ? intervalMs : HELD_LOCK_WAIT_MS;
}
