// Applying a transition (spec label-contract, "A transition replaces the stage"), shared by
// answer mode and transition mode. Nothing besides the stage left and, when an autonomy is
// answered, the other autonomy is ever removed from the task, aliases included; the labels of its
// pull request follow pull-request/labels.ts.

import { latestRecord } from "../attempts/latest.ts";
import type { AttemptRecord, AttemptWorkspace, TaskRef } from "../attempts/record.ts";
import { listRecords } from "../attempts/state.ts";
import type { AutonomousConfig } from "../config.ts";
import {
    isAutonomyLabel,
    type AutonomyLabel,
    type ContractLabel,
} from "../label-contract/contract.ts";
import type { Tracker, TrackerResult } from "../label-triage/trackers/tracker.ts";
import { labelCheckFor, missingLabelDetail, READ_BACK_MISMATCH } from "../label-triage/write.ts";
import { labelsWarning, updateBranchLabels, wantedLabels } from "../pull-request/labels.ts";
import type { PullRequestsFactory } from "../pull-request/port.ts";
import { READ_BACK_TRIES, readUntil, type Wait } from "../read-back.ts";
import type { AnswerStatus } from "../runner.ts";
import { followStage } from "../state-mapping/follow.ts";
import type { GuardTools } from "./guards.ts";
import { markReady } from "./ready.ts";
import type { StageRow } from "./table.ts";

export interface Applying {
    tracker: Tracker;
    ref: TaskRef;
    row: StageRow; // the merge is applied by ../merge/apply.ts
    before: readonly string[];
    bug: boolean; // whether it is a bug task, by the same read as `before`
    // Only the transition out of grill-me sets one.
    autonomy?: AutonomyLabel;
    wait?: Wait;
    state: string; // where the attempts are read, to find the pull request to mark ready and to label
    tools: GuardTools;
    // Where the stage's mapped state and the source's aliases are read from; without it no state is
    // written and no alias counts.
    config?: AutonomousConfig;
}

// `notes`: what an applied transition left undone, such as a pull request it did not mark ready or
// did not label.
export interface Settlement {
    status: AnswerStatus;
    detail: string;
    notes?: string[];
}

interface Moving {
    tracker: Tracker;
    ref: TaskRef;
    row: StageRow;
    before: string[];
    adds: string[]; // every label the transition adds, present already or not
    added: string[];
    removed: string[];
    wait?: Wait;
    state: string;
    tools: GuardTools;
    notes: string[];
}

const NOTHING_REMOVED = "; nothing was removed";

export const list = (labels: readonly string[]) => `[${labels.join(", ")}]`;

const lookupWarning = (error: string): string => labelsWarning("finding the pull request", error);

const messageOf = (error: unknown): string =>
    Error.isError(error) ? error.message : String(error);

/** The open pull request of a workspace's branch, brought in line; returns the warnings, never rejects. */
export const labelBranch = async (
    pullRequests: PullRequestsFactory,
    { repository, branch }: AttemptWorkspace,
    wanted: readonly ContractLabel[],
): Promise<string[]> => {
    try {
        // The worktree may be gone, so the repository is where the lookup runs.
        const { warnings } = await updateBranchLabels(pullRequests(repository), branch, wanted);
        return warnings;
    } catch (error) {
        return [lookupWarning(messageOf(error))];
    }
};

const labelLatestPullRequest = async (
    { ref, bug, state, tools, config }: Applying,
    labels: readonly string[],
): Promise<string[]> => {
    let latest: AttemptRecord | undefined;
    try {
        latest = latestRecord(await listRecords(state), ref);
    } catch (error) {
        return [lookupWarning(`reading the attempts: ${messageOf(error)}`)];
    }
    return latest === undefined
        ? [lookupWarning("no attempt record of the task on this machine")]
        : labelBranch(
              tools.pullRequests,
              latest.workspace,
              wantedLabels({ labels, bug }, config?.sources[ref.source].aliases),
          );
};

const labelsAfter = ({ before, added }: Moving, removed: readonly string[]): string[] =>
    [...before, ...added].filter((label) => !removed.includes(label));

export async function applyTransition(applying: Applying): Promise<Settlement> {
    type Phase = (moving: Moving) => Promise<string | null>;
    const moving = plan(applying);
    const phases: Phase[] = [checkLabels, markPhase, addPhase, removePhase];
    for (const phase of phases) {
        const failure = await phase(moving);
        if (failure !== null) {
            return { status: "failed", detail: failure };
        }
    }
    const { notes } = moving;
    const notice =
        applying.config === undefined
            ? null
            : await followStage(applying.config, moving.tracker, moving.ref, moving.row.to);
    if (notice !== null) {
        notes.push(notice);
    }
    notes.push(...(await labelLatestPullRequest(applying, labelsAfter(moving, moving.removed))));
    const applied: Settlement = { status: "applied", detail: appliedDetail(moving) };
    return notes.length === 0 ? applied : { ...applied, notes };
}

// The stage left goes last, so a removal cut short always leaves the task in it and
// a second try completes it.
function plan(applying: Applying): Moving {
    const { tracker, ref, row, before, autonomy, wait, state, tools } = applying;
    const adds = autonomy === undefined ? [row.to] : [autonomy, row.to];
    const added = adds.filter((label) => !before.includes(label));
    const replaced =
        autonomy === undefined
            ? []
            : before.filter((label) => isAutonomyLabel(label) && label !== autonomy);
    return {
        tracker,
        ref,
        row,
        before: [...before],
        adds,
        added,
        removed: [...replaced, row.from],
        wait,
        state,
        tools,
        notes: [],
    };
}

// One listing before any write; Beads is never checked.
async function checkLabels({ tracker, ref, adds }: Moving): Promise<string | null> {
    const check = await labelCheckFor(tracker);
    if (!check.ok) {
        return check.error;
    }
    const absent = adds.find((label) => !check.value(label, ref.id));
    return absent === undefined ? null : missingLabelDetail(absent, ref.source);
}

// Design D13: the check guard and the marking run after the label listing and before any label
// write, so a failure of either applies nothing and running the transition again repeats them.
async function markPhase(moving: Moving): Promise<string | null> {
    const { row, state, ref, tools, notes } = moving;
    if (row.to !== "external-review") {
        return null;
    }
    const marked = await markReady(state, ref, tools);
    if (!marked.ok) {
        return marked.error;
    }
    if (marked.value !== null) {
        notes.push(marked.value);
    }
    return null;
}

// Labels are added before any is removed, so a failure here leaves the stage in place.
async function addPhase(moving: Moving): Promise<string | null> {
    const { tracker, ref, before, added } = moving;
    for (const label of added) {
        const write = await tracker.addLabel(ref.id, label);
        if (!write.ok) {
            const after = await labelsNow(moving);
            return `${write.error} ${labelSets(before, after)}${NOTHING_REMOVED}`;
        }
    }
    const failure = await readBack(moving, []);
    return failure === null ? null : `${failure}${NOTHING_REMOVED}`;
}

async function removePhase(moving: Moving): Promise<string | null> {
    const { tracker, ref, before, removed } = moving;
    for (const label of removed) {
        const write = await tracker.removeLabel(ref.id, label);
        if (!write.ok) {
            const after = await labelsNow(moving);
            return `${write.error} ${labelSets(before, after)}${stillInStage(moving, after)}`;
        }
    }
    return readBack(moving, removed);
}

async function readLabels({ tracker, ref }: Moving): Promise<TrackerResult<string[]>> {
    const read = await tracker.readTask(ref.id);
    return read.ok ? { ok: true, value: read.value.labels } : read;
}

async function labelsNow(moving: Moving): Promise<string[] | null> {
    const read = await readLabels(moving);
    return read.ok ? read.value : null;
}

function labelSets(before: readonly string[], after: readonly string[] | null): string {
    return after === null
        ? `(before ${list(before)})`
        : `(before ${list(before)} → after ${list(after)})`;
}

function stillInStage({ row }: Moving, after: readonly string[] | null): string {
    return after === null || after.includes(row.from)
        ? `; ${row.from} may remain beside ${row.to}, answering again completes the transition`
        : "";
}

// The read-back is read again while the labels differ: the tracker's reads can lag its writes.
async function readBack(moving: Moving, removed: readonly string[]): Promise<string | null> {
    const { before, added, wait } = moving;
    const expected = new Set(labelsAfter(moving, removed));
    const read = await readUntil(
        async () => readLabels(moving),
        (labels) => areSameLabels(labels, expected),
        wait,
    );
    const after = read.ok ? read.value : null;
    const tail = removed.length === 0 ? "" : stillInStage(moving, after);
    if (!read.ok) {
        return `${read.error} ${labelSets(before, null)}${tail}`;
    }
    if (areSameLabels(read.value, expected)) {
        return null;
    }
    const minus = removed.length === 0 ? "" : ` - ${list(removed)}`;
    return `${READ_BACK_MISMATCH}: before ${list(before)} + ${list(added)}${minus} → after ${list(read.value)} (${READ_BACK_TRIES})${tail}`;
}

function areSameLabels(labels: readonly string[], expected: ReadonlySet<string>): boolean {
    const found = new Set(labels);
    return found.size === expected.size && expected.isSubsetOf(found);
}

function appliedDetail({ ref, added, removed, notes }: Moving): string {
    const parts = [
        ...(added.length === 0 ? [] : [`added ${added.join(", ")}`]),
        `removed ${removed.join(", ")}`,
    ];
    return [`${parts.join(", ")} on ${ref.source} ${ref.id}, read back`, ...notes].join("; ");
}
