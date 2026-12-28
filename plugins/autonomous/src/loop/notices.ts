// What an iteration tells the agent that started the loop (spec autonomous-loop, "Iteration
// summary line", "Detail lines", "Notice symbols"; design D3, D4): one summary line, then a detail
// line for each thing that happened. A session waiting for a person has no detail line. Symbols:
// ▶ launch, ⏸ nothing to launch, ✖ not evaluable, ✔ finalised, ⚠ needs the person, ■ stopped,
// ↻ an update check the person need not act on, ⏭ the tasks that carry no-loop, ⌂ the host
// inventory, a host that is in it, and one that stopped answering or answers again, ▷ the loop
// started, ⋯ a step of the running iteration (design D4) or its wait for the run lock.

import { plural } from "../label-triage/render.ts";
import { parseAttemptId, taskKey } from "../attempts/record.ts";
import type { LaunchData } from "../attempts/launch.ts";
import type { ReconcileData } from "../attempts/reconcile.ts";
import type { Scope } from "../config.ts";
import { LABEL_TRIAGE } from "../label-triage/question-id.ts";
import type { LabelTriageData } from "../label-triage/step.ts";
import type { RunReport } from "../report.ts";
import type { StepResult } from "../runner.ts";
import { acceptedScopes } from "../select/machine-scope.ts";
import type { Excluded, Exclusion, SelectData } from "../select/types.ts";
import { stageFor } from "../stages/registry.ts";
import { isStageId } from "../stages/stage.ts";
import type { CapacityData } from "../capacity/step.ts";
import type { HostState } from "../hosts/inventory.ts";
import { TOLD_FORGE, UNREAD_FORGE, UNREAD_ONCE, type StuckEntry } from "./files.ts";
import type { ObservedOutcome, StepFact } from "./step-observer.ts";
import type { FormatTime } from "./time.ts";

const MARKS_NAMED = 5;
export const DETAIL = "  ";

export interface NoticeTimes {
    ended: string; // already formatted, in the user's locale and zone
    next: string;
}

type ReportedAttempt = ReconcileData["attempts"][number];

const onHost = (host: string | undefined) => (host === undefined ? "" : ` on ${host}`);

// A QA attempt's announcement ends its line, so the loop tells it once, with the attempt.
function withQa(line: string, { qa }: ReportedAttempt): string {
    return qa === undefined ? line : `${line} · ${qa}`;
}

// Another host names the task's new stage only for an attempt it finalised in this very call, not
// for one that a run of a person there finalised before.
function reached({ action, host, stageNow }: ReportedAttempt): string {
    return stageNow === null && host !== undefined && action !== "finalised"
        ? "completed"
        : `→ ${stageNow ?? "no single stage label"}`;
}

function finalised(attempt: ReportedAttempt): string[] {
    const { id, before, state, host } = attempt;
    const parsed = parseAttemptId(id);
    if (before !== "started" || state !== "completed" || parsed === null) {
        return [];
    }
    const { task, stage } = parsed;
    const line = `${DETAIL}✔ ${task.source}:${task.id} ${stage} ${reached(attempt)}${onHost(host)}`;
    return [withQa(line, attempt)];
}

// Told once: only by the iteration that moves the attempt to retained.
function retained(attempt: ReportedAttempt): string[] {
    const { id, before, state, detail, host } = attempt;
    if (before === "retained" || state !== "retained") {
        return [];
    }
    return [
        withQa(
            `${DETAIL}⚠ retained ${id}${onHost(host)}: ${detail ?? "no reason recorded"}`,
            attempt,
        ),
    ];
}

// A proposed or failed mark changed nothing, and a task that already carried the label is
// not in `marked`.
function newlyMarked(report: RunReport): string[] {
    const triage = report.steps.find((result) => result.step === LABEL_TRIAGE);
    const marked = (triage?.data as LabelTriageData | undefined)?.marked ?? [];
    const applied = marked.filter(({ status }) => status === "applied");
    if (applied.length === 0) {
        return [];
    }
    const names = applied.slice(0, MARKS_NAMED).map(({ source, taskId }) => `${source}:${taskId}`);
    if (applied.length > MARKS_NAMED) {
        names.push("…");
    }
    return [`${DETAIL}⚠ triage-me +${applied.length}: ${names.join(", ")}`];
}

// A reason can quote an error of several lines or with escape sequences; a notice is one plain line.
function oneLine(line: string): string {
    return line
        .replaceAll(/\s*[\r\n]\s*/g, " ")
        .replaceAll("\t", " ")
        .replaceAll(/\p{Cc}/gu, "")
        .trimEnd();
}

function stepData<D>(report: RunReport, step: string): D | undefined {
    return report.steps.find((result) => result.step === step)?.data as D | undefined;
}

// Only a launch that recorded its attempt (design D3).
function launchData(report: Pick<RunReport, "steps">): Partial<LaunchData> | null {
    const launch = report.steps.find((result) => result.step === "launch");
    return launch?.outcome === "advance" && launch.data !== null
        ? (launch.data as Partial<LaunchData>)
        : null;
}

export function launchedLine(report: Pick<RunReport, "steps">): string | null {
    const { task, stage, attempt, host } = launchData(report) ?? {};
    if (!attempt || !task || !stage) {
        return null;
    }
    const emoji = isStageId(stage) ? stageFor(stage)?.emoji : undefined;
    const unit = `${task.source}:${task.id}${onHost(host)}`;
    return ["▶ launched", emoji, stage, unit].filter(Boolean).join(" ");
}

// A step with no reason is named alone. A launch that advanced without an attempt (a dry run)
// launched nothing, and is named after the steps that stopped.
function notLaunched(report: RunReport): string {
    const step =
        report.steps.find((result) => result.outcome !== "advance") ??
        report.steps.find((result) => result.step === "launch");
    return step === undefined
        ? withoutStep(report)
        : (slotsFullLine(report, step) ?? stepLine(step));
}

const KINDS = ["grill", "work", "merge"] as const;

function slotsFullLine(report: RunReport, { step, outcome }: StepResult): string | null {
    if (step !== "select" || outcome !== "wait") {
        return null;
    }
    const waiting = (stepData<SelectData>(report, "select")?.excluded ?? []).filter(
        ({ reason }) => reason === "no-free-slot",
    ).length;
    const capacity = stepData<CapacityData>(report, "capacity");
    const full = KINDS.flatMap((kind) => {
        const slots = capacity?.[kind];
        return slots?.full ? [`${kind} ${slots.occupied}/${slots.limit}`] : [];
    });
    return waiting === 0 || full.length === 0
        ? null
        : `⏸ nothing to launch: slots full: ${full.join(", ")} · ${waiting} wait for a slot`;
}

function withoutStep({ outcome }: RunReport): string {
    return outcome === "not-evaluable" ? "✖ not evaluable" : "⏸ nothing to launch";
}

function stepLine({ step, outcome, reasons }: StepResult): string {
    const symbol = outcome === "not-evaluable" ? "✖ not evaluable" : "⏸ nothing to launch";
    return `${symbol}: ${[step, reasons[0]].filter(Boolean).join(": ")}`;
}

function whatHappened(report: RunReport): string {
    return report.lock === undefined
        ? (launchedLine(report) ?? notLaunched(report))
        : `✖ not evaluable: ${report.lock.error}`;
}

function scopesOf({ acceptedScopes: accepted, machineScope }: SelectData): readonly Scope[] {
    return accepted ?? (machineScope === null ? [] : acceptedScopes(machineScope));
}

// The stuck tasks the person is told of. One retained on another host stays among them while that
// host is out, when its scope may not be accepted.
function forPerson(report: RunReport): (task: Excluded) => boolean {
    const data = stepData<SelectData | null>(report, "select");
    const accepted = data ? scopesOf(data) : [];
    const hosts = stepData<ReconcileData | null>(report, "reconcile")?.hosts ?? [];
    const held = new Set(
        hosts
            .flatMap(({ open }) => open)
            .filter(({ state }) => state === "retained")
            .map(({ task }) => task),
    );
    return ({ source, id, scope, stuck }) =>
        stuck && ((scope !== null && accepted.includes(scope)) || held.has(taskKey(source, id)));
}

const counted = (count: number, what: string) => (count === 0 ? "" : ` · ${count} ${what}`);

function needYou(report: RunReport): string {
    const excluded = stepData<SelectData>(report, "select")?.excluded ?? [];
    const stuck = excluded.filter(forPerson(report));
    return counted(stuck.length, "need you");
}

// The tasks a forge failure set aside, of an accepted scope only.
const setAsideByForge = (data: SelectData | undefined): Excluded[] => {
    if (!data) {
        return [];
    }
    const accepted = scopesOf(data);
    return data.excluded.filter(
        ({ reason, scope }) =>
            reason === "forge-failure" && scope !== null && accepted.includes(scope),
    );
};

function scopeCounts(data: SelectData | undefined): string {
    const excluded = (data?.excluded ?? []).filter(({ reason }) => reason === "scope-not-accepted");
    const behind = (data?.setAside ?? []).filter(({ reason }) => reason === "lower-scope-tier");
    return `${counted(excluded.length, "scope not accepted")}${counted(behind.length, "lower scope tier")}`;
}

function summaryLine(report: RunReport, { ended, next }: NoticeTimes): string {
    const data = stepData<SelectData>(report, "select");
    const forge = counted(setAsideByForge(data).length, "forge failure");
    return `${ended} ${whatHappened(report)}${scopeCounts(data)}${forge}${needYou(report)} · next ${next}`;
}

// `null` when the select step did not read the tasks, so the loop keeps waiting to tell them.
export function noLoopNotice(report: RunReport): string[] | null {
    const noLoop = stepData<SelectData>(report, "select")?.noLoop;
    if (noLoop === undefined) {
        return null;
    }
    if (noLoop.length === 0) {
        return [];
    }
    const names = noLoop.slice(0, MARKS_NAMED).map(({ source, id }) => `${source}:${id}`);
    if (noLoop.length > MARKS_NAMED) {
        names.push("…");
    }
    return [`${DETAIL}⏭ no-loop ${noLoop.length}: ${names.join(", ")}`];
}

// `stuck` are stuckNotices' lines, then forgeFailureNotices'; `last` the detail lines that follow them.
export function iterationNotices(
    report: RunReport,
    stuck: readonly string[],
    times: NoticeTimes,
    last: readonly string[] = [],
): string[] {
    const attempts = stepData<ReconcileData>(report, "reconcile")?.attempts ?? [];
    return [
        summaryLine(report, times),
        ...attempts.flatMap((attempt) => [...finalised(attempt), ...retained(attempt)]),
        ...newlyMarked(report),
        ...stuck,
        ...last,
    ].map(oneLine);
}

// A changed exclusion, reason or scope is a new entry, so it is told again.
const isSameEntry = (a: StuckEntry, b: StuckEntry) =>
    a.task === b.task &&
    a.exclusion === b.exclusion &&
    a.detail === b.detail &&
    (a.scope ?? null) === (b.scope ?? null);

function entryOf({ source, id, reason, detail, scope }: Excluded): StuckEntry {
    return { task: `${source}:${id}`, exclusion: reason, detail: detail ?? reason, scope };
}

export interface StuckTold {
    notices: string[];
    entries: StuckEntry[]; // what the iteration adds to `loop.stuck`, told or only remembered
    // The recorded ones not told, for a scope no host that was in accepts; only with other hosts,
    // since the scope of this machine alone does not change while a loop runs.
    withheld?: StuckEntry[];
}

function unrecorded(excluded: Excluded[], recorded: readonly StuckEntry[]): Excluded[] {
    const known = [...recorded];
    return excluded.filter((task) => {
        const entry = entryOf(task);
        const isNew = known.every((other) => !isSameEntry(other, entry));
        known.push(entry);
        return isNew;
    });
}

// Only five are named, so the tasks a person can release soonest come first: a retained attempt
// or failing prerequisites, then a repository that lacks something, then no repository at all.
const NAMED_AFTER: Partial<Record<Exclusion, number>> = {
    "repository-prerequisites": 1,
    repository: 2,
};

function byUrgency(stuck: Excluded[]): Excluded[] {
    const rank = ({ reason }: Excluded) => NAMED_AFTER[reason] ?? 0;
    return stuck.toSorted((a, b) => rank(a) - rank(b));
}

// The task whose prerequisites made the iteration not evaluable, remembered and never told:
// select excludes it when they cannot be read again (design D9).
function unreadOnce(data: SelectData | undefined, recorded: readonly StuckEntry[]): StuckEntry[] {
    const unreadable = data?.unreadable ?? null;
    if (unreadable === null) {
        return [];
    }
    const { source, id, reason } = unreadable;
    const entry = { task: `${source}:${id}`, exclusion: UNREAD_ONCE, detail: reason };
    return recorded.some((other) => isSameEntry(other, entry)) ? [] : [entry];
}

// For each forge failure, the first task whose own read met it: select checks it before the next
// comparison. The entry leaves out the reason, whose text can change on every read.
const unreadForge = (
    data: SelectData | undefined,
    recorded: readonly StuckEntry[],
): StuckEntry[] => {
    const entries: StuckEntry[] = [];
    const excluded = data?.excluded ?? [];
    for (const { source, id, failure } of excluded) {
        if (failure?.read !== true) {
            continue;
        }
        const { forge, repository, cause } = failure;
        const detail = [forge, repository, cause].filter((part) => part !== null).join(" ");
        if (entries.every((entry) => entry.detail !== detail)) {
            entries.push({ task: `${source}:${id}`, exclusion: UNREAD_FORGE, detail });
        }
    }
    return entries.filter((entry) => recorded.every((other) => !isSameEntry(other, entry)));
};

function stuckLines(told: StuckEntry[]): string[] {
    const lines = told
        .slice(0, MARKS_NAMED)
        .map(({ task, detail }) => `${DETAIL}⚠ stuck ${task}: ${detail}`);
    if (told.length > MARKS_NAMED) {
        lines.push(`${DETAIL}⚠ stuck +${told.length - MARKS_NAMED} more: see loop.log`);
    }
    return lines;
}

// Record every scope because selection reuses prerequisite failures across scopes.
export function stuckNotices(
    report: RunReport,
    recorded: readonly StuckEntry[],
    withheld: readonly StuckEntry[] = [],
): StuckTold {
    const data = stepData<SelectData>(report, "select");
    const stuck = (data?.excluded ?? []).filter((task) => task.stuck);
    const fresh = unrecorded(stuck, recorded);
    const wasWithheld = (task: Excluded) =>
        withheld.some((entry) => isSameEntry(entry, entryOf(task)));
    const told = stuck
        .filter((task) => fresh.includes(task) || wasWithheld(task))
        .filter(forPerson(report));
    const kept = [...withheld, ...fresh.map(entryOf)].filter((entry) =>
        told.every((task) => !isSameEntry(entry, entryOf(task))),
    );
    return {
        notices: stuckLines(byUrgency(told).map(entryOf)),
        entries: [
            ...fresh.map(entryOf),
            ...unreadOnce(data, recorded),
            ...unreadForge(data, recorded),
        ],
        ...(data?.acceptedScopes !== undefined && { withheld: kept }),
    };
}

// One line per failure, never one per task. The reason's text can change on every call, so the entry
// holds the cause instead. A failure that reaches no task of an accepted scope is not recorded, so
// it is told once it reaches one.
export const forgeFailureNotices = (
    report: RunReport,
    recorded: readonly StuckEntry[],
): StuckTold => {
    const data = stepData<SelectData>(report, "select");
    const asideTasks = setAsideByForge(data);
    const told: StuckTold = { notices: [], entries: [] };
    const failures = data?.forgeFailures ?? [];
    for (const { forge, repository, cause, reason } of failures) {
        const count = asideTasks.filter(
            ({ failure }) => failure?.forge === forge && failure.repository === repository,
        ).length;
        const reach = repository === null ? forge : `${forge} ${repository}`;
        // Both forges read a repository's name without regard to case.
        const entry = { task: reach.toLowerCase(), exclusion: TOLD_FORGE, detail: cause };
        if (count === 0 || recorded.some((other) => isSameEntry(other, entry))) {
            continue;
        }
        told.notices.push(
            `${DETAIL}⚠ forge failure ${reach}: ${reason} · ${plural(count, "task")} set aside`,
        );
        told.entries.push(entry);
    }
    return told;
};

export function stopNotice(time: string, reason: string): string {
    return oneLine(`${time} ■ loop stopped: ${reason}`);
}

export function startNotice(time: string, hasHosts = false): string {
    const running = hasHosts ? "host inventory running" : "first iteration running";
    return oneLine(`${time} ▷ loop started · ${running}`);
}

export function stepNotice(time: string, step: string, fact?: StepFact): string {
    const told = fact === undefined ? "" : `${fact.separator}${fact.text}`;
    return oneLine(`${time} ⋯ ${step}${told}`);
}

export interface LockWait {
    holder: string; // read from the lock file
    since: Date | null; // null when the lock does not say when it was taken
    until: Date; // when the wait runs out
}

export function waitingNotice(time: string, wait: LockWait, formatTime: FormatTime): string {
    const { holder, since, until } = wait;
    const held = since === null ? holder : `${holder} since ${formatTime(since)}`;
    return oneLine(`${time} ⋯ busy: run lock held by ${held} · waiting until ${formatTime(until)}`);
}

// The log forms: ISO 8601 UTC to the second, as text or one JSON object per line.
const utc = (at: Date) => at.toISOString().replace(/\.\d{3}Z$/, "Z");

export function startLogLine(at: Date, isJson: boolean): string {
    return isJson
        ? JSON.stringify({ at: utc(at), event: "loop-started" })
        : oneLine(`${utc(at)} ▷ loop started`);
}

export function waitingLogLine(at: Date, wait: LockWait, isJson: boolean): string {
    if (isJson) {
        const { holder, since, until } = wait;
        return JSON.stringify({
            at: utc(at),
            event: "lock-wait",
            holder: oneLine(holder),
            since: since === null ? null : utc(since),
            until: utc(until),
        });
    }
    return waitingNotice(utc(at), wait, utc);
}

function inventoryHeader(hosts: readonly HostState[], runner: string | null): string {
    const count = hosts.filter(({ state }) => state === "in").length;
    const from = runner === null ? "" : ` · running from ${runner}`;
    return `⌂ hosts: ${count} of ${hosts.length} in${from}`;
}

// A host's detail can be a whole usage text or a Rex error naming every endpoint it tried: the
// notice keeps its start, and the JSON log entry keeps it whole.
const DETAIL_CHARS = 160;

export function shortDetail(detail: string): string {
    return detail.length <= DETAIL_CHARS
        ? detail
        : `${detail.slice(0, DETAIL_CHARS - 1).trimEnd()}…`;
}

function hostLine(host: HostState): string {
    return host.state === "in"
        ? `${DETAIL}⌂ ${host.label} in · autonomous ${host.version} · ${host.scope} · ${host.email}`
        : `${DETAIL}⚠ ${host.label} out: ${host.reason}: ${shortDetail(host.detail)}`;
}

export function inventoryNotices(
    time: string,
    hosts: readonly HostState[],
    runner: string | null,
): string[] {
    return [`${time} ${inventoryHeader(hosts, runner)}`, ...hosts.map(hostLine)].map(oneLine);
}

export function inventoryLogEntry(
    at: Date,
    hosts: readonly HostState[],
    runner: string | null,
    isJson: boolean,
): string {
    return isJson
        ? JSON.stringify({ at: utc(at), event: "host-inventory", runner, hosts })
        : inventoryNotices(utc(at), hosts, runner).join("\n");
}

export function stepStartedLogLine(
    at: Date,
    step: string,
    fact: StepFact | undefined,
    isJson: boolean,
): string {
    if (isJson) {
        return JSON.stringify({ at: utc(at), event: "step-started", step, fact: fact?.text });
    }
    const told = fact === undefined ? "" : `${fact.separator}${fact.text}`;
    return oneLine(`${utc(at)} ⋯ ${step} started${told}`);
}

export function stepEndedLogLine(
    at: Date,
    step: string,
    outcome: ObservedOutcome,
    ms: number,
    isJson: boolean,
): string {
    return isJson
        ? JSON.stringify({ at: utc(at), event: "step-ended", step, outcome, ms })
        : oneLine(`${utc(at)} ⋯ ${step} ended: ${outcome} in ${(ms / 1000).toFixed(1)}s`);
}

// The update lines (design D7): the restart and held lines stand on their own after the
// iteration's lines; a failure and the one "skipped" are detail lines. `line` is the check's line.
export function restartNotice(time: string, running: string, installed: string): string {
    return oneLine(
        `${time} ↻ update ${running} → ${installed}: restarting the loop · /reload-plugins to load it here`,
    );
}

export function heldNotice(time: string, line: string): string {
    return oneLine(`${time} ⚠ ${line} · /autonomous:loop-restart when ready`);
}

export function updateFailedDetail(line: string): string {
    return oneLine(`${DETAIL}⚠ ${line}`);
}

export function updateSkippedDetail(line: string): string {
    return oneLine(`${DETAIL}↻ ${line}`);
}

// The stop before Claude Code removes the loop's directory (design D11). Without a mark the date
// is only the loop's first sighting of another version, so the reason does not state it as fact.
export function replacedReason(version: string | null, hasReplacedMark: boolean): string {
    const copy = version === null ? "autonomous" : `autonomous ${version}`;
    return hasReplacedMark
        ? `${copy} was replaced 13 days ago and its files are removed tomorrow; run /autonomous:loop --apply`
        : `${copy} may have been replaced 13 days ago, so its files may be removed soon; run /autonomous:loop --apply`;
}
