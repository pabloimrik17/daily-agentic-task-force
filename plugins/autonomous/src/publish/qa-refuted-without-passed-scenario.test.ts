import { describe, expect, it } from "vitest";

import type { ReviewThread } from "../pull-request/port.ts";
import { planEntries } from "./plan.ts";
import { unaccountedForQa } from "./qa.ts";
import { parseFindingsRecord } from "./record.ts";
import { ATTEMPT, CHANGE_DIR, finding, NO_BOTS, recordText } from "./test-fixtures.ts";

// Spec finding-threads, "A QA resolves the threads addressed to it that it accounts for": a thread
// carrying `for=qa` is resolved for a refuted entry only when it is "refuted because its scenario
// passed with QA evidence". A refuted entry whose scenario was skipped, not run or pre-existing
// never had its scenario pass, so its thread must not be resolved (or the record refused).

const QA_ATTEMPT = "linear:DOT-121:qa:1";

const passedOnThread: ReviewThread = {
    id: "T9",
    path: "src/retry.ts",
    subjectType: "LINE",
    line: 12,
    startLine: null,
    side: "RIGHT",
    resolved: false,
    outdated: false,
    comments: [
        {
            id: "T9-c0",
            body: `issue: The change never says what happens offline.\n\nStatus: passed on to QA #qa\n<!-- autonomous:finding v1 attempt=${ATTEMPT} finding=f4 for=qa -->`,
            url: "https://github.com/owner/repo/pull/7#discussion-T9-0",
            author: "me",
            association: "OWNER",
            isOwn: false,
            createdAt: "2026-11-25T09:00:00Z",
        },
    ],
};

describe("a QA's refuted entry whose scenario never passed, linked to a thread addressed to QA", () => {
    it.each(["skipped", "not run", "pre-existing"] as const)(
        "does not resolve the thread when the scenario ended %s",
        (verdict) => {
            const entry = finding({
                id: "q5",
                reporters: [{ reviewer: "qa", ids: [] }],
                refutation: { outcome: "refuted", reproduction: null },
                publication: { state: "none" },
                reason: "Not reproduced.",
                thread: "T9",
                scenario: { id: "s5", verdict, steps: ["Open the page"], commit: "abc1234" },
            });
            const parsed = parseFindingsRecord(
                recordText([entry], { attempt: QA_ATTEMPT }),
                "findings.json",
                { reporters: ["qa"] }, // as prepare.ts reads a QA's record
            );
            expect(parsed.ok ? "" : parsed.error).toBe("");
            const isRefused =
                unaccountedForQa(QA_ATTEMPT, [entry], [passedOnThread], NO_BOTS).length > 0;
            const planned = planEntries({
                attempt: QA_ATTEMPT,
                entries: [entry],
                threads: [passedOnThread],
                files: [],
                changeDir: CHANGE_DIR,
                bots: [],
            });
            const state = planned.ok ? planned.value[0]?.published.state : undefined;
            expect({ refused: isRefused, state }).not.toEqual({
                refused: false,
                state: "resolved",
            });
        },
    );
});
