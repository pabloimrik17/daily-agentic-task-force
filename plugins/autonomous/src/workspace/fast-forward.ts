// What keeps a worktree from being fast-forwarded (spec task-branch, "A branch behind GitHub with
// uncommitted work is refused"). Reading it first excludes one task instead of failing the launch.
// Git would not refuse all of it: any change that `git status` shows is refused on purpose, also one
// that the merge would leave alone, and Git deletes a directory of a submodule where it writes a
// file.

import { lstat, readdir } from "node:fs/promises";
import { join, relative } from "node:path";

import type { Exec } from "../exec.ts";
import { sleep } from "../loop/signals.ts";
import { gitOutput, ifPresent } from "./worktrees.ts";

const SHOWN = 5;

function shown(files: readonly string[]): string {
    const more = files.length > SHOWN ? ` and ${files.length - SHOWN} more` : "";
    return `${files.slice(0, SHOWN).join(", ")}${more}`;
}

const paths = (output: string) => output.split("\0").filter((path) => path !== "");

const LOCKED =
    "has a locked index; wait for the Git command that uses it, or remove its index.lock if none is running";

const IN_THE_WAY: readonly [file: string, obstacle: string][] = [
    ["MERGE_HEAD", "has an unfinished merge; finish or abort it there"],
    ["CHERRY_PICK_HEAD", "has an unfinished cherry-pick; finish or abort it there"],
    ["index.lock", LOCKED],
];

// `git status`, as an editor or a shell prompt runs it, locks the index for some milliseconds.
const LOCK_READS = 5;
const LOCK_PAUSE_MS = 100;

async function foundIn(gitDir: string): Promise<string | null> {
    for (const [name, obstacle] of IN_THE_WAY) {
        if ((await ifPresent(lstat(join(gitDir, name)))) !== null) {
            return obstacle;
        }
    }
    return null;
}

// Every file is read again after a lock: the command that held it may have left a merge unfinished.
async function unfinished(git: Exec, worktree: string): Promise<string | null> {
    const args = ["rev-parse", "--path-format=absolute", "--git-dir"];
    const gitDir = (await gitOutput(git, worktree, args)).trim();
    let found = await foundIn(gitDir);
    for (let reads = 1; found === LOCKED && reads < LOCK_READS; reads += 1) {
        await sleep(LOCK_PAUSE_MS);
        found = await foundIn(gitDir);
    }
    return found;
}

async function changesIn(
    git: Exec,
    directory: string,
    options: readonly string[] = [],
): Promise<string[]> {
    const status = await gitOutput(git, directory, [
        "status",
        "--porcelain=v1",
        "-z",
        "--no-renames",
        "--untracked-files=all",
        "--ignore-submodules=none",
        ...options,
    ]);
    return paths(status).map((entry) => entry.slice(3));
}

async function uncommitted(git: Exec, worktree: string): Promise<string | null> {
    const files = await changesIn(git, worktree);
    return files.length === 0
        ? null
        : `has uncommitted changes to ${shown(files)}; remove them, or commit them and rebase onto GitHub's branch`;
}

interface Commits {
    from: string;
    to: string;
}

async function addedPaths(
    git: Exec,
    worktree: string,
    { from, to }: Commits,
    options: readonly string[] = [],
): Promise<string[]> {
    const diff = ["diff", "--name-only", "-z", "--no-renames", "--diff-filter=A", ...options];
    return paths(await gitOutput(git, worktree, [...diff, from, to]));
}

interface Occupant {
    path: string;
    isDirectory: boolean;
}

// Every directory on the way to `path`, outermost first, and `path` itself.
const prefixesOf = (path: string) =>
    path.split("/").map((_, index, parts) => parts.slice(0, index + 1).join("/"));

const parentsOf = (path: string) => prefixesOf(path).slice(0, -1);

// What sits on disk where `path` goes: a file or a link at one of its parents, or anything at the
// path itself.
async function occupantOf(worktree: string, path: string): Promise<Occupant | null> {
    for (const prefix of prefixesOf(path)) {
        const found = await ifPresent(lstat(join(worktree, prefix)));
        if (found === null) {
            return null;
        }
        if (!found.isDirectory()) {
            return { path: prefix, isDirectory: false };
        }
    }
    return { path, isDirectory: true };
}

async function occupantsOf(worktree: string, added: readonly string[]): Promise<Occupant[]> {
    const occupants = new Map<string, Occupant>();
    for (const path of added) {
        const occupant = await occupantOf(worktree, path);
        if (occupant !== null) {
            occupants.set(occupant.path, occupant);
        }
    }
    return [...occupants.values()];
}

// `icase`, because the disk may not tell `Notes.md` from `notes.md`.
async function listed(
    git: Exec,
    worktree: string,
    options: readonly string[],
    asked: Iterable<string>,
): Promise<string[]> {
    const pathspecs = [...asked].map((path) => `:(literal,icase)${path}`);
    return paths(
        await gitOutput(git, worktree, ["ls-files", ...options, "-z", "--", ...pathspecs]),
    );
}

// The outermost directory with a `.git` that holds `path`, in a list; Git may not take it for a
// repository.
async function dotGitAbove(worktree: string, path: string): Promise<string[]> {
    for (const prefix of parentsOf(path)) {
        if ((await ifPresent(lstat(join(worktree, prefix, ".git")))) !== null) {
            return [prefix];
        }
    }
    return [];
}

async function isSet(git: Exec, worktree: string, name: string): Promise<boolean> {
    const args = ["config", "--type=bool", "--default=false", "--get", name];
    return (await gitOutput(git, worktree, args)).trim() === "true";
}

const isSparse = (git: Exec, worktree: string) => isSet(git, worktree, "core.sparseCheckout");

const inTheWay = (files: readonly string[]) =>
    `has ignored files where the missing commits add theirs: ${shown(files)}; move or remove them`;

// Without only the file, or without its directory, the submodule is modified, which is refused too.
const submoduleInTheWay = (files: readonly string[], submodules: ReadonlySet<string>) =>
    `has submodule files where the missing commits add theirs: ${shown(files)}; save what you need, commits included, then empty these directories, .git included, without removing them: ${shown([...submodules])}`;

// In a sparse checkout the merge can overwrite a file inside another repository, and delete a
// directory where it writes a file. Outside the checkout it writes nothing.
async function overwritten(git: Exec, worktree: string, commits: Commits): Promise<Occupant[]> {
    const files = await written(git, worktree, await addedPaths(git, worktree, commits));
    const lost: Occupant[] = [];
    for (const occupant of await occupantsOf(worktree, files)) {
        const { path, isDirectory } = occupant;
        if (!isDirectory || (await filesUnder(join(worktree, path))).length > 0) {
            lost.push(occupant);
        }
    }
    return lost;
}

// `ls-files --others` lists nothing inside another repository. The merge refuses a file there; it
// refuses a directory, even an empty one, only in an untracked repository and where a file goes.
// In a sparse checkout the tracked files of a submodule are not checked; `replaced` sees the others.
async function hidden(
    git: Exec,
    worktree: string,
    commits: Commits,
    occupants: readonly Occupant[],
): Promise<string | null> {
    const above = await Promise.all(occupants.map(({ path }) => dotGitAbove(worktree, path)));
    const asked = new Set(above.flat());
    if (asked.size === 0) {
        return null;
    }
    const sparse = await isSparse(git, worktree);
    const reached = sparse ? await overwritten(git, worktree, commits) : occupants;
    // Git lists an untracked repository as `name/`, a submodule as `name`, and the files of a
    // directory that it does not take for a repository.
    const listing = await listed(git, worktree, ["--cached", "--others"], asked);
    const known = new Set(listing.map((path) => path.toLowerCase()));
    const isUntracked = (name: string) => known.has(`${name.toLowerCase()}/`);
    const isSubmodule = (name: string) => known.has(name.toLowerCase());
    const outermost = ({ path }: Occupant) =>
        parentsOf(path).find((name) => isUntracked(name) || isSubmodule(name)) ?? "";
    const files = new Set(await addedPaths(git, worktree, commits, ["--ignore-submodules=all"]));
    const inUntracked = reached.filter(
        (occupant) =>
            isUntracked(outermost(occupant)) && (!occupant.isDirectory || files.has(occupant.path)),
    );
    if (inUntracked.length > 0) {
        return inTheWay(inUntracked.map(({ path }) => path));
    }
    if (sparse) {
        return null;
    }
    const inSubmodule = occupants.filter(
        (occupant) => isSubmodule(outermost(occupant)) && !occupant.isDirectory,
    );
    return inSubmodule.length === 0
        ? null
        : submoduleInTheWay(
              inSubmodule.map(({ path }) => path),
              new Set(inSubmodule.map(outermost)),
          );
}

// With a clean status, an untracked file is an ignored one. A tracked one on the way is a path that
// the missing commits remove.
async function ignored(git: Exec, worktree: string, commits: Commits): Promise<string | null> {
    const occupants = await occupantsOf(worktree, await addedPaths(git, worktree, commits));
    if (occupants.length === 0) {
        return null;
    }
    const occupied = occupants.map(({ path }) => path);
    const files = await listed(git, worktree, ["--others"], occupied);
    return files.length === 0 ? hidden(git, worktree, commits, occupants) : inTheWay(files);
}

// The setting is not enough: Git drops cone mode when one pattern, edited by hand, is no cone pattern,
// and says so only in a translated warning. It then lists the patterns as they are, not directories.
// Without patterns both lists are empty, and Git stays in cone mode.
async function matchesAsCone(git: Exec, worktree: string): Promise<boolean> {
    // Git takes unset for cone mode, but patterns written by hand can be there without the setting.
    if (!(await isSet(git, worktree, "core.sparseCheckoutCone"))) {
        return false;
    }
    const list = ["sparse-checkout", "list"];
    const listing = await git(["-C", worktree, ...list]);
    const patterns = await git(["-C", worktree, "-c", "core.sparseCheckoutCone=false", ...list]);
    if (!listing.ok || !patterns.ok) {
        return false;
    }
    return patterns.stdout === "" || listing.stdout !== patterns.stdout;
}

// In a sparse checkout the merge writes only the files that its patterns include. Where a directory is
// now, it matches the path as a directory, which `check-rules` cannot be asked: without cone mode
// every such file counts, also one that Git leaves out. Without patterns to read it writes them all.
async function written(git: Exec, worktree: string, files: string[]): Promise<string[]> {
    if (!(await isSparse(git, worktree))) {
        return files;
    }
    const args = ["-C", worktree, "sparse-checkout", "check-rules", "-z"];
    const isCone = await matchesAsCone(git, worktree);
    const onDirectories: string[] = [];
    const asked: string[] = [];
    for (const file of files) {
        const found = await ifPresent(lstat(join(worktree, file)));
        const isDirectory = found?.isDirectory() === true;
        if (isDirectory && !isCone) {
            onDirectories.push(file);
        } else {
            asked.push(isDirectory ? `${file}\0${file}/\0` : `${file}\0`);
        }
    }
    const included = await git(args, asked.join(""));
    return included.ok
        ? [...onDirectories, ...paths(included.stdout).map((path) => path.replace(/\/$/, ""))]
        : files;
}

async function submodulesIn(git: Exec, directory: string): Promise<string[]> {
    const entries = await listed(git, directory, ["--stage"], []);
    return entries
        .filter((entry) => entry.startsWith("160000 "))
        .map((entry) => entry.slice(entry.indexOf("\t") + 1));
}

// A `.git` directory counts as one file.
async function filesUnder(directory: string): Promise<string[]> {
    const entries = (await ifPresent(readdir(directory, { withFileTypes: true }))) ?? [];
    const files = entries.map(async (entry) => {
        const path = join(directory, entry.name);
        return entry.isDirectory() && entry.name !== ".git" ? filesUnder(path) : [path];
    });
    return (await Promise.all(files)).flat();
}

// What only the directory of a submodule holds, those inside it included. A `.git` directory is its
// repository, with all that is only there; a `.git` file points to one elsewhere, which stays.
async function onlyIn(git: Exec, submodule: string): Promise<string[]> {
    const dotGit = await ifPresent(lstat(join(submodule, ".git")));
    if (dotGit === null) {
        return filesUnder(submodule); // not populated
    }
    const changed = await changesIn(git, submodule, ["--ignored"]);
    const changes = changed.map((path) => join(submodule, path));
    const isRepository = (path: string) => path.endsWith("/"); // how Git lists one that is no submodule
    const inside = await Promise.all([
        ...changes.filter(isRepository).map(filesUnder),
        ...(await submodulesIn(git, submodule)).map((inner) => onlyIn(git, join(submodule, inner))),
    ]);
    return [
        ...(dotGit.isDirectory() ? [join(submodule, ".git")] : []),
        ...changes.filter((path) => !isRepository(path)),
        ...inside.flat(),
    ];
}

// The disk may not tell `Lib` from `lib`.
const isWithin = (path: string, directory: string) =>
    `${path}/`.toLowerCase().startsWith(`${directory}/`.toLowerCase());

// Where the merge writes a file or a link, it deletes a directory without a word when it is a
// submodule, holds one or is inside one.
async function replaced(git: Exec, worktree: string, commits: Commits): Promise<string | null> {
    const submodules = await submodulesIn(git, worktree);
    if (submodules.length === 0) {
        return null;
    }
    const options = ["--diff-filter=T", "--ignore-submodules=all"]; // T besides A
    const files = await addedPaths(git, worktree, commits, options);
    const occupants = await occupantsOf(worktree, await written(git, worktree, files));
    const lost: string[] = [];
    const holders = new Set<string>();
    for (const submodule of submodules) {
        const near = occupants.filter(
            ({ path }) => isWithin(submodule, path) || isWithin(path, submodule),
        );
        const held = near.length === 0 ? [] : await onlyIn(git, join(worktree, submodule));
        for (const file of held.map((path) => relative(worktree, path))) {
            if (near.some(({ path }) => isWithin(file, path))) {
                lost.push(file);
                holders.add(submodule);
            }
        }
    }
    return lost.length === 0 ? null : submoduleInTheWay(lost, holders);
}

// The problem and what to do about it, or null when no obstacle was seen.
export async function forwardObstacle(
    git: Exec,
    worktree: string,
    commits: Commits,
): Promise<string | null> {
    return (
        (await unfinished(git, worktree)) ??
        (await uncommitted(git, worktree)) ??
        (await ignored(git, worktree, commits)) ??
        (await replaced(git, worktree, commits))
    );
}
