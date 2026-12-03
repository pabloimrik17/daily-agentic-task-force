// Spec external-review-stage, "External review prerequisites" and "What the prerequisites read
// reaches the prompt"; design D5, D7 and D9. The read is selection's wait (review-bots/read.ts), so a
// launch by hand with `--task` waits for what a selected task waits for. Wrap-up waits the same way
// (design D1 of add-wrap-up-stage), reading its own report.

import type { BotStatus } from "../../review-bots/classify.ts";
import { readExternalReview } from "../../review-bots/read.ts";
import type { ExternalReviewReport } from "../../review-bots/report.ts";
import type { Settled } from "../../review-bots/settled.ts";
import type { ExternalReviewConfig } from "../../review-bots/types.ts";
import type { PullRequests } from "../../pull-request/port.ts";
import type { Result } from "../../result.ts";
import { type Check, contextValue, requiredPullRequest } from "../openspec-stage.ts";
import type { ReadResult, StageContext, StageEnv } from "../stage.ts";

export const EXTERNAL_REVIEW_KEY = "externalReview";

const STAGE = "external-review";

// What the prompt carries of the read: the round is decided by code (design D9).
export interface ExternalReviewContext {
    head: string; // the head commit's id
    bots: BotStatus[];
    report: ExternalReviewReport;
    rounds: number; // the round limit, `review.external.rounds`
}

const failed = (error: string): { ok: false; error: string } => ({ ok: false, error });

// The stages whose rounds wait for the review bots.
type RoundStage = "external-review" | "wrap-up";

type RoundReader<R> = (
    pullRequests: PullRequests,
    number: number,
    config: ExternalReviewConfig,
    now: Date,
) => Promise<Result<R>>;

export interface SettledRound<R> {
    number: number; // the pull request's
    config: ExternalReviewConfig;
    round: R;
}

// The pull request's read, once it is ready for review and its review bots are settled. Each reason
// is a wait naming what is waited for; nothing here marks a pull request ready.
export async function settledRound<R extends { draft: boolean; settled: Settled }>(
    { readers, externalReview }: StageEnv,
    read: StageContext,
    stage: RoundStage,
    reader: RoundReader<R>,
): Promise<ReadResult<SettledRound<R>>> {
    if (externalReview === undefined) {
        return failed(`the ${stage} prerequisites were given no review.external settings`);
    }
    const { number } = requiredPullRequest(read, stage);
    const { config, now } = externalReview;
    const found = await reader(readers.pullRequests, number, config, now);
    if (!found.ok) {
        return found;
    }
    const { draft, settled } = found.value;
    if (draft) {
        return failed(
            `pull request #${number} is a draft: waiting for it to be marked ready for review`,
        );
    }
    if (!settled.settled) {
        return failed(
            `waiting for the review bots of pull request #${number}: ${settled.reasons.join("; ")}`,
        );
    }
    return { ok: true, value: { number, config, round: found.value } };
}

export const externalReviewCheck: Check = async (env, read) => {
    const found = await settledRound(env, read, STAGE, readExternalReview);
    if (!found.ok) {
        return found;
    }
    const { head, bots, report } = found.value.round;
    const value: ExternalReviewContext = { head, bots, report, rounds: found.value.config.rounds };
    return { ok: true, value: { [EXTERNAL_REVIEW_KEY]: JSON.stringify(value) } };
};

export function externalReviewOf(context: StageContext): ExternalReviewContext {
    return JSON.parse(contextValue(context, STAGE, EXTERNAL_REVIEW_KEY)) as ExternalReviewContext;
}
