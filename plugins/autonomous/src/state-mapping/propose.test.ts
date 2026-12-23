import { describe, expect, it } from "vitest";

import type { TrackerState } from "../label-triage/trackers/tracker.ts";
import { proposeMapping } from "./propose.ts";

const state = (name: string, phase: TrackerState["phase"], isFinished = false): TrackerState => ({
    name,
    finished: isFinished,
    phase,
});

const REVIEW_STAGES = [
    "verify",
    "code-review",
    "qa",
    "external-review",
    "wrap-up",
    "ready-to-merge",
] as const;

const each = (state: string) => Object.fromEntries(REVIEW_STAGES.map((stage) => [stage, state]));

describe("The bootstrap proposes a mapping", () => {
    it("Proposal for DOT", () => {
        const states = [
            state("Backlog", null),
            state("Todo", "unstarted"),
            state("In Progress", "started"),
            state("Done", null, true),
            state("Canceled", null, true),
            state("In Review", "started"),
        ];
        expect(proposeMapping(states)).toEqual({
            "grill-me": "Todo",
            proposal: "Todo",
            implement: "In Progress",
            ...each("In Review"),
        });
    });

    it("Proposal for Beads", () => {
        const states = [
            state("open", "unstarted"),
            state("in_progress", "started"),
            state("closed", null, true),
        ];
        expect(proposeMapping(states)).toEqual({
            "grill-me": "open",
            proposal: "open",
            implement: "in_progress",
            ...each("in_progress"),
        });
    });

    it("Team with no started state", () => {
        expect(proposeMapping([state("Backlog", null), state("Todo", "unstarted")])).toEqual({
            "grill-me": "Todo",
            proposal: "Todo",
        });
    });

    it("leaves grill-me and proposal out of a team with no unstarted state", () => {
        const states = [
            state("Backlog", null),
            state("Doing", "started"),
            state("Review", "started"),
        ];
        expect(proposeMapping(states)).toEqual({ implement: "Doing", ...each("Review") });
    });

    it("uses phase and order only, never a finished state", () => {
        const states = [
            state("Later", "unstarted"),
            state("Todo", "unstarted"),
            state("Shipped", "started", true),
        ];
        expect(proposeMapping(states)).toEqual({ "grill-me": "Later", proposal: "Later" });
    });
});
