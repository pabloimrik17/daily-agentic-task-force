// The branch is read at the commit the workspace will be at, against the `origin/<default branch>`
// that the reading of the branch has just fetched. The pull request is read through gh.

import type { Exec } from "../exec.ts";
import type { ReadResult, StageContext, StageEnv } from "../stages/stage.ts";
import { parseWorktrees } from "../workspace/worktrees.ts";

type LaggingStage = "grill-me" | "proposal";

type Found = ReadResult<string | null>;

const NOTHING: Found = { ok: true, value: null };

const HOLDS: ReadResult<StageContext> = { ok: true, value: {} };

const unreadable = (error: string): Found => ({ ok: false, error, unreadable: true });

const DOC_FILES = new Set(["GLOSSARY.md", "GLOSSARY-MAP.md", "CONTEXT.md", "CONTEXT-MAP.md"]);

function allowed(path: string): boolean {
    const name = path.slice(path.lastIndexOf("/") + 1);
    return DOC_FILES.has(name) || /(?:^|\/)docs\/adr\//.test(path) || path.startsWith("openspec/");
}

const SHOWN = 5;

function outside(where: string, paths: readonly string[]): string | null {
    const found = [...new Set(paths.filter((path) => path !== "" && !allowed(path)))].sort();
    if (found.length === 0) {
        return null;
    }
    const more = found.length > SHOWN ? ` and ${found.length - SHOWN} more` : "";
    return `${where} ${found.slice(0, SHOWN).join(", ")}${more}, outside glossaries, ADRs and OpenSpec files`;
}

async function gitRead(git: Exec, directory: string, args: string[]): Promise<ReadResult<string>> {
    const run = await git(["-C", directory, ...args]);
    return run.ok
        ? { ok: true, value: run.stdout }
        : {
              ok: false,
              error: `cannot run \`git ${args.join(" ")}\` in ${directory}: ${run.error}`,
              unreadable: true,
          };
}

async function branchLag({ repository, branch, commit, readers }: StageEnv): Promise<Found> {
    if (commit === null) {
        return NOTHING;
    }
    const base = await readers.pullRequests.defaultBranch();
    if (!base.ok) {
        return unreadable(`cannot read the default branch of ${repository}: ${base.error}`);
    }
    const range = `origin/${base.value}...${commit}`;
    const diff = await gitRead(readers.git, repository, [
        "diff",
        "--name-only",
        "-z",
        "--no-renames",
        "--ignore-submodules=none",
        range,
    ]);
    return diff.ok
        ? { ok: true, value: outside(`the branch ${branch} changes`, diff.value.split("\0")) }
        : diff;
}

async function workspaceLag({ repository, branch, readers }: StageEnv): Promise<Found> {
    const listing = await gitRead(readers.git, repository, [
        "worktree",
        "list",
        "--porcelain",
        "-z",
    ]);
    if (!listing.ok) {
        return listing;
    }
    // Git marks a worktree prunable when its directory is gone.
    const held = parseWorktrees(listing.value).find(
        (worktree) => worktree.branch === branch && !worktree.prunable,
    );
    if (held === undefined) {
        return NOTHING;
    }
    const status = await gitRead(readers.git, held.path, [
        "status",
        "--porcelain=v1",
        "-z",
        "--no-renames",
        "--untracked-files=all",
        "--ignore-submodules=none",
    ]);
    if (!status.ok) {
        return status;
    }
    const files = status.value.split("\0").map((entry) => entry.slice(3));
    return {
        ok: true,
        value: outside(`the workspace of ${branch} has uncommitted changes to`, files),
    };
}

async function pullRequestLag({ branch, readers }: StageEnv): Promise<Found> {
    const found = await readers.pullRequests.findAny(branch);
    if (!found.ok) {
        return unreadable(`cannot look up the pull requests of ${branch}: ${found.error}`);
    }
    const pullRequest = found.value;
    if (pullRequest === null || pullRequest.state === "CLOSED") {
        return NOTHING;
    }
    if (pullRequest.state === "MERGED") {
        return { ok: true, value: `the pull request ${pullRequest.url} from ${branch} is merged` };
    }
    const state = await readers.pullRequests.state(pullRequest.number);
    if (!state.ok) {
        return unreadable(`cannot read the state of ${pullRequest.url}: ${state.error}`);
    }
    return state.value.draft
        ? NOTHING
        : {
              ok: true,
              value: `the pull request ${pullRequest.url} from ${branch} is ready for review`,
          };
}

async function findLag(env: StageEnv): Promise<Found> {
    for (const read of [branchLag, workspaceLag, pullRequestLag]) {
        const found = await read(env);
        if (!found.ok || found.value !== null) {
            return found;
        }
    }
    return NOTHING;
}

// Holds with no context, so a stage adds it to its checks without changing its prompt.
export async function laggingLabel(
    env: StageEnv,
    stage: LaggingStage,
): Promise<ReadResult<StageContext>> {
    const found = await findLag(env);
    if (!found.ok) {
        return found;
    }
    return found.value === null
        ? HOLDS
        : { ok: false, error: `the stage label ${stage} lags: ${found.value}` };
}
