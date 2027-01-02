import type { LaunchData } from "../attempts/launch.ts";
import type { ReconcileData, ReconciledAttempt } from "../attempts/reconcile.ts";
import type { AttemptId } from "../attempts/record.ts";
import type { Scope } from "../config.ts";
import type { RunReport } from "../report.ts";
import type { StepOutcome, StepResult } from "../runner.ts";
import type { Excluded, SelectData } from "../select/types.ts";
import { UPDATE_SCHEMA, type UpdateCheck, type UpdateOutcome } from "../update/types.ts";

export const NOW = new Date("2026-11-14T09:00:00.000Z");

// A pid no process holds, as in the lock tests.
export const DEAD = 2 ** 22;

export function attempt(overrides: Partial<ReconciledAttempt> = {}): ReconciledAttempt {
    return {
        id: "linear:DOT-98:grill-me:1",
        before: "started",
        state: "started",
        session: { state: "open", status: "running", busy: true, needsHuman: false },
        marker: null,
        action: "observed",
        detail: null,
        stageNow: null,
        ...overrides,
    };
}

export function reconciled(
    attempts: ReconcileData["attempts"],
    hosts?: ReconcileData["hosts"],
): StepResult<ReconcileData> {
    return {
        step: "reconcile",
        tier: "code",
        outcome: "advance",
        reasons: [],
        data: {
            attempts,
            retained: [],
            cleanups: [],
            needsHuman: [],
            errors: [],
            ...(hosts !== undefined && { hosts }),
        },
    };
}

export function launched(
    stage: NonNullable<LaunchData["stage"]>,
    id: string,
    autonomy: LaunchData["autonomy"] = null,
): StepResult {
    const task = { source: "beads" as const, id, title: `Task ${id}` };
    const attempt = {
        id: `beads:${id}:${stage}:1` as AttemptId,
        state: "started" as const,
        session: null,
    };
    const data: Partial<LaunchData> = { task, stage, autonomy, attempt };
    return { step: "launch", tier: "code", outcome: "advance", reasons: ["launched"], data };
}

// A launch stopped with `wait` by the check `data.waited` names (design D3 of add-task-loop).
export function launchWaited(reason: string, data: Partial<LaunchData>): StepResult {
    return { step: "launch", tier: "code", outcome: "wait", reasons: [reason], data };
}

export function stopStep(step: string, outcome: StepOutcome, reasons: string[]): StepResult {
    return { step, tier: "code", outcome, reasons, data: null };
}

export function report(
    outcome: StepOutcome,
    steps: StepResult[] = [],
    startedAt: Date = NOW,
): RunReport {
    return { schema: "autonomous.run.v2", startedAt: startedAt.toISOString(), steps, outcome };
}

export function stuckTask(id: string, overrides: Partial<Excluded> = {}): Excluded {
    return {
        source: "beads",
        id,
        title: `Task ${id}`,
        reason: "repository",
        detail: "no repository label names a directory of the workspace",
        stuck: true,
        scope: "personal",
        ...overrides,
    };
}

export function selected(
    excluded: Excluded[],
    machineScope: Scope | null = "personal",
    unreadable: SelectData["unreadable"] = null,
    noLoop: SelectData["noLoop"] = [],
    skipped: SelectData["skipped"] = [],
): StepResult<SelectData> {
    return {
        step: "select",
        tier: "code",
        outcome: "wait",
        reasons: [],
        data: {
            machineScope,
            selected: null,
            candidates: [],
            setAside: [],
            excluded,
            readyToClose: [],
            noLoop,
            comparison: null,
            unreadable,
            skipped,
        },
    };
}

// Every loop's notices open with its start line, at whatever time the test's clock gives; the
// lines after it are what an iteration test reads.
export function afterStart(lines: readonly string[]): string[] {
    if (!(lines[0] ?? "").endsWith(" ▷ loop started · first iteration running")) {
        throw new Error(`the notices do not open with the start line: ${lines[0]}`);
    }
    return lines.slice(1);
}

export const RUNNING = "2.7.0";
const COPIES = "/home/user/.claude/plugins/cache/datf/autonomous";
const QA_HOLD = { id: "qa-stage", reason: "the QA stage needs a person to set it up" };

function outcomeLine(outcome: UpdateOutcome, installed: string): string {
    const lines: Record<UpdateOutcome, string> = {
        current: `autonomous ${RUNNING} is current`,
        installed: `autonomous ${installed} installed (this session runs ${RUNNING}) · /reload-plugins to load it here`,
        held: `update ${RUNNING} → ${installed} waits for you: ${QA_HOLD.reason}`,
        available: `update available: ${RUNNING} → ${installed}`,
        skipped: "update check skipped: not an installed copy (/repo/plugins/autonomous)",
        failed: "update check failed: cannot refresh the marketplace datf",
        off: "update check off",
    };
    return lines[outcome];
}

// A check of a loop that runs 2.7.0 from the plugin cache; `installed` is the version the
// user-scope install has after it.
export function updateResult(
    outcome: UpdateOutcome,
    installed = outcome === "current" ? RUNNING : "2.8.0",
    overrides: Partial<UpdateCheck> = {},
): UpdateCheck {
    const running = { version: RUNNING, directory: `${COPIES}/${RUNNING}` };
    const copy = { version: installed, directory: `${COPIES}/${installed}` };
    const didRead = outcome !== "skipped" && outcome !== "failed" && outcome !== "off";
    return {
        schema: UPDATE_SCHEMA,
        outcome,
        running,
        installed: didRead ? copy : null,
        offered: outcome === "available" ? installed : null,
        holds: outcome === "held" ? [QA_HOLD] : [],
        line: outcomeLine(outcome, installed),
        root: didRead && installed !== RUNNING ? copy.directory : running.directory,
        ...overrides,
    };
}
