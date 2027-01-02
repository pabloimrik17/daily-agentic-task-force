import { mkdirSync, rmSync } from "node:fs";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { tempState as temporaryState } from "../attempts/test-fixtures.ts";
import { noteUnpushed, noteWriting, readUnpushed } from "../beads-push/record.ts";
import type { BeadsSync } from "../label-triage/trackers/beads-sync.ts";
import { hostMemory, type HostMemory } from "./host-inventory.ts";
import { ownPush } from "./own-beads-push.ts";
import { NOW } from "./test-fixtures.ts";

const ONE_REMOTE = { ok: true, value: true } as const;
const NO_REMOTE = { ok: true, value: false } as const;
const LOST = { ok: false, behind: false, error: "cannot reach\n the remote" } as const;

let state: string;

beforeEach(() => {
    state = temporaryState();
});

afterEach(() => {
    rmSync(state, { recursive: true, force: true });
});

type OwnBeads = Parameters<typeof ownPush>[1];

const from = (source: OwnBeads["source"]): Omit<OwnBeads, "state"> => ({
    source,
    now: (): Date => NOW,
});

// This machine's database, whose push answers with `answer`.
const beadsOf = (
    answer: Awaited<ReturnType<BeadsSync["push"]>>,
    remotes: Awaited<ReturnType<BeadsSync["remotes"]>> = ONE_REMOTE,
): { beads: OwnBeads; limits: (number | undefined)[] } => {
    const limits: (number | undefined)[] = [];
    const sync: BeadsSync = {
        remotes: async () => Promise.resolve(remotes),
        pull: async () => Promise.reject(new Error("no pull was expected")),
        push: async (limit) => {
            limits.push(limit);
            return Promise.resolve(answer);
        },
    };
    return { beads: { ...from(() => ({ ok: true, sync })), state }, limits };
};

const failing = (): HostMemory => ({ ...hostMemory(), ownPushFailure: "authentication failed" });

describe("The push of this machine's Beads database", () => {
    it("remembers why it failed until one works, within 280 s each", async () => {
        const memory = hostMemory();
        const lost = beadsOf(LOST);
        const first = ownPush(memory, lost.beads, true);
        const reason = "cannot reach the remote";

        expect(await first.push()).toEqual({ outcome: "failed", reason });
        expect(first.failure()).toBe(reason);
        expect(lost.limits).toEqual([280_000]);

        const works = ownPush(memory, beadsOf({ ok: true }).beads, false);
        expect(works.failure()).toBe(reason);
        expect(await works.push()).toEqual({ outcome: "pushed" });
        expect(works.failure()).toBeNull();
    });

    it("gives each call of a push rejected as behind what is left of 280 s", async () => {
        let elapsed = 0;
        const limits: [string, number | undefined][] = [];
        const take = (call: string, limit: number | undefined): void => {
            limits.push([call, limit]);
            elapsed += 100_000;
        };
        const sync: BeadsSync = {
            remotes: async (limit) => {
                take("remotes", limit);
                return Promise.resolve(ONE_REMOTE);
            },
            pull: async (limit) => {
                take("pull", limit);
                return Promise.resolve({ ok: true });
            },
            push: async (limit) => {
                take("push", limit);
                return Promise.resolve({ ok: false, behind: true, error: "rejected" });
            },
        };
        const beads: OwnBeads = {
            source: () => ({ ok: true, sync }),
            state,
            now: () => new Date(NOW.getTime() + elapsed),
        };

        expect(await ownPush(hostMemory(), beads, false).push()).toMatchObject({
            outcome: "failed",
        });
        expect(limits).toEqual([
            ["remotes", 280_000],
            ["push", 180_000],
            ["pull", 60_000],
        ]);
    });

    it.each<[string, Omit<OwnBeads, "state">, string]>([
        [
            "a database with no remote",
            beadsOf({ ok: true }, NO_REMOTE).beads,
            "the Beads database has no remote",
        ],
        [
            "Beads not enabled",
            from(() => ({ ok: true, sync: null })),
            "Beads is not enabled on this machine",
        ],
        [
            "a configuration that does not load",
            from(() => ({ ok: false, error: "bad configuration" })),
            "bad configuration",
        ],
        [
            "a sync that throws",
            from(() => {
                throw new Error("no bd");
            }),
            "no bd",
        ],
    ])("fails with the reason for %s", async (_, given, reason) => {
        const memory = hostMemory();
        const beads = { ...given, state };
        expect(await ownPush(memory, beads, false).push()).toEqual({ outcome: "failed", reason });
        expect(memory.ownPushFailure).toBe(reason);
    });

    it("is made again at once only after one that failed", async () => {
        const { beads, limits } = beadsOf({ ok: true });
        expect(await ownPush(hostMemory(), beads, true).again).toBeUndefined();
        expect(limits).toEqual([]);

        const memory = failing();
        expect(await ownPush(memory, beads, true).again).toEqual({ outcome: "pushed" });
        expect(memory.ownPushFailure).toBeNull();
    });

    it("is not made again when no host is listed", () => {
        const { beads, limits } = beadsOf({ ok: true });
        const memory = failing();
        expect(ownPush(memory, beads, false).again).toBeUndefined();
        expect(limits).toEqual([]);
        expect(memory.ownPushFailure).toBe("authentication failed");
    });
});

const recorded = async (): Promise<string | null> => readUnpushed(state);

describe("The push of the writes on record", () => {
    it("is made at once by a loop that remembers nothing, and not again once it worked", async () => {
        await noteUnpushed(state, NOW);
        const { beads, limits } = beadsOf({ ok: true });
        const memory = hostMemory();

        expect(await ownPush(memory, beads, true).again).toEqual({ outcome: "pushed" });
        expect(await recorded()).toBeNull();
        expect(await ownPush(memory, beads, true).again).toBeUndefined();
        expect(limits).toEqual([280_000]);
    });

    it("is one push with the one made again after a failure", async () => {
        await noteUnpushed(state, NOW);
        const { beads, limits } = beadsOf({ ok: true });
        const memory = failing();

        expect(await ownPush(memory, beads, true).again).toEqual({ outcome: "pushed" });
        expect(limits).toHaveLength(1);
        expect(memory.ownPushFailure).toBeNull();
        expect(await recorded()).toBeNull();
    });

    it("is the one before a launch elsewhere too, which clears the record", async () => {
        await noteUnpushed(state, NOW);

        await ownPush(hostMemory(), beadsOf({ ok: true }).beads, false).push();

        expect(await recorded()).toBeNull();
    });

    it("keeps the record of a write that may still be running", async () => {
        await noteWriting(state, NOW);
        const { beads } = beadsOf({ ok: true });
        const own = ownPush(hostMemory(), beads, true);

        expect(await own.again).toEqual({ outcome: "pushed" });
        expect(await own.push()).toEqual({ outcome: "pushed" });
        expect(await recorded()).not.toBeNull();
    });

    it("keeps the record when it fails, and is made again", async () => {
        await noteUnpushed(state, NOW);
        const { beads, limits } = beadsOf(LOST);
        const memory = hostMemory();
        const report = { outcome: "failed", reason: "cannot reach the remote" };

        expect(await ownPush(memory, beads, true).again).toEqual(report);
        expect(memory.ownPushFailure).toBe(report.reason);
        expect(await recorded()).not.toBeNull();
        expect(await ownPush(memory, beads, true).again).toEqual(report);
        expect(limits).toHaveLength(2);
    });

    it("finds nothing left to push with no remote, which is no failure", async () => {
        await noteUnpushed(state, NOW);
        const { beads, limits } = beadsOf({ ok: true }, NO_REMOTE);
        const memory = hostMemory();

        expect(await ownPush(memory, beads, true).again).toEqual({ outcome: "nothing to push" });
        expect(memory.ownPushFailure).toBeNull();
        expect(await recorded()).toBeNull();
        expect(limits).toEqual([]);
    });

    it("fails with the reason when the configuration does not load", async () => {
        await noteUnpushed(state, NOW);
        const beads = { ...from(() => ({ ok: false, error: "bad configuration" })), state };

        expect(await ownPush(hostMemory(), beads, true).again).toEqual({
            outcome: "failed",
            reason: "bad configuration",
        });
    });

    it("fails in each iteration, with no call to bd, while the record cannot be read", async () => {
        mkdirSync(path.join(state, "beads-unpushed.json"));
        const { beads, limits } = beadsOf({ ok: true });
        const memory = hostMemory();
        const report = { outcome: "failed", reason: expect.stringContaining("EISDIR") as string };

        expect(await ownPush(memory, beads, true).again).toEqual(report);
        expect(await ownPush(memory, beads, true).again).toEqual(report);
        expect(limits).toEqual([]);
    });

    it("is not made when no other host is listed, and the record stays", async () => {
        await noteUnpushed(state, NOW);
        const { beads, limits } = beadsOf({ ok: true });

        expect(ownPush(hostMemory(), beads, false).again).toBeUndefined();
        expect(limits).toEqual([]);
        expect(await recorded()).not.toBeNull();
    });
});
