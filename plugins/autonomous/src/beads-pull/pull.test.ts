import { describe, expect, it } from "vitest";

import type { BeadsSync, PullResult } from "../label-triage/trackers/beads-sync.ts";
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

describe("beadsPullReason", () => {
    it.each([
        ["pull", "the pull failed: exit 1"],
        ["conflict", "a conflict is unresolved: exit 1"],
        ["unchecked", "a conflict is unresolved: exit 1"],
    ] as const)("says that a failure is of kind %s", (kind, reason) => {
        expect(beadsPullReason({ result: "failed", kind, error: "exit 1" })).toBe(reason);
    });
});
