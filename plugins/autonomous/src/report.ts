import type { RunArgs } from "./args.ts";
import type { HandoffQuestion, RunResult, Step, StepOutcome, StepResult } from "./runner.ts";
import { rootHeldLine } from "./update/check.ts";
import type { UpdateCheck, UpdateHold, UpdateOutcome } from "./update/types.ts";

// What the run asks the agent that ran the command to do next. Transition mode emits one
// too, rendered by the same functions.
export interface Handoff {
    questions: HandoffQuestion[];
    remaining: number; // contributed questions left out by the cap
}

// The run's update check (spec autonomous-run, "The update in the run report"): versions only, and
// no question, since a run asks nothing about a hold.
export interface RunUpdate {
    outcome: UpdateOutcome;
    running: string | null;
    installed: string | null;
    holds: UpdateHold[];
    line: string;
    held?: string; // the held text of an off, skipped or failed check with pending holds; absent otherwise
}

export interface RunReport {
    schema: "autonomous.run.v2";
    startedAt: string;
    steps: StepResult[];
    outcome: StepOutcome;
    handoff?: Handoff;
    config?: { defaulted: string[] }; // the configuration keys that took a shipped default; absent when none
    lock?: { error: string }; // another run held the lock (design D12), so no step ran; absent otherwise
    update?: RunUpdate | null; // null when no check ran (checks off, or the run lock held); absent on the loop's iterations
}

// One AskUserQuestion round takes at most 4 questions: a limit of the tool, not a setting.
const MAX_QUESTIONS = 4;

export function buildReport(
    startedAt: Date,
    run: RunResult,
    args: Pick<RunArgs, "apply" | "noHandoff">,
    defaulted: string[] = [],
): RunReport {
    const report: RunReport = {
        schema: "autonomous.run.v2",
        startedAt: startedAt.toISOString(),
        steps: run.results,
        outcome: run.outcome,
    };
    if (defaulted.length > 0) {
        report.config = { defaulted };
    }
    if (args.apply && !args.noHandoff && run.questions.length > 0) {
        report.handoff = buildHandoff(run.questions);
    }
    return report;
}

// Null for a check turned off without pending holds: a run report says no check ran. A pending
// hold waits for a person whatever the outcome, so an off check that carries one is kept.
export function runUpdate(check: UpdateCheck): RunUpdate | null {
    if (check.outcome === "off" && check.holds.length === 0) {
        return null;
    }
    return {
        outcome: check.outcome,
        running: check.running.version,
        installed: check.installed?.version ?? null,
        holds: check.holds,
        line: check.line,
        ...heldOf(check),
    };
}

function heldOf(check: UpdateCheck): Pick<RunUpdate, "held"> {
    return check.outcome !== "held" && check.holds.length > 0 ? { held: rootHeldLine(check) } : {};
}

export function buildHandoff(questions: readonly HandoffQuestion[]): Handoff {
    return {
        questions: questions.slice(0, MAX_QUESTIONS),
        remaining: Math.max(0, questions.length - MAX_QUESTIONS),
    };
}

// The handoff travels as the last line, one JSON document the command reads back.
export function renderHandoffLine(handoff: Handoff): string {
    return `handoff: ${JSON.stringify(handoff)}`;
}

export function renderJson(report: RunReport): string {
    return JSON.stringify(report, null, 2);
}

export function renderText(report: RunReport, steps: readonly Step[]): string {
    const sections = report.steps.map((result) => {
        const step = steps.find((candidate) => candidate.id === result.step);
        return step ? step.render(result) : renderGeneric(result);
    });
    const defaults =
        report.config === undefined ? [] : [`defaults: ${report.config.defaulted.join(", ")}`];
    const header = [
        `autonomous run — started ${report.startedAt}`,
        `outcome: ${report.outcome}`,
        ...defaults,
    ].join("\n");
    const lock = report.lock === undefined ? [] : [`lock: ${report.lock.error}`];
    const handoff = report.handoff === undefined ? [] : [renderHandoffLine(report.handoff)];
    return [header, ...updateSection(report.update), ...lock, ...sections, ...handoff].join("\n\n");
}

// A current version says nothing; a held text goes before the check's line.
function updateSection(update: RunUpdate | null | undefined): string[] {
    if (update === null || update === undefined || update.outcome === "current") {
        return [];
    }
    return update.held === undefined ? [update.line] : [update.held, update.line];
}

function renderGeneric(result: StepResult): string {
    return [
        `[${result.step}] ${result.outcome} (${result.tier})`,
        ...result.reasons.map((r) => `  - ${r}`),
    ].join("\n");
}

const EXIT_CODES: Record<StepOutcome, number> = {
    advance: 0,
    wait: 2,
    "not-evaluable": 3,
};

export const USAGE_EXIT_CODE = 1;

export function exitCodeFor(outcome: StepOutcome): number {
    return EXIT_CODES[outcome];
}
