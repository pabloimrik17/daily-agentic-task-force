// The push of this machine's Beads database, which another host reads a Beads task from. What came of
// the last one is kept in the loop's memory: while it failed, each iteration makes one more. So does
// one that finds writes to push on record, which a restart of the loop does not forget.

import { pushAnyway, pushUnpushed } from "../beads-push/push.ts";
import type { OwnPush } from "../dispatch/host-push.ts";
import { isUnpushed } from "../hosts/answer-beads.ts";
import type { PushReport } from "../hosts/request-beads.ts";
import type { BeadsSync } from "../label-triage/trackers/beads-sync.ts";
import { errorText } from "../update/copy.ts";
import { oneLine } from "../update/install.ts";
import type { HostMemory } from "./host-inventory.ts";

const PUSH_MS = 280_000;

interface OwnBeads {
    // A `sync` of null: Beads is not enabled, or no sync is wired.
    source: () => { ok: true; sync: BeadsSync | null } | { ok: false; error: string };
    state: string; // the state directory, with the record of writes to push
    now: () => Date;
}

const failed = (reason: string): PushReport => ({ outcome: "failed", reason: oneLine(reason) });

type Pushing = (
    state: string,
    sync: BeadsSync | null,
    left: () => number,
    now: () => Date,
) => Promise<PushReport>;

// Before a launch, and again after a failure: whatever the record says.
const always: Pushing = async (state, sync, left, now) => {
    if (sync === null) {
        return failed("Beads is not enabled on this machine");
    }
    const pushed = await pushAnyway(state, sync, left, now);
    if (pushed.result === "failed") {
        return failed(pushed.error);
    }
    return pushed.result === "no-remote"
        ? failed("the Beads database has no remote")
        : { outcome: "pushed" };
};

// Only what the record tells of, by the rules of a command on a host: with no remote, nothing is left
// to push.
const recorded: Pushing = async (state, sync, left, now) => {
    const pushed = await pushUnpushed(state, sync, left, now);
    return pushed.outcome === "failed" ? failed(pushed.reason) : { outcome: pushed.outcome };
};

const pushFrom = async (
    { source, state, now }: OwnBeads,
    pushing: Pushing,
): Promise<PushReport> => {
    const end = now().getTime() + PUSH_MS;
    const beads = source();
    return beads.ok
        ? pushing(state, beads.sync, () => end - now().getTime(), now)
        : failed(beads.error);
};

const pushOrFail = async (beads: OwnBeads, pushing: Pushing): Promise<PushReport> => {
    try {
        return await pushFrom(beads, pushing);
    } catch (error) {
        return failed(errorText(error));
    }
};

// `isOwed`: whether a push that failed, or that the record asks for, is made now.
export const ownPush = (memory: HostMemory, beads: OwnBeads, isOwed: boolean): OwnPush => {
    const push = async (pushing: Pushing): Promise<PushReport> => {
        const pushed = await pushOrFail(beads, pushing);
        memory.ownPushFailure = pushed.outcome === "failed" ? pushed.reason : null;
        return pushed;
    };
    const again = async (): Promise<PushReport | undefined> => {
        if (memory.ownPushFailure !== null) {
            return push(always);
        }
        return (await isUnpushed(beads.state)) ? push(recorded) : undefined;
    };
    return {
        push: async () => push(always),
        failure: () => memory.ownPushFailure,
        ...(isOwed && { again: again() }),
    };
};
