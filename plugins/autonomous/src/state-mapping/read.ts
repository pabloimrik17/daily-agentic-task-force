// The bootstrap's read of every mapping scope (spec state-mapping, "The bootstrap reads the
// states of each scope"): its offered states, its saved mapping and, for a Linear team with
// one, its Git automation (design D8, D9).

import type { AutonomousConfig, StageMapping } from "../config.ts";
import type { Tracker, TrackerResult } from "../label-triage/trackers/tracker.ts";
import { proposeMapping } from "./propose.ts";
import {
    isMappedSource,
    type MappedSource,
    offeredStates,
    savedMapping,
    scopeName,
    stateDigest,
} from "./scope.ts";

export interface MappingEntry {
    source: MappedSource;
    scope: string; // linear the team key, beads "beads"
    name: string; // how the report names the scope
    offered: string[];
    saved: StageMapping | null; // null: never asked; {} maps no stage
    warning: string | null;
    question: string | null; // the id of its mapping question
}

// The proposal and digest go into the scope's question only, never into the report (both are
// computed again when the answer comes).
export interface ReadScope {
    entry: MappingEntry;
    proposal: StageMapping;
    digest: string;
}

// `error` names every failed read; it makes the source not evaluable (assumption A8).
export interface MappingRead {
    scopes: ReadScope[];
    error: string | null;
}

export async function readMappings(
    tracker: Tracker,
    config: AutonomousConfig,
): Promise<MappingRead> {
    const source = tracker.source;
    if (!isMappedSource(source)) {
        return { scopes: [], error: null };
    }
    const listed = await tracker.listStateScopes();
    if (!listed.ok) {
        return { scopes: [], error: listed.error };
    }
    const scopes: ReadScope[] = [];
    const errors: string[] = [];
    for (const scope of listed.value) {
        const read = await readEntry(tracker, config, source, scope);
        scopes.push(...(read.scope === null ? [] : [read.scope]));
        errors.push(...(read.error === null ? [] : [read.error]));
    }
    return { scopes, error: errors.length === 0 ? null : errors.join("; ") };
}

// A team whose Git automation cannot be read still shows its states and saved mapping.
async function readEntry(
    tracker: Tracker,
    config: AutonomousConfig,
    source: MappedSource,
    scope: string,
): Promise<{ scope: ReadScope | null; error: string | null }> {
    const states = await tracker.readStates(scope);
    if (!states.ok) {
        return { scope: null, error: states.error };
    }
    const name = scopeName(config, source, scope);
    const saved = savedMapping(config, source, scope);
    const warning: TrackerResult<string | null> =
        saved === null ? { ok: true, value: null } : await automationWarning(tracker, scope, name);
    const entry = {
        source,
        scope,
        name,
        offered: offeredStates(states.value),
        saved,
        warning: warning.ok ? warning.value : null,
        question: null,
    };
    return {
        scope: { entry, proposal: proposeMapping(states.value), digest: stateDigest(states.value) },
        error: warning.ok ? null : warning.error,
    };
}

// Beads has no Git automation, so its read is always empty.
async function automationWarning(
    tracker: Tracker,
    scope: string,
    name: string,
): Promise<TrackerResult<string | null>> {
    const moved = await tracker.readGitAutomation(scope);
    if (!moved.ok || moved.value.length === 0) {
        return moved.ok ? { ok: true, value: null } : moved;
    }
    const warning = `${name}'s Git automation also moves its issues (to ${moved.value.join(", ")}), so the state can disagree with the stage label until the next stage change; turn it off in Linear`;
    return { ok: true, value: warning };
}
