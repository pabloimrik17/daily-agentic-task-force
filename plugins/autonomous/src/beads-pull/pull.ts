import type { BeadsSync } from "../label-triage/trackers/beads-sync.ts";
import type { BeadsPullData, BeadsPullFailure } from "./result.ts";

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

// A check that could not run is reported as a conflict too (spec autonomous-run).
export const beadsPullReason = ({ kind, error }: BeadsPullFailure): string =>
    kind === "pull" ? `the pull failed: ${error}` : `a conflict is unresolved: ${error}`;
