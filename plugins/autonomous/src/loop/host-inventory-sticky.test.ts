import { describe, expect, it } from "vitest";

import type { HostContract } from "../hosts/contract.ts";
import { hostMemory, takeInventory, type LoopHosts } from "./host-inventory.ts";

const NO_HOST: HostContract = {
    run: async () => Promise.resolve({ kind: "error", reason: "no host here" }),
    copyTo: async () => Promise.resolve({ kind: "error", reason: "no host here" }),
    copyFrom: async () => Promise.resolve({ kind: "error", reason: "no host here" }),
};

describe("cr-T10: a host sticky for a status schema when the loop's own install cannot be read", () => {
    it("still reports the sticky host out with version unreadable", async () => {
        const hosts: LoopHosts = {
            listed: () => [{ label: "studio" }],
            marketplace: async () =>
                Promise.resolve({ ok: false, error: "claude plugin list failed" }),
            runner: null,
            contract: NO_HOST,
        };
        const memory = hostMemory();
        memory.sticky = new Map([["studio", "autonomous.host-status.v2"]]);
        const inventory = await takeInventory(
            hosts,
            memory,
            null,
            "2.7.0",
            new AbortController().signal,
        );
        expect(inventory?.[0]).toMatchObject({
            label: "studio",
            state: "out",
            reason: "version unreadable",
        });
    });
});
