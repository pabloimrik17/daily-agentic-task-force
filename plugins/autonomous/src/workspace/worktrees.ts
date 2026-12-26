// Which worktree of a repository holds a branch, as Git counts it: the one checked out on it, or a
// detached one in the middle of a rebase or a bisect of it.

import { lstat, readdir, readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";

import type { Exec } from "../exec.ts";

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

// Throws an error that names the command.
export async function gitOutput(git: Exec, directory: string, args: string[]): Promise<string> {
    const run = await git(["-C", directory, ...args]);
    if (!run.ok) {
        throw new Error(`cannot run \`git ${args.join(" ")}\` in ${directory}: ${run.error}`);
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
    state: "present" | "gone" | "rebase" | "bisect";
    locked: boolean;
}

async function isGone({ path, prunable }: Pick<Worktree, "path" | "prunable">): Promise<boolean> {
    return prunable || (await ifPresent(lstat(join(path, ".git")))) === null;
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
        const path = pointer === null ? main : dirname(resolve(gitDir, pointer.trim()));
        const gone = await isGone({ path, prunable: false });
        const locked = (await ifPresent(lstat(join(gitDir, "locked")))) !== null;
        return { path, state: gone ? "gone" : state, locked };
    }
    return null;
}

export async function holderOf(
    git: Exec,
    repository: string,
    branch: string,
): Promise<Holder | null> {
    const args = ["worktree", "list", "--porcelain", "-z"];
    const worktrees = parseWorktrees(await gitOutput(git, repository, args));
    const attached: Holder[] = [];
    for (const worktree of worktrees.filter((candidate) => candidate.branch === branch)) {
        const { path, locked } = worktree;
        attached.push({ path, locked, state: (await isGone(worktree)) ? "gone" : "present" });
    }
    const held = attached.find(({ state }) => state === "present") ?? attached[0];
    if (held !== undefined) {
        return held;
    }
    const [main] = worktrees;
    return main !== undefined && worktrees.some((candidate) => candidate.branch === null)
        ? operatedHolder(git, repository, branch, main.path)
        : null;
}
