import { describe, expect, it } from "vitest";

import { logbookMarker } from "../logbook/marker.ts";
import { renderMarker, type Marker } from "../publish/markers.ts";
import { renderQaMarker } from "../qa-comment/marker.ts";
import { humanRoundReads } from "./comment-reads.ts";

// What the rendered `staged` filter asks of a body. The tests run without jq, which mise.toml does
// not pin, so the three jq functions it may use are evaluated here; any other fails the test.
function isStaged(body: string): boolean {
    const read = humanRoundReads(7, []).join("\n");
    const program = /def staged: \(trusted or \.viewerDidAuthor\) and \((.*?)\); def /u.exec(
        read,
    )?.[1];
    const rest = (program ?? "no staged filter").replaceAll(
        /\.body \| (?:contains|startswith|test)\("[^"]*"\)|[() ]|\bor\b/gu,
        "",
    );
    expect(rest).toBe("");
    const calls = (program ?? "").matchAll(/(contains|startswith|test)\("([^"]*)"\)/gu).toArray();
    return calls.some(([, name, text = ""]) => {
        if (name === "test") {
            return new RegExp(text, "u").test(body);
        }
        return name === "startswith" ? body.startsWith(text) : body.includes(text);
    });
}

const ATTEMPT = "linear:DOT-121:code-review:1";
const MARKERS: Marker[] = [
    { kind: "finding", attempt: ATTEMPT, finding: "f1" },
    { kind: "finding", attempt: ATTEMPT, finding: "f1", for: "qa" },
    { kind: "doubt", attempt: ATTEMPT, finding: "d1" },
    { kind: "resolution", attempt: ATTEMPT, finding: "f1", state: "fixed" },
    { kind: "review", attempt: ATTEMPT, round: 1 },
    { kind: "decision", attempt: ATTEMPT, finding: "f1" },
    { kind: "decision", attempt: ATTEMPT, finding: "f1", options: ["adopt", "dismiss"] },
];

describe("humanRoundReads: which comments are a stage's own", () => {
    it.each([
        'issue: the filter matches any "<!-- autonomous:" text, so it drops too much.',
        "Why does `<!-- autonomous:finding v1 ... -->` show in the mail?",
    ])("shows a trusted person's comment that only mentions the marker: %s", (body) => {
        expect(isStaged(body)).toBe(false);
    });

    it.each(MARKERS.map((marker) => renderMarker(marker)))(
        "skips a comment a stage ends with %s",
        (marker) => {
            expect(isStaged(`Status: fixed in abc1234\n${marker}`)).toBe(true);
        },
    );

    it.each([
        logbookMarker("linear:DOT-121:grill-me:1"),
        renderQaMarker({ attempt: "linear:DOT-121:qa:1", digest: "a1b2" }),
    ])("skips a comment a stage starts with %s", (marker) => {
        expect(isStaged(`${marker}\n### entry`)).toBe(true);
    });
});
