import { describe, expect, it } from "vitest";

import {
    beadsSync,
    type BeadsSync,
    type PullResult,
    type SyncExecFactory,
} from "../label-triage/trackers/beads-sync.ts";
import type { TrackerResult } from "../label-triage/trackers/tracker.ts";
import { beadsPullReason, pullBeads } from "./pull.ts";

const PULLED: PullResult = { ok: true };

const fakeSync = (
    remotes: TrackerResult<boolean>,
    pull: PullResult = PULLED,
): { sync: BeadsSync; calls: string[] } => {
    const calls: string[] = [];
    const sync: BeadsSync = {
        remotes: async () => {
            calls.push("remotes");
            return Promise.resolve(remotes);
        },
        pull: async (timeoutMs) => {
            calls.push(`pull:${String(timeoutMs)}`);
            return Promise.resolve(pull);
        },
        push: async () => Promise.reject(new Error("a pull never pushes")),
    };
    return { sync, calls };
};

const REMOTE = { ok: true, value: true } as const;

describe("pullBeads", () => {
    it("lists the remotes and then pulls, with the limit it is given", async () => {
        const { sync, calls } = fakeSync(REMOTE);
        expect(await pullBeads(sync, 60_000)).toEqual({ result: "pulled" });
        expect(calls).toEqual(["remotes", "pull:60000"]);
    });

    it("pulls nothing when the database has no remote", async () => {
        const { sync, calls } = fakeSync({ ok: true, value: false });
        expect(await pullBeads(sync, 60_000)).toEqual({ result: "no-remote" });
        expect(calls).toEqual(["remotes"]);
    });

    it("counts a remote list that fails as a failed pull, and pulls nothing", async () => {
        const { sync, calls } = fakeSync({ ok: false, error: "bd dolt remote list --json: boom" });
        expect(await pullBeads(sync, 60_000)).toEqual({
            result: "failed",
            kind: "pull",
            error: "bd dolt remote list --json: boom",
        });
        expect(calls).toEqual(["remotes"]);
    });

    it.each(["pull", "conflict", "unchecked"] as const)(
        "reports a failure of kind %s",
        async (kind) => {
            const { sync } = fakeSync(REMOTE, { ok: false, kind, error: "exit 1" });
            expect(await pullBeads(sync, 60_000)).toEqual({
                result: "failed",
                kind,
                error: "exit 1",
            });
        },
    );
});

interface TimedBd {
    sync: BeadsSync;
    calls: { command: string; limitMs: number }[];
    leftOf: (deadlineMs: number) => () => number;
}

// The real primitives over a fake bd and a clock that only its calls move.
const timedBd = (tookMs: number): TimedBd => {
    let nowMs = 0;
    const calls: { command: string; limitMs: number }[] = [];
    const execFor: SyncExecFactory =
        ({ timeoutMs }) =>
        async (args) => {
            const command = args.join(" ");
            calls.push({ command, limitMs: timeoutMs });
            nowMs += tookMs;
            const outputs: Record<string, string> = {
                "dolt remote list --json": '[{"name":"origin"}]',
                "conflicts list --json": '{"conflicts":0}',
            };
            return Promise.resolve({ ok: true, stdout: outputs[command] ?? "" });
        };
    return {
        sync: beadsSync(execFor, { enabled: true, directory: "/repo/.beads" }),
        calls,
        leftOf:
            (deadlineMs: number): (() => number) =>
            () =>
                deadlineMs - nowMs,
    };
};

describe("pullBeads with a deadline", () => {
    it("gives none of its three calls a limit past the deadline", async () => {
        const fake = timedBd(10_000);

        expect(await pullBeads(fake.sync, undefined, fake.leftOf(45_000))).toEqual({
            result: "pulled",
        });
        expect(fake.calls.map((call) => call.limitMs)).toEqual([30_000, 35_000, 25_000]);
    });

    it("keeps the limit it is given when that ends sooner than the deadline", async () => {
        const fake = timedBd(0);

        await pullBeads(fake.sync, 20_000, fake.leftOf(600_000));

        expect(fake.calls.map((call) => call.limitMs)).toEqual([30_000, 20_000, 30_000]);
    });

    it.each([
        ["the remote listing", 0, 0],
        ["the pull", 10_000, 1],
    ])("starts no call once the time ran out before %s", async (name, deadline, made) => {
        const fake = timedBd(10_000);

        expect(await pullBeads(fake.sync, undefined, fake.leftOf(deadline))).toEqual({
            result: "failed",
            kind: "pull",
            error: `the time ran out before ${name}`,
        });
        expect(fake.calls).toHaveLength(made);
    });

    it("does not start the conflict check once the time ran out", async () => {
        const fake = timedBd(10_000);

        expect(await pullBeads(fake.sync, undefined, fake.leftOf(20_000))).toMatchObject({
            result: "failed",
            kind: "unchecked",
        });
        expect(fake.calls).toHaveLength(2);
    });
});

describe("beadsPullReason", () => {
    it.each([
        ["pull", "the pull failed: exit 1"],
        ["conflict", "a conflict is unresolved: exit 1"],
        ["unchecked", "a conflict is unresolved: exit 1"],
    ] as const)("says that a failure is of kind %s", (kind, reason) => {
        expect(beadsPullReason({ result: "failed", kind, error: "exit 1" })).toBe(reason);
    });
});
