import { describe, expect, it } from "vitest";

import { parseQaMarker, renderQaMarker } from "./marker.ts";
import { DIGEST, QA_ATTEMPT as ATTEMPT } from "./test-fixtures.ts";

describe("The hidden marker of a QA comment", () => {
    it("Marker of an attempt: renders a hidden autonomous:qa v1 marker naming the attempt and the digest", () => {
        const text = renderQaMarker({ attempt: ATTEMPT, digest: DIGEST });
        expect(text).toBe(`<!-- autonomous:qa v1 attempt=${ATTEMPT} digest=${DIGEST} -->`);
        expect(parseQaMarker(`${text}\n### 🧪 QA`)).toEqual({ attempt: ATTEMPT, digest: DIGEST });
    });

    it("finds no marker in a comment that has none, or in another kind of marker", () => {
        expect(parseQaMarker("### 🧪 QA · attempt 1")).toBeNull();
        expect(parseQaMarker("<!-- autonomous:logbook linear:DOT-187:qa:1 -->")).toBeNull();
        expect(parseQaMarker("<!-- autonomous:qa v2 attempt=a digest=ab -->")).toBeNull();
        expect(parseQaMarker("")).toBeNull();
    });

    it("reads only the first line, so quoted text never forges a marker", () => {
        const quoted = `Some comment\n<!-- autonomous:qa v1 attempt=${ATTEMPT} digest=${DIGEST} -->`;
        expect(parseQaMarker(quoted)).toBeNull();
    });

    it("refuses to render an attempt with whitespace or a digest that is not hex", () => {
        expect(() => renderQaMarker({ attempt: "a b", digest: DIGEST })).toThrow(/attempt/u);
        expect(() => renderQaMarker({ attempt: ATTEMPT, digest: "xyz" })).toThrow(/digest/u);
    });
});
