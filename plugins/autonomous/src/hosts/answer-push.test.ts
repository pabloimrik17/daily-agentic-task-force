import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";

import { tempState as temporaryState } from "../attempts/test-fixtures.ts";
import { noteUnpushed, noteWriting, readUnpushed } from "../beads-push/record.ts";
import type { AutonomousConfig, ConfigLoad } from "../config.ts";
import type { Exec } from "../exec.ts";
import { config } from "../label-triage/test-fixtures.ts";
import {
    beadsSync,
    type BeadsSync,
    type BeadsSyncFactory,
    type PushResult,
} from "../label-triage/trackers/beads-sync.ts";
import { selectContext } from "../select/test-fixtures.ts";
import { answerHostRequest } from "./answer.ts";
import { PUSH } from "./request-fixtures.ts";
import { parseHostAnswer, type AnswerTo, type PushRequest } from "./request.ts";

const NOW = new Date("2026-01-01T10:00:00.000Z");

const unused: Exec = async () => Promise.resolve({ ok: false, error: "unused" });

let state: string;
let lock: string;
let unpushed: string;

beforeEach(() => {
    state = temporaryState();
    lock = path.join(state, "run.lock");
    unpushed = path.join(state, "beads-unpushed.json");
});

afterEach(async () => {
    await rm(state, { recursive: true, force: true });
});

interface Machine {
    pushes?: PushResult[]; // one per push
    config?: AutonomousConfig | ConfigLoad;
    beadsSync?: BeadsSyncFactory;
    takes?: number; // the milliseconds that each `bd` call takes
}

interface SyncCall {
    call: string;
    limit: number | undefined;
}

interface Host {
    ask: () => Promise<AnswerTo<PushRequest>>;
    calls: SyncCall[];
    beadsSync: Mock<BeadsSyncFactory>;
}

const host = (options: Machine = {}): Host => {
    const calls: SyncCall[] = [];
    let pushed = 0;
    let elapsed = 0;
    const log = (call: string, limit: number | undefined): void => {
        calls.push({ call, limit });
        elapsed += options.takes ?? 0;
    };
    const sync: BeadsSync = {
        remotes: async (limit) => {
            log("remotes", limit);
            return Promise.resolve({ ok: true, value: true });
        },
        pull: async (limit) => {
            log("pull", limit);
            return Promise.resolve({ ok: true });
        },
        push: async (limit) => {
            log("push", limit);
            const answer = options.pushes?.[pushed] ?? { ok: true };
            pushed += 1;
            return Promise.resolve(answer);
        },
    };
    const factory = vi.fn<BeadsSyncFactory>(options.beadsSync ?? ((): BeadsSync => sync));
    const base = selectContext({
        calls: [],
        readers: [],
        state,
        config: options.config ?? config(),
        args: { apply: true },
    });
    const ask = async (): Promise<AnswerTo<PushRequest>> => {
        const answer = await answerHostRequest(JSON.stringify(PUSH), {
            ctx: { ...base, io: { ...base.io, beadsSync: factory } },
            now: () => new Date(NOW.getTime() + elapsed),
            copyDir: "/unused/copy",
            openspecIn: () => unused,
        });
        expect(parseHostAnswer(JSON.stringify(answer), PUSH)).toEqual({ kind: "answer", answer });
        return answer as AnswerTo<PushRequest>;
    };
    return { ask, calls, beadsSync: factory };
};

const answered = (report: object): object => ({
    schema: "autonomous.host-answer.v2",
    op: "push",
    ok: true,
    ...report,
});

describe("The push request", () => {
    it("Run lock held: pushes all the same, and leaves the lock to its holder", async () => {
        writeFileSync(lock, JSON.stringify({ pid: process.pid, startedAt: NOW.toISOString() }));
        await noteUnpushed(state, NOW);
        const { ask, calls } = host();

        expect(await ask()).toEqual(answered({ outcome: "pushed" }));
        expect(calls.map(({ call }) => call)).toEqual(["remotes", "push"]);
        expect(await readUnpushed(state)).toBeNull();
        expect(existsSync(lock)).toBe(true);
    });

    it("Pushed in the meantime: answers that there is nothing to push, and makes no bd call", async () => {
        const { ask, calls } = host();

        expect(await ask()).toEqual(answered({ outcome: "nothing to push" }));
        expect(calls).toEqual([]);
    });

    it("answers that it pushed while a write may be running, and keeps the record for the next push", async () => {
        await noteWriting(state, NOW);
        const { ask, calls } = host();

        expect(await ask()).toEqual(answered({ outcome: "pushed" }));
        expect(calls.map(({ call }) => call)).toEqual(["remotes", "push"]);
        expect(await readUnpushed(state)).not.toBeNull();
    });

    it("fails with the reason, and keeps the record for the next push", async () => {
        await noteUnpushed(state, NOW);
        const { ask } = host({ pushes: [{ ok: false, behind: false, error: "no route" }] });

        expect(await ask()).toEqual(answered({ outcome: "failed", reason: "no route" }));
        expect(await readUnpushed(state)).not.toBeNull();
    });

    it("counts a push that its time limit stopped as failed, though bd exits 0, and keeps the record", async () => {
        await noteUnpushed(state, NOW);
        const { ask, beadsSync: factory } = host({
            beadsSync: (beads, options) =>
                beadsSync(
                    ({ failOnLateExit }): Exec =>
                        async ([, command]) => {
                            const isStopped = command === "push" && failOnLateExit === true;
                            return Promise.resolve(
                                isStopped
                                    ? { ok: false, error: "bd timed out" }
                                    : { ok: true, stdout: '[{"name":"origin"}]' },
                            );
                        },
                    beads,
                    options,
                ),
        });

        expect(await ask()).toMatchObject({
            outcome: "failed",
            reason: expect.stringContaining("bd timed out") as string,
        });
        expect(factory).toHaveBeenCalledExactlyOnceWith(config().sources.beads, {
            failOnLateExit: true,
        });
        expect(await readUnpushed(state)).not.toBeNull();
    });

    it("gives its calls what is left of 280 s, a second push included", async () => {
        await noteUnpushed(state, NOW);
        const behind = { ok: false, behind: true, error: "rejected" } as const;
        const { ask, calls } = host({ pushes: [behind, { ok: true }], takes: 50_000 });

        expect(await ask()).toEqual(answered({ outcome: "pushed" }));
        expect(calls).toEqual([
            { call: "remotes", limit: 280_000 },
            { call: "push", limit: 230_000 },
            { call: "pull", limit: 60_000 },
            { call: "push", limit: 130_000 },
        ]);
    });

    it("fails when the record cannot be read", async () => {
        mkdirSync(unpushed);

        expect(await host().ask()).toMatchObject({ ok: true, outcome: "failed" });
    });

    it("does not answer as after a push that cleared the record when it could not be cleared", async () => {
        await noteUnpushed(state, NOW);
        mkdirSync(path.join(state, "beads-pushed.json"));
        const { ask, calls } = host();

        const answer = await ask();

        expect(calls.map(({ call }) => call)).toEqual(["remotes", "push"]);
        expect(await readUnpushed(state)).not.toBeNull();
        expect(answer).not.toEqual(answered({ outcome: "pushed" }));
    });

    it("says that the push worked and why the record of it could not be written", async () => {
        await noteUnpushed(state, NOW);
        mkdirSync(path.join(state, "beads-pushed.json"));

        const answer = await host().ask();

        expect(answer).toEqual(
            answered({
                outcome: "failed",
                reason: expect.stringMatching(
                    /^the push worked, but the record of it could not be written, so the next one is made again: E[A-Z]+/,
                ) as string,
            }),
        );
    });

    it("Beads disabled: fails, with no bd call", async () => {
        await noteUnpushed(state, NOW);
        const own = config();
        const beads = { ...own.sources.beads, enabled: false };
        const { ask, beadsSync: factory } = host({
            config: { ...own, sources: { ...own.sources, beads } },
        });

        expect(await ask()).toMatchObject({ outcome: "failed" });
        expect(factory).not.toHaveBeenCalled();
    });

    it("fails with the error of a configuration that does not load", async () => {
        const load: ConfigLoad = { ok: false, path: "/c", error: "$.sources is missing" };

        expect(await host({ config: load }).ask()).toEqual(
            answered({ outcome: "failed", reason: "$.sources is missing" }),
        );
    });

    it("turns a thrown error into an answer", async () => {
        await noteUnpushed(state, NOW);
        const { ask } = host({
            beadsSync: () => {
                throw new Error("no bd");
            },
        });

        expect(await ask()).toEqual(answered({ outcome: "failed", reason: "no bd" }));
    });
});
