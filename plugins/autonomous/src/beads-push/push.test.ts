import { mkdirSync, rmSync } from "node:fs";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { tempState as temporaryState } from "../attempts/test-fixtures.ts";
import { CLI_TIMEOUT_MS, WATCHDOG_GRACE_MS } from "../exec.ts";
import { fakeBeadsSync } from "../label-triage/sync-fixtures.ts";
import type { BeadsSync, PushResult } from "../label-triage/trackers/beads-sync.ts";
import { pushLine, pushUnpushed } from "./push.ts";
import { noteUnpushed, noteWriting, readUnpushed } from "./record.ts";

const WRITTEN_AT = new Date("2026-01-01T10:00:00.000Z");
const left = (): number => 60_000;

let state: string;
let calls: string[];

beforeEach(async () => {
    state = temporaryState();
    calls = [];
    await noteUnpushed(state, WRITTEN_AT);
});

afterEach(() => {
    rmSync(state, { recursive: true, force: true });
});

const pushing = (push: () => Promise<PushResult>): BeadsSync => ({
    ...fakeBeadsSync(calls),
    push,
});

const isUnpushed = async (): Promise<boolean> => (await readUnpushed(state)) !== null;

const at =
    (ms: number): (() => Date) =>
    () =>
        new Date(WRITTEN_AT.getTime() + ms);

describe("The push of what a host wrote", () => {
    it("clears the record once it succeeds", async () => {
        expect(await pushUnpushed(state, fakeBeadsSync(calls), left)).toEqual({
            outcome: "pushed",
            retried: false,
        });
        expect(calls).toEqual(["beads-sync:remotes", "beads-sync:push"]);
        expect(await isUnpushed()).toBe(false);
    });

    it("Pushed in the meantime: makes no call without a record", async () => {
        await pushUnpushed(state, fakeBeadsSync([]), left);

        expect(await pushUnpushed(state, fakeBeadsSync(calls), left)).toEqual({
            outcome: "nothing to push",
        });
        expect(calls).toEqual([]);
    });

    it("has nothing to push to without a remote, and clears the record", async () => {
        const sync = fakeBeadsSync(calls, { remotes: { ok: true, value: false } });

        expect(await pushUnpushed(state, sync, left)).toEqual({ outcome: "nothing to push" });
        expect(await isUnpushed()).toBe(false);
    });

    it("Write during a push: keeps the record of a write it did not carry", async () => {
        const sync = pushing(async () => {
            await noteUnpushed(state, WRITTEN_AT);
            return { ok: true };
        });

        expect(await pushUnpushed(state, sync, left)).toMatchObject({ outcome: "pushed" });
        expect(await isUnpushed()).toBe(true);
    });

    it.each<[string, () => Promise<PushResult>]>([
        [
            "fails",
            async (): Promise<PushResult> =>
                Promise.resolve({ ok: false, behind: false, error: "no network" }),
        ],
        ["throws", async (): Promise<PushResult> => Promise.reject(new Error("no network"))],
    ])("keeps the record when it %s", async (_, push) => {
        expect(await pushUnpushed(state, pushing(push), left)).toEqual({
            outcome: "failed",
            reason: "no network",
        });
        expect(await isUnpushed()).toBe(true);
    });

    it("fails with the time spent, making no call", async () => {
        expect(await pushUnpushed(state, fakeBeadsSync(calls), () => 0)).toMatchObject({
            outcome: "failed",
        });
        expect(calls).toEqual([]);
        expect(await isUnpushed()).toBe(true);
    });

    it("fails when Beads is not enabled, and keeps the record", async () => {
        expect(await pushUnpushed(state, null, left)).toEqual({
            outcome: "failed",
            reason: "Beads is not enabled on this machine",
        });
        expect(await isUnpushed()).toBe(true);
    });

    it("fails when the record cannot be read", async () => {
        const file = path.join(state, "beads-unpushed.json");
        rmSync(file);
        mkdirSync(file);

        expect(await pushUnpushed(state, fakeBeadsSync(calls), left)).toMatchObject({
            outcome: "failed",
            reason: expect.stringContaining("EISDIR") as string,
        });
        expect(calls).toEqual([]);
    });
});

describe("The push whose record cannot be cleared", () => {
    beforeEach(() => {
        mkdirSync(path.join(state, "beads-pushed.json"));
    });

    it("still counts as pushed, says why, and keeps the record", async () => {
        expect(await pushUnpushed(state, fakeBeadsSync(calls), left)).toEqual({
            outcome: "pushed",
            retried: false,
            uncleared: expect.stringMatching(/^E[A-Z]+: /) as string,
        });
        expect(calls).toEqual(["beads-sync:remotes", "beads-sync:push"]);
        expect(await isUnpushed()).toBe(true);
    });

    it("has nothing to push to without a remote, and keeps the record", async () => {
        const sync = fakeBeadsSync(calls, { remotes: { ok: true, value: false } });

        expect(await pushUnpushed(state, sync, left)).toEqual({ outcome: "nothing to push" });
        expect(await isUnpushed()).toBe(true);
    });
});

describe("The push that starts while a write may be running", () => {
    beforeEach(async () => {
        await noteWriting(state, WRITTEN_AT);
    });

    it("is made and told as any other, and keeps the record", async () => {
        const push = await pushUnpushed(state, fakeBeadsSync(calls), left, at(0));

        expect(push).toEqual({ outcome: "pushed", retried: false });
        expect(pushLine(push)).toBe("Beads: pushed from this machine");
        expect(calls).toEqual(["beads-sync:remotes", "beads-sync:push"]);
        expect(await isUnpushed()).toBe(true);
    });

    it("has nothing to push to without a remote, and keeps the record", async () => {
        const sync = fakeBeadsSync(calls, { remotes: { ok: true, value: false } });

        expect(await pushUnpushed(state, sync, left, at(0))).toEqual({
            outcome: "nothing to push",
        });
        expect(await isUnpushed()).toBe(true);
    });

    it("leaves the record to the push after the write, which clears it", async () => {
        await pushUnpushed(state, fakeBeadsSync([]), left, at(0));
        await noteUnpushed(state, at(1)());

        await pushUnpushed(state, fakeBeadsSync(calls), left, at(2));

        expect(calls).toEqual(["beads-sync:remotes", "beads-sync:push"]);
        expect(await isUnpushed()).toBe(false);
    });

    it("clears the record once the write has ended for sure, as after a kill", async () => {
        const later = at(CLI_TIMEOUT_MS + WATCHDOG_GRACE_MS + 1);

        await pushUnpushed(state, fakeBeadsSync(calls), left, later);

        expect(calls).toEqual(["beads-sync:remotes", "beads-sync:push"]);
        expect(await isUnpushed()).toBe(false);
    });
});

describe("The line that tells the push", () => {
    it("says nothing when there was nothing to push", () => {
        expect(pushLine({ outcome: "nothing to push" })).toBeNull();
    });

    it("says that it pushed", () => {
        expect(pushLine({ outcome: "pushed", retried: true })).toBe(
            "Beads: pushed from this machine",
        );
    });

    it("says that it pushed and that the record is still there", () => {
        expect(pushLine({ outcome: "pushed", retried: false, uncleared: "EACCES:\nno" })).toBe(
            "Beads: pushed from this machine · the record of it could not be cleared, so the next push is made again: EACCES: no",
        );
    });

    it("is one line whatever the error holds", () => {
        expect(pushLine({ outcome: "failed", reason: "bd dolt push:\n\texit 1\r\n" })).toBe(
            "Beads: the push failed: bd dolt push: exit 1 · the loop does not see this change yet; the next command or iteration pushes again",
        );
    });
});
