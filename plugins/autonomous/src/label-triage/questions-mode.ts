// Triage questions mode (spec autonomous-run, "Triage questions mode" and "Triage questions
// report"): the questions of the marked tasks, composed as the label-triage step does, with no
// judgement, no task written and no lock, so the loop command can ask them all before it starts.
// It starts a triage phase, so it clears the record of unpushed answers and, when Beads is
// among the sources read, pulls the Beads database first (spec triage-sync); a pull that fails,
// or a record that cannot be cleared, leaves Beads out of the read and says why in `skipped`.
// A task listed without its description (Linear) is read for it, so the person does not
// answer from the title alone. Given a task (spec task-loop, "Questions before a task loop
// starts"), it reads only that task's source and keeps only that task.

import { taskKey, type TaskKey, type TaskRef } from "../attempts/record.ts";
import type { AutonomousConfig, Source } from "../config.ts";
import type { Detection } from "../label-contract/detect.ts";
import { buildHandoff, renderHandoffLine, type Handoff } from "../report.ts";
import type { HandoffQuestion } from "../runner.ts";
import { decide, markedRecords } from "./decide.ts";
import { questionsFor } from "./questions.ts";
import { plural } from "./render.ts";
import { deriveByRule, type Derivation } from "./rules.ts";
import { clearForTriage, pullForTriage, readDetections } from "./step.ts";
import type { BeadsSync } from "./trackers/beads-sync.ts";
import type { Trackers } from "./trackers/tracker.ts";
import type { TriageRecord } from "./write.ts";

export const TRIAGE_QUESTIONS_SCHEMA = "autonomous.triage-questions.v1";

interface SkippedSource {
    source: Source;
    reason: string;
}

export interface TriageQuestionsReport {
    schema: typeof TRIAGE_QUESTIONS_SCHEMA;
    startedAt: string;
    outcome: "advance" | "not-evaluable";
    marked: number; // marked tasks read
    questions: HandoffQuestion[]; // every question, in the order of questionsFor
    handoff?: Handoff; // absent when there is no question
    skipped: SkippedSource[]; // the sources left out of the read, and why
    reasons: string[]; // the read or configuration error when not evaluable
}

export interface TriageQuestionsDeps {
    config: AutonomousConfig;
    trackers: Trackers;
    state: string; // the state directory, where the record of unpushed answers is
    beadsSync?: BeadsSync; // absent: nothing is pulled
    task?: TaskRef; // --task: the one task whose questions are listed
}

export async function runTriageQuestions(
    dependencies: TriageQuestionsDeps,
    startedAt: Date,
): Promise<TriageQuestionsReport> {
    const notCleared = await clearForTriage(dependencies.state);
    let config = sourcesOf(dependencies.config, dependencies.task);
    const skipped: SkippedSource[] = [];
    if (config.sources.beads.enabled) {
        const reason = notCleared ?? (await pullForTriage(dependencies.beadsSync));
        if (reason !== null) {
            skipped.push({ source: "beads", reason });
            config = withoutSource(config, "beads");
        }
    }
    const read = await readDetections(config, dependencies.trackers);
    if (!read.ok) {
        return notEvaluable(read.error, startedAt, skipped);
    }
    const marked = read.value.filter(
        (detection) => detection.marked && isTask(detection, dependencies.task),
    );
    const asked = askedRecords(marked, dependencies.config.judgement.threshold);
    const questions = questionsFor(
        asked,
        [],
        marked,
        await descriptionsOf(asked, marked, dependencies.trackers),
    );
    return {
        schema: TRIAGE_QUESTIONS_SCHEMA,
        startedAt: startedAt.toISOString(),
        outcome: "advance",
        marked: marked.length,
        questions,
        ...(questions.length > 0 && { handoff: buildHandoff(questions) }),
        skipped,
        reasons: [],
    };
}

// Only the task's source is read: the other sources are left off, so none of them is listed.
function sourcesOf(config: AutonomousConfig, task: TaskRef | undefined): AutonomousConfig {
    if (task === undefined) {
        return config;
    }
    const sources = Object.fromEntries(
        Object.entries(config.sources).map(([source, settings]) => [
            source,
            source === task.source ? settings : { ...settings, enabled: false },
        ]),
    ) as AutonomousConfig["sources"];
    return { ...config, sources };
}

function withoutSource(config: AutonomousConfig, source: Source): AutonomousConfig {
    return {
        ...config,
        sources: { ...config.sources, [source]: { ...config.sources[source], enabled: false } },
    };
}

function isTask(detection: Detection, task: TaskRef | undefined): boolean {
    return (
        task === undefined ||
        (detection.task.source === task.source && detection.task.id === task.id)
    );
}

// A configuration that fails to load still yields one document with --json; the error itself
// also goes to stderr. Most load errors already name the path.
export function unconfiguredTriageQuestions(
    path: string,
    error: string,
    startedAt: Date,
): TriageQuestionsReport {
    return notEvaluable(error.includes(path) ? error : `${path}: ${error}`, startedAt);
}

function notEvaluable(
    reason: string,
    startedAt: Date,
    skipped: SkippedSource[] = [],
): TriageQuestionsReport {
    return {
        schema: TRIAGE_QUESTIONS_SCHEMA,
        startedAt: startedAt.toISOString(),
        outcome: "not-evaluable",
        marked: 0,
        questions: [],
        skipped,
        reasons: [reason],
    };
}

// What the step leaves asked for a marked task: the groups a rule cannot settle, as `decideAll`
// records them, then the groups nothing decides (`markedRecords`).
function askedRecords(marked: readonly Detection[], threshold: number): TriageRecord[] {
    const fromRules = marked.flatMap((detection) =>
        deriveByRule(detection).asked.flatMap((derivation) =>
            askedRecord(derivation, detection.task.labels, threshold),
        ),
    );
    return [...fromRules, ...markedRecords(marked)];
}

// The descriptions the listing left out, for the tasks with a question. A read that fails
// leaves its question without one: the mode still lists it.
async function descriptionsOf(
    asked: readonly TriageRecord[],
    marked: readonly Detection[],
    trackers: Trackers,
): Promise<Map<TaskKey, string>> {
    const keys = new Set(asked.map((record) => taskKey(record.source, record.taskId)));
    const descriptions = new Map<TaskKey, string>();
    for (const { task } of marked) {
        const key = taskKey(task.source, task.id);
        if (task.description !== null || !keys.has(key)) {
            continue;
        }
        const read = await trackers[task.source].readTask(task.id);
        const description = read.ok ? read.value.description : null;
        if (description !== null) {
            descriptions.set(key, description);
        }
    }
    return descriptions;
}

function askedRecord(
    derivation: Derivation,
    labels: readonly string[],
    threshold: number,
): TriageRecord[] {
    const decision = decide(derivation, threshold, labels);
    return decision.status === "asked"
        ? [{ ...derivation, status: "asked", detail: decision.reason }]
        : [];
}

export function renderTriageQuestionsJson(report: TriageQuestionsReport): string {
    return JSON.stringify(report, null, 2);
}

// The handoff line, when present, is the last line.
export function renderTriageQuestionsText(report: TriageQuestionsReport): string {
    const marked =
        report.outcome === "advance"
            ? [report.marked === 0 ? "no marked task" : `marked: ${plural(report.marked, "task")}`]
            : [];
    return [
        `triage questions — started ${report.startedAt}`,
        `outcome: ${report.outcome}`,
        ...marked,
        ...report.reasons.map((reason) => `reason: ${reason}`),
        ...skippedLine(report.skipped),
        ...report.questions.map(renderQuestion),
        ...(report.handoff === undefined ? [] : [renderHandoffLine(report.handoff)]),
    ].join("\n");
}

// For stderr, written before the report: an agent's Bash preview shows only a command's first
// lines, which the JSON document fills, so this is what puts a skipped source in front of the
// person before the first question. One line per source.
export function renderTriageQuestionsSkipped(report: TriageQuestionsReport): string[] {
    return report.skipped.map(
        ({ source, reason }) => `skipped: ${source}: ${reason.replaceAll(/\s*\n\s*/g, " ")}`,
    );
}

// One line, whatever the sources and however many lines a reason has.
function skippedLine(skipped: readonly SkippedSource[]): string[] {
    if (skipped.length === 0) {
        return [];
    }
    const sources = skipped.map(
        ({ source, reason }) => `${source} (${reason.replaceAll(/\s*\n\s*/g, " ")})`,
    );
    return [`skipped: ${sources.join("; ")}`];
}

function renderQuestion(question: HandoffQuestion): string {
    const options = question.options.map((option) => option.label).join(" | ");
    return [`question ${question.id}`, ...question.question.split("\n"), `options: ${options}`]
        .map((line, index) => (index === 0 ? line : `  ${line}`))
        .join("\n");
}
