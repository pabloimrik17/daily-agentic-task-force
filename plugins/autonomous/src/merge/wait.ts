// What a ready-to-merge task in selection may already have decided (spec ready-to-merge-stage, "A
// pull request merged by hand finishes the task" and "A task asked later waits"; design D7, D9).
// Both read the task's attempt records on this machine: with none, the task is a plain candidate.

import { access } from "node:fs/promises";

import { latestRecord } from "../attempts/latest.ts";
import type { AttemptRecord, AttemptWorkspace, TaskRef } from "../attempts/record.ts";
import { attemptDir } from "../attempts/state.ts";
import type { SourceRules } from "../config.ts";
import type { Exec } from "../exec.ts";
import type { Tracker } from "../label-triage/trackers/tracker.ts";
import type { PullRequests, PullRequestsFactory } from "../pull-request/port.ts";
import type { Wait } from "../read-back.ts";
import type { Result } from "../result.ts";
import { readTransitioned } from "../transition/transitioned.ts";
import { removeCleanWorkspace } from "../workspace/clean.ts";
import { finishMergedTask, labelMerged } from "./finish.ts";
import { LATER } from "./value.ts";

const MINUTE_MS = 60_000;

// `retry`: finishing the merged task failed, so the next run tries it again.
export type MergeVerdict =
    | { kind: "merged"; detail: string; retry?: true }
    | { kind: "asked-later"; until: Date };

export interface MergeWaitDeps {
    state: string; // the state directory, whose attempt records name the branch
    records: readonly AttemptRecord[];
    now: Date;
    askAgainIterations: number; // merge.askAgainIterations
    intervalMinutes: number; // the loop's effective interval, or the file's outside a loop
    apply: boolean; // only then is a merged task finished
    pullRequests: PullRequestsFactory;
    git: Exec;
    tracker: (source: TaskRef["source"]) => Tracker;
    aliases: (source: TaskRef["source"]) => SourceRules["aliases"];
    wait?: Wait; // tests pass one that does not sleep
}

// Null when the task has no decision on record: it is a candidate. An error is a read that failed.
export type MergeCheck = (task: TaskRef) => Promise<Result<MergeVerdict | null>>;

// The worktree may be gone, so the repository is where the lookup runs.
async function mergedByHand(
    task: TaskRef,
    dependencies: MergeWaitDeps,
): Promise<Result<MergeVerdict | null>> {
    const latest = latestRecord(dependencies.records, task);
    if (latest === undefined) {
        return { ok: true, value: null };
    }
    const { repository, branch } = latest.workspace;
    const pullRequests = dependencies.pullRequests(repository);
    const found = await pullRequests.findAny(branch);
    if (!found.ok) {
        return {
            ok: false,
            error: `cannot find the pull request of the branch ${branch}: ${found.error}`,
        };
    }
    if (found.value?.state !== "MERGED") {
        return { ok: true, value: null };
    }
    const { number } = found.value;
    const merged = `pull request #${number} is merged`;
    const finished = dependencies.apply
        ? await finish(task, { workspace: latest.workspace, pullRequests, number }, dependencies)
        : { detail: "run with --apply to finish the task" };
    return {
        ok: true,
        value: { kind: "merged", ...finished, detail: `${merged}; ${finished.detail}` },
    };
}

interface MergedByHand {
    workspace: AttemptWorkspace;
    pullRequests: PullRequests;
    number: number;
}

// A failure leaves the task as it was: the next run finds the merged pull request again. A label
// that fails is no such failure: the task is closed by then, and no run would find it.
async function finish(
    task: TaskRef,
    { workspace, pullRequests, number }: MergedByHand,
    dependencies: MergeWaitDeps,
): Promise<{ detail: string; retry?: true }> {
    const done = await finishMergedTask({
        tracker: dependencies.tracker(task.source),
        id: task.id,
        wait: dependencies.wait,
    });
    const aliases = dependencies.aliases(task.source);
    if (!done.ok) {
        const failure = `cannot finish the task: ${done.error}; the next run tries again`;
        const warnings = done.task
            ? await labelMerged(pullRequests, number, done.task, aliases)
            : [];
        return { detail: [failure, ...warnings].join("; "), retry: true };
    }
    const removal = await removeWorkspace(workspace, dependencies.git);
    const warnings = await labelMerged(pullRequests, number, done.value, aliases);
    const finished = `the task is closed and no longer carries ready-to-merge${removal}`;
    return { detail: [finished, ...warnings].join("; ") };
}

// Empty when the worktree is already gone: there is nothing to remove or to keep. Any other
// error of the check leaves it in place, so it is kept and reported.
async function removeWorkspace(workspace: AttemptWorkspace, git: Exec): Promise<string> {
    try {
        await access(workspace.path);
    } catch (error) {
        const isMissing = (error as NodeJS.ErrnoException).code === "ENOENT";
        return isMissing ? "" : `; workspace ${workspace.path} kept: ${(error as Error).message}`;
    }
    const removal = await removeCleanWorkspace(git, workspace);
    return removal.removed ? `; workspace ${workspace.path} removed` : `; ${removal.note}`;
}

async function askedLater(
    task: TaskRef,
    dependencies: MergeWaitDeps,
): Promise<Result<MergeVerdict | null>> {
    const latest = latestRecord(dependencies.records, task, "ready-to-merge");
    if (latest === undefined) {
        return { ok: true, value: null };
    }
    const read = await readTransitioned(attemptDir(dependencies.state, latest.id));
    if (!read.ok) {
        return read;
    }
    const answered = read.value;
    if (answered === null || answered.answer.length !== 1 || answered.answer[0] !== LATER) {
        return { ok: true, value: null };
    }
    const at = Date.parse(answered.at);
    if (Number.isNaN(at)) {
        return { ok: false, error: `the answer of ${latest.id} has no valid time: ${answered.at}` };
    }
    const until = new Date(
        at + dependencies.askAgainIterations * dependencies.intervalMinutes * MINUTE_MS,
    );
    return { ok: true, value: dependencies.now < until ? { kind: "asked-later", until } : null };
}

// The merge by hand first: a task asked later and merged within the wait is merged, not waiting.
export function mergeCheck(dependencies: MergeWaitDeps): MergeCheck {
    return async (task) => {
        const merged = await mergedByHand(task, dependencies);
        return merged.ok && merged.value === null ? askedLater(task, dependencies) : merged;
    };
}
