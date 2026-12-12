// State mapping mode (spec state-mapping, "State mapping mode"; design D7): saves the answers
// to the bootstrap's mapping questions and runs nothing else.

import type { MappingAnswer } from "../args.ts";
import type { AutonomousConfig, StageMapping } from "../config.ts";
import type { Trackers } from "../label-triage/trackers/tracker.ts";
import { parseMappingAnswer } from "./answer.ts";
import { saveMapping } from "./save.ts";
import {
    describeMapping,
    offeredStates,
    parseMappingId,
    scopeName,
    STATE_MAPPING,
    stateDigest,
} from "./scope.ts";

const STATE_MAPPING_SCHEMA = "autonomous.state-mapping.v1";

interface MappingRecord {
    id: string;
    scope: string | null; // how the report names it; null when the id names none
    status: "saved" | "rejected" | "failed";
    mapping: StageMapping | null; // what was saved
    reason: string | null;
}

export interface StateMappingReport {
    schema: typeof STATE_MAPPING_SCHEMA;
    startedAt: string;
    outcome: "advance" | "not-evaluable";
    file: string | null; // the configuration file the answers go to
    answers: MappingRecord[];
    // Present only when the configuration failed to load.
    config?: { path: string; error: string };
}

export interface StateMappingDeps {
    config: AutonomousConfig;
    trackers: Trackers;
    path: string;
    home: string;
}

export async function applyStateMappings(
    answers: readonly MappingAnswer[],
    deps: StateMappingDeps,
    startedAt: Date,
): Promise<StateMappingReport> {
    const records: MappingRecord[] = [];
    for (const answer of answers) {
        records.push(await applyAnswer(answer, deps));
    }
    return {
        schema: STATE_MAPPING_SCHEMA,
        startedAt: startedAt.toISOString(),
        outcome: records.every((record) => record.status === "saved") ? "advance" : "not-evaluable",
        file: deps.path,
        answers: records,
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

async function applyAnswer(answer: MappingAnswer, deps: StateMappingDeps): Promise<MappingRecord> {
    const id = parseMappingId(answer.id);
    if (id === null) {
        const reason = `not a state mapping id (${STATE_MAPPING}:<source>:<scope>:<digest>)`;
        return { id: answer.id, scope: null, status: "rejected", mapping: null, reason };
    }
    const base = {
        id: answer.id,
        scope: scopeName(deps.config, id.source, id.scope),
        mapping: null,
    };
    const states = await deps.trackers[id.source].readStates(id.scope);
    if (!states.ok) {
        return { ...base, status: "failed", reason: states.error };
    }
    const offered = offeredStates(states.value);
    if (stateDigest(offered) !== id.digest) {
        const reason = `stale: the states of ${base.scope} changed since the question was asked; run the bootstrap again`;
        return { ...base, status: "rejected", reason };
    }
    const parsed = parseMappingAnswer(answer.answer, offered);
    if (!parsed.ok) {
        return { ...base, status: "rejected", reason: parsed.error };
    }
    const saved = saveMapping(deps.path, id, parsed.mapping, deps.home);
    return saved.ok
        ? { ...base, status: "saved", mapping: parsed.mapping, reason: null }
        : { ...base, status: "failed", reason: saved.error };
}

export function renderStateMappingsJson(report: StateMappingReport): string {
    return JSON.stringify(report, null, 2);
}

export function renderStateMappingsText(report: StateMappingReport): string {
    const header = [`state mapping — started ${report.startedAt}`, `outcome: ${report.outcome}`];
    const file = report.file === null ? [] : [`  configuration file: ${report.file}`];
    return [...header, ...file, ...report.answers.map(renderRecord)].join("\n");
}

function renderRecord(record: MappingRecord): string {
    const detail =
        record.mapping === null ? (record.reason ?? "") : describeMapping(record.mapping);
    return `  ${record.status.padEnd(10)}${record.scope ?? record.id}: ${detail}`;
}
