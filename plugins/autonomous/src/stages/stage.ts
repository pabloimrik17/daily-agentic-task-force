// `prerequisites` runs in `launch` before anything is written; what it reads reaches `prompt` as
// `context`. `repositoryPrerequisites` reads only the repository, so `select` can check it for
// every candidate; `prerequisites` checks it too.

import type { AttemptRecord } from "../attempts/record.ts";
import type { AutonomousConfig } from "../config.ts";
import type { ContextReader } from "../context/types.ts";
import type { Exec } from "../exec.ts";
import type { TrackerTask } from "../label-triage/trackers/tracker.ts";
import type { PullRequests } from "../pull-request/port.ts";
import type { ExternalReviewConfig } from "../review-bots/types.ts";
import type { WorkTask } from "../select/types.ts";
import type { SessionTool } from "../sessions/manager.ts";

// Every stage an attempt may name: `test` and the stage labels.
export const STAGE_IDS = [
    "test",
    "grill-me",
    "proposal",
    "implement",
    "verify",
    "code-review",
    "qa",
    "external-review",
    "wrap-up",
    "ready-to-merge",
] as const;

export type StageId = (typeof STAGE_IDS)[number];

export function isStageId(value: string): value is StageId {
    return (STAGE_IDS as readonly string[]).includes(value);
}

interface StageReaders {
    context: ContextReader; // of the task's source
    pullRequests: PullRequests; // bound to the repository
    openspec: Exec;
    git: Exec; // run with `-C <directory>`
}

export interface StageEnv {
    tool: SessionTool;
    home: string;
    task: WorkTask; // read again and detailed
    repository: string; // absolute path
    branch: string; // the workspace branch the attempt will use
    readers: StageReaders;
    // What the external review's prerequisites read besides the readers (design D5 of
    // add-external-review-stage): `review.external` and the run's clock. Launch always gives it;
    // optional so that a stage reading neither is tested without it.
    externalReview?: { config: ExternalReviewConfig; now: Date };
    // What the obsolescence check of grill-me and proposal reads besides the readers (design D2 of
    // add-obsolescence-check): `obsolescence` and the run's clock, optional likewise.
    obsolescence?: { config: AutonomousConfig["obsolescence"]; now: Date };
}

export type StageContext = Readonly<Record<string, string>>;

// `unreadable`: the check could not read what it needs, as opposed to reading it and finding the
// prerequisite missing. `launch` waits either way.
export type StagePrerequisites =
    | { ok: true; context: StageContext }
    | { ok: false; reason: string; unreadable?: true };

export type ReadResult<T> =
    | { ok: true; value: T }
    | { ok: false; error: string; unreadable?: true };

type ReadFailure = Extract<ReadResult<unknown>, { ok: false }>;

export function notMet({ error, unreadable }: ReadFailure): StagePrerequisites {
    return unreadable === true
        ? { ok: false, reason: error, unreadable }
        : { ok: false, reason: error };
}

// `unreadable`: as for `StagePrerequisites`. `select` excludes no task for it.
export type RepositoryPrerequisites =
    | { ok: true }
    | { ok: false; reason: string; unreadable?: true };

export interface StagePromptInput {
    attempt: AttemptRecord;
    task: WorkTask;
    resultPath: string; // absolute path of the result marker the agent writes
    context: StageContext;
}

export interface Stage {
    id: StageId;
    emoji: string;
    prerequisites(env: StageEnv): Promise<StagePrerequisites>;
    repositoryPrerequisites?(repository: string): Promise<RepositoryPrerequisites>;
    agentArgs(tool: SessionTool): string[]; // model and effort flags the stage wants
    prompt(input: StagePromptInput): string; // the whole prompt file
    completed(task: TrackerTask): boolean; // the tracker check; reconcile checks the marker
    // The tracker check of an attempt whose marker reports `round-ended`; a stage without it never
    // accepts that outcome.
    roundEnded?(task: TrackerTask): boolean;
    // The tracker check of an attempt whose marker reports `deferred` (a merge answered Later);
    // reconcile also needs the attempt's record of that answer. A stage without it never accepts
    // that outcome.
    deferred?(task: TrackerTask): boolean;
}

// The model and effort of grill-me and the OpenSpec stages; DOT-119 replaces the fixed model. No
// codex flags: their prerequisites never let a codex session start.
const OPUS_HIGH: Record<SessionTool, readonly string[]> = {
    claude: ["--model", "opus", "--effort", "high"],
    codex: [],
};

export const opusHighArgs = (tool: SessionTool): string[] => [...OPUS_HIGH[tool]];
