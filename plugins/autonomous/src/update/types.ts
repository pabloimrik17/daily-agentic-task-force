// The shape every update check reports (spec update-check), wherever it runs: the
// `--update-check` mode, the start of a run, the loop between iterations and the restart.

import type { Exec } from "../exec.ts";
import type { HandoffQuestion } from "../runner.ts";

export const UPDATE_SCHEMA = "autonomous.update.v1";

export type UpdateOutcome =
    | "current" // the version that runs is the installed one (or, without --apply, the offered one)
    | "installed" // with --apply: the installed version differs from the one that runs
    | "held" // a hold is pending
    | "available" // without --apply: the marketplace offers another version
    | "skipped" // not an installed copy, no user-scope install, or the run lock was held
    | "failed" // a CLI call or a read failed or timed out
    | "off"; // runner.updateCheckMinutes is 0

export interface UpdateHold {
    id: string;
    reason: string;
}

export interface CopyVersion {
    version: string;
    directory: string;
}

export interface UpdateCheck {
    schema: typeof UPDATE_SCHEMA;
    outcome: UpdateOutcome;
    running: { version: string | null; directory: string }; // null: its plugin.json could not be read
    installed: CopyVersion | null; // the user-scope install as read last; null when none was read
    offered: string | null; // without --apply: the version the marketplace offers; null otherwise
    holds: UpdateHold[]; // the pending holds, in the declaring copy's order: the installed one, or root for failed, skipped and off
    line: string; // the outcome line, one plain line
    root: string; // installed.directory when the check read another installed version, a failed check included, else running.directory (always for skipped and off)
    question?: HandoffQuestion; // only when holds is not empty
}

export interface UpdateCheckOptions {
    apply: boolean;
    accept: readonly string[]; // ids of --accept-hold; empty otherwise
}

export interface UpdateCheckDeps {
    claude: Exec; // the `claude` CLI, with its output kept on a non-zero exit
    copyDir: string; // the plugin directory of the copy that runs: the parent of src/
    state: string; // the state directory, where accepted holds are recorded
    timeToInstall?: () => boolean; // whether enough time is left to run `claude plugin update`; absent, always
}
