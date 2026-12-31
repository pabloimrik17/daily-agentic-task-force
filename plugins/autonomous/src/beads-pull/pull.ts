// The one sequence that pulls the Beads database (change pull-beads-before-launch, design D4):
// the `beads-pull` step and the triage questions mode share it, so the two cannot differ.

import type { BeadsSync } from "../label-triage/trackers/beads-sync.ts";
import type { BeadsPullData, BeadsPullFailure } from "./result.ts";

// With no remote there is nothing to pull; a remote list that fails counts as a failed pull.
// The pull's time limit is the CLI's unless given.
export const pullBeads = async (sync: BeadsSync, timeoutMs?: number): Promise<BeadsPullData> => {
    const remotes = await sync.remotes();
    if (!remotes.ok) {
        return { result: "failed", kind: "pull", error: remotes.error };
    }
    if (!remotes.value) {
        return { result: "no-remote" };
    }
    const pulled = await sync.pull(timeoutMs);
    return pulled.ok
        ? { result: "pulled" }
        : { result: "failed", kind: pulled.kind, error: pulled.error };
};

export const beadsPullReason = ({ kind, error }: BeadsPullFailure): string =>
    kind === "conflict" ? `a conflict is unresolved: ${error}` : `the pull failed: ${error}`;
