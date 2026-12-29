// Shared shapes of the select step (spec work-selection): the readers it uses
// beside the triage trackers (design D2), the exclusions (D3), the stages (D4),
// the comparison (D6) and the step's data (D9).

import type { AutonomousConfig, Scope, Source } from "../config.ts";
import type { HostEligibility } from "../dispatch/eligible.ts";
import type { AutonomyLabel, StageLabel } from "../label-contract/contract.ts";
import type { TrackerResult, TrackerTask } from "../label-triage/trackers/tracker.ts";
import type { ForgeCause } from "../pull-request/failures.ts";
import type { ForgeName } from "../pull-request/forge.ts";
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
    list: () => Promise<TrackerResult<WorkTask[]>>; // open tasks, as label-triage defines them per source
    // The tasks in the order given, or one error; fills description and children when the listing
    // lacks them. An empty list makes no call.
    details: (tasks: readonly WorkTask[]) => Promise<TrackerResult<WorkTask[]>>;
}

export type WorkReaderFactory = (config: AutonomousConfig) => WorkReader[]; // one per enabled source

export type StageName = StageLabel;

export type Exclusion =
    | "classification"
    | "open-attempt"
    | "taken"
    | "triage-me"
    | "no-loop"
    | "unsupported-stage"
    | "blocked"
    | "split"
    | "host-out" // the host of the task's attempts cannot take it now
    | "repository"
    | "repository-prerequisites"
    | "forge-failure" // a read of the task's forge or of its repository there failed in this run
    | "waiting-for-replies" // a task in wrap-up whose decision threads hold no reply
    | "waiting-for-review" // a task in wrap-up awaiting a person's new review
    | "waiting-for-review-bots"
    | "merged" // a ready-to-merge task whose pull request is merged
    | "asked-later" // a ready-to-merge task whose merge question was answered `later`
    | "no-host" // only in a loop with other hosts: none can take the task
    | "no-free-slot"
    | "scope-not-accepted" // Other candidate exclusions take precedence.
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
    // Only under waiting-for-review-bots, or under forge-failure when the read that failed came after
    // the pull request was marked ready.
    wait?: ReviewBotsWait;
    host?: string; // only under waiting-for-review-bots: the other host that marked the draft ready
    markedReady?: MarkedReady; // absent when `host` tells it
    elsewhere?: true; // only under open-attempt: it is on another host, which `detail` names
    until?: string; // only under asked-later: when the wait ends, ISO 8601
    retry?: true; // only under merged: finishing the task failed, so the next run tries again
    failure?: SetAsideFailure; // only under forge-failure
}

// The forge failure that set a task aside. `forge` and `repository` name one entry of the step's
// `forgeFailures`.
export interface SetAsideFailure {
    forge: ForgeName;
    repository: string | null; // "owner/name"; null: the whole forge
    cause: ForgeCause;
    read: boolean; // met by a read of this very task, so the loop checks it first in the next iteration
}

// The other host that marked the task's draft ready in this iteration, told beside what this
// machine says of the task.
export interface MarkedReady {
    host: string;
    pullRequest: ReviewBotsWait["pullRequest"];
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
}

export interface Unreadable {
    source: Source;
    id: string;
    reason: string;
}

interface Summary {
    source: Source;
    id: string;
    title: string;
    scope: Scope;
    stage: StageName;
    markedReady?: MarkedReady;
}

export type SetAsideReason = "lower-scope-tier" | "less-advanced-stage";

export interface SelectData {
    machineScope: Scope | null;
    acceptedScopes?: readonly Scope[]; // only in an iteration with other hosts, whose scopes count too
    selected: SelectedUnit | null;
    candidates: Summary[]; // Only the most advanced stage in the first eligible scope.
    setAside: (Summary & { reason: SetAsideReason })[];
    excluded: Excluded[];
    readyToClose: { source: Source; id: string; title: string }[]; // split parents whose children are all closed
    noLoop?: { source: Source; id: string; title: string }[]; // every open task read that carries no-loop, whatever its exclusion; absent until the tasks are read
    // Set only when the LLM was called; `host` when another host called it.
    comparison: { model: string; effort: string; host?: string } | null;
    hostEligibility?: HostEligibility; // where the selected unit can go; only in an iteration with other hosts
    unreadable: Unreadable | null; // the task whose prerequisites made the step not evaluable
    // Each forge failure of the run once, in the order they were met; absent: none. `count` is the
    // tasks excluded for it: 0 when only a task that is left out, or excluded for another reason, met it.
    forgeFailures?: (Omit<SetAsideFailure, "read"> & { reason: string; count: number })[];
    taskLoopsUnreadable?: string[]; // task loops whose lock or arguments cannot be read; absent: none
}
