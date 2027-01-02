import { describe, expect, it } from "vitest";

import type { BeadsConfig } from "../../config.ts";
import type { ExecResult } from "../../exec.ts";
import { beadsSync, type BeadsSync, type SyncExecFactory } from "./beads-sync.ts";
import { pushBeads } from "./beads-push.ts";

const CONFIG: BeadsConfig = { enabled: true, directory: "/repo/.beads" };

const ok = (stdout: string): ExecResult => ({ ok: true, stdout });
const REJECTED: ExecResult = { ok: false, error: "bd failed: Updates were rejected" };
const UNREACHABLE: ExecResult = { ok: false, error: "bd failed: remote unreachable" };
const ORIGIN = ok('[{"name":"origin"}]');
const NO_CONFLICT = ok('{"conflicts":0}');

interface Script {
    remotes?: ExecResult;
    pushes?: ExecResult[];
    pull?: ExecResult;
    conflicts?: ExecResult;
    tookMs?: number; // how long each call takes on the fake clock
}

interface Call {
    command: string;
    startedMs: number;
    limitMs: number;
}

interface FakeBd {
    sync: BeadsSync;
    calls: Call[];
    commands: () => string[];
    leftOf: (deadlineMs: number) => () => number;
}

// The real primitives over a fake bd and a clock that only its calls move.
const fakeBd = (script: Script = {}): FakeBd => {
    let nowMs = 0;
    const calls: Call[] = [];
    const pushes = script.pushes ?? [];
    let pushCount = 0;
    const answer = (command: string): ExecResult => {
        switch (command) {
            case "dolt remote list --json": {
                return script.remotes ?? ORIGIN;
            }
            case "dolt push --no-adopt": {
                const pushed = pushes[pushCount] ?? ok("Push complete.");
                pushCount += 1;
                return pushed;
            }
            case "dolt pull": {
                return script.pull ?? ok("");
            }
            case "conflicts list --json": {
                return script.conflicts ?? NO_CONFLICT;
            }
            default: {
                throw new Error(`unexpected bd ${command}`);
            }
        }
    };
    const execFor: SyncExecFactory =
        ({ timeoutMs }) =>
        async (args) => {
            const command = args.join(" ");
            calls.push({ command, startedMs: nowMs, limitMs: timeoutMs });
            nowMs += script.tookMs ?? 0;
            return Promise.resolve(answer(command));
        };
    return {
        sync: beadsSync(execFor, CONFIG),
        calls,
        commands: () => calls.map((call) => call.command),
        leftOf:
            (deadlineMs: number): (() => number) =>
            () =>
                deadlineMs - nowMs,
    };
};

const LIST = "dolt remote list --json";
const PUSH = "dolt push --no-adopt";
const PULL = "dolt pull";
const CHECK = "conflicts list --json";

describe("pushBeads", () => {
    it("pushes once when the remote takes the push", async () => {
        const fake = fakeBd();

        expect(await pushBeads(fake.sync)).toEqual({ result: "pushed", retried: false });
        expect(fake.commands()).toEqual([LIST, PUSH]);
    });

    it("makes no push on a database with no remote", async () => {
        const fake = fakeBd({ remotes: ok("[]") });

        expect(await pushBeads(fake.sync)).toEqual({ result: "no-remote", retried: false });
        expect(fake.commands()).toEqual([LIST]);
    });

    it("says no remote when bd skips the push for lack of one", async () => {
        const fake = fakeBd({ pushes: [ok("No remote is configured, skipping.\n")] });

        expect(await pushBeads(fake.sync)).toEqual({ result: "no-remote", retried: false });
    });

    it("fails on a remote listing that fails", async () => {
        const fake = fakeBd({ remotes: UNREACHABLE });

        expect(await pushBeads(fake.sync)).toEqual({
            result: "failed",
            retried: false,
            error: "bd dolt remote list --json: bd failed: remote unreachable",
        });
        expect(fake.commands()).toEqual([LIST]);
    });

    it("neither pulls nor retries after a push that failed for another cause", async () => {
        const fake = fakeBd({ pushes: [UNREACHABLE] });

        expect(await pushBeads(fake.sync)).toEqual({
            result: "failed",
            retried: false,
            error: "bd dolt push --no-adopt: bd failed: remote unreachable",
        });
        expect(fake.commands()).toEqual([LIST, PUSH]);
    });
});

describe("pushBeads, a push rejected as behind", () => {
    it("remote ahead: pulls, checks for conflicts and pushes a second time", async () => {
        const fake = fakeBd({ pushes: [REJECTED] });

        expect(await pushBeads(fake.sync)).toEqual({ result: "pushed", retried: true });
        expect(fake.commands()).toEqual([LIST, PUSH, PULL, CHECK, PUSH]);
    });

    it("conflict: makes no second push and fails with that reason", async () => {
        const fake = fakeBd({ pushes: [REJECTED], conflicts: ok('{"conflicts":2}') });

        expect(await pushBeads(fake.sync)).toEqual({
            result: "failed",
            retried: false,
            error: "a conflict is unresolved after the pull: 2 in bd conflicts list --json",
        });
        expect(fake.commands()).toEqual([LIST, PUSH, PULL, CHECK]);
    });

    it("never retries a second time", async () => {
        const fake = fakeBd({ pushes: [REJECTED, REJECTED] });

        expect(await pushBeads(fake.sync)).toEqual({
            result: "failed",
            retried: true,
            error: "bd dolt push --no-adopt: bd failed: Updates were rejected",
        });
        expect(fake.commands()).toEqual([LIST, PUSH, PULL, CHECK, PUSH]);
    });
});

describe("pushBeads with a deadline", () => {
    it("keeps every call's own limit with no deadline", async () => {
        const fake = fakeBd({ pushes: [REJECTED] });

        await pushBeads(fake.sync);

        expect(fake.calls.map((call) => call.limitMs)).toEqual([
            30_000, 225_000, 60_000, 30_000, 225_000,
        ]);
    });

    it("gives no call a limit past the deadline", async () => {
        const fake = fakeBd({ pushes: [REJECTED], tookMs: 10_000 });

        expect(await pushBeads(fake.sync, { left: fake.leftOf(55_000) })).toEqual({
            result: "pushed",
            retried: true,
        });
        expect(fake.calls.map((call) => call.limitMs)).toEqual([
            30_000, 45_000, 35_000, 25_000, 15_000,
        ]);
        expect(fake.calls.map((call) => call.startedMs + call.limitMs)).toEqual([
            30_000, 55_000, 55_000, 55_000, 55_000,
        ]);
    });

    it("keeps each call's own limit while the deadline is further away", async () => {
        const fake = fakeBd({ pushes: [REJECTED] });

        await pushBeads(fake.sync, { left: fake.leftOf(600_000) });

        expect(fake.calls.map((call) => call.limitMs)).toEqual([
            30_000, 225_000, 60_000, 30_000, 225_000,
        ]);
    });

    it("gives whole milliseconds", async () => {
        const fake = fakeBd();

        await pushBeads(fake.sync, { left: () => 1500.7 });

        expect(fake.calls.map((call) => call.limitMs)).toEqual([1500, 1500]);
    });

    it.each([
        ["the remote listing", 0, []],
        ["the push", 10_000, [LIST]],
        ["the pull", 20_000, [LIST, PUSH]],
    ] as const)("starts no call once the time ran out before %s", async (name, deadline, made) => {
        const fake = fakeBd({ pushes: [REJECTED], tookMs: 10_000 });

        expect(await pushBeads(fake.sync, { left: fake.leftOf(deadline) })).toEqual({
            result: "failed",
            retried: false,
            error: `the time ran out before ${name}`,
        });
        expect(fake.commands()).toEqual(made);
    });

    it("does not start the conflict check once the time ran out, and reports it unchecked", async () => {
        const fake = fakeBd({ pushes: [REJECTED], tookMs: 10_000 });

        expect(await pushBeads(fake.sync, { left: fake.leftOf(30_000) })).toEqual({
            result: "failed",
            retried: false,
            error: "the time ran out before bd conflicts list --json; a conflict is treated as unresolved",
        });
        expect(fake.commands()).toEqual([LIST, PUSH, PULL]);
    });

    it("does not start the second push once the time ran out", async () => {
        const fake = fakeBd({ pushes: [REJECTED], tookMs: 10_000 });

        expect(await pushBeads(fake.sync, { left: fake.leftOf(40_000) })).toEqual({
            result: "failed",
            retried: false,
            error: "the time ran out before the second push",
        });
        expect(fake.commands()).toEqual([LIST, PUSH, PULL, CHECK]);
    });

    it("counts less than a millisecond as no time", async () => {
        const fake = fakeBd();

        expect(await pushBeads(fake.sync, { left: () => 0.4 })).toMatchObject({ result: "failed" });
        expect(fake.calls).toEqual([]);
    });
});
