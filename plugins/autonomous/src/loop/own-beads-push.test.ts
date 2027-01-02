import { describe, expect, it } from "vitest";

import type { BeadsSync } from "../label-triage/trackers/beads-sync.ts";
import { hostMemory, type HostMemory } from "./host-inventory.ts";
import { ownPush } from "./own-beads-push.ts";
import { NOW } from "./test-fixtures.ts";

const ONE_REMOTE = { ok: true, value: true } as const;
const LOST = { ok: false, behind: false, error: "cannot reach\n the remote" } as const;

// This machine's database, whose push answers with `answer`.
const beadsOf = (
    answer: Awaited<ReturnType<BeadsSync["push"]>>,
    remotes: Awaited<ReturnType<BeadsSync["remotes"]>> = ONE_REMOTE,
): { beads: Parameters<typeof ownPush>[1]; limits: (number | undefined)[] } => {
    const limits: (number | undefined)[] = [];
    const sync: BeadsSync = {
        remotes: async () => Promise.resolve(remotes),
        pull: async () => Promise.reject(new Error("no pull was expected")),
        push: async (limit) => {
            limits.push(limit);
            return Promise.resolve(answer);
        },
    };
    return { beads: { source: () => ({ ok: true, sync }), now: () => NOW }, limits };
};

const failing = (): HostMemory => ({ ...hostMemory(), ownPushFailure: "authentication failed" });

type OwnBeads = Parameters<typeof ownPush>[1];

const from = (source: OwnBeads["source"]): OwnBeads => ({ source, now: (): Date => NOW });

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

    it.each<[string, Parameters<typeof ownPush>[1], string]>([
        [
            "a database with no remote",
            beadsOf({ ok: true }, { ok: true, value: false }).beads,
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
    ])("fails with the reason for %s", async (_, beads, reason) => {
        const memory = hostMemory();
        expect(await ownPush(memory, beads, false).push()).toEqual({ outcome: "failed", reason });
        expect(memory.ownPushFailure).toBe(reason);
    });

    it("is made again at once only after one that failed", async () => {
        const { beads, limits } = beadsOf({ ok: true });
        expect(ownPush(hostMemory(), beads, true).again).toBeUndefined();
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
