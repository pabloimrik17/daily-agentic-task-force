import { describe, expect, it } from "vitest";

import { mappingId, offeredStates, parseMappingId, stateDigest } from "./scope.ts";

describe("mapping scope", () => {
    it("offers the unfinished states in the tracker's order", () => {
        expect(
            offeredStates([
                { name: "Backlog", finished: false },
                { name: "Done", finished: true },
                { name: "Todo", finished: false },
            ]),
        ).toEqual(["Backlog", "Todo"]);
    });

    it("changes the digest when a state is added, renamed or moved", () => {
        const digest = stateDigest(["Backlog", "Todo"]);
        expect(digest).toMatch(/^[0-9a-f]{10}$/);
        expect(stateDigest(["Backlog", "Todo"])).toBe(digest);
        expect(stateDigest(["Backlog", "Todo", "Testing"])).not.toBe(digest);
        expect(stateDigest(["Backlog", "To do"])).not.toBe(digest);
        expect(stateDigest(["Todo", "Backlog"])).not.toBe(digest);
    });

    it("reads back the id it builds", () => {
        const id = mappingId("linear", "DOT", ["Backlog", "Todo"]);
        expect(id).toBe(`state-mapping:linear:DOT:${stateDigest(["Backlog", "Todo"])}`);
        expect(parseMappingId(id)).toEqual({
            source: "linear",
            scope: "DOT",
            digest: stateDigest(["Backlog", "Todo"]),
        });
    });

    it.each([
        "label-triage:linear:DOT:0123456789",
        "state-mapping:github:owner/repo:0123456789",
        "state-mapping:linear:DOT",
        "state-mapping:linear::0123456789",
        "state-mapping:linear:DOT:",
        "state-mapping:linear:DOT:0123456789:extra",
    ])("rejects %j as an id", (id) => {
        expect(parseMappingId(id)).toBeNull();
    });
});
