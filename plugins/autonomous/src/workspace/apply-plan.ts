// Brings the task's branch to the commit that its reading found, and checks that a worktree is there
// (spec task-branch, "Preparation ends at the expected commit"). Git may refuse what the reading
// allowed, because the branch or its worktree changed since; nothing is forced.

import type { Exec } from "../exec.ts";
import type { Result } from "../result.ts";
import type { BranchPlan } from "./branch.ts";

const DONE: Result<void> = { ok: true, value: undefined };

async function run(git: Exec, commands: readonly string[][]): Promise<Result<void>> {
    for (const command of commands) {
        const done = await git(command);
        if (!done.ok) {
            return done;
        }
    }
    return DONE;
}

// That the worktree is on the branch and, with a `commit`, at that commit.
export async function checkWorktree(
    git: Exec,
    path: string,
    branch: string,
    commit: string | null,
): Promise<Result<void>> {
    // The commit, then the full name of the branch, which is `HEAD` when it is detached.
    const head = await git(["-C", path, "rev-parse", "HEAD", "--symbolic-full-name", "HEAD"]);
    if (!head.ok) {
        return { ok: false, error: `reading the commit of the worktree ${path}: ${head.error}` };
    }
    const [found = "", on = ""] = head.stdout.trim().split("\n");
    if (on !== `refs/heads/${branch}`) {
        const where =
            on === "HEAD" ? `detached at ${found}` : `on ${on.slice("refs/heads/".length)}`;
        const expected = commit === null ? branch : `${branch} at ${commit}`;
        return { ok: false, error: `the worktree ${path} is ${where}, not on ${expected}` };
    }
    return commit === null || found === commit
        ? DONE
        : {
              ok: false,
              error: `the branch ${branch} is at ${found} in ${path}, not at the expected ${commit}: it moved after it was read`,
          };
}

// The upstream first: without it a branch would be taken for a complete one by the next launch,
// while the settings of a branch that does not exist are only written again. No `--track`, which a
// single-branch clone refuses.
async function track(
    git: Exec,
    repository: string,
    branch: string,
    commit: string,
): Promise<Result<void>> {
    const set = ["-C", repository, "config", "--replace-all"];
    const created = await run(git, [
        [...set, `branch.${branch}.remote`, "origin"],
        [...set, `branch.${branch}.merge`, `refs/heads/${branch}`],
        ["-C", repository, "branch", "--no-track", branch, commit],
    ]);
    return created.ok
        ? created
        : { ok: false, error: `creating the branch ${branch} at ${commit}: ${created.error}` };
}

const MERGE = ["merge", "--ff-only", "--no-autostash", "--no-overwrite-ignore"];

async function mergeInWorktree(
    git: Exec,
    worktree: string,
    branch: string,
    commit: string,
): Promise<Result<void>> {
    const merged = await run(git, [["-C", worktree, ...MERGE, commit]]);
    if (merged.ok) {
        return merged;
    }
    // Git runs the `post-merge` hook once the merge is complete, so a time-out there leaves nothing
    // undone. The hook is not stopped with Git and may still run when the session starts.
    const reached = await checkWorktree(git, worktree, branch, commit);
    return reached.ok ? reached : merged;
}

async function fastForward(
    git: Exec,
    repository: string,
    branch: string,
    { commit, worktree }: Extract<BranchPlan, { action: "fast-forward" }>,
): Promise<Result<void>> {
    if (worktree !== null) {
        // The merge would move whatever branch is checked out there now.
        const held = await checkWorktree(git, worktree, branch, null);
        if (!held.ok) {
            const error = `fast-forwarding the branch ${branch} to ${commit}: ${held.error}`;
            return { ok: false, error };
        }
    }
    const moved =
        worktree === null
            ? await run(git, [
                  ["-C", repository, "fetch", "--no-prune", ".", `${commit}:refs/heads/${branch}`],
              ])
            : await mergeInWorktree(git, worktree, branch, commit);
    if (moved.ok) {
        return moved;
    }
    const tip = await git(["-C", repository, "rev-parse", "--verify", `refs/heads/${branch}`]);
    const from = tip.ok ? `, now at ${tip.stdout.trim()},` : "";
    return {
        ok: false,
        error: `fast-forwarding the branch ${branch}${from} to ${commit}: ${moved.error}`,
    };
}

// What the branch needs before a worktree is made for it. `create` is left to the worktree's tool.
export function applyPlan(
    git: Exec,
    repository: string,
    branch: string,
    plan: BranchPlan,
): Promise<Result<void>> {
    switch (plan.action) {
        case "track":
            return track(git, repository, branch, plan.commit);
        case "fast-forward":
            return fastForward(git, repository, branch, plan);
        case "create":
        case "use":
            return Promise.resolve(DONE);
    }
}
