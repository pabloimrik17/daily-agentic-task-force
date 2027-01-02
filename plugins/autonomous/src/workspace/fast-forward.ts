// What keeps a worktree from being fast-forwarded (spec task-branch, "A branch behind GitHub with
// uncommitted work is refused"). Reading it first excludes one task instead of failing the launch.
// Git would not refuse all of it: any change that `git status` shows is refused on purpose, also one
// that the merge would leave alone, and Git deletes a directory of a submodule where it writes a
// file.

import { lstat, readdir } from "node:fs/promises";
import { join, relative } from "node:path";

import type { Exec } from "../exec.ts";
import { sleep } from "../loop/signals.ts";
import { GIT_NAMES, type Names, namesUnder } from "./disk-names.ts";
import { gitOutput, ifPresent, TIMED_OUT } from "./worktrees.ts";

const SHOWN = 5;

export function shown(names: readonly string[]): string {
    const more = names.length > SHOWN ? ` and ${names.length - SHOWN} more` : "";
    return `${names.slice(0, SHOWN).join(", ")}${more}`;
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

interface Reading extends Commits {
    names: Names;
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

// A path in two spellings. Only the first one opens it: the other can be too long for the system.
interface Place {
    path: string; // as Git has it, in the missing commits or in the index
    onDisk: string;
}

interface Found {
    path: string;
    isDirectory: boolean;
}

type Occupant = Found & Place;

const NOWHERE: Place = { path: "", onDisk: "" };

// Every directory on the way to `path`, outermost first, and `path` itself.
const prefixesOf = (path: string) =>
    path.split("/").map((_, index, parts) => parts.slice(0, index + 1).join("/"));

function parentsOf({ path, onDisk }: Place): Place[] {
    const spelled = prefixesOf(onDisk);
    return prefixesOf(path)
        .map((prefix, index) => ({ path: prefix, onDisk: spelled[index] ?? prefix }))
        .slice(0, -1);
}

// What sits on disk where `path` goes: a file or a link at one of its parents, or anything at the
// path itself.
async function occupantOf(worktree: string, path: string): Promise<Found | null> {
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

async function occupantsOf(
    worktree: string,
    added: readonly string[],
    { names }: Reading,
): Promise<Occupant[]> {
    const occupants = new Map<string, Found>();
    for (const path of added) {
        const occupant = await occupantOf(worktree, path);
        if (occupant !== null) {
            occupants.set(occupant.path, occupant);
        }
    }
    const spelled = [...occupants.values()].map(async (occupant) =>
        (await names.onDisk(occupant.path)).map((onDisk) => ({ ...occupant, onDisk })),
    );
    return (await Promise.all(spelled)).flat();
}

// `icase`, because the index may spell `Notes.md` where the disk has `notes.md`. It folds only ASCII
// letters, so what is asked is the spelling of the disk.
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

// The outermost directory with a `.git` that holds the occupant, in a list; Git may not take it for a
// repository.
async function dotGitAbove(worktree: string, occupant: Occupant): Promise<Place[]> {
    for (const parent of parentsOf(occupant)) {
        if ((await ifPresent(lstat(join(worktree, parent.path, ".git")))) !== null) {
            return [parent];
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
async function overwritten(git: Exec, worktree: string, reading: Reading): Promise<Occupant[]> {
    const files = await written(git, worktree, await addedPaths(git, worktree, reading));
    const lost: Occupant[] = [];
    for (const occupant of await occupantsOf(worktree, files, reading)) {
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
    reading: Reading,
    occupants: readonly Occupant[],
): Promise<string | null> {
    const above = await Promise.all(occupants.map((occupant) => dotGitAbove(worktree, occupant)));
    // The index can have a submodule in another spelling than the disk.
    const asked = new Set(above.flat().flatMap(({ path, onDisk }) => [path, onDisk]));
    if (asked.size === 0) {
        return null;
    }
    const sparse = await isSparse(git, worktree);
    const reached = sparse ? await overwritten(git, worktree, reading) : occupants;
    // Git lists an untracked repository as `name/`, a submodule as `name`, and the files of a
    // directory that it does not take for a repository.
    const listing = await listed(git, worktree, ["--cached", "--others"], asked);
    const { folded } = reading.names;
    const known = new Set(listing.map(folded));
    const isKnown = ({ path, onDisk }: Place, end: string) =>
        known.has(folded(path) + end) || known.has(folded(onDisk) + end);
    const isUntracked = (place: Place) => isKnown(place, "/");
    const isSubmodule = (place: Place) => isKnown(place, "");
    const outermost = (occupant: Occupant) =>
        parentsOf(occupant).find((place) => isUntracked(place) || isSubmodule(place)) ?? NOWHERE;
    const files = new Set(await addedPaths(git, worktree, reading, ["--ignore-submodules=all"]));
    const inUntracked = reached.filter(
        (occupant) =>
            isUntracked(outermost(occupant)) && (!occupant.isDirectory || files.has(occupant.path)),
    );
    if (inUntracked.length > 0) {
        return inTheWay(inUntracked.map(({ onDisk }) => onDisk));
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
              inSubmodule.map(({ onDisk }) => onDisk),
              new Set(inSubmodule.map((occupant) => outermost(occupant).onDisk)),
          );
}

// With a clean status, an untracked file is an ignored one. A tracked one on the way is a path that
// the missing commits remove.
async function ignored(git: Exec, worktree: string, reading: Reading): Promise<string | null> {
    const added = await addedPaths(git, worktree, reading);
    const occupants = await occupantsOf(worktree, added, reading);
    if (occupants.length === 0) {
        return null;
    }
    const occupied = occupants.map(({ onDisk }) => onDisk);
    const files = await listed(git, worktree, ["--others"], occupied);
    return files.length === 0 ? hidden(git, worktree, reading, occupants) : inTheWay(files);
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

function isWithin(place: Place, directory: Place, { folded }: Names): boolean {
    const startsWith = (path: string, start: string) =>
        folded(`${path}/`).startsWith(folded(`${start}/`));
    return startsWith(place.path, directory.path) || startsWith(place.onDisk, directory.onDisk);
}

// Where the merge writes a file or a link, it deletes a directory without a word when it is a
// submodule, holds one or is inside one.
async function replaced(git: Exec, worktree: string, reading: Reading): Promise<string | null> {
    const submodules = await submodulesIn(git, worktree);
    if (submodules.length === 0) {
        return null;
    }
    const options = ["--diff-filter=T", "--ignore-submodules=all"]; // T besides A
    const files = await addedPaths(git, worktree, reading, options);
    const occupants = await occupantsOf(worktree, await written(git, worktree, files), reading);
    if (occupants.length === 0) {
        return null;
    }
    const { names } = reading;
    const lost: string[] = [];
    const holders = new Set<string>();
    for (const path of submodules) {
        const [onDisk = path] = await names.onDisk(path); // a directory has one name
        const submodule = { path, onDisk };
        const near = occupants.filter(
            (occupant) =>
                isWithin(submodule, occupant, names) || isWithin(occupant, submodule, names),
        );
        const directory = join(worktree, path);
        const held = near.length === 0 ? [] : await onlyIn(git, directory);
        for (const name of held.map((file) => relative(directory, file))) {
            const file = { path: join(path, name), onDisk: join(onDisk, name) };
            if (near.some((occupant) => isWithin(file, occupant, names))) {
                lost.push(file.onDisk);
                holders.add(onDisk);
            }
        }
    }
    return lost.length === 0 ? null : submoduleInTheWay(lost, holders);
}

// A time-out is not worth another wait.
async function orElse<T>(read: () => Promise<T>, next: () => Promise<T>): Promise<T> {
    try {
        return await read();
    } catch (error) {
        if (String(error).includes(TIMED_OUT)) {
            throw error;
        }
        return next();
    }
}

// The problem and what to do about it, or null when no obstacle was seen.
export async function forwardObstacle(
    git: Exec,
    worktree: string,
    commits: Commits,
): Promise<string | null> {
    const obstacle = (await unfinished(git, worktree)) ?? (await uncommitted(git, worktree));
    if (obstacle !== null) {
        return obstacle;
    }
    const read = async (names: Names) => {
        const reading = { ...commits, names };
        return (await ignored(git, worktree, reading)) ?? (await replaced(git, worktree, reading));
    };
    const readByDisk = () => read(namesUnder(worktree));
    // The names on disk can be longer than Git's own, and Git fails when they make a path or a command
    // too long for the system. Its own names then decide alone. They may find less, so a failure that
    // passes must not lead there: the names on disk are tried twice.
    return orElse(readByDisk, () => orElse(readByDisk, () => read(GIT_NAMES)));
}
