// What the bootstrap and state mapping mode share about one mapping scope: the states it
// offers, the digest of them a question carries, and the question's id (design D7).

import { createHash } from "node:crypto";

import type { AutonomousConfig, Source, StageMapping } from "../config.ts";
import { isStageLabel, type StageLabel } from "../label-contract/contract.ts";
import type { TrackerState } from "../label-triage/trackers/tracker.ts";

export type MappedSource = Extract<Source, "linear" | "beads">;

export const STATE_MAPPING = "state-mapping";

const DIGEST_LENGTH = 10;

export interface MappingId {
    source: MappedSource;
    scope: string;
    digest: string;
    stage: StageLabel | null; // set on a stage question's id
}

export function isMappedSource(source: string): source is MappedSource {
    return source === "linear" || source === "beads";
}

// A finished state is never offered (design D4); the tracker's order is kept.
export function offeredStates(states: readonly TrackerState[]): string[] {
    return states.filter((state) => !state.finished).map((state) => state.name);
}

// Any change to the offered names, their phases or their order changes it, so a number in an
// answer always means the state the person saw, and `proposed` saves the table they saw.
export function stateDigest(states: readonly TrackerState[]): string {
    const offered = states
        .filter((state) => !state.finished)
        .map((state) => `${state.name}\t${state.phase ?? ""}`);
    return createHash("sha256").update(offered.join("\n")).digest("hex").slice(0, DIGEST_LENGTH);
}

export function mappingId(source: MappedSource, scope: string, digest: string): string {
    return [STATE_MAPPING, source, scope, digest].join(":");
}

export function stageQuestionId(
    source: MappedSource,
    scope: string,
    digest: string,
    stage: StageLabel,
): string {
    return `${mappingId(source, scope, digest)}:${stage}`;
}

export function parseMappingId(id: string): MappingId | null {
    const parts = id.split(":");
    const [prefix, source = "", scope = "", digest = "", stage = null] = parts;
    if (parts.length > 5 || prefix !== STATE_MAPPING || !isMappedSource(source)) {
        return null;
    }
    if (scope === "" || digest === "" || (stage !== null && !isStageLabel(stage))) {
        return null;
    }
    return { source, scope, digest, stage };
}

export function savedMapping(
    config: AutonomousConfig,
    source: MappedSource,
    scope: string,
): StageMapping | null {
    if (source === "beads") {
        return config.sources.beads.states ?? null;
    }
    return config.sources.linear.states?.[scope] ?? null;
}

export function describeMapping(mapping: StageMapping): string {
    const pairs = Object.entries(mapping).map(([stage, state]) => `${stage} → ${state}`);
    return pairs.length === 0 ? "maps no stage" : `maps ${pairs.join(", ")}`;
}

// How a question's text and header name the scope: the team key, or Beads.
export function scopeLabel(source: MappedSource, scope: string): string {
    return source === "beads" ? "Beads" : scope;
}

// How a report and a question name the scope to the person.
export function scopeName(config: AutonomousConfig, source: MappedSource, scope: string): string {
    return source === "beads"
        ? `Beads directory ${config.sources.beads.directory}`
        : `Linear team ${scope}`;
}
