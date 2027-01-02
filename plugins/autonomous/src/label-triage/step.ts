// The label-triage step (spec label-triage): reads every enabled source,
// detects the contract groups, derives what is missing by rule and then by
// judgement, and writes only with --apply. Reading fails closed — a source
// that cannot be read makes the step not evaluable, with no partial
// evaluation — while judging degrades: a failed judgement leaves its tasks not
// judged and the outcome unaffected. The step never returns `wait`. The groups
// it leaves for the human become its questions. The stage is never judged or
// asked: it follows the autonomy decision, except for a GitHub task whose text is
// not trusted, which goes to the grill.

import { taskKey, type TaskKey } from "../attempts/record.ts";
import { beadsPullReason, pullBeads } from "../beads-pull/pull.ts";
import { beadsPullFailure } from "../beads-pull/result.ts";
import type { AutonomousConfig, Source } from "../config.ts";
import {
    DECIDED_GROUPS,
    GROUPS,
    labelsForJudge,
    TRIAGE_LABEL,
    type DecidedGroup,
    type Group,
} from "../label-contract/contract.ts";
import { detect, isComplete, type Detection } from "../label-contract/detect.ts";
import type { HandoffQuestion, RunContext, Step, StepResult, StepTier } from "../runner.ts";
import { answerLabelTriage } from "./answer.ts";
import { decide, markedRecords, selectForJudgement } from "./decide.ts";
import {
    interpretAnswers,
    type JudgementExec,
    type JudgementRequest,
    type JudgementTask,
} from "./judgement.ts";
import { LABEL_TRIAGE, parseQuestionId } from "./question-id.ts";
import { questionsFor } from "./questions.ts";
import { plural, renderLabelTriage } from "./render.ts";
import { deriveByRule, recordsForAutonomy, type Derivation } from "./rules.ts";
import { mergeNotJudged, settleByWriters, type NotJudgedTask } from "./text-trust.ts";
import type { BeadsSync } from "./trackers/beads-sync.ts";
import type { TrackerResult, Trackers, TrackerTask } from "./trackers/tracker.ts";
import { clearUnpushed } from "./unpushed.ts";
import {
    applyDerivations,
    followStages,
    type MarkRecord,
    type TriageRecord,
    type WriteFailure,
} from "./write.ts";

export interface SourceCounts {
    source: Source;
    read: number;
    complete: number;
    missing: Record<Group, number>;
    conflict: Record<Group, number>;
}

export interface LabelTriageData {
    sources: SourceCounts[];
    records: TriageRecord[]; // one per derived group, every status
    conflicts: { source: Source; taskId: string; title: string; group: Group; labels: string[] }[];
    notJudged: NotJudgedTask[]; // one per task
    remainder: number; // tasks beyond the cap
    judgement: { model: string; effort: string; cap: number; batches: number } | null;
    failures: WriteFailure[];
    marked: MarkRecord[]; // tasks this run marked with `triage-me`, or would
    unmarked: MarkRecord[]; // tasks this run unmarked, or would
    markedRead: number; // tasks that carried `triage-me` when the run read them
}

const SOURCE_ORDER: readonly Source[] = ["beads", "github", "linear"];

const ALL_GROUPS = Object.keys(GROUPS) as Group[];

const EMPTY: LabelTriageData = {
    sources: [],
    records: [],
    conflicts: [],
    notJudged: [],
    remainder: 0,
    judgement: null,
    failures: [],
    marked: [],
    unmarked: [],
    markedRead: 0,
};

function result(
    outcome: StepResult["outcome"],
    reasons: string[],
    data: LabelTriageData,
    tier: StepTier = "code",
): StepResult<LabelTriageData> {
    return { step: LABEL_TRIAGE, tier, outcome, reasons, data };
}

const beadsSkipReason = (
    notCleared: string | null,
    { sources }: AutonomousConfig,
    results: RunContext["results"],
): string | null => {
    if (!sources.beads.enabled) {
        return null;
    }
    const failure = beadsPullFailure(results);
    return notCleared ?? (failure === null ? null : beadsPullReason(failure));
};

export const labelTriageStep: Step<LabelTriageData> = {
    id: LABEL_TRIAGE,
    runsDespite: ["select", "dispatch", "launch"],
    async run(ctx) {
        if (!ctx.config.ok) {
            return result("not-evaluable", [ctx.config.error], EMPTY);
        }
        const { config } = ctx.config;
        const trackers = ctx.io.trackers(config);
        const enabled = SOURCE_ORDER.filter((source) => config.sources[source].enabled);

        const notCleared = await startTriagePhase(ctx);
        const skippedBeads = beadsSkipReason(notCleared, config, ctx.results);

        const read = await readDetections(config, trackers);
        if (!read.ok) {
            return result(
                "not-evaluable",
                skipBeadsQuestions(skippedBeads, [], [read.error]).reasons,
                EMPTY,
            );
        }
        // The counts and conflicts tell the labels as read, whoever wrote the text.
        const sources = enabled.map((source) => countSource(source, read.value));
        const conflicts = read.value.flatMap(conflictsOf);

        const settled = await settleByWriters(read.value, ctx.io.textTrust().github);
        const { detections } = settled;

        const candidates = judgementCandidates(detections);

        const { selected, remainder } = selectForJudgement(
            [...candidates.keys()],
            config.judgement.cap,
        );
        const judged = await judge(selected, candidates, trackers, ctx.io.judgement, config);

        const derivations = sortBySource([
            ...detections.flatMap((detection) => {
                const { derived, asked } = deriveByRule(detection);
                return [...derived, ...asked];
            }),
            ...settled.derivations,
            ...judged.derivations,
        ]);
        const tasks = new Map(
            detections.map((detection) => [
                taskKey(detection.task.source, detection.task.id),
                detection.task,
            ]),
        );
        const { eligible, asked } = decideAll(derivations, tasks, config.judgement.threshold);
        const toMark = unmarkedAsked(asked, detections);
        const written = await applyDerivations(eligible, tasks, trackers, ctx.args.apply, toMark);
        const applied = await followStages(config, trackers, written.records);

        const data: LabelTriageData = {
            sources,
            records: [...applied, ...asked, ...markedRecords(detections)],
            conflicts,
            notJudged: mergeNotJudged([...settled.notJudged, ...judged.notJudged]),
            remainder,
            judgement: {
                model: config.judgement.model,
                effort: config.judgement.effort,
                cap: config.judgement.cap,
                batches: judged.batches,
            },
            failures: written.failures,
            marked: written.marked,
            unmarked: written.unmarked,
            markedRead: detections.filter((detection) => detection.marked).length,
        };
        const composed = questionsFor(data.records, data.failures, detections, judged.descriptions);
        const { questions, reasons } = skipBeadsQuestions(
            skippedBeads,
            composed,
            reasonsFor(data, written.missing),
        );
        // The step's tier is the highest its parts used in this run.
        const tier = judged.batches > 0 ? "llm" : "code";
        return {
            ...result("advance", reasons, data, tier),
            questions,
        };
    },
    render: renderLabelTriage,
    answer: answerLabelTriage,
};

// The open tasks of every enabled source, detected. Reading fails closed: the error names
// the source and the command. Shared with the triage questions mode.
export async function readDetections(
    config: AutonomousConfig,
    trackers: Trackers,
): Promise<TrackerResult<Detection[]>> {
    const detections: Detection[] = [];
    for (const source of SOURCE_ORDER) {
        if (!config.sources[source].enabled) {
            continue;
        }
        const listed = await trackers[source].listTasks();
        if (!listed.ok) {
            return { ok: false, error: `${source}: ${listed.error}` };
        }
        detections.push(...listed.value.map((task) => detect(task, config.sources[source])));
    }
    return { ok: true, value: detections };
}

// Null when the Beads questions can be asked, or the reason they cannot.
export async function pullForTriage(sync: BeadsSync | undefined): Promise<string | null> {
    if (sync === undefined) {
        return null;
    }
    const pulled = await pullBeads(sync);
    return pulled.result === "failed" ? beadsPullReason(pulled) : null;
}

// The clear that starts a triage phase: null when the record is gone, or the reason it is not.
// A record that cannot be removed leaves out the Beads questions, as a failed pull does, and
// stops nothing else. Shared with the triage questions mode.
export async function clearForTriage(state: string): Promise<string | null> {
    try {
        await clearUnpushed(state);
        return null;
    } catch (error) {
        return `could not clear the record of unpushed answers: ${Error.isError(error) ? error.message : String(error)}`;
    }
}

// Only a run that can hand off questions starts a triage phase, whatever its pull did.
async function startTriagePhase(ctx: RunContext): Promise<string | null> {
    return ctx.args.apply && !ctx.args.noHandoff ? clearForTriage(ctx.io.state) : null;
}

// A failed pull leaves the Beads tasks triaged as usual; only their questions are not asked.
function skipBeadsQuestions(
    skipped: string | null,
    questions: HandoffQuestion[],
    reasons: string[],
): { questions: HandoffQuestion[]; reasons: string[] } {
    if (skipped === null) {
        return { questions, reasons };
    }
    return {
        questions: questions.filter((question) => {
            const parsed = parseQuestionId(question.id);
            return !(parsed.ok && parsed.target.source === "beads");
        }),
        reasons: [...reasons, `beads questions skipped: ${skipped}`],
    };
}

// A deferred autonomy is complete.
function judgementCandidates(detections: Detection[]): Map<Detection, DecidedGroup[]> {
    const candidates = new Map<Detection, DecidedGroup[]>();
    for (const detection of detections) {
        const groups = DECIDED_GROUPS.filter((group) => {
            const state = detection.groups[group];
            return state.status === "missing" && state.evidence.length === 0;
        });
        if (groups.length > 0) {
            candidates.set(detection, groups);
        }
    }
    return candidates;
}

// Spec label-triage, "Mark the tasks left for the human": the unmarked tasks with a scope or
// autonomy group asked in this run. A present-label conflict, a task not judged and a task
// beyond the cap are not asked records, so none of them marks.
function unmarkedAsked(asked: readonly TriageRecord[], detections: Detection[]): Set<TaskKey> {
    const marked = new Set(
        detections
            .filter((detection) => detection.marked)
            .map((detection) => taskKey(detection.task.source, detection.task.id)),
    );
    return new Set(
        asked
            .filter((record) => record.group !== "stage")
            .map((record) => taskKey(record.source, record.taskId))
            .filter((key) => !marked.has(key)),
    );
}

function decideAll(
    derivations: Derivation[],
    tasks: ReadonlyMap<TaskKey, TrackerTask>,
    threshold: number,
): { eligible: Derivation[]; asked: TriageRecord[] } {
    const eligible: Derivation[] = [];
    const asked: TriageRecord[] = [];
    for (const derivation of derivations) {
        const labels = tasks.get(taskKey(derivation.source, derivation.taskId))?.labels ?? [];
        const decision = decide(derivation, threshold, labels);
        if (decision.status === "asked") {
            asked.push({ ...derivation, status: "asked", detail: decision.reason });
        } else if (derivation.group === "autonomy") {
            eligible.push(...recordsForAutonomy(derivation, labels));
        } else {
            eligible.push(derivation);
        }
    }
    return { eligible, asked };
}

function countSource(source: Source, detections: Detection[]): SourceCounts {
    const own = detections.filter((detection) => detection.task.source === source);
    const count = (status: "missing" | "conflict"): Record<Group, number> => ({
        scope: own.filter((detection) => detection.groups.scope.status === status).length,
        autonomy: own.filter((detection) => detection.groups.autonomy.status === status).length,
        stage: own.filter((detection) => detection.groups.stage.status === status).length,
    });
    return {
        source,
        read: own.length,
        complete: own.filter((detection) =>
            ALL_GROUPS.every((group) => isComplete(detection.groups[group])),
        ).length,
        missing: count("missing"),
        conflict: count("conflict"),
    };
}

function conflictsOf(detection: Detection): LabelTriageData["conflicts"] {
    const { task } = detection;
    return ALL_GROUPS.flatMap((group) => {
        const state = detection.groups[group];
        if (state.status !== "conflict") {
            return [];
        }
        return [
            {
                source: task.source,
                taskId: task.id,
                title: task.title,
                group,
                labels: state.labels,
            },
        ];
    });
}

function sortBySource(derivations: Derivation[]): Derivation[] {
    return [...derivations].sort(
        (a, b) => SOURCE_ORDER.indexOf(a.source) - SOURCE_ORDER.indexOf(b.source),
    );
}

// Judging degrades: a description that cannot be read, or a batch that fails,
// leaves those tasks not judged and the rest of the step unaffected.
async function judge(
    selected: Detection[],
    candidates: Map<Detection, DecidedGroup[]>,
    trackers: Trackers,
    judgement: JudgementExec,
    config: AutonomousConfig,
): Promise<{
    derivations: Derivation[];
    notJudged: LabelTriageData["notJudged"];
    batches: number;
    descriptions: Map<TaskKey, string>;
}> {
    const { ready, notJudged, descriptions } = await readForJudgement(
        selected,
        candidates,
        trackers,
    );
    const derivations: Derivation[] = [];
    let batches = 0;
    for (let start = 0; start < ready.length; start += config.judgement.batch) {
        const request: JudgementRequest = {
            model: config.judgement.model,
            effort: config.judgement.effort,
            tasks: ready.slice(start, start + config.judgement.batch),
        };
        batches++;
        const answered = await judgement(request);
        if (!answered.ok) {
            notJudged.push(
                ...request.tasks.map((task) => ({
                    source: task.source,
                    taskId: task.id,
                    reason: answered.error,
                })),
            );
            continue;
        }
        const interpreted = interpretAnswers(request, answered.answers);
        derivations.push(...interpreted.judged);
        notJudged.push(
            ...interpreted.notJudged.map(({ id, source, reason }) => ({
                source,
                taskId: id,
                reason,
            })),
        );
    }
    return { derivations, notJudged, batches, descriptions };
}

// A listing without descriptions (Linear) is completed task by task. The
// descriptions read here, keyed by `taskKey`, also go into the questions.
async function readForJudgement(
    selected: Detection[],
    candidates: Map<Detection, DecidedGroup[]>,
    trackers: Trackers,
): Promise<{
    ready: JudgementTask[];
    notJudged: LabelTriageData["notJudged"];
    descriptions: Map<TaskKey, string>;
}> {
    const ready: JudgementTask[] = [];
    const notJudged: LabelTriageData["notJudged"] = [];
    const descriptions = new Map<TaskKey, string>();
    for (const detection of selected) {
        const { task } = detection;
        let description = task.description;
        if (description === null) {
            const read = await trackers[task.source].readTask(task.id);
            if (!read.ok) {
                notJudged.push({ source: task.source, taskId: task.id, reason: read.error });
                continue;
            }
            description = read.value.description;
            if (description !== null) {
                descriptions.set(taskKey(task.source, task.id), description);
            }
        }
        ready.push({
            id: task.id,
            source: task.source,
            title: task.title,
            description,
            labels: labelsForJudge(task.labels),
            groups: candidates.get(detection) ?? [],
        });
    }
    return { ready, notJudged, descriptions };
}

function labelCount(records: TriageRecord[]): number {
    return records.reduce((total, record) => total + record.labels.length, 0);
}

// One line per kind of mark with something in it: `marked 2 tasks triage-me`, `proposed
// unmarking 1 task triage-me`, `1 failed marking`.
function markReasons({ marked, unmarked }: LabelTriageData): string[] {
    const lines: string[] = [];
    for (const [done, proposed, failed, marks] of [
        ["marked", "marking", "marking", marked],
        ["unmarked", "unmarking", "unmarking", unmarked],
    ] as const) {
        for (const status of ["applied", "proposed", "failed"] as const) {
            const count = marks.filter((mark) => mark.status === status).length;
            if (count > 0) {
                const verb = {
                    applied: done,
                    proposed: `proposed ${proposed}`,
                    failed: `failed ${failed}`,
                }[status];
                lines.push(`${verb} ${plural(count, "task")} ${TRIAGE_LABEL}`);
            }
        }
    }
    return lines;
}

// `missing`: the label-availability notes, one line per label a tracker lacks (naming the
// bootstrap) and, without --apply, per source whose labels could not be listed.
function reasonsFor(data: LabelTriageData, missing: readonly string[]): string[] {
    const reasons = data.sources.map(
        (s) =>
            `${s.source}: ${s.read} read, ${s.complete} complete, ${s.missing.scope} missing scope, ` +
            `${s.missing.autonomy} missing autonomy, ${s.missing.stage} missing stage, ` +
            `${s.conflict.scope + s.conflict.autonomy + s.conflict.stage} in conflict`,
    );
    for (const status of ["applied", "proposed"] as const) {
        const labels = labelCount(data.records.filter((record) => record.status === status));
        if (labels > 0) {
            reasons.push(`${status} ${plural(labels, "label")}`);
        }
    }
    reasons.push(...markReasons(data), ...missing);
    const forHuman =
        data.records.filter((record) => record.status === "asked").length + data.conflicts.length;
    if (forHuman > 0) {
        reasons.push(`${plural(forHuman, "group")} for the human`);
    }
    if (data.notJudged.length > 0 || data.remainder > 0) {
        reasons.push(
            `${plural(data.notJudged.length, "task")} not judged, ${data.remainder} beyond the cap of ${data.judgement?.cap ?? 0}`,
        );
    }
    if (data.failures.length > 0) {
        reasons.push(plural(data.failures.length, "write failure"));
    }
    return reasons;
}
