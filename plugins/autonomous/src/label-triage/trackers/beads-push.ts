// The one Beads push sequence: check the remotes, push and, when the push is rejected as behind,
// pull and push once more. It never retries a second time and never resolves a conflict.

import {
    isSpent,
    ranOutBefore,
    RETRY_PULL_TIMEOUT_MS,
    timeLeft,
    type BeadsSync,
    type PushResult,
} from "./beads-sync.ts";

export type BeadsPushData =
    // `retried`: a second push was made.
    | { result: "pushed"; retried: boolean }
    | { result: "no-remote"; retried: boolean }
    | { result: "failed"; retried: boolean; error: string };

// No second push was made by the time a call could not start.
const outOfTime = (call: string): BeadsPushData => ({
    result: "failed",
    retried: false,
    error: ranOutBefore(call),
});

// bd exits 0 without pushing when the database has no remote, so a success is not always a push.
function answered(pushed: PushResult, isRetried: boolean): BeadsPushData {
    if (!pushed.ok) {
        return { result: "failed", retried: isRetried, error: pushed.error };
    }
    return { result: pushed.noRemote ? "no-remote" : "pushed", retried: isRetried };
}

// `left` gives what remains of a deadline; with none, every call keeps its own limit.
export async function pushBeads(
    sync: BeadsSync,
    { left }: { left?: () => number } = {},
): Promise<BeadsPushData> {
    const beforeListing = timeLeft(left);
    if (isSpent(beforeListing)) {
        return outOfTime("the remote listing");
    }
    const remotes = await sync.remotes(beforeListing);
    if (!remotes.ok) {
        return { result: "failed", retried: false, error: remotes.error };
    }
    if (!remotes.value) {
        return { result: "no-remote", retried: false };
    }
    const beforePush = timeLeft(left);
    if (isSpent(beforePush)) {
        return outOfTime("the push");
    }
    const first = await sync.push(beforePush);
    if (first.ok || !first.behind) {
        return answered(first, false);
    }
    const beforePull = timeLeft(left);
    if (isSpent(beforePull)) {
        return outOfTime("the pull");
    }
    const pullLimit = Math.min(RETRY_PULL_TIMEOUT_MS, beforePull ?? RETRY_PULL_TIMEOUT_MS);
    const pulled = await sync.pull(pullLimit, left);
    if (!pulled.ok) {
        return { result: "failed", retried: false, error: pulled.error };
    }
    const beforeSecond = timeLeft(left);
    if (isSpent(beforeSecond)) {
        return outOfTime("the second push");
    }
    // The second push is the last, whatever it answers.
    return answered(await sync.push(beforeSecond), true);
}
