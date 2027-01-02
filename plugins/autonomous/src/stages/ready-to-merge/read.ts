// Spec ready-to-merge-stage, "Ready to merge prerequisites" and "What the prerequisites read
// reaches the question"; design D2 and D12. The merge guards, then the change the branch holds:
// what the merge question is composed from, never the agent's text. Who wrote the task's text comes
// last, so a pull request merged by hand keeps its own reason.

import { mergeGuards, type MergeGuards, type MergeReading } from "../../merge/guards.ts";
import { readBranchChange, type BranchChange } from "../openspec-change.ts";
import {
    notMet,
    type ReadResult,
    type StageContext,
    type StageEnv,
    type StagePrerequisites,
} from "../stage.ts";
import { trustedText } from "../text-trust.ts";

export const READY_TO_MERGE_KEY = "readyToMerge";

export interface ReadyToMergeContext {
    pullRequest: MergeReading;
    change: BranchChange | null; // null when the branch holds no change
}

function guardsNotMet(
    guards: Exclude<MergeGuards, { outcome: "held" }>,
    branch: string,
): StagePrerequisites {
    if (guards.outcome === "merged") {
        const { number } = guards.reading;
        return { ok: false, reason: `pull request #${number} of ${branch} is already merged` };
    }
    return guards.outcome === "unreadable"
        ? { ok: false, reason: guards.reason, unreadable: true }
        : { ok: false, reason: guards.reason };
}

async function stageChange({
    repository,
    branch,
    readers,
}: StageEnv): Promise<ReadResult<BranchChange | null>> {
    const base = await readers.pullRequests.defaultBranch();
    if (!base.ok) {
        return {
            ok: false,
            error: `cannot read the default branch of ${repository}: ${base.error}`,
            unreadable: true,
        };
    }
    return readBranchChange(readers.git, { directory: repository, base: base.value, ref: branch });
}

// The run's review bots: their check runs are not checks of the pull request. Launch always gives
// them; a stage environment without them counts every check run.
export async function readyToMergePrerequisites(env: StageEnv): Promise<StagePrerequisites> {
    const bots = env.externalReview?.config.bots ?? [];
    const guards = await mergeGuards(env.readers.pullRequests, env.branch, bots);
    if (guards.outcome !== "held") {
        return guardsNotMet(guards, env.branch);
    }
    const change = await stageChange(env);
    if (!change.ok) {
        return notMet(change);
    }
    const trust = await trustedText(env);
    if (!trust.ok) {
        return notMet(trust);
    }
    const value: ReadyToMergeContext = { pullRequest: guards.reading, change: change.value };
    return { ok: true, context: { [READY_TO_MERGE_KEY]: JSON.stringify(value), ...trust.value } };
}

export function readyToMergeOf(context: StageContext): ReadyToMergeContext {
    const json = context[READY_TO_MERGE_KEY];
    if (json === undefined) {
        throw new Error(`the ready-to-merge prerequisites read no ${READY_TO_MERGE_KEY}`);
    }
    return JSON.parse(json) as ReadyToMergeContext;
}
