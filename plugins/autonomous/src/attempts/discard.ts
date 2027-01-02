// Discard mode (spec stage-sessions, "Discard mode", "Discard by task id";
// design D11): the one way a person releases an attempt. The first failure
// stops the discard, and the report says what was already done.

import { existsSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";

import type { RunArgs } from "../args.ts";
import type { Trackers } from "../label-triage/trackers/tracker.ts";
import { hasEntry } from "../logbook/marker.ts";
import { renderDiscardEntry } from "../logbook/header.ts";
import type { PullRequests, PullRequestsFactory } from "../pull-request/port.ts";
import type { Result } from "../result.ts";
import { botOf } from "../review-bots/identify.ts";
import type { ReviewBot } from "../review-bots/types.ts";
import type { SessionManager, SessionManagerResolver } from "../sessions/manager.ts";
import { stageFor } from "../stages/registry.ts";
import type { WorkspaceManager } from "../workspace/manager.ts";
import { acquireLockAt } from "./lock.ts";
import {
    doesHoldTask,
    parseAttemptId,
    parseTaskRef,
    type AttemptId,
    type AttemptRecord,
    type TaskRef,
} from "./record.ts";
import {
    attemptDir,
    capturePath,
    listRecords,
    logbookLockPath,
    logbookReceiptPath,
    readRecord,
    recordPath,
    writeRecord,
} from "./state.ts";
import { removeTaken } from "./taken.ts";

export const DISCARD_SCHEMA = "autonomous.discard.v1";

export interface DiscardDeps {
    state: string;
    sessions: SessionManagerResolver; // asked for the record's own manager, never the selected one
    workspace: WorkspaceManager;
    trackers: Trackers;
    pullRequests: PullRequestsFactory;
    bots: readonly ReviewBot[]; // review.external.bots, whose markers never count
    now: () => Date;
}

export interface DiscardReport {
    schema: typeof DISCARD_SCHEMA;
    startedAt: string;
    outcome: "advance" | "not-evaluable";
    attempt: AttemptId | null;
    task: TaskRef | null;
    found: AttemptId[]; // attempt ids found when the task reference resolved to 0 or several
    removed: { session: boolean; taken: boolean; workspace: boolean };
    reasons: string[];
    notes: string[]; // what did not go as hoped but left the discard as it was
    // `path` and `error` only when the configuration failed to load, leaving nothing
    // to discard; `defaulted` only when keys took a shipped default, as in the run report.
    config?: { path?: string; error?: string; defaulted?: string[] };
}

// A discard asked of another host whose answer was lost says nothing of what was removed.
export type ToldDiscard = Omit<DiscardReport, "removed"> & {
    removed: DiscardReport["removed"] | null;
};

type Resolved =
    | { ok: true; record: AttemptRecord }
    | { ok: false; reason: string; found: AttemptId[] };

interface Discarding {
    record: AttemptRecord;
    deps: DiscardDeps;
    report: DiscardReport;
    releaseWorkspace: boolean;
    conversation: string | null; // the agent's conversation id, saved before the session goes
}

// A step returns the reason it failed, or null when it did its part.
type DiscardStep = (discarding: Discarding) => Promise<string | null>;

const CAPTURE_LINES = 200;
const DISCARD_ENTRY_FILE = "logbook-discard.md";

const messageOf = (error: unknown) => (Error.isError(error) ? error.message : String(error));

const unresolved = (reason: string, found: AttemptId[] = []): Resolved => ({
    ok: false,
    reason,
    found,
});

export function blankDiscard(startedAt: Date): DiscardReport {
    return {
        schema: DISCARD_SCHEMA,
        startedAt: startedAt.toISOString(),
        outcome: "not-evaluable",
        attempt: null,
        task: null,
        found: [],
        removed: { session: false, taken: false, workspace: false },
        reasons: [],
        notes: [],
    };
}

export async function discardAttempt(
    args: RunArgs,
    dependencies: DiscardDeps,
    startedAt: Date,
): Promise<DiscardReport> {
    const report = blankDiscard(startedAt);
    const target = await resolve(args.discard ?? "", dependencies.state);
    if (!target.ok) {
        return { ...report, found: target.found, reasons: [target.reason] };
    }
    const { record } = target;
    report.attempt = record.id;
    report.task = { source: record.task.source, id: record.task.id };
    const discarding = {
        record,
        deps: dependencies,
        report,
        releaseWorkspace: args.releaseWorkspace,
        conversation: null,
    };
    const steps: DiscardStep[] = [
        findUnrecordedSession,
        removeSession,
        removeTakenLabel,
        markDiscarded,
        releaseWorktree,
        publishDiscardEntry,
    ];
    for (const step of steps) {
        const failure = await step(discarding);
        if (failure !== null) {
            report.reasons.push(failure);
            return report;
        }
    }
    report.outcome = "advance";
    return report;
}

// With --json a configuration that fails to load still yields one document.
export function unconfiguredDiscard(path: string, error: string, startedAt: Date): DiscardReport {
    return { ...blankDiscard(startedAt), reasons: [error], config: { path, error } };
}

export function withDefaults<T extends ToldDiscard>(report: T, defaulted: string[]): T {
    return defaulted.length === 0 ? report : { ...report, config: { defaulted } };
}

async function resolve(value: string, state: string): Promise<Resolved> {
    const parsed = parseAttemptId(value);
    if (parsed !== null) {
        return byAttempt(parsed.id, state);
    }
    const ref = parseTaskRef(value);
    return ref === null
        ? unresolved(`not an attempt or task reference: ${value}`)
        : byTask(ref, value, state);
}

async function byAttempt(id: AttemptId, state: string): Promise<Resolved> {
    let record: AttemptRecord;
    try {
        record = await readRecord(recordPath(attemptDir(state, id)));
    } catch (error) {
        const isMissing = (error as { cause?: { code?: string } }).cause?.code === "ENOENT";
        return unresolved(isMissing ? `attempt ${id} not found` : messageOf(error));
    }
    if (record.state === "discarded") {
        return unresolved(`attempt ${id} is already discarded`);
    }
    return doesHoldTask(record)
        ? { ok: true, record }
        : unresolved(`attempt ${id} is ${record.state}; nothing to discard`);
}

async function byTask(ref: TaskRef, value: string, state: string): Promise<Resolved> {
    let records: AttemptRecord[];
    try {
        records = await listRecords(state);
    } catch (error) {
        return unresolved(messageOf(error));
    }
    const ofTask = records.filter(
        (record) => record.task.source === ref.source && record.task.id === ref.id,
    );
    const found = ofTask.map((record) => record.id);
    const open = ofTask.filter(doesHoldTask);
    const [only] = open;
    if (open.length === 1 && only !== undefined) {
        return { ok: true, record: only };
    }
    const reason =
        open.length === 0
            ? `no open attempt of ${value}`
            : `${open.length} open attempts of ${value}: ${open.map((r) => r.id).join(", ")}`;
    return unresolved(reason, found);
}

async function saveCapture(
    { record, deps, report }: Discarding,
    sessions: SessionManager,
    id: string,
): Promise<void> {
    const captured = await sessions.capture(id, CAPTURE_LINES);
    if (!captured.ok) {
        report.reasons.push(`capture of session ${id} failed: ${captured.error}`);
        return;
    }
    try {
        await writeFile(capturePath(attemptDir(deps.state, record.id)), captured.value);
    } catch (error) {
        report.reasons.push(`saving the capture of session ${id} failed: ${messageOf(error)}`);
    }
}

// A pending attempt without an id may have a session all the same: the launch can stop between
// creating it and recording it. The id found goes into the discarded record.
async function findUnrecordedSession(discarding: Discarding): Promise<string | null> {
    const { record, deps, report } = discarding;
    const { session } = record;
    // `taken` is written before the session is created, so without it there is none to find.
    if (
        record.state !== "pending" ||
        session === null ||
        session.id !== null ||
        record.taken.added === null
    ) {
        return null;
    }
    const query = { path: record.workspace.path, title: session.title, attempt: record.id };
    const found = await deps.sessions(session.manager).find(query);
    if (!found.ok) {
        return `finding the session of ${record.id} failed: ${found.error}; nothing was changed`;
    }
    const ids = found.value.map(({ id }) => id);
    const [first, ...others] = ids;
    if (first === undefined) {
        return null;
    }
    if (others.length > 0) {
        return `${ids.length} sessions match the attempt: ${ids.join(", ")}; nothing was changed`;
    }
    discarding.record = { ...record, session: { ...session, id: first } };
    report.reasons.push(`session ${first} found, not recorded by the launch`);
    return null;
}

async function removeSession(discarding: Discarding): Promise<string | null> {
    const { record, deps, report } = discarding;
    const { session } = record;
    if (session === null || session.id === null) {
        report.reasons.push("no session recorded");
        return null;
    }
    const id = session.id;
    // The manager that launched the attempt, whichever one the configuration selects.
    const sessions = deps.sessions(session.manager);
    const observed = await sessions.observe(id);
    if (!observed.ok) {
        return `observing session ${id} failed: ${observed.error}; nothing was changed`;
    }
    if (observed.value.state === "gone") {
        report.reasons.push(`session ${id} was already gone`);
        return null;
    }
    discarding.conversation = observed.value.agentSessionId;
    await saveCapture(discarding, sessions, id);
    const removal = await sessions.remove(id);
    if (!removal.ok) {
        return `removing session ${id} failed: ${removal.error}; nothing was changed`;
    }
    report.removed.session = true;
    report.reasons.push(`session ${id} removed`);
    return null;
}

async function removeTakenLabel({ record, deps, report }: Discarding): Promise<string | null> {
    const { source, id } = record.task;
    const removal = await removeTaken(deps.trackers[source], id);
    if (!removal.ok) {
        const session = report.removed.session ? "; the session was already removed" : "";
        return `removing taken from ${source}:${id} failed: ${removal.error}${session}`;
    }
    report.removed.taken = true;
    report.reasons.push(`taken removed from ${source}:${id}`);
    return null;
}

async function markDiscarded({
    record,
    deps,
    report,
    conversation,
}: Discarding): Promise<string | null> {
    const at = deps.now().toISOString();
    const { session } = record;
    const discarded: AttemptRecord = {
        ...record,
        session:
            session === null
                ? null
                : { ...session, agentSessionId: conversation ?? session.agentSessionId },
        state: "discarded",
        history: [...record.history, { state: "discarded", at }],
        taken: { ...record.taken, removed: at },
        cleanup: null, // discarding the attempt settles the cleanup it still owed
    };
    try {
        await writeRecord(deps.state, discarded);
    } catch (error) {
        return `writing attempt ${record.id} failed: ${messageOf(error)}; taken was already removed`;
    }
    report.reasons.push(`attempt ${record.id} discarded`);
    return null;
}

async function releaseWorktree({
    record,
    deps,
    report,
    releaseWorkspace,
}: Discarding): Promise<string | null> {
    if (!releaseWorkspace) {
        return null;
    }
    const { repository, branch, path } = record.workspace;
    const release = await deps.workspace.release(repository, branch);
    if (!release.ok) {
        return `releasing worktree ${path} failed: ${release.error}; the attempt is already discarded`;
    }
    report.removed.workspace = true;
    report.reasons.push(`worktree ${path} released`);
    return null;
}

// Never fails the discard: what goes wrong becomes a note.
async function publishDiscardEntry(discarding: Discarding): Promise<string | null> {
    let outcome: Result<void>;
    try {
        outcome = await entryFor(discarding);
    } catch (error) {
        outcome = { ok: false, error: messageOf(error) };
    }
    if (!outcome.ok) {
        discarding.report.notes.push(`discard entry not published: ${outcome.error}`);
    }
    return null;
}

// Under the lock log mode takes, so the two never publish an entry for one attempt at once.
async function entryFor(discarding: Discarding): Promise<Result<void>> {
    const dir = attemptDir(discarding.deps.state, discarding.record.id);
    const lock = await acquireLockAt(logbookLockPath(dir));
    if (!lock.ok) {
        return lock;
    }
    try {
        return await publishEntry(discarding, dir);
    } finally {
        await lock.release();
    }
}

async function publishEntry({ record, deps }: Discarding, dir: string): Promise<Result<void>> {
    const done: Result<void> = { ok: true, value: undefined };
    if (existsSync(logbookReceiptPath(dir))) {
        return done;
    }
    // The repository, not the worktree, which --release-workspace may have removed.
    const pullRequests = deps.pullRequests(record.workspace.repository);
    const found = await pullRequests.find(record.workspace.branch);
    if (!found.ok || found.value === null) {
        return found.ok ? done : found;
    }
    const { number } = found.value;
    const comments = await pullRequests.commentRecords(number);
    const isBot = (login: string): boolean => botOf(login, deps.bots) !== null;
    if (!comments.ok || hasEntry(comments.value, record.id, isBot)) {
        return comments.ok ? done : comments;
    }
    return commentDiscard(pullRequests, number, discardingEntry(record, deps.now()), dir);
}

function discardingEntry(record: AttemptRecord, at: Date): string {
    const entry = renderDiscardEntry({
        attempt: record.id,
        stage: record.stage,
        emoji: stageFor(record.stage)?.emoji ?? "",
        number: record.attempt,
        at: at.toISOString(),
    });
    return `${entry}\n`;
}

async function commentDiscard(
    pullRequests: PullRequests,
    number: number,
    entry: string,
    dir: string,
): Promise<Result<void>> {
    const file = join(dir, DISCARD_ENTRY_FILE);
    await writeFile(file, entry);
    return pullRequests.comment(number, file);
}

export function renderDiscardJson(report: ToldDiscard): string {
    return JSON.stringify(report, null, 2);
}

function removedLine(removed: ToldDiscard["removed"]): string {
    if (removed === null) {
        return "removed: not known";
    }
    const { session, taken, workspace } = removed;
    const yesNo = (isRemoved: boolean) => (isRemoved ? "yes" : "no");
    return `removed: session ${yesNo(session)}, taken ${yesNo(taken)}, workspace ${yesNo(workspace)}`;
}

export function renderDiscardText(report: ToldDiscard): string {
    return [
        `autonomous discard — started ${report.startedAt}`,
        `outcome: ${report.outcome}`,
        ...(report.config?.defaulted === undefined
            ? []
            : [`defaults: ${report.config.defaulted.join(", ")}`]),
        ...(report.attempt === null ? [] : [`attempt: ${report.attempt}`]),
        ...(report.task === null ? [] : [`task: ${report.task.source}:${report.task.id}`]),
        removedLine(report.removed),
        ...(report.found.length === 0 ? [] : ["found:", ...report.found.map((id) => `  ${id}`)]),
        "reasons:",
        ...report.reasons.map((reason) => `  ${reason}`),
        ...(report.notes.length === 0 ? [] : ["notes:", ...report.notes.map((n) => `  ${n}`)]),
    ].join("\n");
}
