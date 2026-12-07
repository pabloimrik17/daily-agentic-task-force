// Spec obsolescence-check, "A lagging stage label" and "A lagging stage label makes the task
// stuck"; design D6. A task in `grill-me` or `proposal` whose branch, workspace or pull request
// already holds later work fails its prerequisites. The reads stop at the first finding: the
// branch, read locally after a `git fetch origin <default branch>` that updates `origin/<default
// branch>`, so the check needs the network; the workspace checked out on it, when it still
// exists; then the pull request, read through gh so one pushed from another machine is seen too.

import type { Exec } from "../exec.ts";
import type { ReadResult, StageContext, StageEnv } from "../stages/stage.ts";

type LaggingStage = "grill-me" | "proposal";

// What was found, or null when nothing lags.
type Found = ReadResult<string | null>;

const NOTHING: Found = { ok: true, value: null };

const HOLDS: ReadResult<StageContext> = { ok: true, value: {} };

const unreadable = (error: string): Found => ({ ok: false, error, unreadable: true });

// Glossaries at any depth, ADRs under any `docs/adr/`, and the repository's OpenSpec root.
const DOC_FILES = new Set(["GLOSSARY.md", "GLOSSARY-MAP.md", "CONTEXT.md", "CONTEXT-MAP.md"]);

function allowed(path: string): boolean {
    const name = path.slice(path.lastIndexOf("/") + 1);
    return DOC_FILES.has(name) || /(?:^|\/)docs\/adr\//.test(path) || path.startsWith("openspec/");
}

// How many files a reason names before it counts the rest.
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

const lines = (text: string) => text.split("\n").filter((line) => line !== "");

async function branchLag({ repository, branch, readers }: StageEnv): Promise<Found> {
    const ref = `refs/heads/${branch}`;
    const refs = await gitRead(readers.git, repository, [
        "for-each-ref",
        "--format=%(refname)",
        ref,
    ]);
    if (!refs.ok) {
        return refs;
    }
    if (!lines(refs.value).includes(ref)) {
        return NOTHING;
    }
    const base = await readers.pullRequests.defaultBranch();
    if (!base.ok) {
        return unreadable(`cannot read the default branch of ${repository}: ${base.error}`);
    }
    // The default branch moves on origin, so a stale `origin/<base>` would count its files as the branch's.
    const fetched = await gitRead(readers.git, repository, ["fetch", "origin", base.value]);
    if (!fetched.ok) {
        return fetched;
    }
    const range = `origin/${base.value}...${ref}`;
    const diff = await gitRead(readers.git, repository, [
        "diff",
        "--name-only",
        "-z",
        "--no-renames",
        range,
    ]);
    return diff.ok
        ? { ok: true, value: outside(`the branch ${branch} changes`, diff.value.split("\0")) }
        : diff;
}

// The worktree checked out on the branch, unless git marks it prunable: its directory is gone.
function worktreeOf(listing: string, branch: string): string | null {
    for (const block of listing.split("\0\0")) {
        const fields = block.split("\0");
        const path = fields.find((field) => field.startsWith("worktree "));
        const onBranch = fields.includes(`branch refs/heads/${branch}`);
        const gone = fields.some((field) => field.startsWith("prunable"));
        if (path !== undefined && onBranch && !gone) {
            return path.slice("worktree ".length);
        }
    }
    return null;
}

// Uncommitted changes and untracked files git does not ignore, each file named on its own.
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
    const path = worktreeOf(listing.value, branch);
    if (path === null) {
        return NOTHING;
    }
    const status = await gitRead(readers.git, path, [
        "status",
        "--porcelain=v1",
        "-z",
        "--no-renames",
        "--untracked-files=all",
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
