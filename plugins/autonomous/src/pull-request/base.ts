// The base branch of a task's branch: the one its open pull request targets, or the repository's
// default branch when it has none. A failed read or fetch is reported and never replaced by the
// default branch, which would count work of other branches as the task's.

import type { Exec } from "../exec.ts";
import { sleep, type Wait } from "../loop/signals.ts";
import type { Result } from "../result.ts";
import type { PullRequest, PullRequests } from "./port.ts";

type BaseReads = Pick<PullRequests, "find" | "state" | "defaultBranch">;

interface BaseBranch {
    name: string;
    pullRequest: PullRequest | null; // the open one, which targets `name`
}

const defaultBase = async (pullRequests: BaseReads): Promise<Result<BaseBranch>> => {
    const name = await pullRequests.defaultBranch();
    return name.ok ? { ok: true, value: { name: name.value, pullRequest: null } } : name;
};

const findBase = async (pullRequests: BaseReads, branch: string): Promise<Result<BaseBranch>> => {
    const found = await pullRequests.find(branch);
    if (!found.ok) {
        return found;
    }
    if (found.value === null) {
        return defaultBase(pullRequests);
    }
    const state = await pullRequests.state(found.value.number);
    if (!state.ok) {
        return state;
    }
    // No longer open: it was closed or merged between the two reads, and counts as none.
    return state.value.state === "OPEN"
        ? { ok: true, value: { name: state.value.base, pullRequest: found.value } }
        : defaultBase(pullRequests);
};

// Its errors, as those of the functions below, are complete, so a caller adds no context to them;
// the review team only appends its hint to give `--base`.
export const readBase = async (
    pullRequests: BaseReads,
    branch: string,
): Promise<Result<BaseBranch>> => {
    const base = await findBase(pullRequests, branch);
    return base.ok
        ? base
        : { ok: false, error: `cannot read the base branch of ${branch}: ${base.error}` };
};

const FIRST_RETRY_DELAY_MS = 1000;
const SECOND_RETRY_DELAY_MS = 2000;

// The refspec is explicit because `git fetch origin <name>` updates `origin/<name>` only when the
// clone's configured refspec covers it, which a single-branch clone's does not.
export const fetchBranches = async (
    git: Exec,
    directory: string,
    names: readonly string[],
    wait: Wait = sleep, // tests pass one that does not sleep
): Promise<Result<void>> => {
    const refspecs = names.map((name) => `+refs/heads/${name}:refs/remotes/origin/${name}`);
    const fetch: () => ReturnType<Exec> = async () =>
        git(["-C", directory, "fetch", "origin", ...refspecs]);
    let fetched = await fetch();
    // Worktrees share the remote-tracking refs, so another one's fetch can hold a ref's lock a while.
    for (const delay of [FIRST_RETRY_DELAY_MS, SECOND_RETRY_DELAY_MS]) {
        if (fetched.ok || !fetched.error.includes("cannot lock ref")) {
            break;
        }
        await wait(delay);
        fetched = await fetch();
    }
    return fetched.ok
        ? { ok: true, value: undefined }
        : {
              ok: false,
              error: `cannot fetch ${names.join(" and ")} from origin: ${fetched.error}`,
          };
};

// The base to compare with as `origin/<name>`, already fetched.
export const fetchedBase = async (
    pullRequests: BaseReads,
    git: Exec,
    directory: string,
    branch: string,
): Promise<Result<BaseBranch>> => {
    const base = await readBase(pullRequests, branch);
    if (!base.ok) {
        return base;
    }
    const fetched = await fetchBranches(git, directory, [base.value.name]);
    return fetched.ok ? base : fetched;
};
