// The quota of the other hosts, as each one answered it in this iteration.

import { canComeIn, type IterationHost, type StatusReply } from "../dispatch/iteration-hosts.ts";
import type { StepOutcome } from "../runner.ts";

export interface HostQuota {
    host: string;
    outcome: StepOutcome | null; // null when the host gave none, or cannot take a task whatever it is
    reason: string; // names the host
}

function quotaOf(host: string, reply: StatusReply): HostQuota {
    if (reply.kind !== "answered") {
        return { host, outcome: null, reason: reply.reason };
    }
    const { quota, scope } = reply.answer;
    if (!scope.ok) {
        return { host, outcome: null, reason: `${host}: scope unreadable: ${scope.reason}` };
    }
    const reason =
        quota.outcome === "advance"
            ? `${host} has quota`
            : `${host}: ${quota.reason || quota.outcome}`;
    return { host, outcome: quota.outcome, reason };
}

// Only the hosts that could be launched on: one asked just for the attempts it holds is not one.
export async function readHostQuotas(hosts: readonly IterationHost[]): Promise<HostQuota[]> {
    const quotas = await Promise.all(
        hosts.filter(canComeIn).map(async ({ label, status }) => {
            const reply = await status;
            return reply === null ? [] : [quotaOf(label, reply)];
        }),
    );
    return quotas.flat();
}
