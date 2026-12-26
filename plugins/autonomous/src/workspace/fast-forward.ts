// What keeps a worktree from being fast-forwarded without losing work (spec task-branch, "A branch
// behind GitHub with uncommitted work is refused"). Git refuses the merge itself in each of these
// cases; reading them first excludes one task instead of failing the launch.

import { lstat } from "node:fs/promises";
import { join } from "node:path";

import type { Exec } from "../exec.ts";
import { gitOutput, ifPresent } from "./worktrees.ts";

const SHOWN = 5;

function shown(files: readonly string[]): string {
    const more = files.length > SHOWN ? ` and ${files.length - SHOWN} more` : "";
    return `${files.slice(0, SHOWN).join(", ")}${more}`;
}

const paths = (output: string) => output.split("\0").filter((path) => path !== "");

const IN_THE_WAY: readonly [file: string, obstacle: string][] = [
    ["MERGE_HEAD", "has an unfinished merge; finish or abort it there"],
    ["CHERRY_PICK_HEAD", "has an unfinished cherry-pick; finish or abort it there"],
    [
        "index.lock",
        "has a locked index; wait for the Git command that uses it, or remove its index.lock if none is running",
    ],
];

async function unfinished(git: Exec, worktree: string): Promise<string | null> {
    const args = ["rev-parse", "--path-format=absolute", "--git-dir"];
    const gitDir = (await gitOutput(git, worktree, args)).trim();
    for (const [name, obstacle] of IN_THE_WAY) {
        if ((await ifPresent(lstat(join(gitDir, name)))) !== null) {
            return obstacle;
        }
    }
    return null;
}

async function uncommitted(git: Exec, worktree: string): Promise<string | null> {
    const status = await gitOutput(git, worktree, [
        "status",
        "--porcelain=v1",
        "-z",
        "--no-renames",
        "--untracked-files=all",
        "--ignore-submodules=none",
    ]);
    const files = paths(status).map((entry) => entry.slice(3));
    return files.length === 0
        ? null
        : `has uncommitted changes to ${shown(files)}; remove them, or commit them and rebase onto GitHub's branch`;
}

// What sits on disk where `path` goes: a file or a link at one of its parents, or anything at the
// path itself.
async function occupantOf(worktree: string, path: string): Promise<string | null> {
    const parts = path.split("/");
    for (let depth = 1; depth <= parts.length; depth += 1) {
        const prefix = parts.slice(0, depth).join("/");
        const found = await ifPresent(lstat(join(worktree, prefix)));
        if (found === null) {
            return null;
        }
        if (!found.isDirectory()) {
            return prefix;
        }
    }
    return path;
}

// With a clean status, an untracked file is an ignored one. A tracked one on the way is a path that
// the missing commits remove. `icase`, because the disk may not tell `Notes.md` from `notes.md`.
async function ignored(
    git: Exec,
    worktree: string,
    { from, to }: { from: string; to: string },
): Promise<string | null> {
    const diff = ["diff", "--name-only", "-z", "--no-renames", "--diff-filter=A", from, to];
    const occupants = new Set<string>();
    for (const path of paths(await gitOutput(git, worktree, diff))) {
        const occupant = await occupantOf(worktree, path);
        if (occupant !== null) {
            occupants.add(`:(literal,icase)${occupant}`);
        }
    }
    if (occupants.size === 0) {
        return null;
    }
    const listing = ["ls-files", "--others", "-z", "--", ...occupants];
    const files = paths(await gitOutput(git, worktree, listing));
    return files.length === 0
        ? null
        : `has ignored files where the missing commits add theirs: ${shown(files)}; move or remove them`;
}

// The problem and what to do about it, or null when the fast-forward loses nothing.
export async function forwardObstacle(
    git: Exec,
    worktree: string,
    commits: { from: string; to: string },
): Promise<string | null> {
    return (
        (await unfinished(git, worktree)) ??
        (await uncommitted(git, worktree)) ??
        (await ignored(git, worktree, commits))
    );
}
