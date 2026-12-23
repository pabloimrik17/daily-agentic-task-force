// A `customize` answer saves nothing and returns the scope's stage questions, whose answers come
// back together in a later run.

import type { MappingAnswer } from "../args.ts";
import type { AutonomousConfig, StageMapping } from "../config.ts";
import type { StageLabel } from "../label-contract/contract.ts";
import type { Trackers } from "../label-triage/trackers/tracker.ts";
import type { HandoffQuestion } from "../runner.ts";
import { parseMappingAnswer, parseStageAnswers } from "./answer.ts";
import { proposeMapping } from "./propose.ts";
import { renderQuestionsLine, stageQuestions } from "./question.ts";
import { saveMapping } from "./save.ts";
import {
    describeMapping,
    offeredStates,
    parseMappingId,
    scopeName,
    STATE_MAPPING,
    stateDigest,
    type MappingId,
} from "./scope.ts";

const STATE_MAPPING_SCHEMA = "autonomous.state-mapping.v1";

interface MappingRecord {
    id: string; // the stage questions of one scope get one record, under the scope's id
    scope: string | null; // how the report names it; null when the id names none
    status: "saved" | "asked" | "rejected" | "failed";
    mapping: StageMapping | null; // what was saved
    // Why it was not saved; on a scope saved from stage answers, the stages that took the proposal.
    reason: string | null;
}

export interface StateMappingReport {
    schema: typeof STATE_MAPPING_SCHEMA;
    startedAt: string;
    outcome: "advance" | "not-evaluable";
    file: string | null; // the configuration file the answers go to
    answers: MappingRecord[];
    // Present only when an answer was `customize`: the stage questions of those scopes.
    mappingQuestions?: HandoffQuestion[];
    // Present only when the configuration failed to load.
    config?: { path: string; error: string };
}

export interface StateMappingDeps {
    config: AutonomousConfig;
    trackers: Trackers;
    path: string;
    home: string;
}

// One scope's answer, or the answers to one scope's stage questions (`answer` null).
interface ScopeAnswers {
    id: string;
    target: MappingId | null; // null when the id names no scope
    answer: string | null;
    stages: Map<StageLabel, string>;
}

interface Applied {
    record: MappingRecord;
    questions: HandoffQuestion[];
}

type ScopeRead =
    | { ok: true; offered: string[]; proposal: StageMapping; digest: string }
    | { ok: false; status: "rejected" | "failed"; reason: string };

export async function applyStateMappings(
    answers: readonly MappingAnswer[],
    dependencies: StateMappingDeps,
    startedAt: Date,
): Promise<StateMappingReport> {
    const records: MappingRecord[] = [];
    const questions: HandoffQuestion[] = [];
    const scopes = byScope(answers);
    const answered = new Set(
        scopes.flatMap(({ target, answer }) =>
            target === null || answer === null ? [] : [scopeKey(target)],
        ),
    );
    for (const scope of scopes) {
        const { target } = scope;
        const isMixed = target !== null && scope.answer === null && answered.has(scopeKey(target));
        const result = isMixed
            ? applied(mixedRecord(scope.id, target, dependencies))
            : await applyScope(scope, dependencies);
        records.push(result.record);
        questions.push(...result.questions);
    }
    const isDone = records.every(
        (record) => record.status === "saved" || record.status === "asked",
    );
    return {
        schema: STATE_MAPPING_SCHEMA,
        startedAt: startedAt.toISOString(),
        outcome: isDone ? "advance" : "not-evaluable",
        file: dependencies.path,
        answers: records,
        ...(questions.length > 0 && { mappingQuestions: questions }),
    };
}

export function unconfiguredStateMappings(
    path: string,
    error: string,
    startedAt: Date,
): StateMappingReport {
    return {
        schema: STATE_MAPPING_SCHEMA,
        startedAt: startedAt.toISOString(),
        outcome: "not-evaluable",
        file: null,
        answers: [],
        config: { path, error },
    };
}

// Stage answers are grouped under their scope, where the first of them came.
function byScope(answers: readonly MappingAnswer[]): ScopeAnswers[] {
    const scopes: ScopeAnswers[] = [];
    const staged = new Map<string, ScopeAnswers>();
    for (const { id, answer } of answers) {
        const target = parseMappingId(id);
        if (target?.stage == null) {
            scopes.push({ id, target, answer, stages: new Map() });
            continue;
        }
        const scopeId = id.slice(0, id.lastIndexOf(":"));
        const found = staged.get(scopeId) ?? {
            id: scopeId,
            target,
            answer: null,
            stages: new Map(),
        };
        found.stages.set(target.stage, answer);
        if (staged.has(scopeId)) {
            continue;
        }

        staged.set(scopeId, found);
        scopes.push(found);
    }
    return scopes;
}

const scopeKey = (target: MappingId): string => `${target.source}:${target.scope}`;

// Stage answers come only after `customize`, so given beside the scope's own answer they are a
// mistake: the scope's answer is applied, they are not.
function mixedRecord(id: string, target: MappingId, dependencies: StateMappingDeps): MappingRecord {
    return {
        id,
        scope: scopeName(dependencies.config, target.source, target.scope),
        status: "rejected",
        mapping: null,
        reason: "stage answers given with an answer to the scope's own question; only that answer is applied",
    };
}

async function applyScope(answers: ScopeAnswers, dependencies: StateMappingDeps): Promise<Applied> {
    const { id, target } = answers;
    if (target === null) {
        const reason = `not a state mapping id (${STATE_MAPPING}:<source>:<scope>:<digest>[:<stage>])`;
        return applied({ id, scope: null, status: "rejected", mapping: null, reason });
    }
    const base = {
        id,
        scope: scopeName(dependencies.config, target.source, target.scope),
        mapping: null,
    };
    const read = await readScope(target, dependencies, base.scope);
    if (!read.ok) {
        return applied({ ...base, status: read.status, reason: read.reason });
    }
    if (answers.answer === null) {
        return applyStages(answers.stages, base, target, read, dependencies);
    }
    const parsed = parseMappingAnswer(answers.answer, read.offered, read.proposal);
    if (!parsed.ok) {
        return applied({ ...base, status: "rejected", reason: parsed.error });
    }
    if (parsed.mapping === null && read.offered.length === 0) {
        return applied({
            ...base,
            status: "rejected",
            reason: `${base.scope} offers no state to ask about`,
        });
    }
    if (parsed.mapping === null) {
        const questions = stageQuestions({ ...target, ...read });
        const reason = `customize: ${questions.length} stage questions follow`;
        return { record: { ...base, status: "asked", reason }, questions };
    }
    return applied(save(base, target, parsed.mapping, null, dependencies));
}

function applyStages(
    answers: ReadonlyMap<StageLabel, string>,
    base: { id: string; scope: string; mapping: null },
    target: MappingId,
    read: { offered: string[]; proposal: StageMapping },
    dependencies: StateMappingDeps,
): Applied {
    const parsed = parseStageAnswers(answers, read.offered, read.proposal);
    if (!parsed.ok) {
        return applied({ ...base, status: "rejected", reason: parsed.error });
    }
    const note =
        parsed.unanswered.length === 0
            ? null
            : `unanswered, so as proposed: ${parsed.unanswered.join(", ")}`;
    return applied(save(base, target, parsed.mapping, note, dependencies));
}

// The states are read again: the digest rejects an answer to states that changed since, and
// the proposal is computed again from them.
async function readScope(
    target: MappingId,
    dependencies: StateMappingDeps,
    name: string,
): Promise<ScopeRead> {
    const states = await dependencies.trackers[target.source].readStates(target.scope);
    if (!states.ok) {
        return { ok: false, status: "failed", reason: states.error };
    }
    const digest = stateDigest(states.value);
    if (digest !== target.digest) {
        const reason = `stale: the states of ${name} changed since the question was asked; run the bootstrap again`;
        return { ok: false, status: "rejected", reason };
    }
    return {
        ok: true,
        offered: offeredStates(states.value),
        proposal: proposeMapping(states.value),
        digest,
    };
}

function save(
    base: { id: string; scope: string },
    target: MappingId,
    mapping: StageMapping,
    note: string | null,
    dependencies: StateMappingDeps,
): MappingRecord {
    const saved = saveMapping(dependencies.path, target, mapping, dependencies.home);
    return saved.ok
        ? { ...base, status: "saved", mapping, reason: note }
        : { ...base, status: "failed", mapping: null, reason: saved.error };
}

const applied = (record: MappingRecord): Applied => ({ record, questions: [] });

export function renderStateMappingsJson(report: StateMappingReport): string {
    return JSON.stringify(report, null, 2);
}

export function renderStateMappingsText(report: StateMappingReport): string {
    const header = [`state mapping — started ${report.startedAt}`, `outcome: ${report.outcome}`];
    const file = report.file === null ? [] : [`  configuration file: ${report.file}`];
    return [
        ...header,
        ...file,
        ...report.answers.map(renderRecord),
        ...renderQuestionsLine(report.mappingQuestions ?? []),
    ].join("\n");
}

function renderRecord(record: MappingRecord): string {
    const detail =
        record.mapping === null
            ? (record.reason ?? "")
            : [
                  describeMapping(record.mapping),
                  ...(record.reason === null ? [] : [record.reason]),
              ].join("; ");
    return `  ${record.status.padEnd(10)}${record.scope ?? record.id}: ${detail}`;
}
