// Removing the workspace of a merged task (spec ready-to-merge-stage, "The workspace is removed after a
// merge"; design D10): `git worktree remove` with no --force, only when `git status --porcelain`
// is empty, and never the branch. Reconcile and select call it; a worktree that stays is a note.

import type { Exec } from "../exec.ts";

export type WorkspaceRemoval = { removed: true } | { removed: false; note: string };

export async function removeCleanWorkspace(
    git: Exec,
    workspace: { repository: string; path: string },
): Promise<WorkspaceRemoval> {
    const { repository, path } = workspace;
    const kept = (why: string): WorkspaceRemoval => ({
        removed: false,
        note: `workspace ${path} kept: ${why}`,
    });
    const status = await git(["-C", path, "status", "--porcelain"]);
    if (!status.ok) {
        return kept(status.error);
    }
    if (status.stdout.trim() !== "") {
        return kept("it has uncommitted or untracked changes");
    }
    // From the repository: the worktree being removed cannot be the directory git runs in.
    const removal = await git(["-C", repository, "worktree", "remove", path]);
    return removal.ok ? { removed: true } : kept(removal.error);
}
