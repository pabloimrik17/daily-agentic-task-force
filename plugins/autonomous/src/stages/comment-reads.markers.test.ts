import { describe, expect, it } from "vitest";

import { attemptId, type AttemptId, type TaskRef } from "../attempts/record.ts";
import { logbookMarker } from "../logbook/marker.ts";
import { renderMarker } from "../publish/markers.ts";
import { renderQaMarker } from "../qa-comment/marker.ts";
import { humanRoundReads } from "./comment-reads.ts";
import { STAGE_IDS } from "./stage.ts";

// The regex of the rendered `staged` filter, its jq string decoded as jq does: JSON's escapes.
function stagedRegex(): RegExp {
    const literal = /def staged: .*?\.body \| test\(("[^"]*")\)\);/u.exec(
        humanRoundReads(7, []).join("\n"),
    )?.[1];
    return new RegExp(JSON.parse(literal ?? "null") as string, "u");
}

const isStaged = (body: string): boolean => stagedRegex().test(body);

const TASKS: TaskRef[] = [
    { source: "linear", id: "DOT-121" },
    { source: "beads", id: "agentic-task-v748.1.2" },
    { source: "github", id: "Example/Tidy-Notes_2.0#42" },
];
const ATTEMPTS = TASKS.flatMap((task) => STAGE_IDS.map((stage) => attemptId(task, stage, 12)));

const markersOf = (attempt: AttemptId): string[] => [
    renderMarker({ kind: "finding", attempt, finding: "f1" }),
    renderMarker({ kind: "finding", attempt, finding: "f1", for: "external-review" }),
    renderMarker({ kind: "doubt", attempt, finding: "d1" }),
    renderMarker({ kind: "resolution", attempt, finding: "f1", state: "fixed" }),
    renderMarker({ kind: "review", attempt, round: 2 }),
    renderMarker({ kind: "decision", attempt, finding: "f1" }),
    renderMarker({ kind: "decision", attempt, finding: "f1", options: ["adopt", "dismiss"] }),
    renderQaMarker({ attempt, digest: "a1b2" }),
    logbookMarker(attempt),
];

describe("humanRoundReads: a marker alone on its line is a stage's own", () => {
    it.each(ATTEMPTS)("skips every kind of marker of %s", (attempt) => {
        expect(markersOf(attempt).filter((marker) => !isStaged(marker))).toEqual([]);
    });

    it.each([
        ["first, LF", "", "\n### entry\n"],
        ["first, CRLF", "", "\r\n### entry\r\n"],
        ["in the middle, LF", "Status: fixed\n", "\nmore"],
        ["in the middle, CRLF", "Status: fixed\r\n", "\r\nmore"],
        ["last, LF", "Status: fixed\n", ""],
        ["last, CRLF", "Status: fixed\r\n", ""],
        ["last, LF at the end", "Status: fixed\n", "\n"],
        ["last, CRLF at the end", "Status: fixed\r\n", "\r\n"],
    ])("skips a marker on a line of its own: %s", (_, before, after) => {
        const bodies = markersOf("linear:DOT-121:code-review:1").map(
            (marker) => `${before}${marker}${after}`,
        );

        expect(bodies.filter((body) => !isStaged(body))).toEqual([]);
    });
});

describe("humanRoundReads: a mention of a marker is its author's own text", () => {
    const placeholders = [
        "<!-- autonomous:logbook ... -->",
        "<!-- autonomous:logbook <attempt-id> -->",
        "<!-- autonomous:qa v1 attempt=... digest=... -->",
        "<!-- autonomous:finding v1 attempt=<attempt-id> finding=<id> -->",
    ];

    it.each(placeholders)("shows a placeholder, in a sentence or on its own line: %s", (text) => {
        expect(isStaged(`\`${text}\` is visible in the mail`)).toBe(false);
        expect(isStaged(`This is in the mail:\n${text}\nWhy?`)).toBe(false);
    });

    it("shows a real marker quoted inside a sentence", () => {
        const quoted = markersOf("linear:DOT-121:qa:1").map(
            (marker) => `Why is \`${marker}\` here?`,
        );

        expect(quoted.filter((body) => isStaged(body))).toEqual([]);
    });
});
