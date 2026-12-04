// Reproduction of finding F3 of add-wrap-up-stage (spec finding-threads, "A thread of an untrusted
// author"): `adopt` makes the thread a finding of the reviewer `human`, "answered as any other", and
// the wrap-up prompt puts a refuted human finding to the person with fix, defer and dismiss.

import { describe, expect, it } from "vitest";

import type { ReviewThread } from "../pull-request/port.ts";
import { decidedFaults } from "./decided.ts";
import { renderMarker } from "./markers.ts";
import { decided } from "./test-fixtures.ts";

const ATTEMPT = "linear:DOT-121:wrap-up:2";
const URL = "https://github.com/owner/repo/pull/7#discussion-U1-0";

// A thread of an untrusted author the person adopted in round 1: the author's comment, the runner's
// decision offering adopt and dismiss (posted with the person's own account, told by its marker),
// then the person's `adopt` reply.
const ADOPTED: ReviewThread = {
    id: "U1",
    path: "src/cache.ts",
    subjectType: "LINE",
    line: 4,
    startLine: null,
    side: "RIGHT",
    resolved: false,
    outdated: false,
    comments: [
        {
            id: "c0",
            body: "Cache the token by its raw value.",
            url: URL,
            author: "drive-by",
            association: "NONE",
            createdAt: "2026-12-04T10:00:00Z",
        },
        {
            id: "c1",
            body: `Only you can decide this.\n${renderMarker({
                kind: "decision",
                attempt: "linear:DOT-121:wrap-up:1",
                finding: "u1",
                options: ["adopt", "dismiss"],
            })}`,
            url: `${URL}-1`,
            author: "me",
            association: "OWNER",
            createdAt: "2026-12-04T10:03:00Z",
        },
        {
            id: "c2",
            body: "adopt the cache key ignores the locale",
            url: `${URL}-2`,
            author: "me",
            association: "OWNER",
            createdAt: "2026-12-04T10:05:00Z",
        },
    ],
};

describe("decidedFaults: an adopted thread of an untrusted author", () => {
    it("Untrusted thread adopted: a refuted finding of human is put to the person with fix, defer and dismiss", async () => {
        // Round 2: the finding of `human` on the adopted thread is refuted, so it is the person's.
        const entry = decided({
            id: "u1",
            reporters: [{ reviewer: "human", ids: [] }],
            thread: "U1",
        });
        const faults = await decidedFaults({
            attempt: ATTEMPT,
            entries: [entry],
            threads: [ADOPTED],
            bots: [],
            autonomy: () => Promise.resolve({ ok: true, value: "AFK" }),
        });
        expect(faults).toEqual([]);
    });
});
