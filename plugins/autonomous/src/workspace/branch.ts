// The one reading of a task's branch (spec task-branch): its name, where it exists, and what a
// launch has to do to continue it. It changes no local branch and no worktree; the fetch moves only
// remote-tracking refs.

import { existsSync } from "node:fs";

import type { Exec } from "../exec.ts";
import { plural } from "../label-triage/render.ts";
import type { Result } from "../result.ts";
import { shellWord } from "../shell-quote.ts";
import type { StagePrerequisites } from "../stages/stage.ts";
import { forwardObstacle, shown } from "./fast-forward.ts";
import { branchesIn, type FetchedBranches, rejectedRefs } from "./fetched-branches.ts";
import { branchFor, branchPrefix } from "./infer.ts";
import { branchRefs, isOneBranch, localBranches, localCommit, sameButCase } from "./letter-case.ts";
import {
    attachedWorktrees,
    gitOutput,
    type Holder,
    holderOf,
    openOperation,
    TIMED_OUT,
} from "./worktrees.ts";

export type BranchPlan =
    | { action: "create" } // it exists nowhere: from the default branch, with no expected commit
    | { action: "track" | "use"; commit: string }
    | { action: "fast-forward"; commit: string; by: number; worktree: string | null };

// The commit the workspace will be at, null when the branch will start at the default branch.
export function plannedCommit(plan: BranchPlan): string | null {
    return plan.action === "create" ? null : plan.commit;
}

// How the launch gets the branch from GitHub, or would get it; null when it does not.
export function obtaining(branch: string, plan: BranchPlan, done: boolean): string | null {
    switch (plan.action) {
        case "track":
            return `${done ? "created" : "would create"} the local branch ${branch} at GitHub's commit ${plan.commit.slice(0, 7)}`;
        case "fast-forward":
            return `${done ? "fast-forwarded" : "would fast-forward"} the local branch ${branch} by ${plural(plan.by, "commit")}, to GitHub's commit ${plan.commit.slice(0, 7)}`;
        case "create":
        case "use":
            return null;
    }
}

// A failed prerequisite of the task, or an unreadable one.
type BranchRefusal = Extract<StagePrerequisites, { ok: false }>;

export type BranchReading = { ok: true; branch: string; plan: BranchPlan } | BranchRefusal;

// The commit of the branch on this machine and on GitHub, null where it does not exist.
interface TaskBranch {
    name: string;
    local: string | null;
    remote: string | null;
}

interface BranchTask {
    task: { id: string; title: string };
    recorded: string | null; // the branch the task's latest attempt record here names
}

interface BranchLookup extends BranchTask {
    fetched: FetchedBranches; // by the fetch before the lookup
}

const refused = (reason: string): BranchRefusal => ({ ok: false, reason });

async function readable<T>(read: () => Promise<T>): Promise<T | BranchRefusal> {
    try {
        return await read();
    } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        return { ok: false, reason, unreadable: true };
    }
}

const FETCH = [
    "fetch",
    "--prune",
    "--no-tags",
    "origin",
    "+refs/heads/*:refs/remotes/origin/*",
    // Without the refspecs of `remote.origin.fetch`: one could write another branch into origin, move
    // a local branch, or fail the fetch for a ref that the run does not need.
    "--refmap=",
    // Prints every branch, also one that did not change.
    "--porcelain",
    "--verbose",
];

// Every branch of GitHub, also in a single-branch clone. Tried once more, because the sessions of
// other worktrees fetch and push too, and one held ref fails the whole command.
export async function fetchBranches(
    git: Exec,
    repository: string,
): Promise<Result<FetchedBranches>> {
    const fetch = () => git(["-C", repository, ...FETCH]);
    const first = await fetch();
    const fetched = first.ok || first.error.startsWith(TIMED_OUT) ? first : await fetch();
    if (fetched.ok) {
        return { ok: true, value: branchesIn(fetched.stdout) };
    }
    // Git may reject a ref without a word on stderr.
    const rejected = rejectedRefs(fetched.exit?.stdout ?? "");
    const refs = rejected.length === 0 ? "" : `; Git did not update ${shown(rejected)}`;
    return {
        ok: false,
        error: `fetching the branches of ${repository}: ${fetched.error.trimEnd()}${refs}`,
    };
}

// The task's branch as `fetched` has it. The refs of origin are not read: another fetch may have moved
// them since, and one can have another branch's commit. A branch that exists nowhere has no commit.
export function findTaskBranch(
    git: Exec,
    repository: string,
    { task, recorded, fetched }: BranchLookup,
): Promise<{ ok: true; value: TaskBranch } | BranchRefusal> {
    return readable(async () => {
        const expected = recorded ?? branchFor(task);
        const refs = await branchRefs(git, repository);
        const branchNamed = async (name: string) => ({
            name,
            local: await localCommit(git, repository, refs, { name, fetched }),
            remote: fetched.get(name) ?? null,
        });
        const named = await branchNamed(expected);
        if (recorded !== null || named.local !== null || named.remote !== null) {
            return { ok: true, value: named };
        }
        const matches = [...new Set([...localBranches(refs).keys(), ...fetched.keys()])]
            .filter((name) => name.startsWith(branchPrefix(task.id)))
            .sort();
        if (matches.length > 1) {
            return refused(
                `several branches match ${task.id}: ${matches.join(", ")}; delete or rename the ones that are not the task's`,
            );
        }
        const [only] = matches;
        return { ok: true, value: only === undefined ? named : await branchNamed(only) };
    });
}

// For a stage that cannot start a branch, when the plan is `create`: the caller knows the stage.
export function missingBranch(branch: string): BranchRefusal {
    return refused(
        `the branch ${branch} exists neither on this machine nor on GitHub; push it from the machine that has it, or move the task back to an earlier stage`,
    );
}

// A worktree moved by hand looks like a deleted one, and a prune would lose its index. A directory
// left without `.git` would be in the way of the new worktree after the prune. `git worktree repair`
// takes it for the worktree whatever is in it, so one that lost its files would show them as deleted.
// With the path of that directory, the command repairs it too, but exits 1.
function goneReason(branch: string, { path, locked }: Holder, repository: string): string {
    const left = existsSync(path);
    const lost = left ? "has no .git file" : "is gone";
    const problem = locked
        ? `the worktree ${path} of ${branch} is locked and its directory ${lost}; bring it back, or`
        : `the directory of the worktree ${path} of ${branch} ${lost};`;
    const inPlace = left
        ? "if it was not moved and still has its files, run `git worktree repair`, "
        : "";
    const otherwise = left
        ? "to give it up, which loses what was staged and its submodules' unpushed commits, move that directory away, or remove it and lose its uncommitted files too, then"
        : "if it was deleted,";
    const unlock = locked ? `\`git worktree unlock ${shellWord(path)}\` and ` : "";
    return `${problem} in ${repository}, ${inPlace}if you moved it, run \`git worktree repair <new path>\`, or, ${otherwise} run ${unlock}\`git worktree prune\``;
}

function deletedBranchReason(branch: string, { path, locked }: Holder): string {
    const word = shellWord(path);
    const unlock = locked ? `unlock it with \`git worktree unlock ${word}\` and ` : "";
    return `the worktree ${path} is on ${branch}, which has no commit on this machine; switch it to another branch with \`git switch -c <new branch>\`, then, unless it is the main worktree, ${unlock}move it with \`git worktree move ${word} <new path>\`, which keeps its files, or, if Git refuses because it has an initialised submodule, save what you need, its commits and the submodule's included, and remove it with \`git worktree remove --force ${word}\``;
}

// With `extensions.worktreeConfig`, a `core.worktree` set without `--worktree` would send every
// linked worktree to the main one.
async function unlocatedReason(git: Exec, branch: string, repository: string): Promise<string> {
    const args = ["config", "--type=bool", "--default=false", "--get", "extensions.worktreeConfig"];
    const perWorktree = (await gitOutput(git, repository, args)).trim() === "true";
    const config = `git config ${perWorktree ? "--worktree " : ""}core.worktree "$PWD"`;
    return `the main worktree of ${repository} is on ${branch}, and wt cannot find its directory, because the setting core.worktree does not give it; run \`${config}\` in the top directory of that worktree`;
}

async function unusable(
    git: Exec,
    { name, local }: TaskBranch,
    holder: Holder | null,
    repository: string,
): Promise<string | null> {
    switch (holder?.state) {
        case "gone":
            return goneReason(name, holder, repository);
        case "unlocated":
            return unlocatedReason(git, name, repository);
        case "rebase":
            return `the worktree ${holder.path} has a rebase of ${name} in progress; finish or abort it there`;
        case "bisect":
            return `the worktree ${holder.path} has a bisect of ${name} in progress; end it there with \`git bisect reset\``;
        case "present":
            // Creating the branch now would show everything GitHub has as undone in that worktree.
            return local === null ? deletedBranchReason(name, holder) : null;
        case undefined:
            return null;
    }
}

// The commits that only the local branch has, and those that only GitHub has.
async function counts(git: Exec, repository: string, local: string, remote: string) {
    const args = ["rev-list", "--left-right", "--count", `${local}...${remote}`];
    const counted = await gitOutput(git, repository, args);
    const [ahead, behind] = counted.trim().split(/\s+/).map(Number);
    if (!Number.isInteger(ahead) || !Number.isInteger(behind)) {
        throw new Error(`cannot read the counts of \`git ${args.join(" ")}\`: ${counted.trim()}`);
    }
    return { ahead: ahead!, behind: behind! };
}

interface ComparedBranch extends TaskBranch {
    local: string;
    remote: string;
}

async function forwarded(
    git: Exec,
    repository: string,
    branch: ComparedBranch,
    { worktree, behind }: { worktree: string | null; behind: number },
): Promise<BranchPlan | BranchRefusal> {
    const { name, local, remote } = branch;
    const plan = { action: "fast-forward", commit: remote, by: behind, worktree } as const;
    if (worktree === null) {
        const operation = await openOperation(git, repository, name);
        const reason = await unusable(git, branch, operation, repository);
        return reason === null ? plan : refused(reason);
    }
    const obstacle = await forwardObstacle(git, worktree, { from: local, to: remote });
    return obstacle === null
        ? plan
        : refused(
              `the branch ${name} is ${plural(behind, "commit")} behind GitHub, and its worktree ${worktree} ${obstacle}`,
          );
}

async function compared(
    git: Exec,
    repository: string,
    branch: ComparedBranch,
    worktree: string | null,
): Promise<BranchPlan | BranchRefusal> {
    const { name, local, remote } = branch;
    const { ahead, behind } = await counts(git, repository, local, remote);
    if (behind === 0) {
        return { action: "use", commit: local };
    }
    if (ahead > 0) {
        return refused(
            `the branch ${name} has diverged: ${plural(ahead, "commit")} only on this machine and ${behind} only on GitHub; merge or rebase the two by hand, then push`,
        );
    }
    return forwarded(git, repository, branch, { worktree, behind });
}

// A worktree on another spelling of the branch, where both are one ref. Git takes it for another
// branch, so it would check this one out a second time, or move it under that worktree.
async function respeltReason(
    git: Exec,
    repository: string,
    name: string,
    isHeld: boolean,
): Promise<string | null> {
    const isRespelt = (branch: string) => sameButCase(branch, name);
    for (const { path, branch } of await attachedWorktrees(git, repository, isRespelt)) {
        if (await isOneBranch(git, repository, branch, name)) {
            const use = `run \`git switch ${shellWord(name)}\` there to use it for the task, or `;
            return `the worktree ${path} is on ${branch}, which on this disk is the same branch as ${name}, because the disk ignores letter case; ${isHeld ? "" : use}switch it to another branch`;
        }
    }
    return null;
}

async function planOfLocal(
    git: Exec,
    repository: string,
    branch: TaskBranch & { local: string },
    worktree: string | null,
): Promise<BranchPlan | BranchRefusal> {
    const { name, local, remote } = branch;
    const plan: BranchPlan | BranchRefusal =
        remote === null || remote === local
            ? { action: "use", commit: local }
            : await compared(git, repository, { name, local, remote }, worktree);
    if (!("action" in plan) || (worktree !== null && plan.action === "use")) {
        return plan;
    }
    const reason = await respeltReason(git, repository, name, worktree !== null);
    return reason === null ? plan : refused(reason);
}

async function planOf(
    git: Exec,
    repository: string,
    branch: TaskBranch,
): Promise<BranchPlan | BranchRefusal> {
    const { name, local, remote } = branch;
    const holder = await holderOf(git, repository, name);
    const reason = await unusable(git, branch, holder, repository);
    if (reason !== null) {
        return refused(reason);
    }
    if (local === null) {
        return remote === null ? { action: "create" } : { action: "track", commit: remote };
    }
    return planOfLocal(git, repository, { name, local, remote }, holder?.path ?? null);
}

export interface BranchRequest extends BranchTask {
    repository: string;
    // Replaces the fetch of this reading, for a caller that shares one between several.
    fetch?: (repository: string) => Promise<Result<FetchedBranches>>;
}

export function readBranch(git: Exec, request: BranchRequest): Promise<BranchReading> {
    const { repository, fetch = (path) => fetchBranches(git, path) } = request;
    return readable(async () => {
        const fetched = await fetch(repository);
        if (!fetched.ok) {
            throw new Error(fetched.error);
        }
        const lookup = { ...request, fetched: fetched.value };
        const found = await findTaskBranch(git, repository, lookup);
        if (!found.ok) {
            return found;
        }
        const plan = await planOf(git, repository, found.value);
        return "action" in plan ? { ok: true, branch: found.value.name, plan } : plan;
    });
}
