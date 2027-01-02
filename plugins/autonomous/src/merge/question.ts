// The merge question (spec ready-to-merge-stage, "The merge question" and "What the prerequisites
// read reaches the question"; design D2 and D4). Composed from what the merge guards and the change
// reading read, never from the agent's text. Its `Merge` value carries the head commit, so answer
// mode, which holds no memory of the question, learns which commit the human saw.

import type { TaskRef } from "../attempts/record.ts";
import type { MergeMethod } from "../config.ts";
import { plural } from "../label-triage/render.ts";
import type { Result } from "../result.ts";
import type { HandoffQuestion } from "../runner.ts";
import { fetchedBase } from "../pull-request/base.ts";
import type { PullRequests } from "../pull-request/port.ts";
import { readBranchChange } from "../stages/openspec-change.ts";
import type { ReadyToMergeContext } from "../stages/ready-to-merge/read.ts";
import { workspaceOf, type GuardTools } from "../transition/guards.ts";
import { mergeGuards, type MergeGuards } from "./guards.ts";
import { LATER, mergeValue } from "./value.ts";

interface AskedTask {
    source: string;
    id: string;
    title: string;
    labels: readonly string[];
}

// What transition mode adds: the id, the step and the header.
type MergeQuestion = Omit<HandoffQuestion, "id" | "step" | "header">;

interface BranchGuards {
    path: string; // the task's workspace, where every command runs
    branch: string;
    pullRequests: PullRequests;
    guards: MergeGuards;
}

// The merge guards on the branch of the task's workspace (design D2), for the question and the
// answer. Every stage of a task shares the workspace, so the latest attempt of any stage names it.
export async function workspaceGuards(
    state: string,
    ref: TaskRef,
    tools: GuardTools,
): Promise<Result<BranchGuards>> {
    const found = await workspaceOf(state, ref);
    if (!found.ok) {
        return found;
    }
    const { path, branch } = found.value;
    const pullRequests = tools.pullRequests(path);
    const guards = await mergeGuards(pullRequests, branch, tools.bots);
    return { ok: true, value: { path, branch, pullRequests, guards } };
}

// The merge guards, then the change the branch holds. A pull request already merged is refused
// here as at launch: nothing is left to ask.
export async function mergeFacts(
    state: string,
    ref: TaskRef,
    tools: GuardTools,
): Promise<Result<ReadyToMergeContext>> {
    const read = await workspaceGuards(state, ref, tools);
    if (!read.ok) {
        return read;
    }
    const { path, branch, pullRequests, guards } = read.value;
    if (guards.outcome === "merged") {
        const { number } = guards.reading;
        return { ok: false, error: `pull request #${number} of ${branch} is already merged` };
    }
    if (guards.outcome !== "held") {
        return { ok: false, error: guards.reason };
    }
    const base = await fetchedBase(pullRequests, tools.git, path, branch);
    if (!base.ok) {
        return base;
    }
    const lookup = { directory: path, base: base.value.name, ref: branch };
    const change = await readBranchChange(tools.git, lookup);
    return change.ok
        ? { ok: true, value: { pullRequest: guards.reading, change: change.value } }
        : { ok: false, error: change.error };
}

// Nothing about a change when the branch holds none.
function changeLines({ change }: ReadyToMergeContext): string[] {
    if (change === null) {
        return [];
    }
    const { name, archived, unchecked } = change;
    const listed =
        unchecked.length === 0
            ? []
            : [
                  `${plural(unchecked.length, "unchecked task")}:`,
                  ...unchecked.map((text) => `  - ${text}`),
              ];
    return [`OpenSpec change ${name}: ${archived ? "archived" : "not archived"}`, ...listed];
}

// The same question whatever the task's autonomy.
export function mergeQuestion(
    task: AskedTask,
    facts: ReadyToMergeContext,
    method: MergeMethod,
): MergeQuestion {
    const { number, url, head } = facts.pullRequest;
    return {
        question: [
            `${task.source} ${task.id} "${task.title}": pull request #${number} is ready to merge: its checks passed and its review threads are resolved. Merge it?`,
            `Pull request: ${url}`,
            `Head commit: ${head}`,
            `Labels: [${task.labels.join(", ")}]`,
            ...changeLines(facts),
        ].join("\n"),
        options: [
            {
                label: "Merge",
                value: mergeValue(head),
                description: `Merge pull request #${number} by ${method} on ${head}`,
            },
            {
                label: "Later",
                value: LATER,
                description: "Leave the task in ready-to-merge and ask again later",
            },
        ],
        multiSelect: false,
    };
}
