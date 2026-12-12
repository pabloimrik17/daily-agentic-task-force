// What the bootstrap and state mapping mode share about one mapping scope: the states it
// offers, the digest of them a question carries, and the question's id (design D7).

import { createHash } from "node:crypto";

import type { AutonomousConfig, Source, StageMapping } from "../config.ts";
import type { TrackerState } from "../label-triage/trackers/tracker.ts";

export type MappedSource = Extract<Source, "linear" | "beads">;

export const STATE_MAPPING = "state-mapping";

const DIGEST_LENGTH = 10;

export interface MappingId {
    source: MappedSource;
    scope: string;
    digest: string;
}

export function isMappedSource(source: string): source is MappedSource {
    return source === "linear" || source === "beads";
}

// A finished state is never offered (design D4); the tracker's order is kept.
export function offeredStates(states: readonly TrackerState[]): string[] {
    return states.filter((state) => !state.finished).map((state) => state.name);
}

// Any change to the offered names or their order changes it, so a number in an answer
// always means the state the person saw.
export function stateDigest(offered: readonly string[]): string {
    return createHash("sha256").update(offered.join("\n")).digest("hex").slice(0, DIGEST_LENGTH);
}

export function mappingId(source: MappedSource, scope: string, offered: readonly string[]): string {
    return [STATE_MAPPING, source, scope, stateDigest(offered)].join(":");
}

export function parseMappingId(id: string): MappingId | null {
    const parts = id.split(":");
    if (parts.length !== 4 || parts[0] !== STATE_MAPPING) {
        return null;
    }
    const [, source = "", scope = "", digest = ""] = parts;
    if (!isMappedSource(source) || scope === "" || digest === "") {
        return null;
    }
    return { source, scope, digest };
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

// How a report and a question name the scope to the person.
export function scopeName(config: AutonomousConfig, source: MappedSource, scope: string): string {
    return source === "beads"
        ? `Beads directory ${config.sources.beads.directory}`
        : `Linear team ${scope}`;
}
