// The figures the advice's judgement weighs besides the task (design D6): the task count at
// `implement`, the diff size from `verify` on. A read that fails leaves its figure unknown and adds
// its error; it never stops the judgement.

import type { Exec } from "../exec.ts";
import { fetchedBase } from "../pull-request/base.ts";
import type { PullRequests } from "../pull-request/port.ts";
import { measureDiff } from "../review-team/measure.ts";
import type { Result } from "../result.ts";
import { readTaskCounts } from "../stages/openspec-change.ts";
import type { AdvisedStage } from "../config.ts";
import { adviceInputsOf, type AdviceInputs } from "./advice.ts";

export interface AdviceInputsRequest {
    stage: AdvisedStage;
    repository: string; // absolute path; the dry run has no workspace, so the repository is read
    branch: string; // the workspace branch the attempt will use, read as the local branch
    change: string | null; // the OpenSpec change's name, from the prerequisites' context
    pullRequests: Pick<PullRequests, "find" | "state" | "defaultBranch">; // to find the base branch
    git: Exec; // unbound: each call here passes `-C <repository>`
}

async function diffOf(request: AdviceInputsRequest): Promise<Result<AdviceInputs["diff"]>> {
    const { repository, branch, git } = request;
    const base = await fetchedBase(request.pullRequests, git, repository, branch);
    if (!base.ok) {
        return base;
    }
    const { name } = base.value;
    const inRepository: Exec = async (args, input) => git(["-C", repository, ...args], input);
    const merged = await inRepository(["merge-base", `origin/${name}`, branch]);
    if (!merged.ok) {
        return {
            ok: false,
            error: `finding the merge base of ${branch} and origin/${name}: ${merged.error}`,
        };
    }
    return measureDiff(inRepository, merged.stdout.trim(), branch);
}

async function tasksOf(request: AdviceInputsRequest): Promise<Result<AdviceInputs["tasks"]>> {
    if (request.change === null) {
        return { ok: false, error: "reading the task count: the context holds no change name" };
    }
    const counts = await readTaskCounts(
        request.git,
        { directory: request.repository, ref: request.branch },
        `openspec/changes/${request.change}`,
    );
    return counts.ok ? counts : { ok: false, error: `reading the task count: ${counts.error}` };
}

export async function readAdviceInputs(request: AdviceInputsRequest): Promise<AdviceInputs> {
    const used = adviceInputsOf(request.stage);
    const errors: string[] = [];
    const settle = <T>(read: Result<T>): T | null => {
        if (read.ok) {
            return read.value;
        }
        errors.push(read.error);
        return null;
    };
    const tasks = used.tasks ? settle(await tasksOf(request)) : null;
    const diff = used.diff ? settle(await diffOf(request)) : null;
    return { tasks, diff, errors };
}
