// The tasks a forge failure sets aside, and what the report says of each failure (spec
// work-selection, "Tasks set aside for a forge failure"; design D4 and D7 of
// choose-forge-per-repository).

import type { TaskRef } from "../attempts/record.ts";
import type { MergeCheck, MergeVerdict } from "../merge/wait.ts";
import type { ForgeFailure } from "../pull-request/failures.ts";
import type { Forges } from "../pull-request/forges.ts";
import type { PullRequests, PullRequestsFactory } from "../pull-request/port.ts";
import { forgeSupport } from "../stages/forge-support.ts";
import { inferRepository } from "../workspace/infer.ts";
import { excludedTask, type ExclusionVerdict } from "./excluded.ts";
import type { HostChecks } from "./host-checks.ts";
import type { Candidate, Excluded, SelectData } from "./types.ts";
import type { RepositoryPrerequisites } from "../stages/stage.ts";

const repositoryOf = ({ repository }: ForgeFailure): string | null =>
    repository === null ? null : `${repository.owner}/${repository.name}`;

// `wasRead`: the failure was met by a read of the task itself.
const setAsideFor = (failure: ForgeFailure, wasRead: boolean): ExclusionVerdict => {
    const { forge, cause, reason } = failure;
    return {
        reason: "forge-failure",
        detail: reason,
        failure: { forge, repository: repositoryOf(failure), cause, read: wasRead },
    };
};

/** For a read of `directory` that failed: the exclusion when it is a forge failure, else null. */
export const failedRead = async (
    failureOf: Forges["failureOf"],
    directory: string,
): Promise<ExclusionVerdict | null> => {
    const failure = await failureOf(directory);
    return failure === null ? null : setAsideFor(failure, true);
};

export interface Kept {
    candidates: Candidate[];
    excluded: Excluded[];
}

interface Reach {
    forges: Forges;
    repositories: readonly string[];
    leaves?: HostChecks["leaves"]; // absent when every candidate is one of this machine
}

/**
 * Leaves out every candidate that a failure of this run reaches, except one that would go to another
 * host, which checks it itself; the read of `met` found one.
 */
export const setAsideReached = async (
    candidates: readonly Candidate[],
    { forges, repositories, leaves }: Reach,
    met?: Candidate,
): Promise<Kept> => {
    if (forges.failures().length === 0) {
        return { candidates: [...candidates], excluded: [] };
    }
    const kept: Kept = { candidates: [], excluded: [] };
    for (const found of candidates) {
        const inferred = inferRepository(found.task, repositories);
        const isReached = inferred.ok && leaves?.(found) !== true;
        const failure = isReached ? await forges.failureOf(inferred.repository) : null;
        if (failure === null) {
            kept.candidates.push(found);
        } else {
            kept.excluded.push(excludedTask(found.task, setAsideFor(failure, found === met)));
        }
    }
    return kept;
};

/** The step's data with each failure of the run and how many tasks it set aside. */
export const withForgeFailures = (data: SelectData, met: readonly ForgeFailure[]): SelectData => {
    if (met.length === 0) {
        return data;
    }
    const forgeFailures = met.map((failure) => {
        const { forge, cause, reason } = failure;
        const repository = repositoryOf(failure);
        const count = data.excluded.filter(
            (task) => task.failure?.forge === forge && task.failure.repository === repository,
        ).length;
        return { forge, repository, cause, reason, count };
    });
    return { ...data, forgeFailures };
};

/** A merge check that can also say what sets the task aside, so its error does not end the step. */
export type MergeLookup = (
    task: TaskRef,
) => Promise<
    | { ok: true; value: MergeVerdict | null }
    | { ok: false; error: string; setAside?: ExclusionVerdict }
>;

const supported = async (forges: Forges, directory: string): Promise<RepositoryPrerequisites> =>
    forgeSupport(forges, "ready-to-merge", directory);

const lookupSetAside = async (
    forges: Forges,
    directory: string,
): Promise<ExclusionVerdict | null> => {
    const held = await supported(forges, directory);
    return held.ok || held.unreadable === true
        ? failedRead(forges.failureOf, directory)
        : { reason: "repository-prerequisites", detail: held.reason };
};

/**
 * `checkWith` makes the check on a factory, which tells the directory that the lookup reads: that of
 * the attempt's record. The support of its forge is asked here because a closed task, whose
 * repository is not inferred, meets no other check.
 */
export const mergeLookup =
    (
        checkWith: (pullRequests: PullRequestsFactory) => MergeCheck,
        pullRequests: PullRequestsFactory,
        forges: Forges,
    ): MergeLookup =>
    async (task) => {
        const read: string[] = [];
        const found = await checkWith((directory) => {
            read.push(directory);
            const port = pullRequests(directory);
            const findAny = async (branch: string): ReturnType<PullRequests["findAny"]> => {
                const held = await supported(forges, directory);
                return held.ok ? port.findAny(branch) : { ok: false as const, error: held.reason };
            };
            return { ...port, findAny };
        })(task);
        const [directory] = read;
        if (directory === undefined || found.ok) {
            return found;
        }
        const verdict = await lookupSetAside(forges, directory);
        return verdict === null ? found : { ...found, setAside: verdict };
    };
