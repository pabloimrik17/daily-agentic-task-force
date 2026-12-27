// The figures the advice's judgement weighs besides the task (design D6): the task count at
// `implement`, the diff size from `verify` on. A read that fails leaves its figure unknown and adds
// its error; it never stops the judgement.

import type { Exec } from "../exec.ts";
import { measureDiff } from "../review-team/measure.ts";
import type { Result } from "../result.ts";
import { readTaskCounts } from "../stages/openspec-change.ts";
import type { AdvisedStage } from "../config.ts";
import { type AdviceInputs, adviceInputsOf } from "./advice.ts";

export interface AdviceInputsRequest {
    stage: AdvisedStage;
    repository: string; // absolute path; the dry run has no workspace, so the repository is read
    branch: string; // the workspace branch the attempt will use, for the errors
    commit: string | null; // the one the workspace will be at; null for a branch still to create
    change: string | null; // the OpenSpec change's name, from the prerequisites' context
    defaultBranch: () => Promise<Result<string>>; // `pullRequests.defaultBranch`
    git: Exec; // unbound: each call here passes `-C <repository>`
}

async function diffOf(request: AdviceInputsRequest): Promise<Result<AdviceInputs["diff"]>> {
    const { repository, branch, commit, git } = request;
    if (commit === null) {
        return { ok: false, error: `measuring the diff: ${branch} has no commit yet` };
    }
    const base = await request.defaultBranch();
    if (!base.ok) {
        return { ok: false, error: `reading the default branch: ${base.error}` };
    }
    const inRepository: Exec = (args, input) => git(["-C", repository, ...args], input);
    const merged = await inRepository(["merge-base", `origin/${base.value}`, commit]);
    if (!merged.ok) {
        return {
            ok: false,
            error: `finding the merge base of ${branch} and origin/${base.value}: ${merged.error}`,
        };
    }
    return measureDiff(inRepository, merged.stdout.trim(), commit);
}

async function tasksOf(request: AdviceInputsRequest): Promise<Result<AdviceInputs["tasks"]>> {
    const { change, repository, branch, commit, git } = request;
    if (change === null) {
        return { ok: false, error: "reading the task count: the context holds no change name" };
    }
    if (commit === null) {
        return { ok: false, error: `reading the task count: ${branch} has no commit yet` };
    }
    const counts = await readTaskCounts(
        git,
        { directory: repository, ref: commit, name: branch },
        `openspec/changes/${change}`,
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
