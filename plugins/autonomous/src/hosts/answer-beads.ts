// The Beads database of the host that answers: its pull, and the reason when it is not in step.

import { beadsPullReason, pullBeads } from "../beads-pull/pull.ts";
import type { BeadsPullData } from "../beads-pull/result.ts";
import { readUnpushed } from "../beads-push/record.ts";
import { errorText } from "../update/copy.ts";
import type { AnsweringHost } from "./answering-host.ts";
import type { BeadsState } from "./request-beads.ts";

// A record that cannot be read may hold writes to push.
export const isUnpushed = async (state: string): Promise<boolean> => {
    try {
        return (await readUnpushed(state)) !== null;
    } catch {
        return true;
    }
};

const stateAfter = (pull: BeadsPullData): BeadsState => {
    if (pull.result === "failed") {
        return { state: "failed", reason: beadsPullReason(pull) };
    }
    return { state: pull.result === "pulled" ? "in step" : "no remote" };
};

// It never rejects: what does not depend on Beads goes on without it.
export const pullHere = async (
    { ctx, now }: Pick<AnsweringHost, "ctx" | "now">,
    limitMs: number,
): Promise<BeadsState> => {
    const { config: load, io } = ctx;
    if (!load.ok) {
        return { state: "failed", reason: load.error };
    }
    const { beads } = load.config.sources;
    if (!beads.enabled || io.beadsSync === undefined) {
        return { state: "not enabled" };
    }
    const end = now().getTime() + limitMs;
    try {
        const sync = io.beadsSync(beads, { failOnLateExit: true });
        return stateAfter(await pullBeads(sync, limitMs, () => end - now().getTime()));
    } catch (error) {
        return { state: "failed", reason: errorText(error) };
    }
};

// A source that is not enabled is told before these are read, so there only the sync is missing.
const OUT_OF_STEP: Record<Exclude<BeadsState["state"], "in step" | "failed">, string> = {
    "not enabled": "Beads cannot be pulled on this host",
    "no remote": "the Beads database has no remote",
    "not checked": "another run holds the run lock of this host",
};

// Why no Beads task can be judged or launched here; null when Beads is in step.
export const whyOutOfStep = (beads: BeadsState): string | null => {
    if (beads.state === "in step") {
        return null;
    }
    return beads.state === "failed" ? beads.reason : OUT_OF_STEP[beads.state];
};
