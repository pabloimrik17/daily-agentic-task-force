import { describe, expect, it } from "vitest";

import type { TrackerState } from "../label-triage/trackers/tracker.ts";
import { mappingId, offeredStates, parseMappingId, stageQuestionId, stateDigest } from "./scope.ts";

describe("mapping scope", () => {
    it("offers the unfinished states in the tracker's order", () => {
        expect(
            offeredStates([
                { name: "Backlog", finished: false, phase: null },
                { name: "Done", finished: true, phase: null },
                { name: "Todo", finished: false, phase: "unstarted" },
            ]),
        ).toEqual(["Backlog", "Todo"]);
    });

    it("changes the digest when a state is added, renamed, moved or changes phase", () => {
        const state = (name: string, phase: TrackerState["phase"] = null, isFinished = false) => ({
            name,
            finished: isFinished,
            phase,
        });
        const states = [state("Backlog"), state("Todo", "unstarted")];
        const digest = stateDigest(states);
        expect(digest).toMatch(/^[0-9a-f]{10}$/);
        expect(stateDigest([...states, state("Done", null, true)])).toBe(digest);
        expect(stateDigest([...states, state("Testing")])).not.toBe(digest);
        expect(stateDigest([state("Backlog"), state("To do", "unstarted")])).not.toBe(digest);
        expect(stateDigest([state("Todo", "unstarted"), state("Backlog")])).not.toBe(digest);
        expect(stateDigest([state("Backlog"), state("Todo", "started")])).not.toBe(digest);
    });

    it("reads back the id it builds", () => {
        const id = mappingId("linear", "DOT", "0123456789");
        expect(id).toBe("state-mapping:linear:DOT:0123456789");
        expect(parseMappingId(id)).toEqual({
            source: "linear",
            scope: "DOT",
            digest: "0123456789",
            stage: null,
        });
    });

    it("reads back the id of a stage question", () => {
        const id = stageQuestionId("beads", "beads", "0123456789", "ready-to-merge");
        expect(id).toBe("state-mapping:beads:beads:0123456789:ready-to-merge");
        expect(parseMappingId(id)).toEqual({
            source: "beads",
            scope: "beads",
            digest: "0123456789",
            stage: "ready-to-merge",
        });
    });

    it.each([
        "label-triage:linear:DOT:0123456789",
        "state-mapping:github:owner/repo:0123456789",
        "state-mapping:linear:DOT",
        "state-mapping:linear::0123456789",
        "state-mapping:linear:DOT:",
        "state-mapping:linear:DOT:0123456789:extra",
        "state-mapping:linear:DOT:0123456789:qa:extra",
    ])("rejects %j as an id", (id) => {
        expect(parseMappingId(id)).toBeNull();
    });
});
