import { describe, expect, it } from "vitest";

import type { ReviewThread, ThreadComment } from "../pull-request/port.ts";
import { renderMarker } from "../publish/markers.ts";
import { pullRequestChecks } from "./classify.ts";
import { ALL_PASSED, comment, CONFIG, FIRST_LINES, HEAD, thread } from "./test-fixtures.ts";
import { buildWrapUpReport } from "./wrap-up-report.ts";

function report(threads: ReviewThread[]) {
    return buildWrapUpReport({
        head: HEAD,
        threads,
        reviews: [],
        checks: pullRequestChecks(ALL_PASSED, CONFIG.bots),
        bots: CONFIG.bots,
        mergeState: "CLEAN",
    });
}

const person = (author: string, body: string, association = "MEMBER"): ThreadComment =>
    comment(author, body, undefined, association);

const asked = (finding: string): ThreadComment =>
    person(
        "octocat",
        `Only you can decide this.\n${renderMarker({
            kind: "decision",
            attempt: "linear:DOT-7:wrap-up:1",
            finding,
            options: ["fix", "defer", "dismiss"],
        })}`,
        "OWNER",
    );

describe("f2: a decision thread resolved by hand", () => {
    it("keeps the latest trusted reply as its decision, and the report is not quiet", () => {
        const answer = person("hubot", "fix handle empty names");
        const decided = thread(
            [comment("greptile-apps[bot]", FIRST_LINES.greptileP1), asked("f1"), answer],
            { resolved: true },
        );
        const result = report([decided]);

        expect(result.decisions).toHaveLength(1);
        expect(result.decisions[0]).toMatchObject({
            thread: { id: decided.id, url: decided.comments[0]?.url },
            reply: { url: answer.url },
            option: "fix",
            reason: "handle empty names",
        });
        expect(result.quiet).toBe(false);
    });
});
