// The worktrunk adapter (design D4): `prepare` makes or reuses the worktree of a
// task branch, `release` removes the worktree and keeps the branch. Hooks run as
// the user configured them; hook chatter goes to stderr, so stdout is only JSON.

import { stat } from "node:fs/promises";

import { type Exec, execCommand } from "../exec.ts";
import type { Result } from "../result.ts";
import { applyPlan, checkWorktree } from "./apply-plan.ts";
import { plannedCommit } from "./branch.ts";
import type { WorkspaceManager, WorkspaceManagerFactory } from "./manager.ts";

const WORKSPACE_TIMEOUT_MS = 120_000;

interface Prepared {
    path: string;
    created: boolean;
}

// The actions that reuse an existing worktree.
const REUSED_ACTIONS: readonly unknown[] = ["existing", "already_at"];

// The one JSON object `wt switch --format=json` prints: `path`, and `action`:
// "created" for a new worktree, of a new branch or not (`created_branch` says which), "existing"
// when the branch's worktree is elsewhere, and "already_at" when the branch's worktree is the
// directory wt runs in. wt picks between the last two from the process's working directory, not
// from -C, so a caller inside the branch's worktree gets "already_at" with the same path. Any
// other action is an error.
function parseSwitch(stdout: string): Result<Prepared> {
    let parsed: unknown;
    try {
        parsed = JSON.parse(stdout);
    } catch (error) {
        return {
            ok: false,
            error: `output is not valid JSON: ${(error as Error).message}`,
        };
    }
    const { path, action } = (parsed ?? {}) as { path?: unknown; action?: unknown };
    if (typeof path !== "string" || path === "") {
        return { ok: false, error: "output has no path" };
    }
    if (action !== "created" && !REUSED_ACTIONS.includes(action)) {
        return { ok: false, error: `unexpected action ${JSON.stringify(action)}` };
    }
    return { ok: true, value: { path, created: action === "created" } };
}

async function isDirectory(path: string): Promise<boolean> {
    try {
        return (await stat(path)).isDirectory();
    } catch {
        return false;
    }
}

async function switchTo(
    wt: Exec,
    repository: string,
    branch: string,
    create: boolean,
): Promise<Result<Prepared>> {
    const switched = await wt([
        "-C",
        repository,
        "switch",
        ...(create ? ["--create"] : []),
        branch,
        "--no-cd",
        "--format=json",
    ]);
    if (!switched.ok) {
        return { ok: false, error: switched.error };
    }
    const prepared = parseSwitch(switched.stdout);
    return prepared.ok && !(await isDirectory(prepared.value.path))
        ? { ok: false, error: `path ${prepared.value.path} does not exist` }
        : prepared;
}

export function worktrunkManager(wt: Exec, git: Exec): WorkspaceManager {
    return {
        // The branch is at its commit before wt makes the worktree, so wt's hooks run on it.
        async prepare(repository, branch, plan) {
            const applied = await applyPlan(git, repository, branch, plan);
            if (!applied.ok) {
                return applied;
            }
            const commit = plannedCommit(plan);
            const prepared = await switchTo(wt, repository, branch, plan.action === "create");
            if (!prepared.ok) {
                const target = commit === null ? branch : `${branch}, expected at ${commit}`;
                const error = `wt switch: the branch ${target}: ${prepared.error}`;
                return { ok: false, error, applied: true };
            }
            const checked = await checkWorktree(git, prepared.value.path, branch, commit);
            return checked.ok ? prepared : { ...checked, applied: true };
        },
        async release(repository, branch) {
            // --no-delete-branch: `wt remove` deletes a merged branch otherwise, and a branch is
            // never deleted here. --foreground makes the exit mean the removal is done.
            const removed = await wt([
                "-C",
                repository,
                "remove",
                branch,
                "--no-delete-branch",
                "--foreground",
                "--format=json",
            ]);
            return removed.ok
                ? { ok: true, value: undefined }
                : { ok: false, error: `wt remove: ${removed.error}` };
        },
    };
}

export const worktrunkWorkspace: WorkspaceManagerFactory = () =>
    worktrunkManager(execCommand("wt", WORKSPACE_TIMEOUT_MS), execCommand("git"));
