// A user account can be named as GraphQL names a review bot: `greptile-apps` is a real one, beside
// the bot `greptile-apps[bot]`. Only `__typename` tells them apart in the same read.

import { expect, it, vi } from "vitest";
import type { Exec } from "../exec.ts";
import { gitHubPullRequests } from "../pull-request/github.ts";
import type { PullRequests } from "../pull-request/port.ts";
import type { Result } from "../result.ts";
import { buildReport, type ExternalReviewReport } from "./report.ts";
import { CONFIG, HEAD, STRANGER_TEXT } from "./test-fixtures.ts";

const URL = "https://example.test/pull/7#c1";
const lastPage = { hasNextPage: false, endCursor: null };

const answer = (connection: string, node: object): string =>
    JSON.stringify({
        data: {
            repository: {
                pullRequest: { [connection]: { pageInfo: lastPage, nodes: [node] } },
            },
        },
    });

// What GitHub answers for one thread and one review of an account of this type.
function portFor(type: "Bot" | "User"): PullRequests {
    const written = {
        author: { login: "greptile-apps", __typename: type },
        authorAssociation: "NONE",
        viewerDidAuthor: false,
        body: STRANGER_TEXT,
        url: URL,
    };
    const thread = {
        id: "t1",
        path: "src/a.ts",
        subjectType: "LINE",
        line: 12,
        startLine: null,
        diffSide: "RIGHT",
        isResolved: false,
        isOutdated: false,
        comments: {
            pageInfo: lastPage,
            nodes: [{ ...written, id: "c1", createdAt: "2026-11-28T10:00:00Z" }],
        },
    };
    const review = { ...written, id: "r1", state: "COMMENTED", commit: { oid: HEAD } };
    const gh = vi.fn<Exec>().mockImplementation(async (args) =>
        Promise.resolve({
            ok: true,
            stdout: args.join(" ").includes("reviewThreads(")
                ? answer("reviewThreads", thread)
                : answer("reviews", review),
        }),
    );
    return gitHubPullRequests({ gh, git: gh, hooked: gh }, "/work/tree");
}

function valueOf<T>(result: Result<T>): T {
    if (!result.ok) throw new Error(result.error);
    return result.value;
}

async function reportFor(type: "Bot" | "User"): Promise<ExternalReviewReport> {
    const port = portFor(type);
    return buildReport({
        head: HEAD,
        threads: valueOf(await port.threads(7)),
        reviews: valueOf(await port.reviews(7)),
        checks: { ended: true, failed: [], running: [] },
        bots: CONFIG.bots,
    });
}

it("reads a configured review bot's thread and review", async () => {
    const report = await reportFor("Bot");
    expect(report.findings.map(({ reporter }) => reporter)).toEqual(["greptile"]);
    expect(report.bodies).toHaveLength(1);
    expect(report.leftOut).toEqual([]);
});

it("leaves out the text of a user account named as a review bot", async () => {
    const report = await reportFor("User");
    expect(JSON.stringify(report)).not.toContain(STRANGER_TEXT);
    expect(report.findings).toEqual([]);
    expect(report.leftOut).toEqual([URL]);
    expect(report.quiet).toBe(true);
});
