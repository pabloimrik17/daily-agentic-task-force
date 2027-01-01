// The reconcile step (spec stage-sessions, "The reconcile step" to "Manual
// sessions are untouched"; design D8). Without `--apply` it writes nothing. It
// acts only on session ids recorded in an attempt, and never waits.

import { access, writeFile } from "node:fs/promises";
import { basename } from "node:path";

import type { AutonomousConfig } from "../config.ts";
import { isStageLabel, type StageLabel } from "../label-contract/contract.ts";
import { plural } from "../label-triage/render.ts";
import type { Trackers, TrackerTask } from "../label-triage/trackers/tracker.ts";
import type { Exec } from "../exec.ts";
import {
    dispatchedName,
    followDispatched,
    type Followed,
    type FollowedHost,
    type HeldAttempt,
} from "../dispatch/follow.ts";
import { readPointers } from "../dispatch/pointers.ts";
import type { Result } from "../result.ts";
import type { RunContext, Step, StepResult } from "../runner.ts";
import type { Observed, SessionManager, SessionManagerResolver } from "../sessions/manager.ts";
import type { SessionManagerName } from "../sessions/names.ts";
import { FINDINGS_FILE, PUBLISH_RECEIPT_FILE, readPublishReceipt } from "../publish/receipt.ts";
import { readQaAnnouncement } from "../qa-comment/announce.ts";
import { answeredLater } from "../merge/deferred.ts";
import { removeCleanWorkspace } from "../workspace/clean.ts";
import { hostElsewhere } from "../select/host-checks.ts";
import { STAGES } from "../stages/registry.ts";
import type { Stage, StageId } from "../stages/stage.ts";
import { doesFileExist, isCurrentFindings } from "../transition/receipt.ts";
import { isInTaskLoop, liveTaskLoops } from "../loop/task-loops.ts";
import {
    doesHoldTask,
    isTaskRecord,
    OPEN_STATES,
    taskKey,
    type AttemptId,
    type AttemptRecord,
    type AttemptSession,
    type AttemptState,
} from "./record.ts";
import { renderReconcile } from "./reconcile-render.ts";
import { readMarker, type MarkerOutcome } from "./result.ts";
import {
    attemptDir,
    capturePath,
    listRecords,
    logbookReceiptPath,
    receiptPath,
    resultPath,
    writeRecord,
} from "./state.ts";
import { removeTaken } from "./taken.ts";

const RECONCILE = "reconcile";

const CAPTURE_LINES = 200;

type ReconcileAction =
    | "none"
    | "adopted"
    | "aborted"
    | "ambiguous"
    | "started"
    | "observed"
    | "completing"
    | "finalised"
    | "retained"
    | "cleanup-pending"
    | "cleanup-cleared";

export interface ReconciledAttempt {
    id: AttemptId;
    // The record's session manager, which every action on the session uses;
    // absent when the record names no session.
    manager?: SessionManagerName;
    before: AttemptState;
    state: AttemptState; // equal to `before` without --apply
    session: {
        state: Observed["state"];
        status: string;
        busy: boolean;
        needsHuman: boolean;
    } | null; // null when not observed
    marker: { ok: true } | { ok: false; reason: string } | null; // null when not checked
    action: ReconcileAction; // what was done; without --apply what would be done
    // The retention reason, the cleanup error, the adopted id, why a silent agent needs a person…
    detail: string | null;
    // What the task carried when the stage's tracker check passed: its stage label, or `closed`.
    // Set only for an attempt finalised (or that would be); null when the task has no single stage label.
    stageNow: StageLabel | "closed" | null;
    // A QA attempt's skip, and the scenarios it skipped or did not run, naming what is missing;
    // absent when it announces none, and for an attempt that was not open when the run began.
    qa?: string;
}

export interface ReconcileData {
    attempts: HeldAttempt[]; // every record, sorted by id, then those other hosts answered for
    retained: AttemptId[];
    cleanups: AttemptId[]; // ids completed with cleanup still pending
    needsHuman: AttemptId[]; // ids whose session is open and needs a person
    // Manager/tracker command failures, one per attempt that hit one, and pointers not saved.
    errors: string[];
    leftOpen?: AttemptId[]; // open attempts this run left to another runner
    named?: AttemptId[]; // named attempts that held their task when read, taken or left open
    dispatchedHere?: { attempt: AttemptId; loopMachine: string }[]; // the same, launched here for a loop on another machine
    outsideLoop?: AttemptId[]; // the same, launched by a run without --task
    // The hosts that held a dispatched attempt when the run began, with what is still open there;
    // absent when none. No list of ids above holds one of theirs.
    hosts?: FollowedHost[];
    // The other machine that is the host of the task this run was given, and why the run launches
    // nothing there; absent in every other case.
    taskHost?: { host: string; detail: string };
}

const EMPTY: ReconcileData = {
    attempts: [],
    retained: [],
    cleanups: [],
    needsHuman: [],
    errors: [],
};

interface Reconciled {
    attempt: ReconciledAttempt;
    record: AttemptRecord;
    error: string | null;
}

interface Reconciler {
    apply: boolean;
    at: string;
    state: string;
    sessions: SessionManagerResolver; // asked for each record's own manager, never the selected one
    trackers: Trackers;
    git: Exec;
}

function result(
    outcome: StepResult["outcome"],
    reasons: string[],
    data: ReconcileData,
): StepResult<ReconcileData> {
    return { step: RECONCILE, tier: "code", outcome, reasons, data };
}

function messageOf(error: unknown): string {
    return Error.isError(error) ? error.message : String(error);
}

// This machine's own attempts.
const localStep: Step<ReconcileData> = {
    id: RECONCILE,
    async run(ctx) {
        if (!ctx.config.ok) {
            return result("not-evaluable", [ctx.config.error], EMPTY);
        }
        let records: AttemptRecord[];
        try {
            records = await listRecords(ctx.io.state);
        } catch (error) {
            return result("not-evaluable", [messageOf(error)], EMPTY);
        }
        const { taken, leftOpen } = await takenBy(ctx, records);
        const carried = carriedIds(records, leftOpen);
        if (taken.length === 0) {
            return result("advance", ["nothing to reconcile"], { ...EMPTY, ...carried });
        }
        const reconcileOne = attemptReconciler(ctx, ctx.config.config);
        const done: Reconciled[] = [];
        for (const record of taken) {
            done.push(await reconcileOne(record));
        }
        return summarise(done, ctx, carried);
    },
    render: renderReconcile,
};

// What the step does with each attempt it takes. A `status` request of another machine's loop takes
// the attempts of its launches itself.
export function attemptReconciler(
    ctx: RunContext,
    config: AutonomousConfig,
): (record: AttemptRecord) => Promise<Reconciled> {
    const reconciler = {
        apply: ctx.args.apply,
        at: ctx.now.toISOString(),
        state: ctx.io.state,
        sessions: ctx.io.sessions(config),
        trackers: ctx.io.trackers(config),
        git: ctx.io.git,
    };
    return async (record) => announced(reconciler, await reconcile(reconciler, record));
}

// Spec stage-sessions "Which attempts reconcile takes"; design D10 of add-task-loop. An iteration
// of a task loop takes only its task's attempts; every other run, all but those of a task a live
// task loop follows. What it leaves alone is neither observed nor changed nor reported: only the
// ids of the open ones are kept, because `capacity` still counts them (ADR 0005).
async function takenBy(
    ctx: RunContext,
    records: readonly AttemptRecord[],
): Promise<{ taken: AttemptRecord[]; leftOpen: AttemptId[] }> {
    const { task } = ctx.args;
    let shouldKeep: (record: AttemptRecord) => boolean = () => true;
    if (isInTaskLoop(ctx.args) && task !== undefined) {
        shouldKeep = (record) => isTaskRecord(record, task);
    } else {
        // An unreadable task loop directory is listed apart and follows nothing.
        const followed = new Set((await liveTaskLoops(ctx.io.state)).live.map((loop) => loop.task));
        if (followed.size > 0) {
            shouldKeep = ({ task: each }) => !followed.has(taskKey(each.source, each.id));
        }
    }
    const taken = records.filter(shouldKeep);
    const left = records.filter((record) => !shouldKeep(record));
    return { taken, leftOpen: left.filter(doesHoldTask).map(({ id }) => id) };
}

function carriedIds(
    records: readonly AttemptRecord[],
    leftOpen: readonly AttemptId[],
): Pick<ReconcileData, "leftOpen" | "named" | "dispatchedHere" | "outsideLoop"> {
    const named = records
        .filter((record) => record.named === true && doesHoldTask(record))
        .map(({ id }) => id);
    const dispatchedHere = records.flatMap((record) =>
        record.dispatch !== undefined && doesHoldTask(record)
            ? [{ attempt: record.id, loopMachine: record.dispatch.loopMachine }]
            : [],
    );
    const outsideLoop = records
        .filter((record) => record.outsideLoop === true && doesHoldTask(record))
        .map(({ id }) => id);
    return {
        ...(leftOpen.length > 0 && { leftOpen: [...leftOpen] }),
        ...(named.length > 0 && { named }),
        ...(dispatchedHere.length > 0 && { dispatchedHere }),
        ...(outsideLoop.length > 0 && { outsideLoop }),
    };
}

async function reconcile(r: Reconciler, record: AttemptRecord): Promise<Reconciled> {
    if (record.state === "pending") {
        return reconcilePending(r, record);
    }
    if (record.state === "created") {
        return reconcileCreated(r, record);
    }
    if (record.state === "started") {
        return reconcileStarted(r, record);
    }
    if (record.state === "completed" && record.cleanup !== null) {
        return reconcileCleanup(r, record, record.cleanup.error);
    }
    return leftAsIs(record);
}

export function leftAsIs(record: AttemptRecord): Reconciled {
    return reported(record, record, { action: "none", detail: retainedReason(record) });
}

// A retained record keeps its reason, so a later iteration still reports it.
function retainedReason(record: AttemptRecord): string | null {
    return record.state === "retained" ? (record.retained?.reason ?? null) : null;
}

// Spec qa-stage, "A QA skip still closes the stage" and "A partial QA skip": every run until the
// one that finalises it announces what a QA attempt left out, so a retained one is told each run.
async function announced(r: Reconciler, done: Reconciled): Promise<Reconciled> {
    const { attempt, record } = done;
    if (record.stage !== "qa" || !OPEN_STATES.includes(attempt.before)) {
        return done;
    }
    const qa = await readQaAnnouncement(attemptDir(r.state, record.id));
    return qa === null ? done : { ...done, attempt: { ...attempt, qa } };
}

function reported(
    before: AttemptRecord,
    after: AttemptRecord,
    parts: Partial<ReconciledAttempt> & { action: ReconcileAction },
    error: string | null = null,
): Reconciled {
    return {
        attempt: {
            id: before.id,
            ...(before.session !== null && { manager: before.session.manager }),
            before: before.state,
            state: after.state,
            session: null,
            marker: null,
            detail: null,
            stageNow: null,
            ...parts,
        },
        record: after,
        error,
    };
}

function failed(
    record: AttemptRecord,
    error: string,
    parts: Partial<ReconciledAttempt> = {},
): Reconciled {
    return reported(
        record,
        record,
        { ...parts, action: "none", detail: error },
        `${record.id}: ${error}`,
    );
}

async function save(
    r: Reconciler,
    record: AttemptRecord,
    changes: Partial<AttemptRecord>,
): Promise<AttemptRecord> {
    const next = { ...record, ...changes };
    if (next.state !== record.state) {
        next.history = [...record.history, { state: next.state, at: r.at }];
    }
    await writeRecord(r.state, next);
    return next;
}

// The recorded session and the manager that launched it, whichever one the run selects.
interface RecordedSession {
    id: string;
    sessions: SessionManager;
}

function recordedSession(r: Reconciler, record: AttemptRecord): RecordedSession | null {
    const { session } = record;
    return session === null || session.id === null
        ? null
        : { id: session.id, sessions: r.sessions(session.manager) };
}

const noSession = (record: AttemptRecord) => `record in state ${record.state} names no session`;

async function reconcilePending(r: Reconciler, record: AttemptRecord): Promise<Reconciled> {
    // The launch writes the session block, then `taken`, then creates the session:
    // without either, it stopped before creating anything.
    if (record.session === null || record.taken.added === null) {
        return abort(r, record);
    }
    // Only a session the runner created is a candidate: the manager narrows what it finds
    // (in AoE the title recorded before `create`, in Rex the attempt's label), so nothing
    // here filters the candidates further.
    const { manager, title } = record.session;
    const query = { path: record.workspace.path, title, attempt: record.id };
    const found = await r.sessions(manager).find(query);
    if (!found.ok) {
        return failed(record, found.error);
    }
    const ids = found.value.map(({ id }) => id);
    const [first, ...others] = ids;
    if (first === undefined) {
        return abort(r, record);
    }
    if (others.length > 0) {
        return ambiguous(r, record, ids);
    }
    return adopt(r, record, record.session, first);
}

async function adopt(
    r: Reconciler,
    record: AttemptRecord,
    session: AttemptSession,
    id: string,
): Promise<Reconciled> {
    const after = r.apply
        ? await save(r, record, { state: "created", session: { ...session, id } })
        : record;
    return reported(record, after, { action: "adopted", detail: id });
}

// `taken` is removed whatever `taken.added` holds: an add whose command timed out
// or whose save was lost can reach the task unrecorded, and the label has no owner.
async function abort(r: Reconciler, record: AttemptRecord): Promise<Reconciled> {
    if (!r.apply) {
        return reported(record, record, { action: "aborted" });
    }
    const removed = await removeTaken(r.trackers[record.task.source], record.task.id);
    if (!removed.ok) {
        return failed(record, removed.error);
    }
    const after = await save(r, record, {
        state: "aborted",
        taken: { ...record.taken, removed: r.at },
    });
    return reported(record, after, { action: "aborted" });
}

async function ambiguous(r: Reconciler, record: AttemptRecord, ids: string[]): Promise<Reconciled> {
    const reason = `${ids.length} sessions match the attempt: ${ids.join(", ")}`;
    const after = r.apply
        ? await save(r, record, { state: "retained", retained: { at: r.at, reason } })
        : record;
    return reported(record, after, { action: "ambiguous", detail: reason });
}

async function reconcileCreated(r: Reconciler, record: AttemptRecord): Promise<Reconciled> {
    const recorded = recordedSession(r, record);
    if (recorded === null) {
        return failed(record, noSession(record));
    }
    if (!r.apply) {
        return reported(record, record, { action: "started" });
    }
    const started = await recorded.sessions.start(recorded.id);
    if (!started.ok) {
        return failed(record, started.error);
    }
    const after = await save(r, record, { state: "started" });
    return reported(record, after, { action: "started" });
}

interface Proofs {
    marker: { ok: true } | { ok: false; reason: string };
    outcome: MarkerOutcome | null; // the marker's, when it was read
    holds: boolean;
    failure: string | null; // why the proofs do not hold
    stageNow: ReconciledAttempt["stageNow"]; // read from the task the check passed on
    error: string | null; // the tracker read that failed
}

// Only a stage that declares the check of an ended round accepts that outcome (design D11), and
// only one that declares the check of a deferred merge accepts `deferred` (design D6).
function acceptedOutcomes(stage: Stage | undefined): MarkerOutcome[] {
    const accepted: MarkerOutcome[] = ["completed"];
    if (stage?.roundEnded !== undefined) {
        accepted.push("round-ended");
    }
    if (stage?.deferred !== undefined) {
        accepted.push("deferred");
    }
    return accepted;
}

async function checkProofs(r: Reconciler, record: AttemptRecord): Promise<Proofs> {
    const accepted = acceptedOutcomes(STAGES.get(record.stage));
    const read = await readMarker(resultPath(attemptDir(r.state, record.id)), record.id, accepted);
    if (!read.ok) {
        const marker = { ok: false as const, reason: read.reason };
        return {
            marker,
            outcome: null,
            holds: false,
            failure: read.reason,
            stageNow: null,
            error: null,
        };
    }
    const marker = { ok: true as const };
    const { outcome } = read.marker;
    const task = await r.trackers[record.task.source].readTask(record.task.id);
    if (!task.ok) {
        return { marker, outcome, holds: false, failure: null, stageNow: null, error: task.error };
    }
    const failure = await completionFailure(r, record, outcome, task.value);
    const stageNow = failure === null ? stageOf(task.value) : null;
    return { marker, outcome, holds: failure === null, failure, stageNow, error: null };
}

function stageOf({ closed, labels }: TrackerTask): ReconciledAttempt["stageNow"] {
    const [stage, ...rest] = labels.filter(isStageLabel);
    if (closed) {
        return "closed";
    }
    return stage !== undefined && rest.length === 0 ? stage : null;
}

// null when the stage's own tracker check holds, and for an ended round when both receipts do
// too, and for a deferred merge when the attempt holds the answer `later`; an unregistered stage
// never holds.
async function completionFailure(
    r: Reconciler,
    record: AttemptRecord,
    outcome: MarkerOutcome,
    task: TrackerTask,
): Promise<string | null> {
    const failure = stageCheck(record.stage, task, outcome);
    if (failure !== null || outcome === "completed") {
        return failure;
    }
    const dir = attemptDir(r.state, record.id);
    return outcome === "round-ended" ? receiptsFailure(dir) : laterFailure(dir);
}

// The check each outcome needs of the tracker, and its name for the reason.
const TRACKER_CHECKS: Record<
    MarkerOutcome,
    [string, (stage: Stage, task: TrackerTask) => boolean]
> = {
    completed: ["check", (stage, task) => stage.completed(task)],
    "round-ended": ["ended-round check", (stage, task) => stage.roundEnded?.(task) === true],
    deferred: ["deferred check", (stage, task) => stage.deferred?.(task) === true],
};

function stageCheck(stage: StageId, task: TrackerTask, outcome: MarkerOutcome): string | null {
    const implementation = STAGES.get(stage);
    if (implementation === undefined) {
        return `stage ${stage} has no implementation`;
    }
    const [name, holds] = TRACKER_CHECKS[outcome];
    return holds(implementation, task) ? null : `stage ${stage} ${name} does not hold`;
}

// Design D6: the deferred merge counts only with the record of the answer `later` in the attempt.
async function laterFailure(dir: string): Promise<string | null> {
    const later = await answeredLater(dir);
    if (!later.ok) {
        return later.error;
    }
    return later.value ? null : "deferred merge has no record of the answer later";
}

// Design D11: an ended round needs the persistence receipt and a publish receipt whose digest is
// the record's; what a transition would wait for, so a finished round never leaves a record unpublished.
async function receiptsFailure(dir: string): Promise<string | null> {
    if (!(await doesFileExist(receiptPath(dir)))) {
        return `round ended without a persistence receipt (${basename(receiptPath(dir))})`;
    }
    const published = await readPublishReceipt(dir);
    if (!published.ok) {
        return published.error;
    }
    if (published.value === null) {
        return `round ended without a publish receipt (${PUBLISH_RECEIPT_FILE})`;
    }
    return (await isCurrentFindings(dir, published.value.findingsDigest))
        ? null
        : `round ended with a ${FINDINGS_FILE} that differs from the one published`;
}

type Decision = "finalise" | "completing" | "retain" | "observe";

// Spec "Finalisation" and "Retained attempts": a busy agent is never finalised,
// and an observed state never completes an attempt by itself.
function decide(observed: Observed, isTaskHeld: boolean): Decision {
    if (isTaskHeld) {
        return observed.busy ? "completing" : "finalise";
    }
    return observed.state === "open" ? "observe" : "retain";
}

// Spec "Attempts of unimplemented stages": an attempt of a stage with no
// implementation here belongs to a build that has one: it is only observed,
// never retained or finalised, so that build can still finish it.
function decideFor(record: AttemptRecord, observed: Observed, isTaskHeld: boolean): Decision {
    return STAGES.has(record.stage) ? decide(observed, isTaskHeld) : "observe";
}

const DRY_ACTIONS: Record<Decision, ReconcileAction> = {
    finalise: "finalised",
    completing: "completing",
    retain: "retained",
    observe: "observed",
};

function sessionView(observed: Observed): NonNullable<ReconciledAttempt["session"]> {
    const { state, status, busy, needsHuman } = observed;
    return { state, status, busy, needsHuman };
}

type Seen = RecordedSession & { observed: Observed };

async function observeRecorded(
    r: Reconciler,
    record: AttemptRecord,
): Promise<({ ok: true } & Seen) | { ok: false; failure: Reconciled }> {
    const recorded = recordedSession(r, record);
    if (recorded === null) {
        return { ok: false, failure: failed(record, noSession(record)) };
    }
    const seen = await recorded.sessions.observe(recorded.id);
    return seen.ok
        ? { ok: true, ...recorded, observed: seen.value }
        : { ok: false, failure: failed(record, seen.error) };
}

async function removeUnlessGone({ id, sessions, observed }: Seen): Promise<Result<void>> {
    return observed.state === "gone"
        ? Promise.resolve({ ok: true, value: undefined })
        : sessions.remove(id);
}

// Why a silent agent needs a person (design D2 of observe-silent-agents).
const SILENT_REASONS: Record<NonNullable<Observed["silent"]>, string> = {
    "not-working":
        "the agent reports no status, and its terminal title shows that it is not working",
    unknown:
        "the agent reports no status, and its terminal title does not show whether it still works",
};

// null for a silent agent that needs nobody. Without the task or the stage's implementation the
// proofs cannot be judged, so neither tells that the agent stopped short (design D6).
const silentReason = (
    { stage }: AttemptRecord,
    { silent }: Observed,
    proofs: Proofs,
    decision: Decision,
): string | null => {
    const isStuck =
        silent === "not-working" &&
        decision === "observe" &&
        STAGES.has(stage) &&
        proofs.error === null;
    const isUnsure = silent === "unknown" && decision === "completing";
    return isStuck || isUnsure ? SILENT_REASONS[silent] : null;
};

async function reconcileStarted(r: Reconciler, record: AttemptRecord): Promise<Reconciled> {
    const seen = await observeRecorded(r, record);
    if (!seen.ok) {
        return seen.failure;
    }
    const { id, sessions, observed } = seen;
    const current = r.apply
        ? await save(r, record, { observed: observation(r, observed) })
        : record;
    const proofs = await checkProofs(r, record);
    const decision = decideFor(record, observed, proofs.holds);
    const parts = viewParts(record, observed, proofs, decision);
    if (proofs.error !== null) {
        return failed(current, proofs.error, parts);
    }
    if (!r.apply || decision === "completing" || decision === "observe") {
        return reported(record, current, { ...parts, action: DRY_ACTIONS[decision] });
    }
    const target = { record, current, id, sessions, observed, parts, outcome: proofs.outcome };
    return decision === "finalise" ? finalise(r, target) : retain(r, target, proofs.failure);
}

function viewParts(
    record: AttemptRecord,
    observed: Observed,
    proofs: Proofs,
    decision: Decision,
): Partial<ReconciledAttempt> {
    const session = sessionView(observed);
    const reason = silentReason(record, observed, proofs, decision);
    const parts = {
        session: reason === null ? session : { ...session, needsHuman: true },
        marker: proofs.marker,
        detail: reason,
    };
    return decision === "finalise" ? { ...parts, stageNow: proofs.stageNow } : parts;
}

function observation(r: Reconciler, observed: Observed): AttemptRecord["observed"] {
    const { status, state, needsHuman } = observed;
    return { status, state, needsHuman, at: r.at };
}

interface Target extends Seen {
    record: AttemptRecord; // as read from disk, for `before`
    current: AttemptRecord; // with the observation written
    parts: Partial<ReconciledAttempt>;
    outcome: MarkerOutcome | null; // the marker's
}

async function saveCapture(
    r: Reconciler,
    record: AttemptRecord,
    target: Target,
): Promise<string[]> {
    if (target.observed.state === "gone") {
        return [];
    }
    const captured = await target.sessions.capture(target.id, CAPTURE_LINES);
    if (!captured.ok) {
        return [`capture failed: ${captured.error}`];
    }
    try {
        await writeFile(capturePath(attemptDir(r.state, record.id)), captured.value);
    } catch (error) {
        return [`saving the capture failed: ${messageOf(error)}`];
    }
    return [];
}

// Only a note: it never changes the action, the state or the outcome.
async function missingLogbook(r: Reconciler, record: AttemptRecord): Promise<string[]> {
    const receipt = logbookReceiptPath(attemptDir(r.state, record.id));
    try {
        await access(receipt);
        return [];
    } catch {
        return [`attempt ${record.id} left no logbook entry (no ${basename(receipt)})`];
    }
}

function joined(notes: string[]): string | null {
    return notes.length > 0 ? notes.join("; ") : null;
}

// Spec "Retained attempts": `taken` and the session are kept.
async function retain(r: Reconciler, target: Target, failure: string | null): Promise<Reconciled> {
    const { record, current, observed, parts } = target;
    const reason = `session ${observed.status}; ${failure ?? "stage not completed"}`;
    const notes = await saveCapture(r, current, target);
    const after = await save(r, current, { state: "retained", retained: { at: r.at, reason } });
    return reported(record, after, {
        ...parts,
        action: "retained",
        detail: joined([reason, ...notes]),
    });
}

// Spec "Finalisation" fixes the order: capture and conversation id, session
// removal, `completed`, then `taken` removal. A failed removal leaves the
// cleanup pending for every later run to retry (reconcileCleanup).
async function finalise(r: Reconciler, target: Target): Promise<Reconciled> {
    const { record, observed, parts } = target;
    const notes = [
        ...(await saveCapture(r, target.current, target)),
        ...(await missingLogbook(r, record)),
    ];
    const current = await saveConversation(r, target.current, observed);
    const removed = await removeUnlessGone(target);
    if (!removed.ok) {
        const cleanup = { pending: true as const, error: removed.error };
        const after = await save(r, current, { state: "completed", cleanup });
        return reported(record, after, {
            ...parts,
            action: "cleanup-pending",
            detail: joined([...notes, removed.error]),
        });
    }
    // Owed until `releaseTaken` settles it: another run can read the record meanwhile, and this one
    // can die before it does.
    const cleanup = { pending: true as const, error: "taken not removed yet" };
    const completed = await save(r, current, { state: "completed", cleanup });
    const after = await releaseTaken(r, completed);
    const action = after.cleanup === null ? "finalised" : "cleanup-pending";
    const kept = await removeMergedWorkspace(r, record, target.outcome);
    return reported(record, after, {
        ...parts,
        action,
        detail: joined([
            ...notes,
            ...(after.cleanup === null ? [] : [after.cleanup.error]),
            ...kept,
        ]),
    });
}

// Design D10, last of the finalisation: only an attempt of the merge stage whose marker is
// `completed` (never `deferred`) loses its workspace; a worktree that stays is a note.
async function removeMergedWorkspace(
    r: Reconciler,
    { stage, workspace }: AttemptRecord,
    outcome: MarkerOutcome | null,
): Promise<string[]> {
    if (stage !== "ready-to-merge" || outcome !== "completed") {
        return [];
    }
    const removal = await removeCleanWorkspace(r.git, workspace);
    return removal.removed ? [] : [removal.note];
}

// Written before the session is removed, so a crash after the removal still
// leaves the pointer; a gone session reports no id and the earlier one stays.
async function saveConversation(
    r: Reconciler,
    record: AttemptRecord,
    observed: Observed,
): Promise<AttemptRecord> {
    const { session } = record;
    if (session === null) {
        return record;
    }
    const agentSessionId = observed.agentSessionId ?? session.agentSessionId;
    return save(r, record, { session: { ...session, agentSessionId } });
}

async function releaseTaken(r: Reconciler, record: AttemptRecord): Promise<AttemptRecord> {
    const removed = await removeTaken(r.trackers[record.task.source], record.task.id);
    return save(
        r,
        record,
        removed.ok
            ? { cleanup: null, taken: { ...record.taken, removed: r.at } }
            : { cleanup: { pending: true, error: removed.error } },
    );
}

async function reconcileCleanup(
    r: Reconciler,
    record: AttemptRecord,
    error: string,
): Promise<Reconciled> {
    if (!r.apply) {
        return reported(record, record, { action: "cleanup-pending", detail: error });
    }
    const seen = await observeRecorded(r, record);
    if (!seen.ok) {
        return seen.failure;
    }
    const session = sessionView(seen.observed);
    const removed = await removeUnlessGone(seen);
    if (!removed.ok) {
        const after = await save(r, record, { cleanup: { pending: true, error: removed.error } });
        return reported(record, after, {
            session,
            action: "cleanup-pending",
            detail: removed.error,
        });
    }
    const after = await releaseTaken(r, record);
    const kept = await removeOwedWorkspace(r, record, seen.observed);
    return reported(
        record,
        after,
        after.cleanup === null
            ? { session, action: "cleanup-cleared", detail: joined(kept) }
            : {
                  session,
                  action: "cleanup-pending",
                  detail: joined([after.cleanup.error, ...kept]),
              },
    );
}

// A merge whose session removal failed at its finalisation still owes its workspace, removed once
// this run removes the session. A session already gone was removed by finalise, which went on to
// the workspace itself unless its run died first; the workspace is then kept.
async function removeOwedWorkspace(
    r: Reconciler,
    record: AttemptRecord,
    observed: Observed,
): Promise<string[]> {
    if (observed.state === "gone") {
        return [];
    }
    const read = await readMarker(resultPath(attemptDir(r.state, record.id)), record.id);
    return removeMergedWorkspace(r, record, read.ok ? read.marker.outcome : null);
}

function summarise(
    done: readonly Reconciled[],
    ctx: RunContext,
    carried: Pick<ReconcileData, "leftOpen" | "named" | "dispatchedHere" | "outsideLoop">,
): StepResult<ReconcileData> {
    const attempts = done.map((entry) => entry.attempt);
    const ids = (shouldKeep: (entry: Reconciled) => boolean) =>
        done.filter(shouldKeep).map((entry) => entry.attempt.id);
    const data: ReconcileData = {
        attempts,
        retained: ids(({ record }) => record.state === "retained"),
        cleanups: ids(({ record }) => record.state === "completed" && record.cleanup !== null),
        needsHuman: ids(
            ({ attempt }) => attempt.session?.state === "open" && attempt.session.needsHuman,
        ),
        errors: done.flatMap((entry) => (entry.error === null ? [] : [entry.error])),
        ...carried,
    };
    return data.errors.length > 0
        ? result("not-evaluable", data.errors, data)
        : result("advance", counts(data, ctx.args.apply), data);
}

export const reconcileStep: Step<ReconcileData> = {
    ...localStep,
    async run(ctx) {
        const local = await localStep.run(ctx);
        return ctx.config.ok
            ? withTaskHost(withHosts(local, await followDispatched(ctx), ctx.args.apply), ctx)
            : local;
    },
};

// Told here because without quota `launch`, which says the same, does not run. The records are read
// again: an attempt adopted in this run may have made this machine the host.
async function withTaskHost(
    done: StepResult<ReconcileData>,
    ctx: RunContext,
): Promise<StepResult<ReconcileData>> {
    const { task } = ctx.args;
    if (task === undefined || done.outcome !== "advance") {
        return done;
    }
    const pointers = await readPointers(ctx.io.state);
    if (!pointers.ok) {
        return result("not-evaluable", [pointers.error], done.data);
    }
    let records: AttemptRecord[];
    try {
        records = await listRecords(ctx.io.state);
    } catch (error) {
        return result("not-evaluable", [messageOf(error)], done.data);
    }
    const taskHost = hostElsewhere(task, records, pointers.value, ctx.ownHosts);
    return taskHost === null
        ? done
        : result("advance", [...done.reasons, taskHost.detail], { ...done.data, taskHost });
}

const NONE_FOLLOWED: Followed = { attempts: [], hosts: [], failures: [] };

// What a host could not do or did not answer is told, and never holds the step back; a pointer that
// cannot be read or saved does.
function withHosts(
    local: StepResult<ReconcileData>,
    followed: Result<Followed>,
    shouldApply: boolean,
): StepResult<ReconcileData> {
    const { attempts, hosts, failures } = followed.ok ? followed.value : NONE_FOLLOWED;
    const unsettled = followed.ok ? failures : [followed.error];
    if (hosts.length === 0 && unsettled.length === 0) {
        return local;
    }
    const data: ReconcileData = {
        ...local.data,
        attempts: [...local.data.attempts, ...attempts],
        errors: [...local.data.errors, ...failures],
        ...(hosts.length > 0 && { hosts }),
    };
    const told = hosts.flatMap(hostReasons);
    if (local.outcome === "advance" && unsettled.length === 0) {
        return result("advance", [...counts(data, shouldApply), ...told], data);
    }
    const own = local.outcome === "advance" ? [] : local.reasons;
    return result("not-evaluable", [...own, ...unsettled, ...told], data);
}

const UNANSWERED: Record<NonNullable<FollowedHost["unanswered"]>["kind"], string> = {
    "not-asked": "was not asked",
    unreachable: "is unreachable",
    "other-schema": "cannot be read",
    failed: "cannot be read",
};

function hostReasons({ host, unanswered, errors, notes, open }: FollowedHost): string[] {
    if (unanswered === null) {
        return [...errors, ...notes];
    }
    const names = open.map(dispatchedName).join(", ");
    return [
        `${host} ${UNANSWERED[unanswered.kind]}, still open there: ${names} (${unanswered.reason})`,
    ];
}

// The third element is what a dry run says instead.
const COUNTED: readonly [ReconcileAction, (count: number) => string, string][] = [
    ["adopted", (n) => `${n} adopted`, "would-adopt"],
    ["aborted", (n) => `${n} aborted`, "would-abort"],
    ["ambiguous", (n) => `${n} retained as ambiguous`, "would-retain as ambiguous"],
    ["started", (n) => `${n} started`, "would-start"],
    ["finalised", (n) => `${n} finalised`, "would-finalise"],
    ["retained", (n) => `${n} newly retained`, "would-retain"],
    ["cleanup-cleared", (n) => `${plural(n, "cleanup")} cleared`, "would-clear a cleanup"],
];

function counts(data: ReconcileData, shouldApply: boolean): string[] {
    const { attempts } = data;
    const observed = attempts.filter((attempt) => attempt.session !== null).length;
    const reasons = observed > 0 ? [`${plural(observed, "attempt")} observed`] : [];
    for (const [action, done, would] of COUNTED) {
        const count = attempts.filter((attempt) => attempt.action === action).length;
        if (count > 0) {
            reasons.push(shouldApply ? done(count) : `${count} ${would}`);
        }
    }
    reasons.push(...lists(data));
    if (attempts.every(isUnchanged)) {
        reasons.push("nothing changed");
    }
    return reasons;
}

// A cleared cleanup changes the record but not its state.
function isUnchanged(attempt: ReconciledAttempt): boolean {
    return attempt.state === attempt.before && attempt.action !== "cleanup-cleared";
}

function lists(data: ReconcileData): string[] {
    const reasons: string[] = [];
    const elsewhere = (data.hosts ?? []).flatMap(({ open }) => open);
    const inState = (state: AttemptState) =>
        elsewhere.filter((each) => each.state === state).length;
    const retained = data.retained.length + inState("retained");
    if (retained > 0) {
        reasons.push(`${retained} retained`);
    }
    const cleanups = data.cleanups.length + inState("completed");
    if (cleanups > 0) {
        reasons.push(`${plural(cleanups, "cleanup")} pending`);
    }
    const waiting =
        data.needsHuman.length + elsewhere.filter(({ needsHuman }) => needsHuman).length;
    if (waiting > 0) {
        reasons.push(`${plural(waiting, "attempt")} ${waiting === 1 ? "needs" : "need"} a person`);
    }
    return reasons;
}
