import { describe, expect, it } from "vitest";

import type { PullRequests } from "../pull-request/port.ts";
import { readExternalReview, readWrapUp } from "./read.ts";
import {
    ALL_PASSED,
    comment,
    COMMITTED_AT,
    CONFIG,
    HEAD,
    minutesAfter,
    prState,
    review,
    thread,
} from "./test-fixtures.ts";

type Reads = Pick<PullRequests, "state" | "checkRuns" | "checkSuites" | "threads" | "reviews">;

function fakePullRequests(reads: Partial<Reads>, calls: string[]): PullRequests {
    const port: Reads = {
        state: async (number) => {
            calls.push(`state ${number}`);
            return reads.state?.(number) ?? Promise.resolve({ ok: true, value: prState() });
        },
        checkRuns: async (sha) => {
            calls.push(`checkRuns ${sha}`);
            return reads.checkRuns?.(sha) ?? Promise.resolve({ ok: true, value: ALL_PASSED });
        },
        checkSuites: async (sha) => {
            calls.push(`checkSuites ${sha}`);
            return reads.checkSuites?.(sha) ?? Promise.resolve({ ok: true, value: [] });
        },
        threads: async (number) => {
            calls.push(`threads ${number}`);
            return reads.threads?.(number) ?? Promise.resolve({ ok: true, value: [] });
        },
        reviews: async (number) => {
            calls.push(`reviews ${number}`);
            return reads.reviews?.(number) ?? Promise.resolve({ ok: true, value: [] });
        },
    };
    // The reader calls nothing else; any other method failing loudly would be the test's failure.
    return port as PullRequests;
}

const NOW = minutesAfter(COMMITTED_AT, 40);

describe("readExternalReview", () => {
    it("reads the state, then the head commit's check runs, the threads and the reviews, and returns all of it", async () => {
        const calls: string[] = [];
        const open = thread([comment("coderabbitai[bot]", "Major: a bug")]);
        const port = fakePullRequests(
            {
                threads: async () => Promise.resolve({ ok: true, value: [open] }),
                reviews: async () =>
                    Promise.resolve({
                        ok: true,
                        value: [review("coderabbitai[bot]", "Actionable: 1")],
                    }),
            },
            calls,
        );
        const read = await readExternalReview(port, 7, CONFIG, NOW);
        expect(calls).toEqual([
            "state 7",
            `checkRuns ${HEAD}`,
            `checkSuites ${HEAD}`,
            "threads 7",
            "reviews 7",
        ]);
        expect(read.ok).toBe(true);
        if (!read.ok) {
            return;
        }
        expect(read.value).toMatchObject({
            number: 7,
            draft: false,
            head: HEAD,
            checks: { ended: true, failed: [], running: [] },
            settled: { settled: true, reasons: [] },
        });
        expect(read.value.bots.map(({ state }) => state.kind)).toEqual([
            "reported",
            "reported",
            "reported",
        ]);
        expect(read.value.report.findings).toHaveLength(1);
        expect(read.value.report.bodies).toHaveLength(1);
        expect(read.value.report.quiet).toBe(false);
    });

    it("reports a draft as not settled", async () => {
        const port = fakePullRequests(
            { state: async () => Promise.resolve({ ok: true, value: prState({ draft: true }) }) },
            [],
        );
        const read = await readExternalReview(port, 7, CONFIG, NOW);
        expect(read.ok && read.value.settled).toEqual({
            settled: false,
            reasons: ["the pull request is a draft"],
        });
    });

    it("fails naming the read that failed, and reads nothing after a failed state", async () => {
        const calls: string[] = [];
        const noState = fakePullRequests(
            { state: async () => Promise.resolve({ ok: false, error: "gh: not found" }) },
            calls,
        );
        expect(await readExternalReview(noState, 7, CONFIG, NOW)).toEqual({
            ok: false,
            error: "cannot read the state of pull request #7: gh: not found",
        });
        expect(calls).toEqual(["state 7"]);
        const noRuns = fakePullRequests(
            { checkRuns: async () => Promise.resolve({ ok: false, error: "rate limit" }) },
            [],
        );
        expect(await readExternalReview(noRuns, 7, CONFIG, NOW)).toEqual({
            ok: false,
            error: "cannot read the check runs of pull request #7: rate limit",
        });
    });

    // Greptile has no check run 40 minutes after the head commit, with a wait of 30.
    const withoutGreptile = ALL_PASSED.filter(({ name }) => name !== "Greptile Review");

    async function greptileWith(checkSuites: Reads["checkSuites"]) {
        const port = fakePullRequests(
            {
                checkRuns: async () => Promise.resolve({ ok: true, value: withoutGreptile }),
                checkSuites,
            },
            [],
        );
        const read = await readExternalReview(port, 7, CONFIG, NOW);
        return read.ok ? read.value.bots.find(({ bot }) => bot === "greptile")?.state : read;
    }

    it("passes the push time read from the check suites to the bot states", async () => {
        const suites = [
            { createdAt: minutesAfter(COMMITTED_AT, 36).toISOString() },
            { createdAt: minutesAfter(COMMITTED_AT, 35).toISOString() },
        ];
        expect(
            await greptileWith(async () => Promise.resolve({ ok: true, value: suites })),
        ).toEqual({
            kind: "waiting",
            minutesLeft: 25,
        });
    });

    it("takes the committer time for the push time of a commit with no check suite", async () => {
        expect(await greptileWith(async () => Promise.resolve({ ok: true, value: [] }))).toEqual({
            kind: "not-reviewing",
            reason: "no check run in 30 minutes",
        });
    });

    it("Check suites unreadable: fails naming the check suites", async () => {
        const error = await greptileWith(async () =>
            Promise.resolve({ ok: false, error: "rate limit" }),
        );
        expect(error).toEqual({
            ok: false,
            error: "cannot read the check suites of pull request #7: rate limit",
        });
    });
});

describe("readWrapUp", () => {
    it("reads what external review reads, and builds the wrap-up report with the merge state", async () => {
        const calls: string[] = [];
        const stranger = thread([comment("mallory", "Hi.", COMMITTED_AT, "NONE")]);
        const port = fakePullRequests(
            {
                state: async () =>
                    Promise.resolve({ ok: true, value: prState({ mergeStateStatus: "DIRTY" }) }),
                threads: async () => Promise.resolve({ ok: true, value: [stranger] }),
            },
            calls,
        );
        const read = await readWrapUp(port, 7, CONFIG, NOW);
        expect(calls).toEqual([
            "state 7",
            `checkRuns ${HEAD}`,
            `checkSuites ${HEAD}`,
            "threads 7",
            "reviews 7",
        ]);
        expect(read.ok && read.value).toMatchObject({
            number: 7,
            head: HEAD,
            settled: { settled: true },
            report: {
                conflict: "DIRTY",
                leftOut: [{ id: stranger.id, url: stranger.comments[0]?.url }],
                quiet: false,
            },
        });
    });
});
