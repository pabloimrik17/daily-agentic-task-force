// The hosts of an iteration as `eligibleHosts` takes them, once each one's answer is in.

import type { AutonomousConfig } from "../config.ts";
import type { BeadsState } from "../hosts/request-beads.ts";
import type { HostTask } from "../hosts/request-host-task.ts";
import { isSameHost, type HostEntry } from "./eligible.ts";
import { canComeIn, type IterationHost, type StatusReply } from "./iteration-hosts.ts";

// A listed host, with what it answered of the tasks it holds.
export interface AnsweredHost extends HostEntry {
    tasks: readonly HostTask[] | null; // null when it checked none
}

function inventoryOf(
    inventory: NonNullable<IterationHost["inventory"]>,
    reply: StatusReply | null,
): HostEntry["inventory"] {
    if (reply?.kind === "other-schema") {
        return { state: "out", reason: "version unreadable", detail: reply.reason };
    }
    if (reply?.kind === "failed" && canComeIn({ inventory })) {
        return { state: "out", reason: "cannot be read", detail: reply.reason };
    }
    if (inventory.state === "in") {
        return { state: "in" };
    }
    const { state, reason, detail } = inventory;
    return { state, reason, detail };
}

const OUT_OF_STEP: Record<Exclude<BeadsState["state"], "in step" | "failed">, string> = {
    "not enabled": "it is not enabled",
    "no remote": "its database has no remote",
    "not checked": "another run there held its run lock",
};

// `here`: what stops every Beads task from leaving this machine.
const whyNoBeads = (beads: BeadsState | undefined, here: string | null): string | null => {
    if (beads === undefined || beads.state === "in step") {
        return here;
    }
    const why = beads.state === "failed" ? beads.reason : OUT_OF_STEP[beads.state];
    return `Beads is not in step there: ${why}`;
};

async function entryOf(
    { label, inventory, status, unread, waits = [] }: IterationHost,
    beadsHere: string | null,
): Promise<AnsweredHost[]> {
    if (inventory === null) {
        return [];
    }
    const reply = await status;
    const answer = reply?.kind === "answered" ? reply.answer : null;
    return [
        {
            host: { kind: "host", label },
            inventory: inventoryOf(inventory, (await unread) ?? reply),
            status: answer,
            waits,
            beads: whyNoBeads(answer?.beads, beadsHere),
            tasks: answer?.tasks ?? null,
        },
    ];
}

// A host listed since the last inventory: no task can go there until the next one.
const notYet = (label: string): AnsweredHost => ({
    host: { kind: "host", label },
    inventory: { state: "out", reason: "not in the inventory yet" },
    status: null,
    waits: [],
    beads: null,
    tasks: null,
});

// This machine first, then the hosts of the inventory in its order, then the listed ones it does not
// have. One no longer listed, asked only for the attempts it holds, is left out. `beadsHere`: why no
// Beads task can leave this machine, whatever the hosts answer; null when it can.
export async function hostEntries(
    hosts: readonly IterationHost[],
    listed: AutonomousConfig["hosts"],
    local: NonNullable<HostEntry["status"]>,
    beadsHere: string | null,
): Promise<AnsweredHost[]> {
    const others = (await Promise.all(hosts.map(async (host) => entryOf(host, beadsHere)))).flat();
    const missing = listed
        .map(({ label }) => notYet(label))
        .filter(({ host }) => others.every((other) => !isSameHost(other.host, host)));
    const here: AnsweredHost = {
        host: { kind: "local" },
        inventory: { state: "in" },
        status: local,
        waits: [],
        beads: null,
        tasks: null,
    };
    return [here, ...others, ...missing];
}
