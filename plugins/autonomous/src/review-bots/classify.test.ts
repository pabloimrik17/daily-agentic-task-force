import { describe, expect, it } from "vitest";

import { botStates, pullRequestChecks, pushTime } from "./classify.ts";
import {
    ALL_PASSED,
    COMMITTED_AT,
    CONFIG,
    HEAD,
    minutesAfter,
    prState,
    run,
} from "./test-fixtures.ts";

const NOW = minutesAfter(COMMITTED_AT, 5);

function stateOf(
    bot: string,
    runs = ALL_PASSED,
    state = prState(),
    now = NOW,
    pushedAt = COMMITTED_AT,
    config = CONFIG,
) {
    return botStates(runs, state, pushedAt, config, now).find((status) => status.bot === bot)
        ?.state;
}

const ago = (now: Date, minutes: number) => minutesAfter(now.toISOString(), -minutes).toISOString();

describe("The push time of a head commit", () => {
    it("is the earliest creation time of the commit's check suites", () => {
        const suites = [
            { app: "coderabbitai", createdAt: "2026-11-28T10:02:00Z" },
            { app: "greptile-apps", createdAt: "2026-11-28T10:01:30Z" },
            { app: "github-actions", createdAt: "2026-11-28T10:01:31Z" },
        ];
        expect(pushTime(suites, COMMITTED_AT)).toBe("2026-11-28T10:01:30Z");
    });

    it("is the committer time for a commit with no check suite", () => {
        expect(pushTime([], COMMITTED_AT)).toBe(COMMITTED_AT);
    });
});

describe("A review bot's state for a head commit", () => {
    it("Reported: a completed CodeRabbit run with success is reported", () => {
        expect(stateOf("coderabbit")).toEqual({ kind: "reported" });
    });

    it("Rate limited: a neutral CodeRabbit run is not reviewing, with its title as the reason", () => {
        const runs = [run("CodeRabbit", { conclusion: "neutral", title: "Review rate limited" })];
        expect(stateOf("coderabbit", runs)).toEqual({
            kind: "not-reviewing",
            reason: "Review rate limited",
        });
    });

    it("Reported on an earlier commit only: Pullfrog, with no run among the head commit's, has not reported", () => {
        const runs = ALL_PASSED.filter(({ name }) => name !== "pullfrog");
        expect(stateOf("pullfrog", runs)).toEqual({ kind: "waiting", minutesLeft: 25 });
    });

    it("a queued or in-progress run is reviewing, and the latest run of a bot decides", () => {
        const runs = [
            run("pullfrog", { conclusion: "cancelled", startedAt: "2026-11-28T10:01:00Z" }),
            run("pullfrog", { status: "queued", conclusion: null, startedAt: null }),
            run("CodeRabbit", { status: "in_progress", conclusion: null }),
        ];
        expect(stateOf("pullfrog", runs)).toEqual({ kind: "reviewing", minutesLeft: 25 });
        expect(stateOf("coderabbit", runs)).toEqual({ kind: "reviewing", minutesLeft: 26 });
    });

    it("gives one state per configured bot, in the configuration's order", () => {
        expect(
            botStates(ALL_PASSED, prState(), COMMITTED_AT, CONFIG, NOW).map(({ bot }) => bot),
        ).toEqual(["coderabbit", "greptile", "pullfrog"]);
    });
});

const withoutGreptile = ALL_PASSED.filter(({ name }) => name !== "Greptile Review");
const WAIT_10 = { ...CONFIG, waitMinutes: 10 };

describe("A review bot with no check run waits, then is not reviewing", () => {
    it("Within the wait: marked ready 6 minutes ago, after the push, with a wait of 10, Greptile is waiting with 4 minutes left", () => {
        const pushedAt = minutesAfter(COMMITTED_AT, 2).toISOString();
        const readyAt = minutesAfter(COMMITTED_AT, 20).toISOString();
        const now = minutesAfter(readyAt, 6);
        const state = prState({ readyAt });
        expect(stateOf("greptile", withoutGreptile, state, now, pushedAt, WAIT_10)).toEqual({
            kind: "waiting",
            minutesLeft: 4,
        });
    });

    it("Wait starting after the clock: Greptile has the whole wait left, never more", () => {
        const readyAt = minutesAfter(NOW.toISOString(), 1).toISOString();
        expect(stateOf("greptile", withoutGreptile, prState({ readyAt }), NOW)).toEqual({
            kind: "waiting",
            minutesLeft: 30,
        });
    });

    it("Wait run out: 11 minutes after a push later than the ready mark, with a wait of 10, Greptile is not reviewing for 10 minutes", () => {
        const pushedAt = minutesAfter(COMMITTED_AT, 30).toISOString();
        const readyAt = minutesAfter(COMMITTED_AT, -60).toISOString();
        const now = minutesAfter(pushedAt, 11);
        const state = prState({ readyAt });
        expect(stateOf("greptile", withoutGreptile, state, now, pushedAt, WAIT_10)).toEqual({
            kind: "not-reviewing",
            reason: "no check run in 10 minutes",
        });
    });

    it("Push after the ready mark: pushed 3 minutes ago, marked ready 90 minutes before that, with a wait of 10, Greptile is waiting with 7 minutes left", () => {
        const pushedAt = minutesAfter(COMMITTED_AT, 30).toISOString();
        const readyAt = minutesAfter(COMMITTED_AT, -60).toISOString();
        const now = minutesAfter(pushedAt, 3);
        const state = prState({ readyAt });
        expect(stateOf("greptile", withoutGreptile, state, now, pushedAt, WAIT_10)).toEqual({
            kind: "waiting",
            minutesLeft: 7,
        });
    });

    it("Commit older than its push: committed 40 minutes ago, its earliest check suite created 5 minutes ago, with a wait of 10, Greptile is waiting with 5 minutes left", () => {
        const now = minutesAfter(COMMITTED_AT, 40);
        const suites = [
            { app: "github-actions", createdAt: ago(now, 4) },
            { app: "greptile-apps", createdAt: ago(now, 5) },
        ];
        const pushedAt = pushTime(suites, COMMITTED_AT);
        expect(stateOf("greptile", withoutGreptile, prState(), now, pushedAt, WAIT_10)).toEqual({
            kind: "waiting",
            minutesLeft: 5,
        });
    });

    it("No check suite: committed 11 minutes ago, with a wait of 10, Greptile is not reviewing for 10 minutes", () => {
        const now = minutesAfter(COMMITTED_AT, 11);
        const pushedAt = pushTime([], COMMITTED_AT);
        expect(stateOf("greptile", withoutGreptile, prState(), now, pushedAt, WAIT_10)).toEqual({
            kind: "not-reviewing",
            reason: "no check run in 10 minutes",
        });
    });
});

describe("A running check run is capped", () => {
    const CAP_30 = { ...CONFIG, waitMinutes: 10, runMinutes: 30 };
    const NOW_CAP = minutesAfter(COMMITTED_AT, 90);
    const withCodeRabbit = (...runs: ReturnType<typeof run>[]) => [
        ...ALL_PASSED.filter(({ name }) => name !== "CodeRabbit"),
        ...runs,
    ];
    const inProgress = (startedAt: string | null) =>
        run("CodeRabbit", {
            status: "in_progress",
            conclusion: null,
            startedAt,
            completedAt: null,
        });
    const capped = { kind: "not-reviewing", reason: "check run in progress for 30 minutes" };
    const queued = run("CodeRabbit", {
        status: "queued",
        conclusion: null,
        startedAt: null,
        completedAt: null,
    });

    it("Within the cap: started 12 minutes ago, with a cap of 30, CodeRabbit is reviewing with 18 minutes left", () => {
        const runs = withCodeRabbit(inProgress(ago(NOW_CAP, 12)));
        expect(stateOf("coderabbit", runs, prState(), NOW_CAP, COMMITTED_AT, CAP_30)).toEqual({
            kind: "reviewing",
            minutesLeft: 18,
        });
    });

    it("Past the cap: started 31 minutes ago, with a cap of 30, CodeRabbit is not reviewing", () => {
        const runs = withCodeRabbit(inProgress(ago(NOW_CAP, 31)));
        expect(stateOf("coderabbit", runs, prState(), NOW_CAP, COMMITTED_AT, CAP_30)).toEqual(
            capped,
        );
    });

    it("Queued with no start time: 31 minutes after the push, with no later ready mark and a cap of 30, CodeRabbit is not reviewing", () => {
        const pushedAt = ago(NOW_CAP, 31);
        expect(
            stateOf("coderabbit", withCodeRabbit(queued), prState(), NOW_CAP, pushedAt, CAP_30),
        ).toEqual(capped);
    });

    it("Queued after the ready mark: pushed 31 minutes ago and marked ready 20 minutes ago, with a cap of 30, CodeRabbit is reviewing with 10 minutes left", () => {
        const pushedAt = ago(NOW_CAP, 31);
        const state = prState({ readyAt: ago(NOW_CAP, 20) });
        expect(
            stateOf("coderabbit", withCodeRabbit(queued), state, NOW_CAP, pushedAt, CAP_30),
        ).toEqual({ kind: "reviewing", minutesLeft: 10 });
    });

    it("Queued with no start time: committed 90 minutes ago and pushed 5 minutes ago, with a cap of 30, CodeRabbit is reviewing with 25 minutes left", () => {
        const pushedAt = ago(NOW_CAP, 5);
        const state = prState({ head: { sha: HEAD, committedAt: ago(NOW_CAP, 90) } });
        expect(
            stateOf("coderabbit", withCodeRabbit(queued), state, NOW_CAP, pushedAt, CAP_30),
        ).toEqual({
            kind: "reviewing",
            minutesLeft: 25,
        });
    });

    it("New run after the cap: a run in progress for 70 minutes and a second one started 2 minutes ago, CodeRabbit is reviewing with 28 minutes left", () => {
        const runs = withCodeRabbit(inProgress(ago(NOW_CAP, 70)), inProgress(ago(NOW_CAP, 2)));
        expect(stateOf("coderabbit", runs, prState(), NOW_CAP, COMMITTED_AT, CAP_30)).toEqual({
            kind: "reviewing",
            minutesLeft: 28,
        });
    });

    it("a start time ahead of the clock shows no more than the cap", () => {
        const runs = withCodeRabbit(inProgress(ago(NOW_CAP, -5)));
        expect(stateOf("coderabbit", runs, prState(), NOW_CAP, COMMITTED_AT, CAP_30)).toEqual({
            kind: "reviewing",
            minutesLeft: 30,
        });
    });
});

describe("The checks of a pull request", () => {
    it("CI running: with `main` in progress the checks have not ended", () => {
        const runs = [...ALL_PASSED, run("main", { status: "in_progress", conclusion: null })];
        const checks = pullRequestChecks(runs, CONFIG.bots);
        expect(checks.ended).toBe(false);
        expect(checks.running.map(({ name }) => name)).toEqual(["main"]);
    });

    it("Bot check is not CI: a cancelled `pullfrog` run fails no check of the pull request", () => {
        const runs = ALL_PASSED.map((item) =>
            item.name === "pullfrog" ? run("pullfrog", { conclusion: "cancelled" }) : item,
        );
        const checks = pullRequestChecks(runs, CONFIG.bots);
        expect(checks).toEqual({ running: [], failed: [], ended: true });
    });

    it("a check that failed, timed out or was cancelled has failed; a skipped one has not", () => {
        const runs = [
            run("main", { conclusion: "failure" }),
            run("audit", { conclusion: "timed_out" }),
            run("Fallow", { conclusion: "cancelled" }),
            run("docs", { conclusion: "skipped" }),
        ];
        const failed = pullRequestChecks(runs, CONFIG.bots).failed.map(({ name }) => name);
        expect(failed).toEqual(["main", "audit", "Fallow"]);
    });
});
