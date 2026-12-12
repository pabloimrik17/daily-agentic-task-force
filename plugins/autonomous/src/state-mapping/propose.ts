// The proposed mapping (spec state-mapping, "The bootstrap proposes a mapping"): made from the
// phase and order of the scope's offered states only, never from their names.

import type { StageMapping } from "../config.ts";
import { STAGE_ORDER, type StageLabel } from "../label-contract/contract.ts";
import type { StatePhase, TrackerState } from "../label-triage/trackers/tracker.ts";

const FIRST_UNSTARTED = { phase: "unstarted", last: false } as const;
const LAST_STARTED = { phase: "started", last: true } as const;

const PICK: Readonly<Record<StageLabel, { phase: StatePhase; last: boolean }>> = {
    "grill-me": FIRST_UNSTARTED,
    proposal: FIRST_UNSTARTED,
    implement: { phase: "started", last: false },
    verify: LAST_STARTED,
    "code-review": LAST_STARTED,
    qa: LAST_STARTED,
    "external-review": LAST_STARTED,
    "wrap-up": LAST_STARTED,
    "ready-to-merge": LAST_STARTED,
};

// A stage whose phase has no offered state is left out.
export function proposeMapping(states: readonly TrackerState[]): StageMapping {
    const offered = states.filter((state) => !state.finished);
    return Object.fromEntries(
        STAGE_ORDER.flatMap((stage) => {
            const { phase, last } = PICK[stage];
            const inPhase = offered.filter((state) => state.phase === phase);
            const state = last ? inPhase.at(-1) : inPhase[0];
            return state === undefined ? [] : [[stage, state.name]];
        }),
    );
}
