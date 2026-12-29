// Made when the loop starts and after each update check it runs, only when hosts are listed. What
// it found is kept in the loop's memory alone, with what the requests to the hosts teach until the
// next one.

import type { Asking } from "../dispatch/ask-for.ts";
import type { HostEntry } from "../dispatch/eligible.ts";
import type { IterationHost } from "../dispatch/iteration-hosts.ts";
import type { Exec } from "../exec.ts";
import type { HostReply } from "../hosts/ask.ts";
import type { HostContract } from "../hosts/contract.ts";
import {
    makeInventory,
    stickyState,
    untilStopped,
    type HostState,
    type StickyHosts,
} from "../hosts/inventory.ts";
import type { LaunchRequest } from "../hosts/request.ts";
import { targetVersion } from "../hosts/target-version.ts";
import type { HostChange } from "../select/host-changes.ts";
import { MAX_UNREADABLE } from "../select/prerequisites.ts";
import { isInstalledCopy } from "../update/copy.ts";
import { oneLine, readUserInstalls } from "../update/install.ts";
import type { UpdateCheck } from "../update/types.ts";

// Given only to a loop with --apply and no task: a dry loop and a task loop make no inventory.
export interface LoopHosts {
    listed: () => readonly { label: string }[]; // read at each inventory; empty: no inventory
    marketplace: () => Promise<OwnMarketplace>; // of the loop's own install, read at each inventory
    runner: string | null; // AUTONOMOUS_HOST_RUNNER
    contract: HostContract;
    own?: () => Promise<string | null>; // the loop's own computer, read at each inventory
}

// null: the loop does not run from an installed copy.
type OwnMarketplace = { ok: true; value: string | null } | { ok: false; error: string };

// One per loop process, so a restarted loop holds no inventory until it makes one.
export interface HostMemory {
    hostInventory: HostState[] | null; // the last inventory that ended
    sticky: StickyHosts; // the hosts out until the process ends, for a schema one side cannot read
    // The three by host label in lower case. `unread`: why, for a host a request found to be sticky.
    unread: ReadonlyMap<string, string>;
    waits: ReadonlyMap<string, Waits>; // since the last inventory
    // The tasks whose last launch there could not read the prerequisites, or the forge; an inventory
    // keeps them.
    unreadable: ReadonlyMap<string, readonly Wait[]>;
    keptChanges: readonly HostChange[]; // of the hosts, that no iteration told yet
}

type Wait = HostEntry["waits"][number];

// `unreadable`: the prerequisites could not be read, which counts for the limit; absent when they are
// unmet, or when a forge failure stopped the read.
type Waits = readonly (Wait & { unreadable?: true })[];

export function hostMemory(): HostMemory {
    return {
        hostInventory: null,
        sticky: new Map(),
        unread: new Map(),
        waits: new Map(),
        unreadable: new Map(),
        keptChanges: [],
    };
}

const keyOf = (label: string) => label.toLowerCase();

const withEntry = <T>(map: ReadonlyMap<string, T>, label: string, value: T) =>
    new Map(map).set(keyOf(label), value);

type OutReason = Extract<HostState, { state: "out" }>["reason"];

// At once, since with the update checks off no later inventory of this process would do it.
function putOut(memory: HostMemory, label: string, reason: OutReason, detail: string): void {
    memory.hostInventory =
        memory.hostInventory?.map((host) =>
            keyOf(host.label) === keyOf(label) ? outState(host, reason, detail) : host,
        ) ?? null;
}

function outState(host: HostState, reason: OutReason, detail: string): HostState {
    const { label, runner, computer } = host;
    const known = {
        ...(runner !== undefined && { runner }),
        ...(computer !== undefined && { computer }),
    };
    return { label, state: "out", reason, detail: oneLine(detail), ...known };
}

function noteUnread(
    memory: HostMemory,
    label: string,
    { schema, reason }: { schema: string; reason: string },
): void {
    memory.sticky = withEntry(memory.sticky, label, schema);
    memory.unread = withEntry(memory.unread, label, reason);
    putOut(memory, label, "version unreadable", reason);
}

type LaunchReply = Exclude<HostReply<LaunchRequest>, { kind: "other-schema" }>;

function noteWait(memory: HostMemory, label: string, wait: Waits[number]): void {
    const held = memory.waits.get(keyOf(label)) ?? [];
    memory.waits = withEntry(memory.waits, label, [...held, wait]);
}

interface Unread {
    reason: string;
    forge: boolean; // a forge failure stopped the read
}

const unreadIn = (reply: LaunchReply): Unread | null => {
    const answer = reply.kind === "answered" && reply.answer.ok ? reply.answer : null;
    if (answer?.outcome !== "waits") {
        return null;
    }
    const { waited, reason } = answer;
    const isForge = waited === "forge-failure";
    return isForge || waited === "unreadable-prerequisites" ? { reason, forge: isForge } : null;
};

const isBelowLimit = (memory: HostMemory, label: string): boolean => {
    const aside = memory.waits.get(keyOf(label))?.filter(({ unreadable }) => unreadable) ?? [];
    return aside.length < MAX_UNREADABLE;
};

// A forge failure is one more read that failed there, but it does not count for the limit.
// The second in a row sets the task aside on the host, as on one machine. Its reason stays the
// first one: a read error whose text changes would be told as stuck again.
function noteUnreadable(
    memory: HostMemory,
    label: string,
    { task, stage }: LaunchRequest,
    unread: Unread | null,
): void {
    const last = memory.unreadable.get(keyOf(label)) ?? [];
    const isSameTask = (wait: Wait) => wait.task.source === task.source && wait.task.id === task.id;
    const others = last.filter((wait) => !isSameTask(wait));
    if (unread === null) {
        memory.unreadable = withEntry(memory.unreadable, label, others);
        return;
    }
    const before = last.find((wait) => isSameTask(wait) && wait.stage === stage);
    const now = before ?? { task, stage, reason: unread.reason };
    memory.unreadable = withEntry(memory.unreadable, label, [...others, now]);
    if (before !== undefined && (unread.forge || isBelowLimit(memory, label))) {
        noteWait(memory, label, { ...before, ...(!unread.forge && { unreadable: true }) });
    }
}

function noteLaunch(
    memory: HostMemory,
    label: string,
    request: LaunchRequest,
    reply: LaunchReply,
): void {
    noteUnreadable(memory, label, request, unreadIn(reply));
    if (reply.kind !== "answered") {
        putOut(memory, label, "launch failed", reply.reason);
        return;
    }
    const { answer } = reply;
    if (!answer.ok) {
        putOut(memory, label, "launch failed", answer.reason);
    } else if (answer.outcome === "waits" && answer.waited === "prerequisites") {
        const { task, stage } = request;
        noteWait(memory, label, { task, stage, reason: answer.reason });
    }
}

// The hosts of an iteration with what the loop remembers of them; what their `status` calls bring
// is kept too.
export function rememberedHosts(
    memory: HostMemory,
    hosts: readonly IterationHost[],
): IterationHost[] {
    return hosts.map((host) => {
        const waits = memory.waits.get(keyOf(host.label));
        const status =
            host.status?.then((reply) => {
                if (reply.kind === "other-schema") {
                    noteUnread(memory, host.label, reply);
                }
                return reply;
            }) ?? null;
        return { ...host, status, ...(waits !== undefined && { waits }) };
    });
}

export function rememberingAsk(memory: HostMemory, ask: Asking["ask"]): Asking["ask"] {
    return async (label, request) => {
        const reply = await ask(label, request);
        if (reply.kind === "other-schema") {
            noteUnread(memory, label, reply);
        } else if (request.op === "launch") {
            // The operation is the request's, which the compiler cannot carry over to the reply.
            noteLaunch(memory, label, request, reply as LaunchReply);
        }
        return reply;
    };
}

// What an inventory found, in place of what was remembered since the one before it.
function keep(memory: HostMemory, hosts: readonly HostState[]): HostState[] {
    const kept = hosts.map((host) => {
        const reason = memory.unread.get(keyOf(host.label));
        return reason === undefined ? host : outState(host, "version unreadable", reason);
    });
    memory.hostInventory = kept;
    memory.waits = new Map();
    return kept;
}

// The marketplace the update check follows: that of the user-scope install the copy that runs
// belongs to. A copy no install holds, such as a checkout, follows none.
export async function ownMarketplace(claude: Exec, copyDir: string): Promise<OwnMarketplace> {
    const listed = await readUserInstalls(claude);
    if (!listed.ok) {
        return listed;
    }
    const own = listed.value.find((install) => isInstalledCopy(copyDir, install.installPath));
    return { ok: true, value: own === undefined ? null : own.id.slice(own.id.indexOf("@") + 1) };
}

type Source = { ok: true; target: string; marketplace: string | null } | { ok: false; why: string };

// The runner installs nothing, so it needs neither the target nor the marketplace.
async function installSource(
    hosts: LoopHosts,
    check: UpdateCheck | null,
    running: string | null,
): Promise<Source> {
    if (hosts.runner !== null) {
        return { ok: true, target: running ?? "", marketplace: null };
    }
    if (running === null) {
        return { ok: false, why: "the version of the copy the loop runs cannot be read" };
    }
    const marketplace = await hosts.marketplace();
    return marketplace.ok
        ? { ok: true, target: targetVersion(check, running), marketplace: marketplace.value }
        : { ok: false, why: `the loop's own install cannot be read: ${marketplace.error}` };
}

// With no target or marketplace to follow, no host can pass its install check, so none is called.
// A host held out for its status schema stays so.
function noneInstalled(
    listed: readonly { label: string }[],
    sticky: StickyHosts,
    why: string,
): HostState[] {
    return listed.map(
        ({ label }): HostState =>
            stickyState(sticky, label) ?? {
                label,
                state: "out",
                reason: "plugin install failed",
                detail: why,
            },
    );
}

// The runner's path is one of the person's machine, and the JSON log prints a state whole. The
// inventory's lines have no words for the computer, which `dispatch` tells.
function toReport(host: HostState): HostState {
    return { ...host, runner: undefined, computer: undefined };
}

// The hosts' states, or null when no host is listed or a stop ended the inventory: the loop then
// records no line, and the memory keeps the last inventory that ended.
export async function takeInventory(
    hosts: LoopHosts | undefined,
    memory: HostMemory,
    check: UpdateCheck | null,
    running: string | null,
    stop: AbortSignal,
): Promise<HostState[] | null> {
    const listed = hosts?.listed() ?? [];
    if (hosts === undefined || listed.length === 0 || stop.aborted) {
        return null;
    }
    const source = await untilStopped(installSource(hosts, check, running), stop);
    if (source === null || stop.aborted) {
        return null;
    }
    if (!source.ok) {
        return keep(memory, noneInstalled(listed, memory.sticky, source.why));
    }
    const { target, marketplace } = source;
    const { runner, contract } = hosts;
    const own = await untilStopped(hosts.own?.() ?? Promise.resolve(null), stop);
    const inventory = await makeInventory({
        hosts: listed,
        target,
        marketplace,
        sticky: memory.sticky,
        runner,
        contract,
        own,
        signal: stop,
    });
    if (inventory.kind === "aborted") {
        return null;
    }
    memory.sticky = inventory.sticky;
    return keep(memory, inventory.hosts).map(toReport);
}

export function areHostsListed(hosts: LoopHosts | undefined): boolean {
    return (hosts?.listed().length ?? 0) > 0;
}
