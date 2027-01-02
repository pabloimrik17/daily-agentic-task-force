// The one read of a pull request that selection's wait, the stage's prerequisites and the
// transition guards share (design D1, D5, D6, D13, D14): the GitHub reads here, the rest pure.

import type {
    CheckRun,
    PullRequests,
    PullRequestState,
    Review,
    ReviewThread,
} from "../pull-request/port.ts";
import type { Result } from "../result.ts";
import {
    botStates,
    pullRequestChecks,
    pushTime,
    type BotStatus,
    type PullRequestChecks,
} from "./classify.ts";
import { botPredicate } from "./identify.ts";
import { buildReport, type ExternalReviewReport } from "./report.ts";
import { settledOf, type Settled } from "./settled.ts";
import type { ExternalReviewConfig } from "./types.ts";
import { buildWrapUpReport, type WrapUpInput, type WrapUpReport } from "./wrap-up-report.ts";

interface RoundRead {
    number: number;
    draft: boolean;
    head: string; // the head commit's id
    bots: BotStatus[]; // one per configured review bot, in the configuration's order
    checks: PullRequestChecks;
    settled: Settled;
}

export interface ExternalReviewRead extends RoundRead {
    report: ExternalReviewReport;
}

export interface WrapUpRead extends RoundRead {
    report: WrapUpReport;
}

interface Facts {
    state: PullRequestState;
    pushedAt: string; // the head commit's push time
    runs: CheckRun[];
    threads: ReviewThread[];
    reviews: Review[];
}

function failed(what: string, number: number, error: string): { ok: false; error: string } {
    return { ok: false, error: `cannot read the ${what} of pull request #${number}: ${error}` };
}

async function readFacts(pullRequests: PullRequests, number: number): Promise<Result<Facts>> {
    const state = await pullRequests.state(number);
    if (!state.ok) {
        return failed("state", number, state.error);
    }
    const { sha, committedAt } = state.value.head;
    const [runs, suites, threads, reviews] = await Promise.all([
        pullRequests.checkRuns(sha),
        pullRequests.checkSuites(sha),
        pullRequests.threads(number),
        pullRequests.reviews(number),
    ]);
    if (!runs.ok) {
        return failed("check runs", number, runs.error);
    }
    if (!suites.ok) {
        return failed("check suites", number, suites.error);
    }
    if (!threads.ok) {
        return failed("review threads", number, threads.error);
    }
    if (!reviews.ok) {
        return failed("reviews", number, reviews.error);
    }
    const facts = { state: state.value, pushedAt: pushTime(suites.value, committedAt) };
    return {
        ok: true,
        value: { ...facts, runs: runs.value, threads: threads.value, reviews: reviews.value },
    };
}

function roundOf(number: number, facts: Facts, config: ExternalReviewConfig, now: Date): RoundRead {
    const { state, pushedAt, runs, threads } = facts;
    const bots = botStates(runs, state, pushedAt, config, now);
    const checks = pullRequestChecks(runs, config.bots);
    const settled = settledOf({
        state,
        bots,
        checks,
        threads,
        isBot: botPredicate(config.bots),
        answerWaitMinutes: config.answerWaitMinutes,
        now,
    });
    return { number, draft: state.draft, head: state.head.sha, bots, checks, settled };
}

// `build` takes the wrap-up input, whose merge state an external review's report does not read.
async function readRound<T>(
    pullRequests: PullRequests,
    number: number,
    config: ExternalReviewConfig,
    now: Date,
    build: (input: WrapUpInput) => T,
): Promise<Result<RoundRead & { report: T }>> {
    const facts = await readFacts(pullRequests, number);
    if (!facts.ok) {
        return facts;
    }
    const round = roundOf(number, facts.value, config, now);
    const { state, threads, reviews } = facts.value;
    const report = build({
        head: round.head,
        threads,
        reviews,
        checks: round.checks,
        bots: config.bots,
        mergeState: state.mergeStateStatus,
    });
    return { ok: true, value: { ...round, report } };
}

export async function readExternalReview(
    pullRequests: PullRequests,
    number: number,
    config: ExternalReviewConfig,
    now: Date,
): Promise<Result<ExternalReviewRead>> {
    return readRound(pullRequests, number, config, now, buildReport);
}

export async function readWrapUp(
    pullRequests: PullRequests,
    number: number,
    config: ExternalReviewConfig,
    now: Date,
): Promise<Result<WrapUpRead>> {
    return readRound(pullRequests, number, config, now, buildWrapUpReport);
}
