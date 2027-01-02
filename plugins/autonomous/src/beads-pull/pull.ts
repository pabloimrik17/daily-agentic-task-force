import { CLI_TIMEOUT_MS } from "../exec.ts";
import {
    isSpent,
    ranOutBefore,
    timeLeft,
    type BeadsSync,
} from "../label-triage/trackers/beads-sync.ts";
import type { BeadsPullData, BeadsPullFailure } from "./result.ts";

const outOfTime = (call: string): BeadsPullData => ({
    result: "failed",
    kind: "pull",
    error: ranOutBefore(call),
});

// `left` is what remains of a deadline: it bounds the three calls, and none starts without time.
export const pullBeads = async (
    sync: BeadsSync,
    timeoutMs?: number,
    left?: () => number,
): Promise<BeadsPullData> => {
    const beforeListing = timeLeft(left);
    if (isSpent(beforeListing)) {
        return outOfTime("the remote listing");
    }
    const remotes = await sync.remotes(beforeListing);
    if (!remotes.ok) {
        return { result: "failed", kind: "pull", error: remotes.error };
    }
    if (!remotes.value) {
        return { result: "no-remote" };
    }
    const beforePull = timeLeft(left);
    if (isSpent(beforePull)) {
        return outOfTime("the pull");
    }
    const limit =
        beforePull === undefined ? timeoutMs : Math.min(timeoutMs ?? CLI_TIMEOUT_MS, beforePull);
    const pulled = await sync.pull(limit, left);
    return pulled.ok
        ? { result: "pulled" }
        : { result: "failed", kind: pulled.kind, error: pulled.error };
};

// A check that could not run is reported as a conflict too (spec autonomous-run).
export const beadsPullReason = ({ kind, error }: BeadsPullFailure): string =>
    kind === "pull" ? `the pull failed: ${error}` : `a conflict is unresolved: ${error}`;
