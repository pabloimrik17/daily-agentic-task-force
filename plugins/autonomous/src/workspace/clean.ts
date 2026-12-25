// Removing the workspace of a merged task (spec ready-to-merge-stage, "The workspace is removed after a
// merge"; design D10): `git worktree remove` with no --force, only when `git status --porcelain`
// is empty, and never the branch. Reconcile and select call it; a worktree that stays is a note.
// Both commands show every untracked file, so status.showUntrackedFiles=no cannot hide one from
// the check here or from the one `worktree remove` makes before it deletes the directory.

import type { Exec } from "../exec.ts";

const UNTRACKED_SHOWN = ["-c", "status.showUntrackedFiles=all"];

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
    const status = await git([...UNTRACKED_SHOWN, "-C", path, "status", "--porcelain"]);
    if (!status.ok) {
        return kept(status.error);
    }
    if (status.stdout.trim() !== "") {
        return kept("it has uncommitted or untracked changes");
    }
    // From the repository: the worktree being removed cannot be the directory git runs in.
    const removal = await git([...UNTRACKED_SHOWN, "-C", repository, "worktree", "remove", path]);
    return removal.ok ? { removed: true } : kept(removal.error);
}
