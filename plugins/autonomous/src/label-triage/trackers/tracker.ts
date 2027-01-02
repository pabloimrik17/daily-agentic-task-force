import type { AutonomousConfig, Source } from "../../config.ts";

export interface TrackerTask {
    source: Source;
    id: string; // beads: bd id; github: "<owner/name>#<number>"; linear: identifier "DOT-82"
    title: string;
    description: string | null; // null when the listing cannot carry it (Linear); readTask fills it
    labels: string[]; // label names exactly as the tracker spells them
    status: string; // tracker's own status/state name, informative only
    updatedAt: string; // RFC 3339 as the tracker prints it ("" if unknown)
    closed: boolean; // beads status "closed"; github state "CLOSED"; linear completed, canceled or Duplicate
}

export type ReadTask = TrackerTask & { bug: boolean };

export interface TrackerLabel {
    scope: string; // where the label lives: beads "beads"; github the repo "owner/name"; linear "workspace" or the team key
    name: string;
    colour: string | null; // normalised "#rrggbb" lower-case, or null when the tracker has no colours (beads)
    id?: string; // linear: the label's id, which a recolour needs; absent on github and beads
}

// Where a state stands in the work, read from the tracker's own data; the proposed mapping is
// made from it.
export type StatePhase = "unstarted" | "started";

export interface TrackerState {
    name: string; // as the tracker spells it: what a state write takes
    finished: boolean; // linear completed, canceled or Duplicate; beads closed or category done
    phase: StatePhase | null; // linear type unstarted or started; beads category active or wip
}

export type TrackerResult<T> = { ok: true; value: T } | { ok: false; error: string };
// every error message names the CLI command that failed, e.g. `bd list --json …: bd CLI not found on PATH`,
// `linear issue query --all-teams: Linear CLI is not authenticated, run \`linear auth login\``

export interface Tracker {
    source: Source;
    labelScopes: readonly string[]; // scopes the bootstrap must process: beads [], github the configured repos, linear ["workspace"]
    createsLabels: boolean; // beads false (labels exist by use), github true, linear true
    listTasks: () => Promise<TrackerResult<TrackerTask[]>>; // only open tasks (per source: see beads.ts, github.ts, linear.ts)
    readTask: (id: string) => Promise<TrackerResult<ReadTask>>;
    addLabel: (id: string, label: string) => Promise<TrackerResult<void>>;
    // Three callers: the stage sessions remove `taken`; the transition removes the stage
    // it leaves and the autonomy it replaces; label triage removes `triage-me` and only
    // that. Removing a label the task does not carry is tracker-defined: read the task first.
    removeLabel: (id: string, label: string) => Promise<TrackerResult<void>>;
    // Closes the task as done; a task that is already closed succeeds.
    closeTask: (id: string) => Promise<TrackerResult<void>>;
    // Closes the task as cancelled, with the reason where the tracker keeps one (beads); a task
    // that is already closed succeeds. Linear moves it to the team's canceled state.
    cancelTask: (id: string, reason: string) => Promise<TrackerResult<void>>;
    updateDescription: (id: string, file: string) => Promise<TrackerResult<void>>; // file: path of the new description
    addComment: (id: string, file: string) => Promise<TrackerResult<void>>; // file: path of the comment body
    readComments: (id: string) => Promise<TrackerResult<string[]>>; // comment bodies, oldest first
    listLabels: () => Promise<TrackerResult<TrackerLabel[]>>; // all scopes at once
    createLabel: (scope: string, name: string, colour: string) => Promise<TrackerResult<void>>; // beads: { ok: false, error: "Beads needs no label creation: labels exist by use" }
    // Bootstrap only. Linear needs `label.id`; beads always refuses.
    recolourLabel: (label: TrackerLabel, colour: string) => Promise<TrackerResult<void>>;
    // Where states are scoped: linear the team keys, beads ["beads"], github none.
    listStateScopes: () => Promise<TrackerResult<string[]>>;
    // The scope's states in the tracker's order, read from the scope itself, never from a task.
    // Beads ignores the scope; github refuses.
    readStates: (scope: string) => Promise<TrackerResult<TrackerState[]>>;
    // Unconditional: no read of the task's state before or after. GitHub refuses.
    writeState: (id: string, state: string) => Promise<TrackerResult<void>>;
    // Names of the states the scope's Git automation moves issues to (linear, one team per call);
    // beads and github have none.
    readGitAutomation: (scope: string) => Promise<TrackerResult<string[]>>;
}

export interface Trackers {
    beads: Tracker;
    github: Tracker;
    linear: Tracker;
}
export type TrackerFactory = (config: AutonomousConfig) => Trackers; // real: CLI-backed from execs; tests: fakes
