// Spec wrap-up-stage, "Wrap-up prerequisites" and "What the prerequisites read reaches the prompt";
// design D1, D2, D4, D5 and D9 of add-wrap-up-stage. External review's wait for the review bots
// (external-review/read.ts) with wrap-up's report, then what the round is planned from: the change,
// archived or not, and where the replay of QA scenarios starts.

import type { BotStatus } from "../../review-bots/classify.ts";
import { readWrapUp } from "../../review-bots/read.ts";
import type { WrapUpReport } from "../../review-bots/wrap-up-report.ts";
import { settledRound } from "../external-review/read.ts";
import { type BranchChange, readBranchChange } from "../openspec-change.ts";
import { type Check, contextValue } from "../openspec-stage.ts";
import type { ReadResult, StageContext, StageEnv } from "../stage.ts";
import { type QaTested, readQaTested } from "./qa-tested.ts";

export const WRAP_UP_KEY = "wrapUp";

const STAGE = "wrap-up";

// What the prompt carries of the read. The report holds the links of the threads left out because
// their author is not trusted (`leftOut`), never their text, and whether it is quiet.
export interface WrapUpContext {
    head: string; // the head commit's id
    bots: BotStatus[];
    report: WrapUpReport;
    change: BranchChange;
    qa: QaTested | null; // null when the pull request holds no QA comment
    // The wrap-up rounds that pushed fixes, and the limit, `review.external.rounds`.
    rounds: { pushed: number; limit: number };
}

// The change as the stage's change check found it, read again for whether it is archived and its
// unchecked tasks.
async function changeOf({
    repository,
    branch,
    readers,
}: StageEnv): Promise<ReadResult<BranchChange>> {
    const base = await readers.pullRequests.defaultBranch();
    if (!base.ok) {
        return {
            ok: false,
            error: `cannot read the default branch of ${repository}: ${base.error}`,
            unreadable: true,
        };
    }
    const lookup = { directory: repository, base: base.value, ref: branch };
    const change = await readBranchChange(readers.git, lookup);
    if (!change.ok) {
        return change;
    }
    return change.value === null
        ? { ok: false, error: `${branch} adds no OpenSpec change under openspec/changes/` }
        : { ok: true, value: change.value };
}

// What the round is planned from besides the pull request's report.
async function planOf(
    env: StageEnv,
    number: number,
): Promise<ReadResult<Pick<WrapUpContext, "change" | "qa">>> {
    const change = await changeOf(env);
    if (!change.ok) {
        return change;
    }
    const qa = await readQaTested(env, number);
    return qa.ok ? { ok: true, value: { change: change.value, qa: qa.value } } : qa;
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
