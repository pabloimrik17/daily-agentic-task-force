// Shared shapes of the select step (spec work-selection): the readers it uses
// beside the triage trackers (design D2), the exclusions (D3), the stages (D4),
// the comparison (D6) and the step's data (D9).

import type { AutonomousConfig, Scope, Source } from "../config.ts";
import type { AutonomyLabel, StageLabel } from "../label-contract/contract.ts";
import type { TrackerResult, TrackerTask } from "../label-triage/trackers/tracker.ts";
import type { BotStatus } from "../review-bots/classify.ts";

export interface TaskLink {
    id: string;
    url: string | null;
}

export interface WorkTask extends TrackerTask {
    priority: string | null; // the tracker's own priority label; null when it has none (GitHub)
    blocks: string[]; // ids this task blocks while it is open
    blockedBy: string[]; // open blockers
    children: string[] | null; // open children; null until detail reads them (GitHub, Linear)
    childCount: number | null; // children in all, closed included; null until detail reads them
    project: string | null; // Linear project name, read by detail; null elsewhere, when absent and before detail
    repository: string | null; // GitHub "owner/name", from the id; null elsewhere
    // A GitHub task is false until detail reads its issue type. Selection never reads it.
    bug: boolean;
    url?: string | null; // filled by detail; null when the tracker has none (Beads)
    parent?: TaskLink | null; // filled by detail; null when the task is not a subtask
}

export interface WorkReader {
    source: Source;
    list(): Promise<TrackerResult<WorkTask[]>>; // open tasks, as label-triage defines them per source
    // The tasks in the order given, or one error; fills description and children when the listing
    // lacks them. An empty list makes no call.
    details(tasks: readonly WorkTask[]): Promise<TrackerResult<WorkTask[]>>;
}

// Details one task after another; the first failure ends the read.
export async function oneByOne(
    tasks: readonly WorkTask[],
    read: (task: WorkTask) => Promise<TrackerResult<WorkTask>>,
): Promise<TrackerResult<WorkTask[]>> {
    const detailed: WorkTask[] = [];
    for (const task of tasks) {
        const result = await read(task);
        if (!result.ok) return result;
        detailed.push(result.value);
    }
    return { ok: true, value: detailed };
}

export type WorkReaderFactory = (config: AutonomousConfig) => WorkReader[]; // one per enabled source

export type StageName = StageLabel;

export type Exclusion =
    | "classification"
    | "open-attempt"
    | "taken"
    | "triage-me"
    | "no-loop"
    | "labelled-this-run"
    | "unsupported-stage"
    | "blocked"
    | "split"
    | "repository"
    | "repository-prerequisites"
    | "waiting-for-replies" // a task in wrap-up whose decision threads hold no reply
    | "waiting-for-review" // a task in wrap-up awaiting a person's new review
    | "waiting-for-review-bots"
    | "merged" // a ready-to-merge task whose pull request is merged
    | "asked-later" // a ready-to-merge task whose merge question was answered `later`
    | "no-free-slot"
    | "prerequisites" // checked for the chosen task only, after the comparison
    | "unreadable-prerequisites" // only in a loop, for a task whose read failed before
    | "task-loop"; // only in select: a live task loop follows the task (design D5 of add-task-loop)

type Autonomy = AutonomyLabel;

// A task every check permitted, with what the comparison needs about it.
export interface Candidate {
    task: WorkTask; // after details(): description and children filled
    scope: Scope;
    autonomy: Autonomy | null; // null for a task in grill-me without one
    stage: StageName;
}

export interface Excluded {
    source: Source;
    id: string;
    title: string;
    reason: Exclusion;
    // The reason text: launch's, the open attempt's id and state, the open blockers or subtasks
    // (design D3 of add-task-loop), or the pid of the task loop that follows the task.
    detail: string | null;
    stuck: boolean; // only a person can remove the exclusion (isStuck)
    scope: Scope | null; // null only when the task fails classification
    wait?: ReviewBotsWait; // only under waiting-for-review-bots
    until?: string; // only under asked-later: when the wait ends, ISO 8601
    retry?: true; // only under merged: finishing the task failed, so the next run tries again
}

// Why a task in external-review waits (spec review-bots, "The wait is reported").
export interface ReviewBotsWait {
    pullRequest: { number: number; url: string } | null; // null when none was found
    draft: "marked-ready" | "left-draft" | null; // null when it was not a draft
    bots: BotStatus[]; // empty when the pull request could not be read
    running: string[]; // the checks of the pull request that have not ended
    reasons: string[]; // the settled check's, or why the pull request cannot be read or marked ready
}

export interface SelectionRequest {
    model: string;
    effort: string;
    machineScope: Scope;
    candidates: Candidate[];
}

export interface SelectionAnswer {
    source: Source;
    id: string;
    explanation: string;
    exception: string | null;
}

type SelectionResult = { ok: true; answer: SelectionAnswer } | { ok: false; error: string };

export type SelectionExec = (request: SelectionRequest) => Promise<SelectionResult>;

export interface SelectedUnit {
    source: Source;
    id: string;
    title: string;
    stage: StageName;
    autonomy: Autonomy | null;
    scope: Scope;
    explanation: string;
    exception: string | null; // non-null only when scope differs from the machine scope
}

export interface Unreadable {
    source: Source;
    id: string;
    reason: string;
}

type Summary = { source: Source; id: string; title: string; scope: Scope; stage: StageName };

export interface SelectData {
    machineScope: Scope | null;
    selected: SelectedUnit | null;
    candidates: Summary[]; // the candidates compared: those at the most advanced stage
    setAside: Summary[]; // candidates at a less advanced stage, left for a later run
    excluded: Excluded[];
    readyToClose: { source: Source; id: string; title: string }[]; // split parents whose children are all closed
    noLoop?: { source: Source; id: string; title: string }[]; // every open task read that carries no-loop, whatever its exclusion; absent until the tasks are read
    comparison: { model: string; effort: string } | null; // set only when the LLM was called
    unreadable: Unreadable | null; // the task whose prerequisites made the step not evaluable
    taskLoopsUnreadable?: string[]; // task loops whose lock or arguments cannot be read; absent: none
}
