// External review's wait for the review bots (external-review/read.ts) with wrap-up's report,
// then what the round is planned from: the base, the change, and where the replay of QA scenarios
// starts.

import { fetchedBase } from "../../pull-request/base.ts";
import type { BotStatus } from "../../review-bots/classify.ts";
import { readWrapUp } from "../../review-bots/read.ts";
import type { WrapUpReport } from "../../review-bots/wrap-up-report.ts";
import { settledRound } from "../external-review/read.ts";
import { readBranchChange, type BranchChange } from "../openspec-change.ts";
import { contextValue, type Check } from "../openspec-stage.ts";
import type { ReadResult, StageContext, StageEnv } from "../stage.ts";
import { readQaTested, type QaTested } from "./qa-tested.ts";

export const WRAP_UP_KEY = "wrapUp";

const STAGE = "wrap-up";

// What the prompt carries of the read. The report holds the links of the threads left out because
// their author is not trusted (`leftOut`), never their text, and whether it is quiet.
export interface WrapUpContext {
    head: string; // the head commit's id
    bots: BotStatus[];
    report: WrapUpReport;
    base: string; // the pull request's base branch, which need not be the default branch
    change: BranchChange;
    qa: QaTested | null; // null when the pull request holds no QA comment
    // The wrap-up rounds that pushed fixes, and the limit, `review.external.rounds`.
    rounds: { pushed: number; limit: number };
}

async function changeOf(
    { repository, branch, readers }: StageEnv,
    number: number,
): Promise<ReadResult<Pick<WrapUpContext, "base" | "change">>> {
    const base = await fetchedBase(readers.pullRequests, readers.git, repository, branch);
    if (!base.ok) {
        return { ...base, unreadable: true };
    }
    // Closed or merged since the round was read: the base read is then not the one it targets.
    if (base.value.pullRequest?.number !== number) {
        return {
            ok: false,
            error: `pull request #${number} is no longer the open pull request for branch ${branch}`,
        };
    }
    const lookup = { directory: repository, base: base.value.name, ref: branch };
    const change = await readBranchChange(readers.git, lookup);
    if (!change.ok) {
        return change;
    }
    return change.value === null
        ? { ok: false, error: `${branch} adds no OpenSpec change under openspec/changes/` }
        : { ok: true, value: { base: base.value.name, change: change.value } };
}

async function planOf(
    env: StageEnv,
    number: number,
): Promise<ReadResult<Pick<WrapUpContext, "base" | "change" | "qa">>> {
    const changed = await changeOf(env, number);
    if (!changed.ok) {
        return changed;
    }
    const qa = await readQaTested(env, number);
    return qa.ok ? { ok: true, value: { ...changed.value, qa: qa.value } } : qa;
}

export const wrapUpCheck: Check = async (env, read) => {
    const found = await settledRound(env, read, STAGE, readWrapUp);
    if (!found.ok) {
        return found;
    }
    const { number, config, round } = found.value;
    const plan = await planOf(env, number);
    if (!plan.ok) {
        return plan;
    }
    const { head, bots, report } = round;
    const rounds = { pushed: report.fixedRounds, limit: config.rounds };
    const value: WrapUpContext = { head, bots, report, ...plan.value, rounds };
    return { ok: true, value: { [WRAP_UP_KEY]: JSON.stringify(value) } };
};

export function wrapUpOf(context: StageContext): WrapUpContext {
    return JSON.parse(contextValue(context, STAGE, WRAP_UP_KEY)) as WrapUpContext;
}
