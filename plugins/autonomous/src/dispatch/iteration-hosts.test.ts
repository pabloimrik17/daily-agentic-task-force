import { rmSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { tempState as temporaryState } from "../attempts/test-fixtures.ts";
import type { HostState } from "../hosts/inventory.ts";
import { status } from "../hosts/request-fixtures.ts";
import { config } from "../label-triage/test-fixtures.ts";
import { askHosts, ownLabels } from "./iteration-hosts.ts";
import { updatePointer } from "./pointers.ts";
import { answeringHosts, dispatched, hostIn, hostOut, noneOf } from "./test-fixtures.ts";

let state: string;

beforeEach(() => {
    state = temporaryState();
});

afterEach(() => {
    rmSync(state, { recursive: true, force: true });
});

async function asking(
    inventory: HostState[] | null,
    listed: string[] = ["studio", "laptop"],
    interval?: number,
) {
    const fake = answeringHosts((_label, launches) => status({ launches: noneOf(launches) }));
    const hosts = await askHosts(
        {
            contract: fake.contract,
            runner: null,
            inventory,
            marketplace: async () => Promise.resolve({ ok: true, value: "datf" }),
            version: "3.9.0",
        },
        { config: { ...config(), hosts: listed.map((label) => ({ label })) }, defaulted: [] },
        { grills: undefined, parallel: undefined, interval },
        state,
    );
    await Promise.all((hosts ?? []).map(async (host) => host.status));
    return { hosts, asked: fake.requests.map(({ label }) => label), requests: fake.requests };
}

describe("One status call per host in an iteration", () => {
    it("Several attempts on one host", async () => {
        const ids = ["launch-1", "launch-2", "launch-3", "launch-4", "launch-5"];
        for (const launch of ids) {
            await dispatched(state, { launch, attempt: null });
        }
        const { asked, requests } = await asking([hostIn("studio"), hostIn("laptop")]);
        expect(asked).toEqual(["studio", "laptop"]);
        expect(requests.map(({ request }) => request)).toEqual([
            expect.objectContaining({ op: "status", launches: ids }),
            expect.objectContaining({ op: "status", launches: [] }),
        ]);
    });

    it("Host out with nothing on it", async () => {
        const { hosts, asked } = await asking([hostIn("studio"), hostOut("laptop", "unreachable")]);
        expect(asked).toEqual(["studio"]);
        expect(hosts?.[1]).toMatchObject({ label: "laptop", pointers: [], status: null });
    });

    it("asks a host out only for `no quota`, and one out for anything that holds an attempt", async () => {
        await dispatched(state, { host: "LAPTOP" });
        const inventory = [hostOut("studio", "no quota"), hostOut("laptop", "unreachable")];
        const { asked } = await asking(inventory);
        expect(asked).toEqual(["studio", "laptop"]);
    });

    it("does not ask for a pointer that is closed", async () => {
        await dispatched(state);
        await updatePointer(state, "launch-1", { open: false });
        expect((await asking([hostOut("studio", "unreachable")])).asked).toEqual([]);
    });

    it("gives how long a merge answered later waits, from the loop's own interval", async () => {
        const later = async (interval?: number) =>
            (await asking([hostIn("studio")], ["studio"], interval)).requests[0]?.request;
        expect(await later()).toMatchObject({ askAgainMinutes: 100 });
        expect(await later(5)).toMatchObject({ askAgainMinutes: 50 });
    });
});

it("names the listed labels that are this machine, and none taken off the list", () => {
    const inventory = [
        { ...hostIn("me"), computer: "own" } as const,
        { ...hostIn("old"), computer: "own" } as const,
        hostIn("studio"),
    ];
    expect(ownLabels([{ label: "Me" }, { label: "studio" }], inventory)).toEqual(["Me"]);
    expect(ownLabels([], inventory)).toEqual([]);
});

describe("Listed hosts", () => {
    it("Host taken off the list with an open attempt", async () => {
        await dispatched(state);
        const inventory = [hostIn("studio"), hostIn("laptop")];
        const { hosts, asked } = await asking(inventory, ["laptop"]);
        expect(asked).toEqual(["laptop", "studio"]);
        expect(hosts?.[1]).toMatchObject({ label: "studio", inventory: null });

        await updatePointer(state, "launch-1", { open: false });
        expect((await asking(inventory, ["laptop"])).asked).toEqual(["laptop"]);
    });

    it("No hosts block", async () => {
        expect((await asking(null, [])).hosts).toBeUndefined();
    });
});

it("asks no host when a pointer cannot be read", async () => {
    await dispatched(state);
    await writeFile(join(state, "dispatched", "launch-2.json"), "{ not json");
    const { hosts, asked } = await asking([hostIn("studio")]);
    expect(hosts).toBeUndefined();
    expect(asked).toEqual([]);
});
