// The push of this machine's Beads database, which another host reads a Beads task from. What came of
// the last one is kept in the loop's memory: while it failed, each iteration makes one more.

import type { OwnPush } from "../dispatch/host-push.ts";
import type { PushReport } from "../hosts/request-beads.ts";
import { pushBeads } from "../label-triage/trackers/beads-push.ts";
import type { BeadsSync } from "../label-triage/trackers/beads-sync.ts";
import { errorText } from "../update/copy.ts";
import { oneLine } from "../update/install.ts";
import type { HostMemory } from "./host-inventory.ts";

const PUSH_MS = 280_000;

interface OwnBeads {
    // A `sync` of null: Beads is not enabled, or no sync is wired.
    source: () => { ok: true; sync: BeadsSync | null } | { ok: false; error: string };
    now: () => Date;
}

const failed = (reason: string): PushReport => ({ outcome: "failed", reason: oneLine(reason) });

const pushFrom = async ({ source, now }: OwnBeads): Promise<PushReport> => {
    const end = now().getTime() + PUSH_MS;
    const beads = source();
    if (!beads.ok) {
        return failed(beads.error);
    }
    if (beads.sync === null) {
        return failed("Beads is not enabled on this machine");
    }
    const pushed = await pushBeads(beads.sync, { left: () => end - now().getTime() });
    if (pushed.result === "failed") {
        return failed(pushed.error);
    }
    return pushed.result === "no-remote"
        ? failed("the Beads database has no remote")
        : { outcome: "pushed" };
};

const pushOrFail = async (beads: OwnBeads): Promise<PushReport> => {
    try {
        return await pushFrom(beads);
    } catch (error) {
        return failed(errorText(error));
    }
};

// `isOwed`: whether a push that failed is made again now.
export const ownPush = (memory: HostMemory, beads: OwnBeads, isOwed: boolean): OwnPush => {
    const push = async (): Promise<PushReport> => {
        const pushed = await pushOrFail(beads);
        memory.ownPushFailure = pushed.outcome === "failed" ? pushed.reason : null;
        return pushed;
    };
    return {
        push,
        failure: () => memory.ownPushFailure,
        ...(isOwed && memory.ownPushFailure !== null && { again: push() }),
    };
};
