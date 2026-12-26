import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import type { Exec, ExecResult } from "../exec.ts";
import {
    changeFiles,
    gitSync,
    isolatedGit,
    repositoryAdding,
    type TemporaryDirectories,
} from "../stages/test-fixtures.ts";

async function read(directory: string, ...args: string[]): Promise<string> {
    const run = await isolatedGit(["-C", directory, ...args]);
    if (!run.ok) {
        throw new Error(run.error);
    }
    return run.stdout.trim();
}

export const commitAt = (directory: string, ref: string) => read(directory, "rev-parse", ref);

function commitFiles(directory: string, files: readonly string[], message: string): void {
    for (const file of files) {
        const path = join(directory, file);
        mkdirSync(dirname(path), { recursive: true });
        writeFileSync(path, "x\n");
        gitSync(["-C", directory, "add", file]);
    }
    gitSync(["-C", directory, "commit", "-m", message]);
}

interface Clones {
    root: string; // the workspace root, holding only `here`
    here: string; // this machine's clone
    elsewhere: string; // the clone of the machine that pushed the branch, checked out on it
}

// Two clones of one bare origin. `elsewhere` pushed `branch`, which adds the OpenSpec change
// `change` on top of a `main` that gained another change; `here` was cloned before both pushes
// and has not fetched since, so it knows nothing of the branch and its `origin/main` is old.
export function clonesOf(
    dirs: TemporaryDirectories,
    { name, branch, change }: { name: string; branch: string; change: string },
): Clones {
    const origin = dirs.make("origin");
    const root = dirs.make("root");
    const here = join(root, name);
    const elsewhere = repositoryAdding(
        { directory: dirs.make("elsewhere"), origin, branch },
        changeFiles(change),
    );
    gitSync(["clone", origin, here]);
    gitSync(["-C", elsewhere, "checkout", "main"]);
    commitFiles(elsewhere, changeFiles("newer-on-main"), "newer main");
    gitSync(["-C", elsewhere, "push", "origin", "main"]);
    gitSync(["-C", elsewhere, "checkout", branch]);
    gitSync(["-C", elsewhere, "merge", "--no-edit", "main"]);
    gitSync(["-C", elsewhere, "push", "-u", "origin", branch]);
    return { root, here, elsewhere };
}

async function holderOf(repository: string, branch: string): Promise<string | null> {
    const listing = await read(repository, "worktree", "list", "--porcelain");
    const held = listing
        .split("\n\n")
        .map((block) => block.split("\n"))
        .find((fields) => fields.includes(`branch refs/heads/${branch}`));
    return held?.[0]?.slice("worktree ".length) ?? null;
}

async function addWorktree(
    repository: string,
    { branch, path, create }: { branch: string; path: string; create: boolean },
): Promise<ExecResult> {
    const add = ["-C", repository, "worktree", "add"];
    if (create) {
        return isolatedGit([...add, "-b", branch, path, "main"]);
    }
    const local = ["rev-parse", "--verify", "--quiet", `refs/heads/${branch}`];
    const found = await isolatedGit(["-C", repository, ...local]);
    return found.ok
        ? isolatedGit([...add, path, branch])
        : { ok: false, error: `wt failed: No branch named ${branch}` };
}

// `wt switch` of worktrunk 0.83.0 over real git, with every worktree in `worktrees`. `--create`
// starts the branch at the local default branch even when origin has it, and "created" is the action
// of any new worktree. Without `--create` a branch that is only on origin is refused, where the real
// one would create it: no test may pass on wt's guess of the remote.
export function gitWorktrunk(worktrees: string): Exec {
    return async (args) => {
        const [, repository = "", command, ...rest] = args;
        const branch = rest.find((arg) => !arg.startsWith("--"));
        if (command !== "switch" || branch === undefined) {
            return { ok: false, error: `wt ${args.join(" ")} was not expected` };
        }
        const answer = (action: string, path: string): ExecResult => ({
            ok: true,
            stdout: JSON.stringify({ action, branch, path }),
        });
        const create = rest.includes("--create");
        const holder = create ? null : await holderOf(repository, branch);
        if (holder !== null) {
            return answer("existing", holder);
        }
        const path = join(worktrees, branch.replaceAll("/", "-"));
        const added = await addWorktree(repository, { branch, path, create });
        return added.ok ? answer("created", path) : added;
    };
}
