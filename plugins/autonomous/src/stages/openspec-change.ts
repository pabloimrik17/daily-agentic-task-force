// Finds the OpenSpec change a branch adds, with git alone: the pull request's
// file list from `gh` is capped, and git sees the same diff without the cap.

import type { Exec } from "../exec.ts";
import type { ReadResult, StageEnv } from "./stage.ts";

export interface ChangeLookup {
    directory: string; // where git runs, passed as `git -C <directory>`
    base: string; // the repository's default branch, compared as `origin/<base>`
    ref: string; // the branch tip to inspect: a branch name or `HEAD`
}

const CHANGES_DIR = "openspec/changes/";

export interface BranchChange {
    name: string;
    archived: boolean; // it sits under `openspec/changes/archive/`
    dir: string; // repository-relative directory of the change, under the archive when archived
    unchecked: string[]; // the text of each unchecked task of its tasks.md, in order
}

function changeNames(paths: string): string[] {
    const names = new Set<string>();
    for (const path of paths.split("\n")) {
        if (!path.startsWith(CHANGES_DIR)) {
            continue;
        }
        const [name, ...rest] = path.slice(CHANGES_DIR.length).split("/");
        if (name !== undefined && name !== "" && name !== "archive" && rest.length > 0) {
            names.add(name);
        }
    }
    return [...names].sort();
}

export async function findBranchChange(
    git: Exec,
    lookup: ChangeLookup,
): Promise<ReadResult<string>> {
    const { directory, base, ref } = lookup;
    const mergeBase = await git(["-C", directory, "merge-base", `origin/${base}`, ref]);
    if (!mergeBase.ok) {
        return {
            ok: false,
            error: `finding the merge base of ${ref} and origin/${base}: ${mergeBase.error}`,
            unreadable: true,
        };
    }
    const added = await git([
        "-C",
        directory,
        "diff",
        "--name-only",
        "--no-renames",
        "--diff-filter=A",
        mergeBase.stdout.trim(),
        ref,
        "--",
        CHANGES_DIR,
    ]);
    if (!added.ok) {
        return {
            ok: false,
            error: `listing the files ${ref} adds under ${CHANGES_DIR}: ${added.error}`,
            unreadable: true,
        };
    }
    const names = changeNames(added.stdout);
    const [only] = names;
    if (names.length === 1 && only !== undefined) {
        return { ok: true, value: only };
    }
    if (names.length === 0) {
        return {
            ok: false,
            error: `${ref} adds no OpenSpec change under ${CHANGES_DIR} compared with origin/${base}`,
        };
    }
    return {
        ok: false,
        error: `${ref} adds more than one OpenSpec change compared with origin/${base}: ${names.join(", ")}`,
    };
}

// An archived change's directory is dated by `openspec archive`.
const ARCHIVED = /^openspec\/changes\/archive\/(\d{4}-\d{2}-\d{2}-([^/]+))\/(.+)$/;
const ACTIVE = /^openspec\/changes\/([^/]+)\/(.+)$/;

interface AddedChange {
    name: string;
    archived: boolean;
    dir: string; // repository-relative
}

function addedFile(path: string): AddedChange | null {
    const archived = ARCHIVED.exec(path);
    if (archived !== null) {
        const [, dated = "", name = ""] = archived;
        return { name, archived: true, dir: `${CHANGES_DIR}archive/${dated}` };
    }
    const active = ACTIVE.exec(path);
    if (active === null || active[1] === "archive") {
        return null;
    }
    const [, name = ""] = active;
    return { name, archived: false, dir: `${CHANGES_DIR}${name}` };
}

function addedChanges(paths: string): AddedChange[] {
    const changes = new Map<string, AddedChange>();
    for (const path of paths.split("\n")) {
        const added = addedFile(path.trim());
        if (added !== null) {
            changes.set(added.dir, added);
        }
    }
    return [...changes.values()];
}

// OpenSpec's TASK_LINE_PATTERN (task-progress.js), so the reader lists the task lines it counts:
// any CommonMark list marker, a loose checkbox, and a description that may be empty. Group 1 is
// the checkbox mark: only `x`/`X` is done, any other mark (or none) is unchecked. The mark's
// `\s*([^\]\s]?)\s*` is split for the linter. `.` stops before a CRLF's `\r`.
const TASK_LINE = /^\s*(?:[-*+]|\d{1,9}[.)])\s*\[(?:\s*(?:([^\]\s])\s*)?\](?![([])|\s+\])\s*(.*)/;

function isDone(match: RegExpExecArray): boolean {
    return (match[1] ?? "").toLowerCase() === "x";
}

function uncheckedTasks(tasks: string): string[] {
    return tasks.split("\n").flatMap((line) => {
        const match = TASK_LINE.exec(line);
        if (match === null || isDone(match)) {
            return [];
        }
        // A task without a description is listed as its own line.
        return [match[2]?.trim() || line.trim()];
    });
}

export function countTasks(tasks: string): { total: number; unchecked: number } {
    let total = 0;
    let unchecked = 0;
    for (const line of tasks.split("\n")) {
        const match = TASK_LINE.exec(line);
        if (match === null) {
            continue;
        }

        total += 1;
        unchecked += isDone(match) ? 0 : 1;
    }
    return { total, unchecked };
}

// The text of `<dir>/tasks.md` as it is on `ref`, or null when the ref has no such file.
async function readTasks(
    git: Exec,
    { directory, ref }: Pick<ChangeLookup, "directory" | "ref">,
    dir: string,
): Promise<ReadResult<string | null>> {
    const listed = await git([
        "-C",
        directory,
        "ls-tree",
        "--name-only",
        ref,
        "--",
        `${dir}/tasks.md`,
    ]);
    if (listed.ok && listed.stdout.trim() === "") {
        return { ok: true, value: null };
    }
    const shown = listed.ok
        ? await git(["-C", directory, "show", `${ref}:${dir}/tasks.md`])
        : listed;
    return shown.ok
        ? { ok: true, value: shown.stdout }
        : {
              ok: false,
              error: `reading ${dir}/tasks.md on ${ref}: ${shown.error}`,
              unreadable: true,
          };
}

// The task counts of the change directory `dir` as it is on `ref`. A change without a tasks.md
// is a failed read, not 0 of 0, and so is a tasks.md that is not a regular file (a directory has no
// text to count, a symlink's text is its target's name): the advice reports its task count as
// unknown, where the readers below treat the missing file as no unchecked task.
export async function readTaskCounts(
    git: Exec,
    lookup: Pick<ChangeLookup, "directory" | "ref">,
    dir: string,
): Promise<ReadResult<{ total: number; unchecked: number }>> {
    // An entry line is `<mode> <type> <sha>\t<path>`; a read that fails is left to `readTasks`.
    const entry = await git([
        "-C",
        lookup.directory,
        "ls-tree",
        lookup.ref,
        "--",
        `${dir}/tasks.md`,
    ]);
    const [mode, type] = entry.ok ? entry.stdout.trim().split(/\s+/) : [];
    const kind = mode === "120000" ? "symlink" : type;
    if (kind !== undefined && (kind !== "blob" || !["100644", "100755"].includes(mode ?? ""))) {
        return {
            ok: false,
            error: `reading ${dir}/tasks.md on ${lookup.ref}: it is a ${kind}, not a file`,
            unreadable: true,
        };
    }
    const tasks = await readTasks(git, lookup, dir);
    if (!tasks.ok) {
        return tasks;
    }
    return tasks.value === null
        ? { ok: false, error: `no tasks.md in ${dir} on ${lookup.ref}` }
        : { ok: true, value: countTasks(tasks.value) };
}

// The change's tasks.md as it is on `ref`, whether the branch adds it or the base already holds
// it; a change without one has no unchecked task.
async function changeOf(
    git: Exec,
    lookup: ChangeLookup,
    change: AddedChange,
): Promise<ReadResult<BranchChange>> {
    const { name, archived, dir } = change;
    const tasks = await readTasks(git, lookup, dir);
    if (!tasks.ok) {
        return tasks;
    }
    const unchecked = tasks.value === null ? [] : uncheckedTasks(tasks.value);
    return { ok: true, value: { name, archived, dir, unchecked } };
}

// The `git` of a stage's prerequisites, for the fetch below. A fetch that fails is tried again, one
// ref at a time. The first is the base, through the port of the pull requests, where a failure
// counts as one of the repository. The branch of the task is then a plain `git` command: with the
// base fetched, a failure says something of that task alone, such as a branch that is not on origin.
export const originGit =
    ({ git, pullRequests }: Pick<StageEnv["readers"], "git" | "pullRequests">): Exec =>
    async (args, input) => {
        const result = await git(args, input);
        const [, directory = "", command, , base = "", ...branches] = args;
        if (command !== "fetch" || result.ok) {
            return result;
        }
        const fetched = await pullRequests.fetchBase(base);
        if (!fetched.ok) {
            return result;
        }
        for (const branch of branches) {
            const again = await git(["-C", directory, "fetch", "origin", branch]);
            if (!again.ok) {
                return again;
            }
        }
        return { ok: true, stdout: "" };
    };

// The files the branch `ref` adds under `openspec/changes/` since its merge base with
// `origin/<base>`, archived ones included: an archive moves a change, so the change of an archived
// branch shows only there. A repository with no OpenSpec root adds none. Both are fetched first and
// the branch is read as `origin/<ref>`, the pull request's head, so neither a stale default branch
// nor a local branch behind the pull request decides the change.
export async function readBranchChange(
    git: Exec,
    lookup: ChangeLookup,
): Promise<ReadResult<BranchChange | null>> {
    const { directory, base, ref } = lookup;
    const fetched = await git(["-C", directory, "fetch", "origin", base, ref]);
    if (!fetched.ok) {
        return {
            ok: false,
            error: `fetching ${base} and ${ref} from origin: ${fetched.error}`,
            unreadable: true,
        };
    }
    const head = { ...lookup, ref: `origin/${ref}` };
    const range = `origin/${base}...${head.ref}`;
    const args = [
        "diff",
        "--name-only",
        "--no-renames",
        "--diff-filter=A",
        range,
        "--",
        CHANGES_DIR,
    ];
    const added = await git(["-C", directory, ...args]);
    if (!added.ok) {
        return {
            ok: false,
            error: `listing the files ${ref} adds under ${CHANGES_DIR}: ${added.error}`,
            unreadable: true,
        };
    }
    const changes = addedChanges(added.stdout);
    const [only] = changes;
    if (changes.length > 1) {
        const names = changes.map(({ name }) => name).join(", ");
        return {
            ok: false,
            error: `${ref} adds more than one OpenSpec change compared with origin/${base}: ${names}`,
        };
    }
    return only === undefined ? { ok: true, value: null } : changeOf(git, head, only);
}
