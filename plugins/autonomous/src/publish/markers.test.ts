import { describe, expect, it } from "vitest";

import { parseMarkers, renderMarker, threadMarker, type Marker } from "./markers.ts";
import { NO_BOTS, posted } from "./test-fixtures.ts";

const ATTEMPT = "linear:DOT-121:code-review:1";

describe("renderMarker", () => {
    it("renders a finding marker naming the attempt and the finding", () => {
        expect(renderMarker({ kind: "finding", attempt: ATTEMPT, finding: "f3" })).toBe(
            `<!-- autonomous:finding v1 attempt=${ATTEMPT} finding=f3 -->`,
        );
    });

    it("adds for=<stage> to a finding passed on", () => {
        expect(renderMarker({ kind: "finding", attempt: ATTEMPT, finding: "f4", for: "qa" })).toBe(
            `<!-- autonomous:finding v1 attempt=${ATTEMPT} finding=f4 for=qa -->`,
        );
    });

    it("renders a doubt, a resolution and a review marker", () => {
        expect(renderMarker({ kind: "doubt", attempt: ATTEMPT, finding: "d1" })).toBe(
            `<!-- autonomous:doubt v1 attempt=${ATTEMPT} finding=d1 -->`,
        );
        expect(
            renderMarker({ kind: "resolution", attempt: ATTEMPT, finding: "f3", state: "fixed" }),
        ).toBe(`<!-- autonomous:resolution v1 attempt=${ATTEMPT} finding=f3 state=fixed -->`);
        expect(renderMarker({ kind: "review", attempt: ATTEMPT, round: 2 })).toBe(
            `<!-- autonomous:review v1 attempt=${ATTEMPT} round=2 -->`,
        );
    });

    it("renders a decision marker naming the attempt and the finding", () => {
        expect(renderMarker({ kind: "decision", attempt: ATTEMPT, finding: "f5" })).toBe(
            `<!-- autonomous:decision v1 attempt=${ATTEMPT} finding=f5 -->`,
        );
    });

    it("refuses a value with whitespace", () => {
        expect(() => renderMarker({ kind: "finding", attempt: ATTEMPT, finding: "f 3" })).toThrow(
            /finding/u,
        );
    });
});

describe("parseMarkers", () => {
    it("reads back every kind it renders", () => {
        const markers = [
            { kind: "finding", attempt: ATTEMPT, finding: "f4", for: "qa" },
            { kind: "doubt", attempt: ATTEMPT, finding: "d1" },
            { kind: "resolution", attempt: ATTEMPT, finding: "f3", state: "fixed" },
            { kind: "review", attempt: ATTEMPT, round: 1 },
            { kind: "decision", attempt: ATTEMPT, finding: "f5" },
        ] as const;
        const body = markers.map((marker) => `text\n${renderMarker(marker)}`).join("\n");
        expect(parseMarkers(posted(body), NO_BOTS)).toEqual(markers);
    });

    it("ignores a human comment and a malformed or other-version marker", () => {
        const body = [
            "issue (blocking): looks wrong",
            "<!-- autonomous:finding v2 attempt=a finding=f1 -->",
            "<!-- autonomous:review v1 attempt=a round=x -->",
            "<!-- autonomous:resolution v1 attempt=a finding=f1 -->",
            "<!-- autonomous:decision v1 attempt=a -->",
            "<!-- autonomous:logbook linear:DOT-109:test:1 -->",
        ].join("\n");
        expect(parseMarkers(posted(body), NO_BOTS)).toEqual([]);
    });
});

const isBot = (login: string): boolean => login === "coderabbitai";

// Spec review-bots, "Whose hidden markers count".
describe("Whose markers count", () => {
    const KINDS: readonly Marker[] = [
        { kind: "finding", attempt: ATTEMPT, finding: "f1" },
        { kind: "doubt", attempt: ATTEMPT, finding: "d1" },
        { kind: "resolution", attempt: ATTEMPT, finding: "f1", state: "fixed" },
        { kind: "review", attempt: ATTEMPT, round: 1 },
        { kind: "decision", attempt: ATTEMPT, finding: "f1" },
    ];

    it.each(KINDS)(
        "a $kind marker copied by a stranger or repeated by a review bot does not count",
        (marker) => {
            const comment = posted(`text\n${renderMarker(marker)}`);
            for (const association of ["CONTRIBUTOR", "NONE"]) {
                expect(parseMarkers({ ...comment, association }, isBot)).toEqual([]);
            }
            const { association: _none, ...unassociated } = comment;
            expect(parseMarkers(unassociated, isBot)).toEqual([]);
            const byBot = { ...comment, author: "coderabbitai", isOwn: true };
            expect(parseMarkers(byBot, isBot)).toEqual([]);
            expect(threadMarker(byBot, isBot)).toBeNull();
        },
    );

    it.each(KINDS)("a $kind marker of the reading account without access counts", (marker) => {
        const comment = posted(`text\n${renderMarker(marker)}`);
        const own = { ...comment, association: "CONTRIBUTOR", isOwn: true };
        expect(parseMarkers(own, isBot)).toEqual([marker]);
    });
});

describe("threadMarker", () => {
    it("returns the finding or doubt marker of a first comment", () => {
        const body = `question (blocking): why?\n${renderMarker({ kind: "doubt", attempt: ATTEMPT, finding: "d1" })}`;
        expect(threadMarker(posted(body), NO_BOTS)).toEqual({
            kind: "doubt",
            attempt: ATTEMPT,
            finding: "d1",
        });
    });

    it("returns null for a comment without one", () => {
        expect(threadMarker(posted("nit: rename this"), NO_BOTS)).toBeNull();
    });
});
