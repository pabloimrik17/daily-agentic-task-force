import { expect, it } from "vitest";

import type { HostContract, HostRunResult } from "./contract.ts";
import { makeInventory, type InventoryInput } from "./inventory.ts";

function v2Host(calls: string[]): HostContract {
    const answer: HostRunResult = {
        kind: "succeeded",
        stdout: JSON.stringify({ schema: "autonomous.host-status.v2", version: "3.9.0" }),
        stderr: "",
    };
    return {
        run: async (label, argv) => {
            calls.push(`${label}: ${argv.join(" ")}`);
            return Promise.resolve(answer);
        },
        copyTo: async () => Promise.resolve({ kind: "error", reason: "no copy" }),
        copyFrom: async () => Promise.resolve({ kind: "error", reason: "no copy" }),
    };
}

function input(
    contract: HostContract,
    label: string,
    sticky: InventoryInput["sticky"],
): InventoryInput {
    return {
        hosts: [{ label }],
        target: "3.9.0",
        marketplace: "daily-agentic-task-force",
        sticky,
        runner: "/runner/run.ts",
        contract,
        signal: new AbortController().signal,
    };
}

it("keeps a host sticky when its label is respelled in another case", async () => {
    const calls: string[] = [];
    const hosts = v2Host(calls);

    const first = await makeInventory(input(hosts, "studio", new Map()));
    const sticky = first.kind === "done" ? first.sticky : new Map<string, string>();
    expect(sticky.size).toBe(1);
    calls.length = 0;

    const later = await makeInventory(input(hosts, "Studio", sticky));

    expect(later).toMatchObject({
        kind: "done",
        hosts: [{ label: "Studio", state: "out", reason: "version unreadable" }],
    });
    expect(calls).toEqual([]);
});
