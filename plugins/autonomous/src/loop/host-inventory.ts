// The loop's host inventory (spec host-inventory, "When the inventory is made", "The inventory
// lives in the loop's memory", "A stop during the inventory"; change add-host-inventory, design
// D3, D7): made when the loop starts and after each update check it runs, only when hosts are
// listed. What it found is kept in the loop's memory alone; nothing reads it yet.

import type { Exec } from "../exec.ts";
import type { HostContract } from "../hosts/contract.ts";
import {
    type HostState,
    makeInventory,
    type StickyHosts,
    stickyState,
    untilStopped,
} from "../hosts/inventory.ts";
import { targetVersion } from "../hosts/target-version.ts";
import { isInstalledCopy } from "../update/copy.ts";
import { readUserInstalls } from "../update/install.ts";
import type { UpdateCheck } from "../update/types.ts";

// Given only to a loop with --apply and no task: a dry loop and a task loop make no inventory.
export interface LoopHosts {
    listed: () => readonly { label: string }[]; // read at each inventory; empty: no inventory
    marketplace: () => Promise<OwnMarketplace>; // of the loop's own install, read at each inventory
    runner: string | null; // AUTONOMOUS_HOST_RUNNER
    contract: HostContract;
}

// null: the loop does not run from an installed copy.
type OwnMarketplace = { ok: true; value: string | null } | { ok: false; error: string };

// One per loop process, so a restarted loop holds no inventory until it makes one.
export interface HostMemory {
    hostInventory: HostState[] | null; // the last inventory that ended
    sticky: StickyHosts; // the hosts out until the process ends, for a status schema it cannot read
}

export function hostMemory(): HostMemory {
    return { hostInventory: null, sticky: new Map() };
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
    if (!marketplace.ok) {
        return { ok: false, why: `the loop's own install cannot be read: ${marketplace.error}` };
    }
    return { ok: true, target: targetVersion(check, running), marketplace: marketplace.value };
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
        memory.hostInventory = noneInstalled(listed, memory.sticky, source.why);
        return memory.hostInventory;
    }
    const { target, marketplace } = source;
    const { runner, contract } = hosts;
    const inventory = await makeInventory({
        hosts: listed,
        target,
        marketplace,
        sticky: memory.sticky,
        runner,
        contract,
        signal: stop,
    });
    if (inventory.kind === "aborted") {
        return null;
    }
    memory.hostInventory = inventory.hosts;
    memory.sticky = inventory.sticky;
    return inventory.hosts;
}

// The loop asks only whether hosts are listed, for its start line.
export function hostsListed(hosts: LoopHosts | undefined): boolean {
    return (hosts?.listed().length ?? 0) > 0;
}
