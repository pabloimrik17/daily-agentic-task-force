// Applying an answer to the merge question (spec ready-to-merge-stage, "Merging", "A merge cut short
// is finished" and "Answering Later"; design D5 and D6). The first of steps 1 to 4 that fails makes
// the answer failed and stops, except that a failed read-back of the task still sets the pull
// request's labels; the record of the answer, the logbook entry and those labels are notes, never
// the status.

import type { TaskRef } from "../attempts/record.ts";
import type { MergeMethod, SourceRules } from "../config.ts";
import type { ReadTask, Tracker } from "../label-triage/trackers/tracker.ts";
import type { PullRequests } from "../pull-request/port.ts";
import { READ_BACK_TRIES, readUntil, type Wait } from "../read-back.ts";
import type { Result } from "../result.ts";
import type { Settlement } from "../transition/apply.ts";
import type { GuardTools } from "../transition/guards.ts";
import { recordTransition } from "../transition/transitioned.ts";
import { publishMergeEntry } from "./entry.ts";
import { finishMergedTask, labelMerged } from "./finish.ts";
import type { MergeReading } from "./guards.ts";
import { workspaceGuards } from "./question.ts";
import { answeredHead, LATER } from "./value.ts";

const STAGE = "ready-to-merge";

export interface MergeAnswering {
    tracker: Tracker;
    ref: TaskRef;
    before: readonly string[]; // the task's labels as answer mode read them
    value: string; // merge@<head> or later
    method: MergeMethod;
    aliases: SourceRules["aliases"]; // those of the task's source
    state: string; // where the attempts are read and the answer recorded
    tools: GuardTools;
    wait?: Wait;
    now: () => Date;
}

// `already`: the pull request read MERGED before this answer, the retry of a merge cut short.
interface Merged {
    pullRequests: PullRequests;
    reading: MergeReading;
    already: boolean;
}

const failed = (error: string): { ok: false; error: string } => ({ ok: false, error });

export async function answerMerge(answering: MergeAnswering): Promise<Settlement> {
    const head = answeredHead(answering.value);
    return head === null ? answerLater(answering) : merging(answering, head);
}

// Nothing is written to the tracker or the pull request: the record in the open ready-to-merge
// attempt is the answer's only trace, and its time starts the asked-later wait. No open attempt
// records nothing.
async function answerLater({ state, ref, now }: MergeAnswering): Promise<Settlement> {
    const failure = await recordTransition({
        state,
        ref,
        from: STAGE,
        answer: [LATER],
        by: "human",
        at: now(),
    });
    const detail = `${LATER}: nothing merged, ${ref.source} ${ref.id} keeps ${STAGE}`;
    return { status: "applied", detail: failure === null ? detail : `${detail}; ${failure}` };
}

async function merging(answering: MergeAnswering, head: string): Promise<Settlement> {
    const { tracker, ref, wait, now } = answering;
    const merged = await mergedPullRequest(answering, head);
    if (!merged.ok) {
        return { status: "failed", detail: merged.error };
    }
    const { pullRequests, reading } = merged.value;
    const { number } = reading;
    const finished = await finishMergedTask({ tracker, id: ref.id, wait });
    if (!finished.ok) {
        const { error, task } = finished;
        const warnings = task
            ? await labelMerged(pullRequests, number, task, answering.aliases)
            : [];
        const detail = `pull request #${number} is merged, but ${error}; answering again finishes the task`;
        return { status: "failed", detail: [detail, ...warnings].join("; ") };
    }
    const notes = await afterMerge(answering, merged.value, finished.value, now());
    return {
        status: "applied",
        detail: [appliedDetail(answering, merged.value), ...notes].join("; "),
    };
}

// Steps 1 to 3: the guards, the head the human saw, the merge and its read-back.
async function mergedPullRequest(answering: MergeAnswering, head: string): Promise<Result<Merged>> {
    const { state, ref, tools } = answering;
    const read = await workspaceGuards(state, ref, tools);
    if (!read.ok) {
        return read;
    }
    const { pullRequests, guards } = read.value;
    if (guards.outcome === "merged") {
        return { ok: true, value: { pullRequests, reading: guards.reading, already: true } };
    }
    if (guards.outcome !== "held") {
        return failed(guards.reason);
    }
    const merged = await mergeAt(pullRequests, guards.reading, head, answering);
    return merged.ok
        ? { ok: true, value: { pullRequests, reading: guards.reading, already: false } }
        : merged;
}

// `--match-head-commit` closes the gap between the comparison and the merge. An abbreviated head
// names the commit whose full sha starts with it, and GitHub is given that full sha.
async function mergeAt(
    pullRequests: PullRequests,
    { number, head: now }: MergeReading,
    head: string,
    { method, wait }: MergeAnswering,
): Promise<Result<void>> {
    if (!now.startsWith(head)) {
        return failed(
            `the head commit of pull request #${number} is now ${now}, not ${head} as asked: nothing was merged`,
        );
    }
    const merge = await pullRequests.merge(number, { method, head: now });
    if (!merge.ok) {
        return failed(`merging pull request #${number} by ${method}: ${merge.error}`);
    }
    const back = await readUntil(
        async () => pullRequests.state(number),
        ({ state }) => state === "MERGED",
        wait,
    );
    if (!back.ok) {
        return failed(`reading pull request #${number} back after the merge: ${back.error}`);
    }
    return back.value.state === "MERGED"
        ? { ok: true, value: undefined }
        : failed(
              `pull request #${number} reads ${back.value.state}, not MERGED, after the merge (${READ_BACK_TRIES})`,
          );
}

// Steps 5 and 6, then the labels of the pull request.
async function afterMerge(
    answering: MergeAnswering,
    { pullRequests, reading, already }: Merged,
    task: ReadTask,
    at: Date,
): Promise<string[]> {
    const { state, ref, before, value, method, aliases } = answering;
    const recorded = await recordTransition({
        state,
        ref,
        from: STAGE,
        answer: [value],
        by: "human",
        at,
    });
    const { number, url, head } = reading;
    const entry = {
        state,
        ref,
        labels: before,
        pullRequests,
        bots: answering.tools.bots,
        number,
        url,
        head,
        method,
        at,
        already,
    };
    const published = await publishMergeEntry(entry);
    const warnings = await labelMerged(pullRequests, number, task, aliases);
    return [recorded, published, ...warnings].filter((note) => note !== null);
}

function appliedDetail({ ref, method }: MergeAnswering, { reading, already }: Merged): string {
    const { number, head } = reading;
    const merge = already
        ? `pull request #${number} was already merged`
        : `merged pull request #${number} by ${method} on ${head}`;
    return `${merge}; closed ${ref.source} ${ref.id} and removed ${STAGE}, read back`;
}
