import { describe, expect, it } from "vitest";

import { parseQaMarker, renderQaMarker, type QaMarker } from "./marker.ts";
import { QA_ATTEMPT as ATTEMPT, conversationComment, DIGEST } from "./test-fixtures.ts";

const markerOf = (body: string, change = {}): QaMarker | null =>
    parseQaMarker(conversationComment(body, change), (login) => login === "coderabbitai");

describe("The hidden marker of a QA comment", () => {
    it("Marker of an attempt: renders a hidden autonomous:qa v1 marker naming the attempt and the digest", () => {
        const text = renderQaMarker({ attempt: ATTEMPT, digest: DIGEST });
        expect(text).toBe(`<!-- autonomous:qa v1 attempt=${ATTEMPT} digest=${DIGEST} -->`);
        expect(markerOf(`${text}\n### 🧪 QA`)).toEqual({ attempt: ATTEMPT, digest: DIGEST });
    });

    it("finds no marker in a comment that has none, or in another kind of marker", () => {
        expect(markerOf("### 🧪 QA · attempt 1")).toBeNull();
        expect(markerOf("<!-- autonomous:logbook linear:DOT-187:qa:1 -->")).toBeNull();
        expect(markerOf("<!-- autonomous:qa v2 attempt=a digest=ab -->")).toBeNull();
        expect(markerOf("")).toBeNull();
    });

    it("reads only the first line, so quoted text never forges a marker", () => {
        const quoted = `Some comment\n<!-- autonomous:qa v1 attempt=${ATTEMPT} digest=${DIGEST} -->`;
        expect(markerOf(quoted)).toBeNull();
    });

    it.each([
        ["a stranger", { author: "eve", association: "NONE" }],
        ["a review bot", { author: "coderabbitai", isOwn: true }],
    ])("does not count the marker in the comment of %s", (_who, writer) => {
        const text = renderQaMarker({ attempt: ATTEMPT, digest: DIGEST });
        expect(markerOf(text, writer)).toBeNull();
    });

    it("counts the marker of the reader's own account without access", () => {
        const text = renderQaMarker({ attempt: ATTEMPT, digest: DIGEST });
        expect(markerOf(text, { association: "CONTRIBUTOR", isOwn: true })).toEqual({
            attempt: ATTEMPT,
            digest: DIGEST,
        });
    });

    it("refuses to render an attempt with whitespace or a digest that is not hex", () => {
        expect(() => renderQaMarker({ attempt: "a b", digest: DIGEST })).toThrow(/attempt/u);
        expect(() => renderQaMarker({ attempt: ATTEMPT, digest: "xyz" })).toThrow(/digest/u);
    });
});
