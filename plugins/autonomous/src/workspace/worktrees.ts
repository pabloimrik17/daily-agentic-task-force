// Which worktree of a repository holds a branch, as Git counts it: the one checked out on it, or a
// detached one in the middle of a rebase or a bisect of it.

import { lstat, readdir, readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";

import type { Exec } from "../exec.ts";
import { shellWord } from "../shell-quote.ts";

const ABSENT = new Set(["ENOENT", "ENOTDIR"]);

// Null for what is not there; any other failure throws.
export async function ifPresent<T>(reading: Promise<T>): Promise<T | null> {
    try {
        return await reading;
    } catch (error) {
        if (ABSENT.has((error as NodeJS.ErrnoException).code ?? "")) {
            return null;
        }
        throw error;
    }
}

export const TIMED_OUT = "git timed out after "; // how `Exec` words its own time limit

// Throws an error that names the command.
export async function gitOutput(
    git: Exec,
    directory: string,
    args: string[],
    input?: string,
): Promise<string> {
    const run = await git(["-C", directory, ...args], input);
    if (!run.ok) {
        const command = `git ${args.map(shellWord).join(" ")}`;
        throw new Error(`cannot run \`${command}\` in ${directory}: ${run.error}`);
    }
    return run.stdout;
}

interface Worktree {
    path: string;
    branch: string | null; // null when it is detached
    locked: boolean;
    prunable: boolean; // its directory is gone; Git does not say so of a locked one
}

function worktreeIn(block: string): Worktree[] {
    const fields = block.split("\0").map((field) => {
        const [name = ""] = field.split(" ", 1);
        return { name, value: field.slice(name.length + 1) };
    });
    const field = (name: string) => fields.find((candidate) => candidate.name === name)?.value;
    const path = field("worktree");
    return path === undefined
        ? []
        : [
              {
                  path,
                  branch: field("branch")?.slice("refs/heads/".length) ?? null,
                  locked: field("locked") !== undefined,
                  prunable: field("prunable") !== undefined,
              },
          ];
}

// The output of `git worktree list --porcelain -z`, whose first worktree is the main one.
export function parseWorktrees(listing: string): Worktree[] {
    return listing.split("\0\0").flatMap(worktreeIn);
}

export interface Holder {
    path: string;
    state: "present" | "gone" | "unlocated" | "rebase" | "bisect"; // only a main one is unlocated
    locked: boolean;
}

async function hasGit(directory: string): Promise<boolean> {
    return (await ifPresent(lstat(join(directory, ".git")))) !== null;
}

async function isGone({ path, prunable }: Pick<Worktree, "path" | "prunable">): Promise<boolean> {
    return prunable || !(await hasGit(path));
}

async function usesGitDir(git: Exec, directory: string, gitDir: string): Promise<boolean> {
    const args = ["rev-parse", "--absolute-git-dir"];
    return (await hasGit(directory)) && (await gitOutput(git, directory, args)).trim() === gitDir;
}

// Git lists the main worktree by its Git directory when that is not `<worktree>/.git`. wt then opens
// the directory that `core.worktree` gives or, without it, the parent of the Git directory.
async function mainWorktree(
    git: Exec,
    repository: string,
    listed: string,
): Promise<{ path: string; state: "present" | "unlocated" }> {
    if (await hasGit(listed)) {
        return { path: listed, state: "present" };
    }
    // With `--git-dir`, Git answers the current directory when there is no `core.worktree`.
    const args = ["--git-dir=.", "rev-parse", "--show-toplevel"];
    const top = (await gitOutput(git, listed, args)).trim();
    const opened = top === listed ? dirname(listed) : top;
    if (await usesGitDir(git, opened, listed)) {
        return { path: opened, state: "present" };
    }
    // The repository may itself be a linked worktree, and then nothing tells where the main one is.
    const known = await usesGitDir(git, repository, listed);
    return { path: known ? repository : listed, state: "unlocated" };
}

// The last one lists the other branches that `git rebase --update-refs` will move.
const REBASE_FILES = [
    "rebase-merge/head-name",
    "rebase-apply/head-name",
    "rebase-merge/update-refs",
];

async function operationIn(gitDir: string, branch: string): Promise<"rebase" | "bisect" | null> {
    const read = async (name: string) =>
        (await ifPresent(readFile(join(gitDir, name), "utf8")))?.trim();
    for (const name of REBASE_FILES) {
        if ((await read(name))?.split("\n").includes(`refs/heads/${branch}`)) {
            return "rebase";
        }
    }
    return (await read("BISECT_START")) === branch ? "bisect" : null;
}

// Read from the repository's own directory, because the worktree in the operation may be gone.
async function operatedHolder(
    git: Exec,
    repository: string,
    branch: string,
    main: string,
): Promise<Holder | null> {
    const args = ["rev-parse", "--path-format=absolute", "--git-common-dir"];
    const common = (await gitOutput(git, repository, args)).trim();
    const linked = (await ifPresent(readdir(join(common, "worktrees")))) ?? [];
    for (const gitDir of [common, ...linked.map((name) => join(common, "worktrees", name))]) {
        const state = await operationIn(gitDir, branch);
        if (state === null) {
            continue;
        }
        const pointer = await ifPresent(readFile(join(gitDir, "gitdir"), "utf8"));
        if (pointer === null) {
            const { path } = await mainWorktree(git, repository, main);
            return { path, state, locked: false };
        }
        const path = dirname(resolve(gitDir, pointer.trim()));
        const gone = await isGone({ path, prunable: false });
        const locked = (await ifPresent(lstat(join(gitDir, "locked")))) !== null;
        return { path, state: gone ? "gone" : state, locked };
    }
    return null;
}

async function worktreesOf(git: Exec, repository: string): Promise<Worktree[]> {
    const args = ["worktree", "list", "--porcelain", "-z"];
    return parseWorktrees(await gitOutput(git, repository, args));
}

// The worktrees whose directory is there, on a branch that `isWanted`. No other one is looked at on
// the disk, which may not let it be read.
export async function attachedWorktrees(
    git: Exec,
    repository: string,
    isWanted: (branch: string) => boolean,
): Promise<{ path: string; branch: string }[]> {
    const attached: { path: string; branch: string }[] = [];
    for (const worktree of await worktreesOf(git, repository)) {
        const { path, branch } = worktree;
        if (branch !== null && isWanted(branch) && !(await isGone(worktree))) {
            attached.push({ path, branch });
        }
    }
    return attached;
}

// Also one whose worktree has since moved to another branch: `git fetch` still refuses to move the
// branch then, although a worktree can be made for it.
export async function openOperation(
    git: Exec,
    repository: string,
    branch: string,
): Promise<Holder | null> {
    const [main] = await worktreesOf(git, repository);
    return main === undefined ? null : operatedHolder(git, repository, branch, main.path);
}

export async function holderOf(
    git: Exec,
    repository: string,
    branch: string,
): Promise<Holder | null> {
    const worktrees = await worktreesOf(git, repository);
    const [main] = worktrees;
    const attached: Holder[] = [];
    for (const worktree of worktrees.filter((candidate) => candidate.branch === branch)) {
        const { path, locked } = worktree;
        attached.push(
            worktree === main
                ? { ...(await mainWorktree(git, repository, path)), locked }
                : { path, locked, state: (await isGone(worktree)) ? "gone" : "present" },
        );
    }
    const held = attached.find(({ state }) => state === "present") ?? attached[0];
    if (held !== undefined) {
        return held;
    }
    return main !== undefined && worktrees.some((candidate) => candidate.branch === null)
        ? operatedHolder(git, repository, branch, main.path)
        : null;
}
