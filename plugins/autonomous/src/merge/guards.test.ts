import { describe, expect, it, vi } from "vitest";

import type { Exec } from "../exec.ts";
import { gitHubPullRequests } from "../pull-request/github.ts";
import readyState from "../pull-request/fixtures/pr-state-ready.json";
import type {
    CheckRun,
    PullRequest,
    PullRequestLifecycle,
    PullRequests,
    PullRequestState,
    ReviewThread,
} from "../pull-request/port.ts";
import type { Wait } from "../read-back.ts";
import type { Result } from "../result.ts";
import {
    ALL_PASSED,
    comment,
    CONFIG,
    HEAD,
    prState,
    run,
    thread,
} from "../review-bots/test-fixtures.ts";
import { mergeGuards } from "./guards.ts";

const BRANCH = "feature/DOT-186-ready-to-merge";

const PULL_REQUEST: PullRequest = {
    number: 130,
    url: "https://github.com/demo/repo/pull/130",
    title: "feat(autonomous): add the ready to merge stage (DOT-186)",
};

interface Facts {
    found?: Result<(PullRequest & { state: PullRequestLifecycle }) | null>;
    state?: Result<PullRequestState>;
    runs?: Result<CheckRun[]>;
    threads?: Result<ReviewThread[]>;
}

// A port that answers as told, logging each read; by default every guard holds.
function fakePort(facts: Facts = {}) {
    const calls: unknown[][] = [];
    const answer =
        <T>(name: string, value: T) =>
        async (...args: unknown[]) => {
            calls.push([name, ...args]);
            return Promise.resolve(value);
        };
    const pullRequests = {
        findAny: answer(
            "findAny",
            facts.found ?? { ok: true, value: { ...PULL_REQUEST, state: "OPEN" } },
        ),
        state: answer("state", facts.state ?? { ok: true, value: prState() }),
        checkRuns: answer("checkRuns", facts.runs ?? { ok: true, value: ALL_PASSED }),
        checkSuites: answer("checkSuites", { ok: true, value: [] }),
        threads: answer("threads", facts.threads ?? { ok: true, value: [] }),
    } as Partial<PullRequests> as PullRequests;
    return { calls, pullRequests };
}

const guards = async (facts: Facts = {}) =>
    mergeGuards(fakePort(facts).pullRequests, BRANCH, CONFIG.bots);

const READING = { ...PULL_REQUEST, state: "OPEN", head: HEAD };

describe("Merge guards", () => {
    it("hold for an open pull request that is not a draft, with every check passed, no open thread and the merge state CLEAN", async () => {
        const { calls, pullRequests } = fakePort();
        expect(await mergeGuards(pullRequests, BRANCH, CONFIG.bots)).toEqual({
            outcome: "held",
            reading: READING,
        });
        expect(calls).toEqual([
            ["findAny", BRANCH],
            ["state", 130, { settleMergeState: true }],
            ["checkRuns", HEAD],
            ["threads", 130],
        ]);
    });

    it("Unresolved thread: the guards fail, and the reason names the thread", async () => {
        const open = thread([comment("someone", "Rename this.")], {
            path: "src/merge.ts",
            line: 7,
        });
        const resolved = thread([comment("someone", "Done.")], { resolved: true });
        const url = open.comments[0]?.url ?? "";
        expect(await guards({ threads: { ok: true, value: [resolved, open] } })).toEqual({
            outcome: "failed",
            reason: `pull request #130 has 1 unresolved review thread, the first on src/merge.ts:7 (${url})`,
        });
    });

    it("names a file-level thread by its path", async () => {
        const open = thread([], { path: "README.md", line: null, subjectType: "FILE" });
        const other = thread([], { path: "src/b.ts", line: 3 });
        expect(await guards({ threads: { ok: true, value: [open, other] } })).toEqual({
            outcome: "failed",
            reason: "pull request #130 has 2 unresolved review threads, the first on README.md",
        });
    });

    it("Conflict with the default branch: GitHub reports DIRTY, the guards fail, and the reason names the merge state", async () => {
        expect(
            await guards({ state: { ok: true, value: prState({ mergeStateStatus: "DIRTY" }) } }),
        ).toEqual({
            outcome: "failed",
            reason: "GitHub reports the merge state DIRTY for pull request #130",
        });
    });

    it("Review requesting changes: every thread resolved and every check passed, BLOCKED fails the guards naming the merge state", async () => {
        const resolved = thread([comment("someone", "Fixed.")], { resolved: true });
        expect(
            await guards({
                state: { ok: true, value: prState({ mergeStateStatus: "BLOCKED" }) },
                threads: { ok: true, value: [resolved] },
            }),
        ).toEqual({
            outcome: "failed",
            reason: "GitHub reports the merge state BLOCKED for pull request #130",
        });
    });

    it("Draft pull request: the guards fail, and the reason says so", async () => {
        const { calls, pullRequests } = fakePort({
            state: { ok: true, value: prState({ draft: true }) },
        });
        expect(await mergeGuards(pullRequests, BRANCH, CONFIG.bots)).toEqual({
            outcome: "failed",
            reason: "pull request #130 is a draft",
        });
        expect(calls.map(([name]) => name)).toEqual(["findAny", "state"]);
    });

    it("Base branch requires a merge queue: the guards fail, and the reason names the merge queue", async () => {
        const { calls, pullRequests } = fakePort({
            state: { ok: true, value: prState({ mergeQueue: true }) },
        });
        expect(await mergeGuards(pullRequests, BRANCH, CONFIG.bots)).toEqual({
            outcome: "failed",
            reason: "the base branch of pull request #130 requires a merge queue",
        });
        expect(calls.map(([name]) => name)).toEqual(["findAny", "state"]);
    });

    it("GitHub cannot be read: the guards are unreadable, with the error", async () => {
        expect(
            await guards({
                found: { ok: false, error: "gh pr list --head x --state all: gh failed: offline" },
            }),
        ).toEqual({
            outcome: "unreadable",
            reason: `cannot look up the pull request of ${BRANCH}: gh pr list --head x --state all: gh failed: offline`,
        });
    });

    it.each([
        [
            "state",
            { state: { ok: false, error: "unreadable: mergeStateStatus UNKNOWN" } },
            "cannot read the state of pull request #130: unreadable: mergeStateStatus UNKNOWN",
        ],
        [
            "check runs",
            { runs: { ok: false, error: "gh failed: boom" } },
            "cannot read the check runs of pull request #130: gh failed: boom",
        ],
        [
            "threads",
            { threads: { ok: false, error: "gh failed: boom" } },
            "cannot read the review threads of pull request #130: gh failed: boom",
        ],
    ] as const)(
        "reports a failed read of the %s as unreadable, not failed",
        async (_read, facts, reason) => {
            expect(await guards(facts)).toEqual({ outcome: "unreadable", reason });
        },
    );

    it("reports a check still running, naming it and the head commit", async () => {
        const runs = [...ALL_PASSED, run("test", { status: "in_progress", conclusion: null })];
        expect(await guards({ runs: { ok: true, value: runs } })).toEqual({
            outcome: "failed",
            reason: `the check test has not ended on ${HEAD}`,
        });
    });

    it("does not count a review bot's check run as a check of the pull request", async () => {
        const runs = [
            ...ALL_PASSED,
            run("CodeRabbit", { status: "in_progress", conclusion: null, startedAt: null }),
        ];
        expect(await guards({ runs: { ok: true, value: runs } })).toMatchObject({
            outcome: "held",
        });
    });

    it("names the failed check before the open thread and the merge state", async () => {
        const runs = [...ALL_PASSED, run("Fallow", { conclusion: "failure" })];
        expect(
            await guards({
                runs: { ok: true, value: runs },
                threads: { ok: true, value: [thread([])] },
                state: { ok: true, value: prState({ mergeStateStatus: "UNSTABLE" }) },
            }),
        ).toEqual({ outcome: "failed", reason: `the check Fallow concluded failure on ${HEAD}` });
    });
});

describe("Ready to merge prerequisites", () => {
    it("Pull request closed without a merge: the guards fail, saying so", async () => {
        const closed = prState({ state: "CLOSED", mergeStateStatus: "BLOCKED" });
        expect(await guards({ state: { ok: true, value: closed } })).toEqual({
            outcome: "failed",
            reason: `pull request #130 of ${BRANCH} was closed without being merged`,
        });
    });

    it("a branch with no pull request fails, saying so", async () => {
        expect(await guards({ found: { ok: true, value: null } })).toEqual({
            outcome: "failed",
            reason: `the branch ${BRANCH} has no pull request`,
        });
    });

    it("Failed check: the guards fail with the check's name", async () => {
        const runs = [...ALL_PASSED, run("typecheck", { conclusion: "timed_out" })];
        expect(await guards({ runs: { ok: true, value: runs } })).toEqual({
            outcome: "failed",
            reason: `the check typecheck concluded timed_out on ${HEAD}`,
        });
    });

    it("a pull request already merged is told apart, with its reading, and no guard is read", async () => {
        const merged = prState({ state: "MERGED", mergeStateStatus: "UNKNOWN", draft: true });
        const { calls, pullRequests } = fakePort({ state: { ok: true, value: merged } });
        expect(await mergeGuards(pullRequests, BRANCH, CONFIG.bots)).toEqual({
            outcome: "merged",
            reading: { ...READING, state: "MERGED" },
        });
        expect(calls.map(([name]) => name)).toEqual(["findAny", "state"]);
    });
});

// What GitHub answers for an open, ready pull request whose base branch requires a merge queue
// (as Homebrew/brew#24561 read on 2026-11-30: isMergeQueueEnabled true, mergeStateStatus CLEAN).
// For such a pull request gh 2.100.0 turns `gh pr merge --squash` into enablePullRequestAutoMerge:
// it queues the pull request, or enables auto-merge, instead of merging it.
function queueRequiredState() {
    const { pullRequest } = readyState.data.repository;
    return {
        data: {
            repository: {
                pullRequest: { ...pullRequest, isMergeQueueEnabled: true, isInMergeQueue: false },
            },
        },
    };
}

it("the merge guards do not hold for a pull request whose base branch requires a merge queue", async () => {
    const gh = vi.fn<Exec>().mockResolvedValue({
        ok: true,
        stdout: JSON.stringify(queueRequiredState()),
    });
    const unused = vi.fn<Exec>();
    const wait = vi.fn<Wait>().mockResolvedValue(undefined);
    const adapter = gitHubPullRequests({ gh, git: unused, hooked: unused, wait }, "/work/tree");
    const pullRequests = {
        findAny: async () =>
            Promise.resolve({
                ok: true,
                value: {
                    number: 130,
                    url: "https://github.com/demo/repo/pull/130",
                    title: "T",
                    state: "OPEN",
                },
            }),
        state: async (number, options) => adapter.state(number, options),
        checkRuns: async () => Promise.resolve({ ok: true, value: ALL_PASSED }),
        checkSuites: async () => Promise.resolve({ ok: true, value: [] }),
        threads: async () => Promise.resolve({ ok: true, value: [] }),
    } as Partial<PullRequests> as PullRequests;

    const guards = await mergeGuards(pullRequests, BRANCH, CONFIG.bots);

    // Held here means the merge answer goes on to `gh pr merge`, which queues the pull request.
    expect(guards.outcome).not.toBe("held");
});
