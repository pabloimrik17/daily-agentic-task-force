import { describe, expect, it } from "vitest";

import type { AttemptId } from "../attempts/record.ts";
import { hasEntry, logbookMarker } from "../logbook/marker.ts";
import { parseMarkers, renderMarker, type Marker } from "../publish/markers.ts";
import { statusOf } from "../publish/plan.ts";
import { parseQaMarker, renderQaMarker } from "../qa-comment/marker.ts";
import { fromBitbucket, toBitbucket } from "./bitbucket-markers.ts";

const TASKS = ["x-12", "acme/widgets#12", "a(b)c", "a\\b", "100%", "a%28b%5Cc%25", "((\\)%)"];
const ATTEMPTS = TASKS.map((task) => `github:${task}:proposal:1` as AttemptId);

const SHOWN = /^\[\/\/\]: # \([^()\\]*\)$/;

// What Bitbucket may do to a comment that it stores.
const STORED: [string, (text: string) => string][] = [
    ["as it was sent", (text): string => text],
    ["with its ends trimmed", (text): string => text.trim()],
    ["with CRLF", (text): string => text.replaceAll("\n", "\r\n")],
];

const markersOf = (attempt: string): Marker[] => [
    { kind: "finding", attempt, finding: "F1", for: "human" },
    { kind: "doubt", attempt, finding: "D(1)" },
    { kind: "resolution", attempt, finding: "F1", state: "fixed" },
    { kind: "review", attempt, round: 2 },
    { kind: "decision", attempt, finding: "F1", options: ["a", "b"] },
];

describe("the form that Bitbucket stores", () => {
    it("is a definition between two empty lines", () => {
        expect(
            toBitbucket("<!-- autonomous:logbook beads:x-12:proposal:1 -->\n## Proposal\n"),
        ).toBe("\n[//]: # (autonomous:logbook beads:x-12:proposal:1)\n\n## Proposal\n");
    });

    it("encodes what would end the definition", () => {
        expect(toBitbucket("<!-- autonomous:logbook a(b)\\%28 -->")).toBe(
            "\n[//]: # (autonomous:logbook a%28b%29%5C%2528)\n",
        );
    });

    it.each([
        "It quotes `<!-- autonomous:logbook x -->` in a line.",
        "<!-- autonomous:logbook x --> and more",
        "<!-- autonomous:logbook x --><!-- autonomous:logbook y -->",
        "    <!-- autonomous:logbook x -->",
        "<!-- a comment of someone else -->",
        "",
        "plain\n\ntext\n",
    ])("leaves %j as it is, on write and on read", (text) => {
        expect(toBitbucket(text)).toBe(text);
        expect(fromBitbucket(text)).toBe(text);
    });
});

describe("what is read back", () => {
    const A = "<!-- autonomous:logbook a -->";
    const B = "<!-- autonomous:logbook b -->";

    it.each([
        A,
        `${A}\n`,
        `${A}\ntext`,
        `${A}\n\n\ntext`,
        `\n\n${A}\n\n`,
        `text\n${A}`,
        `text\n\n\n${A}\n`,
        `${A}\n${B}`,
        `${A}\n\n${B}\n${A}\ntext`,
        `text\r\n${A}\r\nmore\r\n`,
        `text\r\n${A}`,
        `  ${A}  \ntext`,
    ])("is %j, byte for byte", (text) => {
        expect(toBitbucket(text)).not.toBe(text);
        expect(fromBitbucket(toBitbucket(text))).toBe(text);
    });

    it.each([`${A}\ntext`, `text\n${A}`, `${A}\n${B}\n`])(
        "is %j but for the ends, once Bitbucket trimmed them",
        (text) => {
            expect(fromBitbucket(toBitbucket(text).trim())).toBe(text.trim());
        },
    );
});

describe.each(STORED)("a comment stored %s", (_how, store) => {
    const readBack = (text: string): string => fromBitbucket(store(toBitbucket(text)));

    it.each(ATTEMPTS)("gives the logbook marker of %s", (attempt) => {
        const body = readBack(`${logbookMarker(attempt)}\n### Proposal\n\nText.\n`);
        expect(hasEntry([body], attempt)).toBe(true);
        expect(hasEntry([body], `${attempt}0` as AttemptId)).toBe(false);
    });

    it.each(ATTEMPTS)("gives the QA marker of %s", (attempt) => {
        const marker = { attempt, digest: "0a1b2c" };
        expect(parseQaMarker(readBack(`${renderQaMarker(marker)}\n\n## QA\n`))).toEqual(marker);
    });

    it.each(ATTEMPTS)("gives the markers of the threads of %s, and the status above", (attempt) => {
        for (const marker of markersOf(attempt)) {
            const sent = `A statement.\n\nStatus: fixed\n${renderMarker(marker)}`;
            expect(
                toBitbucket(sent)
                    .split("\n")
                    .filter((line) => SHOWN.test(line)),
            ).toHaveLength(1);
            const body = readBack(sent);
            expect(parseMarkers(body)).toEqual([marker]);
            expect(statusOf(body)).toBe("fixed");
        }
    });
});
