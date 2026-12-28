import { chmodSync, rmSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AttemptRecord } from "../attempts/record.ts";
import { reconcileStep } from "../attempts/reconcile.ts";
import { writeRecord } from "../attempts/state.ts";
import {
    fakeSessions,
    record,
    resolverOf,
    tempState as temporaryState,
} from "../attempts/test-fixtures.ts";
import { capacityStep } from "../capacity/step.ts";
import type { ReconciledAttempt } from "../attempts/reconcile.ts";
import { followed, status } from "../hosts/request-fixtures.ts";
import type { LaunchStatus } from "../hosts/request-status.ts";
import { config, task, trackers, triageContext } from "../label-triage/test-fixtures.ts";
import type { RunContext } from "../runner.ts";
import type { SessionManager } from "../sessions/manager.ts";
import { askHosts, type IterationHost } from "./iteration-hosts.ts";
import type { Pointer } from "./pointers.ts";
import {
    answered,
    answeringHosts,
    asleep,
    ATTEMPT,
    dispatched,
    hostIn,
    iterationHost,
    pointersOf,
} from "./test-fixtures.ts";

const LAUNCH = "launch-1";

let state: string;

beforeEach(() => {
    state = temporaryState();
});

afterEach(() => {
    vi.useRealTimers();
    rmSync(state, { recursive: true, force: true });
});

function context(hosts?: IterationHost[], sessions: SessionManager = fakeSessions({})): RunContext {
    const base = triageContext({
        trackers: trackers([], { linear: [task("linear", "DOT-109", ["taken", "test"])] }),
        args: { apply: true, loop: true },
    });
    return {
        ...base,
        ...(hosts !== undefined && { hosts }),
        io: { ...base.io, state, sessions: () => resolverOf(sessions) },
    };
}

async function steps(ctx: RunContext) {
    const reconcile = await reconcileStep.run(ctx);
    const capacity = await capacityStep.run({ ...ctx, results: [reconcile] });
    return { reconcile, work: capacity.data?.work, text: reconcileStep.render(reconcile) };
}

// An iteration in which `studio` answers for its one pointer.
const heard = async (pointer: Pointer, launch: LaunchStatus) =>
    steps(context([iterationHost("studio", [pointer], answered({ launches: [launch] }))]));

const FINALISED: Partial<ReconciledAttempt> = {
    before: "started",
    state: "completed",
    action: "finalised",
    marker: { ok: true },
    stageNow: "verify",
};
const RETAINED: Partial<ReconciledAttempt> = {
    before: "started",
    state: "retained",
    action: "retained",
    detail: "session exited; stage not completed",
};

const elsewhere = (id: string) => ({ source: "linear" as const, id, title: "Another" });

describe("Dispatched attempts in reconcile", () => {
    it("Finalised on the host: told with the host, its pointer closed and its slot free", async () => {
        const { reconcile, work, text } = await heard(await dispatched(state), followed(FINALISED));
        expect(reconcile.outcome).toBe("advance");
        expect(reconcile.data.attempts).toEqual([
            expect.objectContaining({ id: ATTEMPT, host: "studio", ...FINALISED }),
        ]);
        expect(reconcile.reasons).toContain("1 finalised");
        expect(text).toContain(`  ${ATTEMPT} on studio  started → completed`);
        expect((await pointersOf(state))[0]).toMatchObject({ open: false, state: "completed" });
        expect(work).toMatchObject({ occupied: 0, attempts: [] });
    });

    it("Retained on the host: told with the reason, and keeps its slot", async () => {
        const { reconcile, work } = await heard(await dispatched(state), followed(RETAINED));
        expect(reconcile.data.attempts[0]).toMatchObject({ host: "studio", ...RETAINED });
        expect(reconcile.reasons).toContain("1 retained");
        expect((await pointersOf(state))[0]).toMatchObject({ open: true, state: "retained" });
        expect(work?.occupied).toBe(1);
    });

    it("Retained on the host: the next iteration does not tell it as new", async () => {
        const pointer = await dispatched(state, { state: "retained" });
        const again = { ...RETAINED, before: "retained", action: "none" } as const;
        const { reconcile } = await heard(pointer, followed(again));
        expect(reconcile.data.attempts[0]).toMatchObject({ before: "retained", state: "retained" });
    });

    it("counts one waiting for the person on the host among those that need one", async () => {
        const { reconcile } = await heard(await dispatched(state), followed({}));
        expect(reconcile.data.hosts?.[0]?.open).toMatchObject([
            { attempt: ATTEMPT, needsHuman: true },
        ]);
        expect(reconcile.reasons).toContain("1 attempt needs a person");
    });

    it("Finalised by a person's run on the host", async () => {
        const { reconcile } = await heard(
            await dispatched(state),
            followed({ before: "completed", state: "completed", action: "none", session: null }),
        );
        expect(reconcile.data.attempts[0]).toMatchObject({ before: "started", state: "completed" });
        expect((await pointersOf(state))[0]?.open).toBe(false);
    });

    it("Error on one host: reported with the host, and the iteration goes on to capacity", async () => {
        const pointer = await dispatched(state);
        const broken = { ...followed({ action: "none" }), error: "rex: cannot be read" };
        const { reconcile, work } = await heard(pointer, broken);
        expect(reconcile.outcome).toBe("advance");
        expect(reconcile.data.errors).toEqual([]);
        expect(reconcile.data.hosts?.[0]?.errors).toEqual([
            `studio: ${ATTEMPT}: rex: cannot be read`,
        ]);
        expect(reconcile.reasons).toContain(`studio: ${ATTEMPT}: rex: cannot be read`);
        expect((await pointersOf(state))[0]?.open).toBe(true);
        expect(work?.occupied).toBe(1);
    });

    it("keeps the pointer and the slot while the cleanup is owed", async () => {
        const { reconcile, work } = await heard(
            await dispatched(state),
            followed({ ...FINALISED, action: "cleanup-pending" }, true),
        );
        expect(reconcile.reasons).toContain("1 cleanup pending");
        expect((await pointersOf(state))[0]).toMatchObject({ open: true, state: "completed" });
        expect(work?.occupied).toBe(1);
    });

    it("takes no attempt of another task for the launch", async () => {
        const wrong = followed({ ...FINALISED, id: "linear:DOT-10:implement:1" });
        const { reconcile, work } = await heard(await dispatched(state), wrong);
        expect(reconcile.outcome).toBe("advance");
        expect(reconcile.data.attempts).toEqual([]);
        expect(reconcile.data.hosts?.[0]?.errors).toHaveLength(1);
        expect(work?.occupied).toBe(1);
    });

    it("follows the hosts although this machine's own records cannot be reconciled", async () => {
        await writeRecord(state, record());
        const pointer = await dispatched(state);
        const sessions = fakeSessions({
            observe: async () => Promise.resolve({ ok: false, error: "aoe: not found" }),
        });
        const reply = answered({ launches: [followed(FINALISED)] });
        const { reconcile } = await steps(
            context([iterationHost("studio", [pointer], reply)], sessions),
        );
        expect(reconcile.outcome).toBe("not-evaluable");
        expect(reconcile.reasons).toEqual(["linear:DOT-109:test:1: aoe: not found"]);
        expect((await pointersOf(state))[0]?.open).toBe(false);
    });
});

describe("Attempt ids that repeat across hosts", () => {
    const local = (changes: Partial<AttemptRecord>) =>
        record({ id: ATTEMPT, task: elsewhere("DOT-9"), stage: "implement", ...changes });
    const observing = fakeSessions({
        observe: async () =>
            Promise.resolve({
                ok: true,
                value: {
                    state: "open",
                    status: "running",
                    busy: true,
                    needsHuman: false,
                    agentSessionId: null,
                },
            }),
    });

    it.each([
        ["named", { named: true }, ATTEMPT],
        [
            "dispatchedHere",
            { dispatch: { launch: "other", loopMachine: "laptop" } },
            { attempt: ATTEMPT, loopMachine: "laptop" },
        ],
    ] as const)(
        "counts the one on studio beside a local one in `%s`",
        async (list, changes, apart) => {
            await writeRecord(state, local(changes));
            const pointer = await dispatched(state);
            const reply = answered({ launches: [followed({})] });
            const { work } = await steps(
                context([iterationHost("studio", [pointer], reply)], observing),
            );
            expect(work).toMatchObject({ occupied: 1, attempts: [], [list]: [apart] });
            expect(work?.dispatched).toMatchObject([{ attempt: ATTEMPT, host: "studio" }]);
        },
    );
});

describe("A launch whose answer is lost", () => {
    // Either way the loop holds the same: an open pointer with no attempt.
    it.each(["Launched, but the answer was lost", "Failed after its session exists"])(
        "%s",
        async () => {
            const pointer = await dispatched(state, { attempt: null });
            const { reconcile, work } = await heard(pointer, followed({}));
            expect((await pointersOf(state))[0]).toMatchObject({
                attempt: ATTEMPT,
                session: true,
                state: "started",
                open: true,
            });
            expect(reconcile.data.attempts[0]).toMatchObject({ id: ATTEMPT, host: "studio" });
            expect(work?.occupied).toBe(1);
        },
    );

    it("Never launched", async () => {
        const pointer = await dispatched(state, { attempt: null });
        const { reconcile, work } = await heard(pointer, { launch: LAUNCH, kind: "none" });
        expect((await pointersOf(state))[0]).toMatchObject({ open: false, attempt: null });
        expect(reconcile.reasons).toContain(
            "studio has no attempt for the launch of linear:DOT-9 implement",
        );
        expect(work?.occupied).toBe(0);
    });

    it("holds the slot of its stage while the host cannot tell", async () => {
        const pointer = await dispatched(state, { attempt: null });
        const { work } = await heard(pointer, { launch: LAUNCH, kind: "unknown" });
        expect((await pointersOf(state))[0]).toEqual(pointer);
        expect(work).toMatchObject({ occupied: 1, dispatched: [{ attempt: null }] });
    });
});

describe("An attempt discarded on its host", () => {
    it("is told as ended since the loop last knew it, its pointer closed and its slot free", async () => {
        const gone = followed({
            before: "discarded",
            state: "discarded",
            action: "none",
            session: null,
            marker: null,
        });
        const { reconcile, work } = await heard(await dispatched(state), gone);
        expect(reconcile.data.attempts).toMatchObject([
            { id: ATTEMPT, host: "studio", before: "started", state: "discarded" },
        ]);
        expect(reconcile.reasons).not.toContain("nothing changed");
        expect((await pointersOf(state))[0]).toMatchObject({ open: false, state: "discarded" });
        expect(work).toMatchObject({ occupied: 0, attempts: [] });
    });
});

describe("A host that does not answer keeps its attempts", () => {
    it.each([
        ["unreachable", asleep("studio"), "is unreachable"],
        ["failed", { kind: "failed", reason: "studio: exit code 1" }, "cannot be read"],
        [
            "other-schema",
            { kind: "other-schema", schema: "v2", reason: "studio answers with v2" },
            "cannot be read",
        ],
    ] as const)("Host asleep: its two attempts keep two slots (%s)", async (kind, reply, what) => {
        const second = { launch: "launch-2", attempt: null, task: elsewhere("DOT-10") };
        const pointers = [await dispatched(state), await dispatched(state, second)];
        const { reconcile, work, text } = await steps(
            context([iterationHost("studio", pointers, reply)]),
        );
        expect(reconcile.outcome).toBe("advance");
        const line = `studio ${what}, still open there: ${ATTEMPT}, linear:DOT-10 implement (${reply.reason})`;
        expect(reconcile.reasons).toContain(line);
        expect(reconcile.data.hosts?.[0]?.unanswered).toEqual({ kind, reason: reply.reason });
        expect(text).toContain(`  open on studio:\n    ${ATTEMPT}\n    linear:DOT-10 implement`);
        expect(await pointersOf(state)).toEqual(pointers);
        expect(work?.occupied).toBe(2);
    });
});

describe("The loop's pointer to a dispatched attempt", () => {
    it("is not evaluable with a pointer that cannot be read", async () => {
        await dispatched(state);
        await writeFile(join(state, "dispatched", "launch-2.json"), "{ not json");
        const { reconcile } = await steps(context());
        expect(reconcile.outcome).toBe("not-evaluable");
        expect(reconcile.reasons[0]).toContain("dispatched pointer launch-2.json");
    });

    it("stays open, and stops the iteration, when it cannot be saved", async () => {
        const pointer = await dispatched(state);
        const directory = join(state, "dispatched");
        chmodSync(directory, 0o500);
        try {
            const { reconcile, work } = await heard(pointer, followed(FINALISED));
            expect(reconcile.outcome).toBe("not-evaluable");
            expect(reconcile.reasons).toEqual([
                `the pointer to ${ATTEMPT} on studio cannot be saved: EACCES`,
            ]);
            // Told by the iteration that saves it, not by this one too.
            expect(reconcile.data.attempts).toEqual([]);
            expect(work?.occupied).toBe(1);
        } finally {
            chmodSync(directory, 0o700);
        }
        expect(await pointersOf(state)).toEqual([pointer]);
        const { reconcile } = await heard(
            pointer,
            followed({ before: "completed", state: "completed", action: "none" }),
        );
        expect(reconcile.data.attempts[0]).toMatchObject({ before: "started", state: "completed" });
    });
});

describe("Which attempts reconcile takes", () => {
    it("Run on a host with a dispatched attempt", async () => {
        const dispatch = { launch: LAUNCH, loopMachine: "laptop" };
        await writeRecord(state, record({ dispatch }));
        const sessions = fakeSessions({
            observe: async () => Promise.resolve({ ok: false, error: "observed" }),
        });
        await steps(context(undefined, sessions));
        expect(sessions.calls).toEqual(["observe ef3fde3ca69c4b8b"]);
    });
});

const turn = async () => new Promise((resolve) => setImmediate(resolve));

describe("The calls run side by side", () => {
    it("ends at 40 seconds with one host at 4 and another at 40", async () => {
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
        const started = Date.now();
        const seconds: Record<string, number> = { laptop: 4, studio: 40 };
        const { contract, requests } = answeringHosts(
            async (label) =>
                new Promise((resolve) => {
                    const answer = () => {
                        resolve(status({ launches: [] }));
                    };
                    setTimeout(answer, (seconds[label] ?? 0) * 1000);
                }),
        );
        const hosts = await askHosts(
            {
                contract,
                runner: "/opt/autonomous/src/run.ts",
                inventory: [hostIn("laptop"), hostIn("studio")],
                marketplace: async () => Promise.reject(new Error("unused")),
                version: "3.9.0",
            },
            {
                config: { ...config(), hosts: [{ label: "laptop" }, { label: "studio" }] },
                defaulted: [],
            },
            { grills: undefined, parallel: undefined, interval: undefined },
            state,
        );
        // File reads take real time, which the fake clock does not count.
        while (requests.length < 2) {
            await turn();
        }
        let isEnded = false;
        const elapsed = reconcileStep.run(context(hosts)).then(() => {
            isEnded = true;
            return Date.now() - started;
        });
        await vi.advanceTimersByTimeAsync(39_999);
        for (let turns = 0; turns < 50; turns++) {
            await turn();
        }
        expect(isEnded).toBe(false);
        await vi.advanceTimersByTimeAsync(1);
        expect(await elapsed).toBe(40_000);
    });
});
