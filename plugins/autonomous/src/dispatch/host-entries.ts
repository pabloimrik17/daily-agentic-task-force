// The hosts of an iteration as `eligibleHosts` takes them, once each one's answer is in.

import type { HostTask } from "../hosts/request-host-task.ts";
import type { HostEntry } from "./eligible.ts";
import type { IterationHost, StatusReply } from "./iteration-hosts.ts";

// A host of the inventory, with what it answered of the tasks it holds.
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
    if (inventory.state === "in") {
        return { state: "in" };
    }
    const { state, reason, detail } = inventory;
    return { state, reason, detail };
}

async function entryOf({
    label,
    inventory,
    status,
    waits = [],
}: IterationHost): Promise<AnsweredHost[]> {
    if (inventory === null) {
        return [];
    }
    const reply = await status;
    const answer = reply?.kind === "answered" ? reply.answer : null;
    return [
        {
            host: { kind: "host", label },
            inventory: inventoryOf(inventory, reply),
            status: answer,
            waits,
            tasks: answer?.tasks ?? null,
        },
    ];
}

// This machine first, then the hosts of the inventory in its order. One asked only for the attempts
// it holds is left out: no task can go there.
export async function hostEntries(
    hosts: readonly IterationHost[],
    local: NonNullable<HostEntry["status"]>,
): Promise<AnsweredHost[]> {
    const others = await Promise.all(hosts.map(entryOf));
    const here: AnsweredHost = {
        host: { kind: "local" },
        inventory: { state: "in" },
        status: local,
        waits: [],
        tasks: null,
    };
    return [here, ...others.flat()];
}
