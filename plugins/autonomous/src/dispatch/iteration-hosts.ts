// The other hosts as one iteration of the loop sees them. Each host is asked once, for itself and for
// every attempt the loop has open there, and the calls run while the steps do.

import type { RunArgs } from "../args.ts";
import type { AutonomousConfig } from "../config.ts";
import { askHost, type HostAsker, type HostReply } from "../hosts/ask.ts";
import type { HostState } from "../hosts/inventory.ts";
import {
    HOST_REQUEST_SCHEMA,
    type PushRequest,
    type StatusAnswer,
    type StatusRequest,
} from "../hosts/request.ts";
import { resolveRunnerSettings } from "../runner-settings.ts";
import type { HostEntry } from "./eligible.ts";
import { PUSH_REQUEST, pushReportOf, type HostPush } from "./host-push.ts";
import { openPointers, readPointers, type Pointer } from "./pointers.ts";

// Each reason names the host.
export type StatusReply =
    | { kind: "answered"; answer: StatusAnswer }
    | { kind: "unreachable"; reason: string } // for this iteration only
    | { kind: "other-schema"; schema: string; reason: string } // out until the loop's process ends
    | { kind: "failed"; reason: string }; // it answered nothing the loop can use

type OtherSchema = Extract<StatusReply, { kind: "other-schema" }>;

export interface IterationHost {
    label: string;
    // As the last inventory left it; null when that inventory or the configuration does not have the
    // host, which is then only asked for what it holds.
    inventory: HostState | null;
    pointers: readonly Pointer[]; // the ones open when the iteration began
    status: Promise<StatusReply> | null; // null when the host is not asked; never rejects
    // Of the host's Beads writes, sent once its `status` answer tells of some: null when it does not,
    // absent when the host is not asked. It never rejects, and `status` does not wait for it.
    push?: Promise<HostPush | null>;
    // That push when one side did not read the other, as after an update of the host since its `status`
    // answer: null when they did or none was sent. The host is then out, whatever `status` says.
    unread?: Promise<OtherSchema | null>;
    waits?: HostEntry["waits"]; // absent when none
}

// Host labels are unique ignoring case.
const keyOf = (label: string) => label.toLowerCase();

export function byHost(pointers: readonly Pointer[]): { label: string; pointers: Pointer[] }[] {
    const hosts = new Map<string, { label: string; pointers: Pointer[] }>();
    for (const pointer of pointers) {
        const host = hosts.get(keyOf(pointer.host)) ?? { label: pointer.host, pointers: [] };
        host.pointers.push(pointer);
        hosts.set(keyOf(pointer.host), host);
    }
    return [...hosts.values()];
}

// In, or out only until an answer says that its quota is back.
export function canComeIn({ inventory }: Pick<IterationHost, "inventory">): boolean {
    return inventory?.state === "in" || inventory?.reason === "no quota";
}

// The listed labels that the last inventory found to be the loop's own machine.
export function ownLabels(
    listed: AutonomousConfig["hosts"],
    inventory: readonly HostState[],
): string[] {
    const own = inventory.filter(({ computer }) => computer === "own");
    return listed
        .map(({ label }) => label)
        .filter((label) => own.some((host) => keyOf(host.label) === keyOf(label)));
}

// The configuration's hosts but the loop's own machine, which `own` names when it is listed.
export function listedOthers(
    listed: AutonomousConfig["hosts"],
    own: readonly string[] = [],
): AutonomousConfig["hosts"] {
    return listed.filter(({ label }) => own.every((each) => keyOf(each) !== keyOf(label)));
}

type Known = Omit<IterationHost, "status" | "push" | "unread">;

// The hosts of the inventory that are still listed, in its order, then the others that hold an open
// attempt. The loop's own machine is never listed, so it is one of the others at most.
function knownHosts(
    listed: AutonomousConfig["hosts"],
    inventory: readonly HostState[],
    open: readonly Pointer[],
): Known[] {
    const labels = new Set(listed.map(({ label }) => keyOf(label)));
    const holding = new Map(byHost(open).map((host) => [keyOf(host.label), host]));
    const usable = inventory.filter(
        ({ label, computer }) => labels.has(keyOf(label)) && computer !== "own",
    );
    const inventoried = new Set(usable.map(({ label }) => keyOf(label)));
    const others = [...holding.values()].filter(({ label }) => !inventoried.has(keyOf(label)));
    return [
        ...usable.map((host) => ({
            label: host.label,
            inventory: host,
            pointers: holding.get(keyOf(host.label))?.pointers ?? [],
        })),
        ...others.map((host) => ({ ...host, inventory: null })),
    ];
}

async function askStatus(
    asker: HostAsker,
    label: string,
    request: StatusRequest,
): Promise<StatusReply> {
    const reply = await askHost(asker, label, request);
    if (reply.kind !== "answered") {
        return reply;
    }
    const { answer } = reply;
    return answer.ok
        ? { kind: "answered", answer }
        : { kind: "failed", reason: `${label}: ${answer.reason}` };
}

const pushAfterStatus = async (
    asker: HostAsker,
    label: string,
    status: Promise<StatusReply>,
): Promise<HostReply<PushRequest> | null> => {
    const reply = await status;
    return reply.kind === "answered" && reply.answer.beads.unpushed
        ? askHost(asker, label, PUSH_REQUEST)
        : null;
};

type SentPush = ReturnType<typeof pushAfterStatus>;

const pushOf = async (label: string, sent: SentPush): Promise<HostPush | null> => {
    const reply = await sent;
    return reply && { host: label, ...pushReportOf(label, reply) };
};

const unreadOf = async (sent: SentPush): Promise<OtherSchema | null> => {
    const reply = await sent;
    return reply?.kind === "other-schema" ? reply : null;
};

// Undefined with no host to know about, and with a pointer that cannot be read, which `reconcile`
// reports. The calls are started, not waited for.
export async function askHosts(
    asker: HostAsker,
    load: { config: AutonomousConfig; defaulted: string[] },
    args: Pick<RunArgs, "grills" | "parallel" | "interval">,
    state: string,
): Promise<IterationHost[] | undefined> {
    const pointers = await readPointers(state);
    if (!pointers.ok) {
        return undefined;
    }
    const { config } = load;
    const known = knownHosts(config.hosts, asker.inventory ?? [], openPointers(pointers.value));
    const askAgainMinutes =
        config.merge.askAgainIterations * resolveRunnerSettings(args, load).intervalMinutes.value;
    const hosts = known.map((host): IterationHost => {
        const launches = host.pointers.map(({ launch }) => launch);
        if (!canComeIn(host) && launches.length === 0) {
            return { ...host, status: null };
        }
        const request = {
            schema: HOST_REQUEST_SCHEMA,
            op: "status",
            launches,
            askAgainMinutes,
        } as const;
        const status = askStatus(asker, host.label, request);
        const sent = pushAfterStatus(asker, host.label, status);
        return { ...host, status, push: pushOf(host.label, sent), unread: unreadOf(sent) };
    });
    return hosts.length === 0 ? undefined : hosts;
}
