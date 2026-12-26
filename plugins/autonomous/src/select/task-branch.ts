// Where the waits look for the pull request of a task: its repository and its branch (design D6 of
// continue-task-branch-from-github).

import { type AttemptRecord, isTaskRecord, type TaskRef } from "../attempts/record.ts";
import type { Exec } from "../exec.ts";
import type { Result } from "../result.ts";
import {
    type BranchRequest,
    fetchBranches,
    findTaskBranch,
    missingBranch,
} from "../workspace/branch.ts";
import { inferRepository } from "../workspace/infer.ts";
import type { WorkTask } from "./types.ts";

export type FetchBranches = NonNullable<BranchRequest["fetch"]>;

// One fetch per repository for everything that is given it, a failed one included, as
// `repositoryChecks` keeps its own. Made for one step: a loop runs many in one process.
export function sharedFetch(git: Exec): FetchBranches {
    const fetched = new Map<string, ReturnType<FetchBranches>>();
    return (repository) => {
        const known = fetched.get(repository) ?? fetchBranches(git, repository);
        fetched.set(repository, known);
        return known;
    };
}

interface TaskBranch {
    repository: string;
    branch: string;
}

// Its error says which of the two cannot be told, and why.
export type LocateTask = (task: WorkTask) => Promise<Result<TaskBranch>>;

interface LocateDeps {
    git: Exec;
    records: readonly AttemptRecord[];
    repositories: () => Promise<readonly string[]>; // called only for a task with no record
    fetch: FetchBranches; // likewise
}

// The latest is by creation time: `attempt` counts per stage.
function recorded(records: readonly AttemptRecord[], ref: TaskRef): TaskBranch | null {
    const created = (record: AttemptRecord) => record.history[0]?.at ?? "";
    const [latest] = records
        .filter((record) => isTaskRecord(record, ref))
        .sort((a, b) => created(b).localeCompare(created(a)));
    return latest?.workspace ?? null;
}

const failed = (error: string) => ({ ok: false, error }) as const;

async function repositoryOf(task: WorkTask, { repositories }: LocateDeps): Promise<Result<string>> {
    try {
        const inferred = inferRepository(task, await repositories());
        return inferred.ok ? { ok: true, value: inferred.repository } : failed(inferred.reason);
    } catch (error) {
        return failed(error instanceof Error ? error.message : String(error));
    }
}

async function branchIn(
    repository: string,
    task: WorkTask,
    { git, fetch }: LocateDeps,
): Promise<Result<string>> {
    const fetched = await fetch(repository);
    if (!fetched.ok) {
        return fetched;
    }
    const found = await findTaskBranch(git, repository, { task, recorded: null });
    if (!found.ok) {
        return failed(found.reason);
    }
    const { name, local, remote } = found.value;
    return local === null && remote === null
        ? failed(missingBranch(name).reason)
        : { ok: true, value: name };
}

export function taskLocator(deps: LocateDeps): LocateTask {
    return async (task) => {
        const known = recorded(deps.records, task);
        if (known !== null) {
            return { ok: true, value: known };
        }
        const repository = await repositoryOf(task, deps);
        if (!repository.ok) {
            return repository;
        }
        const branch = await branchIn(repository.value, task, deps);
        return branch.ok
            ? { ok: true, value: { repository: repository.value, branch: branch.value } }
            : branch;
    };
}
