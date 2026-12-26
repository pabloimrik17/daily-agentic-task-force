import type { AutonomousConfig } from "../config.ts";
import type { RunContext } from "../runner.ts";
import type { WorkTask } from "../select/types.ts";
import type {
    Stage,
    StageContext,
    StageEnv,
    StageId,
    StagePrerequisites,
} from "../stages/stage.ts";
import {
    type BranchPlan,
    type BranchRequest,
    missingBranch,
    plannedCommit,
    readBranch,
} from "../workspace/branch.ts";
import type { AttemptRecord } from "./record.ts";

// One branch per task: every attempt after the first, at any stage, reuses the latest record's.
function recordedBranch(records: readonly AttemptRecord[], task: WorkTask): string | null {
    const latest = records
        .filter((record) => record.task.source === task.source && record.task.id === task.id)
        .reduce<AttemptRecord | null>(
            (best, record) => (best === null || record.attempt > best.attempt ? record : best),
            null,
        );
    return latest?.workspace.branch ?? null;
}

export interface LaunchCheck extends Pick<BranchRequest, "fetch"> {
    run: Pick<RunContext, "io" | "now">;
    config: AutonomousConfig;
    task: WorkTask;
    repository: string;
    records: readonly AttemptRecord[];
}

function stageEnv(
    { run: { io, now }, config, task, repository }: LaunchCheck,
    branch: string,
    commit: string | null,
): StageEnv {
    return {
        tool: config.sessions.tool,
        home: io.home,
        task,
        repository,
        branch,
        commit,
        readers: {
            context: io.context(config)[task.source],
            pullRequests: io.pullRequests(repository),
            openspec: io.openspec,
            git: io.git,
        },
        externalReview: { config: config.review.external, now },
        obsolescence: { config: config.obsolescence, now },
        ...(io.teammates === undefined
            ? {}
            : { teammates: { config: config.teammates, io: io.teammates } }),
    };
}

// The stages that create the task's branch when it exists nowhere.
const STARTS_BRANCH: ReadonlySet<StageId> = new Set(["test", "grill-me", "proposal"]);

export type LaunchPrerequisites =
    | { ok: true; context: StageContext; branch: string; plan: BranchPlan }
    | Extract<StagePrerequisites, { ok: false }>;

// Design D1 of continue-task-branch-from-github: the reading of the task's branch, then the
// stage's own prerequisites, which read the branch it found.
export async function launchPrerequisites(
    stage: Stage,
    check: LaunchCheck,
): Promise<LaunchPrerequisites> {
    const { run, task, repository, records, fetch } = check;
    const recorded = recordedBranch(records, task);
    const reading = await readBranch(run.io.git, { repository, task, recorded, fetch });
    if (!reading.ok) {
        return reading;
    }
    const { branch, plan } = reading;
    const missing = plan.action === "create" && !STARTS_BRANCH.has(stage.id);
    // A branch is often deleted with its merge, which only the merge guards can tell.
    if (missing && stage.id !== "ready-to-merge") {
        return missingBranch(branch);
    }
    const ready = await stage.prerequisites(stageEnv(check, branch, plannedCommit(plan)));
    if (!ready.ok) {
        return ready;
    }
    return missing ? missingBranch(branch) : { ok: true, context: ready.context, branch, plan };
}
