// A review bot's state for a head commit and the checks of a pull request (spec review-bots,
// "A review bot's state for a head commit", "A review bot with no check run waits, then is not
// reviewing", "A running check run is capped", "The push time of a head commit" and "The checks of a
// pull request"). Pure: the push time and the clock are passed in.

import type { CheckRun, CheckSuite, PullRequestState } from "../pull-request/port.ts";
import type { ExternalReviewConfig, ReviewBot } from "./types.ts";

export type BotState =
    | { kind: "reported" }
    | { kind: "reviewing"; minutesLeft: number }
    | { kind: "waiting"; minutesLeft: number }
    | { kind: "not-reviewing"; reason: string };

export interface BotStatus {
    bot: string; // the review bot's id
    state: BotState;
}

export interface PullRequestChecks {
    running: CheckRun[]; // not completed
    failed: CheckRun[];
    ended: boolean; // no check is running
}

export const MINUTE_MS = 60_000;

const FAILED = new Set(["failure", "timed_out", "cancelled", "action_required", "startup_failure"]);

// A run with no start time is still queued, so it is newer than any run that started.
function startOf(run: CheckRun): number {
    return run.startedAt === null ? Number.POSITIVE_INFINITY : Date.parse(run.startedAt);
}

function latestRun(runs: readonly CheckRun[], name: string): CheckRun | null {
    let latest: CheckRun | null = null;
    for (const run of runs) {
        if (run.name === name && (latest === null || startOf(run) > startOf(latest))) {
            latest = run;
        }
    }
    return latest;
}

// GitHub creates a commit's check suites within seconds of its push, so the earliest stands for the
// push time; the committer time stands in for a commit with none.
export function pushTime(suites: readonly CheckSuite[], committedAt: string): string {
    let earliest: string | null = null;
    for (const { createdAt } of suites) {
        if (earliest === null || Date.parse(createdAt) < Date.parse(earliest)) {
            earliest = createdAt;
        }
    }
    return earliest ?? committedAt;
}

// Whole minutes left of `minutes` from `start`, null once they ran out. A start after the clock has
// the whole of them left, never more.
function minutesLeft(start: number, minutes: number, now: Date): number | null {
    const left = start + minutes * MINUTE_MS - now.getTime();
    const whole = Math.min(minutes, Math.ceil(left / MINUTE_MS));
    return whole > 0 ? whole : null;
}

// A queued run with no start time counts from where the wait for a run to appear starts.
function stateOfRunning(run: CheckRun, waitFrom: number, runMinutes: number, now: Date): BotState {
    const start = run.startedAt === null ? waitFrom : Date.parse(run.startedAt);
    const left = minutesLeft(start, runMinutes, now);
    return left === null
        ? { kind: "not-reviewing", reason: `check run in progress for ${runMinutes} minutes` }
        : { kind: "reviewing", minutesLeft: left };
}

// A completed run.
function stateOfRun(run: CheckRun): BotState {
    if (run.conclusion === "success") {
        return { kind: "reported" };
    }
    const reason =
        run.title === null || run.title === "" ? `concluded ${run.conclusion}` : run.title;
    return { kind: "not-reviewing", reason };
}

// The wait for a check run to appear starts at the push or at the last ready mark, the later one.
function waitStart(state: PullRequestState, pushedAt: string): number {
    const pushed = Date.parse(pushedAt);
    return state.readyAt === null ? pushed : Math.max(pushed, Date.parse(state.readyAt));
}

function stateWithoutRun(
    state: PullRequestState,
    pushedAt: string,
    waitMinutes: number,
    now: Date,
): BotState {
    const left = minutesLeft(waitStart(state, pushedAt), waitMinutes, now);
    return left === null
        ? { kind: "not-reviewing", reason: `no check run in ${waitMinutes} minutes` }
        : { kind: "waiting", minutesLeft: left };
}

type BotConfig = Pick<ExternalReviewConfig, "waitMinutes" | "runMinutes" | "bots">;

function botState(
    run: CheckRun | null,
    state: PullRequestState,
    pushedAt: string,
    config: BotConfig,
    now: Date,
): BotState {
    if (run === null) {
        return stateWithoutRun(state, pushedAt, config.waitMinutes, now);
    }
    return run.status === "completed"
        ? stateOfRun(run)
        : stateOfRunning(run, waitStart(state, pushedAt), config.runMinutes, now);
}

// `runs` are the head commit's: a run on any other commit never counts. `pushedAt` is the head
// commit's push time (`pushTime`).
export function botStates(
    runs: readonly CheckRun[],
    state: PullRequestState,
    pushedAt: string,
    config: BotConfig,
    now: Date,
): BotStatus[] {
    return config.bots.map((bot) => ({
        bot: bot.id,
        state: botState(latestRun(runs, bot.check), state, pushedAt, config, now),
    }));
}

export function pullRequestChecks(
    runs: readonly CheckRun[],
    bots: readonly ReviewBot[],
): PullRequestChecks {
    const names = new Set(bots.map(({ check }) => check));
    const checks = runs.filter(({ name }) => !names.has(name));
    const running = checks.filter(({ status }) => status !== "completed");
    const failed = checks.filter(
        ({ status, conclusion }) =>
            status === "completed" && conclusion !== null && FAILED.has(conclusion),
    );
    return { running, failed, ended: running.length === 0 };
}
