// Spec ready-to-merge-stage, "Ready to merge prerequisites" and "What the prerequisites read
// reaches the question"; design D2 and D12. The merge guards, then the change the branch holds:
// what the merge question is composed from, never the agent's text.

import type { Exec } from "../../exec.ts";
import { type MergeGuards, type MergeReading, mergeGuards } from "../../merge/guards.ts";
import type { ChangeLookup } from "../openspec-change.ts";
import {
    notMet,
    type ReadResult,
    type StageContext,
    type StageEnv,
    type StagePrerequisites,
} from "../stage.ts";

export const READY_TO_MERGE_KEY = "readyToMerge";

// The OpenSpec change the branch adds, active or archived on it.
interface BranchChange {
    name: string;
    archived: boolean; // it sits under `openspec/changes/archive/`
    unchecked: string[]; // the text of each unchecked task of its tasks.md, in order
}

export interface ReadyToMergeContext {
    pullRequest: MergeReading;
    change: BranchChange | null; // null when the branch holds no change
}

const CHANGES_DIR = "openspec/changes/";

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

const UNCHECKED = /^\s*- \[ \] (.+)$/;

function uncheckedTasks(tasks: string): string[] {
    return tasks.split("\n").flatMap((line) => {
        const text = UNCHECKED.exec(line)?.[1]?.trim();
        return text === undefined ? [] : [text];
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
        return { ok: true, value: { name, archived, unchecked: [] } };
    }
    const shown = listed.ok
        ? await git(["-C", directory, "show", `${ref}:${dir}/tasks.md`])
        : listed;
    return shown.ok
        ? { ok: true, value: { name, archived, unchecked: uncheckedTasks(shown.stdout) } }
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

function guardsNotMet(
    guards: Exclude<MergeGuards, { outcome: "held" }>,
    branch: string,
): StagePrerequisites {
    if (guards.outcome === "merged") {
        const { number } = guards.reading;
        return { ok: false, reason: `pull request #${number} of ${branch} is already merged` };
    }
    return guards.outcome === "unreadable"
        ? { ok: false, reason: guards.reason, unreadable: true }
        : { ok: false, reason: guards.reason };
}

async function stageChange({
    repository,
    branch,
    readers,
}: StageEnv): Promise<ReadResult<BranchChange | null>> {
    const base = await readers.pullRequests.defaultBranch();
    if (!base.ok) {
        return {
            ok: false,
            error: `cannot read the default branch of ${repository}: ${base.error}`,
            unreadable: true,
        };
    }
    return readBranchChange(readers.git, { directory: repository, base: base.value, ref: branch });
}

// The run's review bots: their check runs are not checks of the pull request. Launch always gives
// them; a stage environment without them counts every check run.
export async function readyToMergePrerequisites(env: StageEnv): Promise<StagePrerequisites> {
    const bots = env.externalReview?.config.bots ?? [];
    const guards = await mergeGuards(env.readers.pullRequests, env.branch, bots);
    if (guards.outcome !== "held") {
        return guardsNotMet(guards, env.branch);
    }
    const change = await stageChange(env);
    if (!change.ok) {
        return notMet(change);
    }
    const value: ReadyToMergeContext = { pullRequest: guards.reading, change: change.value };
    return { ok: true, context: { [READY_TO_MERGE_KEY]: JSON.stringify(value) } };
}

export function readyToMergeOf(context: StageContext): ReadyToMergeContext {
    const json = context[READY_TO_MERGE_KEY];
    if (json === undefined) {
        throw new Error(`the ready-to-merge prerequisites read no ${READY_TO_MERGE_KEY}`);
    }
    return JSON.parse(json) as ReadyToMergeContext;
}
