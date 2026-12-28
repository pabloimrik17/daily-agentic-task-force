import { describe, expect, it } from "vitest";

import type { HostContract } from "../hosts/contract.ts";
import { hostMemory, takeInventory, type LoopHosts } from "./host-inventory.ts";

const NO_HOST: HostContract = {
    run: async () => Promise.resolve({ kind: "error", reason: "no host here" }),
    copyTo: async () => Promise.resolve({ kind: "error", reason: "no host here" }),
    copyFrom: async () => Promise.resolve({ kind: "error", reason: "no host here" }),
};

describe("cr-T3: a stop while the loop's own marketplace is being read", () => {
    it("ends the inventory promptly, without waiting for the lookup to answer", async () => {
        const hosts: LoopHosts = {
            listed: () => [{ label: "studio" }],
            // A stalled `claude plugin list`: in production it answers only at its 120 s timeout.
            marketplace: async () => new Promise(() => {}),
            runner: null,
            contract: NO_HOST,
        };
        const stop = new AbortController();
        const inventory = takeInventory(hosts, hostMemory(), null, "2.7.0", stop.signal);
        await new Promise((resolve) => setTimeout(resolve, 10));
        stop.abort("received SIGTERM");
        const late = Symbol("still waiting 1 s after the stop");
        const settled = await Promise.race([
            inventory,
            new Promise((resolve) =>
                setTimeout(() => {
                    resolve(late);
                }, 1000),
            ),
        ]);
        expect(settled).toBeNull();
    });
});
