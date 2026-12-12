// The tracker state that follows a stage label (spec state-mapping; design D2 to D5), written once
// the label is written and read back. The write is unconditional: the task's own state is never
// read, before or after. A failure is a notice, never a failure of the stage change.

import type { AutonomousConfig, Source, StageMapping } from "../config.ts";
import { isStageLabel } from "../label-contract/contract.ts";
import type { Tracker } from "../label-triage/trackers/tracker.ts";

interface Target {
    scope: string; // what readStates takes: the Linear team key, or "beads"
    where: string; // the scope as a notice names it
    state: string;
}

// "DOT-172" → "DOT".
const teamOf = (id: string): string => id.split("-", 1)[0] ?? id;

function mappingOf(
    config: AutonomousConfig,
    source: Source,
    id: string,
): { scope: string; where: string; mapping: StageMapping | undefined } | null {
    if (source === "linear") {
        const team = teamOf(id);
        return {
            scope: team,
            where: `team ${team}`,
            mapping: config.sources.linear.states?.[team],
        };
    }
    if (source === "beads") {
        const { directory, states } = config.sources.beads;
        return { scope: "beads", where: `Beads directory ${directory}`, mapping: states };
    }
    return null;
}

function targetOf(
    config: AutonomousConfig,
    source: Source,
    id: string,
    stage: string,
): Target | null {
    const found = mappingOf(config, source, id);
    const state = found !== null && isStageLabel(stage) ? found.mapping?.[stage] : undefined;
    return found === null || state === undefined
        ? null
        : { scope: found.scope, where: found.where, state };
}

// Returns null when there is nothing to note (an unmapped stage or scope, a GitHub task, or a
// state written); otherwise the notice, naming the task, the team or directory, the state and why.
export async function followStage(
    config: AutonomousConfig,
    tracker: Tracker,
    task: { source: Source; id: string },
    stage: string,
): Promise<string | null> {
    const target = targetOf(config, task.source, task.id, stage);
    if (target === null) {
        return null;
    }
    const notice = (why: string) =>
        `${task.source} ${task.id}: state ${target.state} of ${target.where} not written: ${why}`;
    const read = await tracker.readStates(target.scope);
    if (!read.ok) {
        return notice(`its states could not be read: ${read.error}`);
    }
    const known = read.value.find((candidate) => candidate.name === target.state);
    if (known === undefined) {
        return notice(`${target.where} has no state named ${target.state}`);
    }
    if (known.finished) {
        return notice(`${target.state} is a finished state of ${target.where}`);
    }
    const write = await tracker.writeState(task.id, target.state);
    return write.ok ? null : notice(write.error);
}
