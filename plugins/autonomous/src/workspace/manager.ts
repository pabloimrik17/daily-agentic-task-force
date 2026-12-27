// The workspace manager contract (spec stage-sessions, "Workspace
// preparation"; design D4): a worktree per task branch, prepared before a
// session is created and released only on `--discard --release-workspace`.
// worktrunk is the one implementation.

import type { AutonomousConfig } from "../config.ts";
import type { Result } from "../result.ts";
import type { BranchPlan } from "./branch.ts";

export interface WorkspaceManager {
    // Applies the plan, then makes or reuses the worktree, and fails unless it ends on the branch at
    // the plan's commit. `created`: the worktree is new, whether or not the branch is. `applied`: the
    // plan was applied before the failure, so what it does to the branch is done.
    prepare(
        repository: string,
        branch: string,
        plan: BranchPlan,
    ): Promise<
        | { ok: true; value: { path: string; created: boolean } }
        | { ok: false; error: string; applied?: true }
    >;
    release(repository: string, branch: string): Promise<Result<void>>; // removes the worktree, keeps the branch
}

export type WorkspaceManagerFactory = (config: AutonomousConfig) => WorkspaceManager; // real: wt over execs; tests: fakes
