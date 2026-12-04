// Finds the OpenSpec change a branch adds (design D3, and D5 of the wrap-up stage), with git alone: the pull request's
// file list from `gh` is capped, and git sees the same diff without the cap.

import type { Exec } from "../exec.ts";
import type { ReadResult } from "./stage.ts";

export interface ChangeLookup {
    directory: string; // where git runs, passed as `git -C <directory>`
    base: string; // the repository's default branch, compared as `origin/<base>`
    ref: string; // the branch tip to inspect: a branch name or `HEAD`
}

const CHANGES_DIR = "openspec/changes/";

// The OpenSpec change a branch adds, active or archived on it.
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

function uncheckedTasks(tasks: string): string[] {
    return tasks.split("\n").flatMap((line) => {
        const match = TASK_LINE.exec(line);
        if (match === null || (match[1] ?? "").toLowerCase() === "x") {
            return [];
        }
        // A task without a description is listed as its own line.
        return [match[2]?.trim() || line.trim()];
    });
}

// The change's tasks.md as it is on `ref`, whether the branch adds it or the base already holds
// it; a change without one has no unchecked task.
async function changeOf(
    git: Exec,
    { directory, ref }: ChangeLookup,
    change: AddedChange,
): Promise<ReadResult<BranchChange>> {
    const { name, archived, dir } = change;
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
        return { ok: true, value: { name, archived, dir, unchecked: [] } };
    }
    const shown = listed.ok
        ? await git(["-C", directory, "show", `${ref}:${dir}/tasks.md`])
        : listed;
    return shown.ok
        ? { ok: true, value: { name, archived, dir, unchecked: uncheckedTasks(shown.stdout) } }
        : {
              ok: false,
              error: `reading ${dir}/tasks.md on ${ref}: ${shown.error}`,
              unreadable: true,
          };
}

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
