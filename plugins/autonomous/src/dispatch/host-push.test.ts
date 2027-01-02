// The push that follows the `status` answer of each host in an iteration of the loop.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { reconcileStep, type ReconcileData } from "../attempts/reconcile.ts";
import { beadsPullStep } from "../beads-pull/step.ts";
import type { HostContract } from "../hosts/contract.ts";
import type { PushReport } from "../hosts/request-beads.ts";
import { followed, status } from "../hosts/request-fixtures.ts";
import type { StatusAnswer } from "../hosts/request.ts";
import { fakeBeadsSync } from "../label-triage/sync-fixtures.ts";
import { config } from "../label-triage/test-fixtures.ts";
import { loopEdges, loopFile, noAttempts, type Answering } from "../loop/dispatch-fixtures.ts";
import { hostMemory, rememberedHosts } from "../loop/host-inventory.ts";
import type { RunReport } from "../report.ts";
import { main } from "../run.ts";
import { runSteps, type RunContext } from "../runner.ts";
import { selectWorkspace, type SelectWorkspace } from "../select/test-fixtures.ts";
import { writeCopy } from "../update/fixtures/fake-cache.ts";
import { askHosts, type IterationHost } from "./iteration-hosts.ts";
import { loopContext } from "./launch-fixtures.ts";
import {
    answeringHosts,
    ATTEMPT,
    dispatched,
    hostIn,
    noneOf,
    pointersOf,
    pushAnswer,
} from "./test-fixtures.ts";

const UNPUSHED = { state: "in step", unpushed: true } as const;
const REFUSED = { outcome: "failed", reason: "authentication failed" } as const;
const STEPS = [reconcileStep, beadsPullStep];
const CANNOT = "studio cannot push Beads: authentication failed";

let machine: SelectWorkspace;

beforeEach(() => {
    machine = selectWorkspace();
});

afterEach(async () => {
    vi.useRealTimers();
    await machine.remove();
});

const asking = async (
    contract: HostContract,
    labels: string[] = ["studio"],
): Promise<IterationHost[]> => {
    const hosts = await askHosts(
        {
            contract,
            runner: "/opt/autonomous/src/run.ts",
            inventory: labels.map((label) => hostIn(label)),
            marketplace: async () => Promise.reject(new Error("unused")),
            version: "3.9.0",
        },
        {
            config: { ...config(), hosts: labels.map((label) => ({ label })) },
            defaulted: [],
        },
        { grills: undefined, parallel: undefined, interval: undefined },
        machine.state,
    );
    return hosts ?? [];
};

const contextOf = (
    hosts: IterationHost[],
    onPull: () => void = vi.fn<() => void>(),
): RunContext => {
    const base = loopContext(machine.state, []);
    const beadsSync = (): ReturnType<typeof fakeBeadsSync> => fakeBeadsSync([], { onPull });
    return { ...base, hosts, io: { ...base.io, beadsSync } };
};

// `studio` answers `status` with `answer`, and then `push` with `report`.
const reconcileWith = async (
    answer: Partial<StatusAnswer>,
    report?: PushReport,
): Promise<Awaited<ReturnType<typeof reconcileStep.run>> & { asked: string[] }> => {
    const { contract, requests } = answeringHosts(
        (_label, launches) => status({ launches: noneOf(launches), ...answer }),
        report && ((): PushReport => report),
    );
    const result = await reconcileStep.run(contextOf(await asking(contract)));
    return { ...result, asked: requests.map(({ request }) => request.op) };
};

describe("The push after a status answer", () => {
    it("asks a host that holds no open attempt and has writes to push", async () => {
        const { outcome, reasons, data, asked } = await reconcileWith(
            { beads: UNPUSHED },
            { outcome: "pushed" },
        );

        expect(asked).toEqual(["status", "push"]);
        expect(outcome).toBe("advance");
        expect(reasons).toEqual(["nothing to reconcile"]);
        expect(data.pushes).toEqual([{ host: "studio", outcome: "pushed" }]);
        expect(data).not.toHaveProperty("hosts");
    });

    it("Stage finalised on the host: asks for one push after two attempts of Beads tasks", async () => {
        const ids = ["beads:X-12:implement:1", "beads:X-13:implement:1"] as const;
        for (const [index, attempt] of ids.entries()) {
            await dispatched(machine.state, {
                launch: `launch-${index + 1}`,
                task: { source: "beads", id: `X-${index + 12}`, title: "Dispatch" },
                attempt,
            });
        }
        const launches = ids.map((id, index) => ({
            ...followed({ id, state: "completed", action: "finalised", stageNow: "verify" }),
            launch: `launch-${index + 1}`,
        }));
        const { reasons, data, asked } = await reconcileWith(
            { launches, beads: UNPUSHED },
            { outcome: "pushed" },
        );

        expect(reasons).toContain("2 finalised");
        expect(asked).toEqual(["status", "push"]);
        expect(data.pushes).toEqual([{ host: "studio", outcome: "pushed" }]);
    });

    it("a failed push is told and changes neither the outcome nor the attempts", async () => {
        const pointer = await dispatched(machine.state);
        const launches = [followed({ state: "completed", action: "finalised" })];
        const { outcome, reasons, data } = await reconcileWith(
            { launches, beads: UNPUSHED },
            REFUSED,
        );

        expect(outcome).toBe("advance");
        expect(reasons).toEqual(["1 attempt observed", "1 finalised", CANNOT]);
        expect(data.attempts).toMatchObject([{ id: ATTEMPT, host: "studio", state: "completed" }]);
        expect(data.hosts).toMatchObject([{ host: "studio", unanswered: null, open: [] }]);
        expect(data.pushes).toEqual([{ host: "studio", ...REFUSED }]);
        expect(await pointersOf(machine.state)).toMatchObject([
            { launch: pointer.launch, open: false },
        ]);
    });

    it("asks for none when the host has nothing to push", async () => {
        const { data, asked } = await reconcileWith({});

        expect(asked).toEqual(["status"]);
        expect(data).not.toHaveProperty("pushes");
    });

    it("asks for none after a status call with no answer", async () => {
        const { contract, requests } = answeringHosts(() => ({
            kind: "timed-out",
            reason: "studio: run sh did not end",
        }));
        const [host] = await asking(contract);

        expect(await host?.push).toBeNull();
        expect(requests.map(({ request }) => request.op)).toEqual(["status"]);
    });
});

const turn = async (): Promise<void> =>
    new Promise((resolve) => {
        setImmediate(resolve);
    });

// File reads take real time, which a fake clock does not count.
const settleReads = async (): Promise<void> => {
    for (let turns = 0; turns < 50; turns += 1) {
        await turn();
    }
};

const after = async <Value>(seconds: number, value: Value): Promise<Value> =>
    new Promise((resolve) => {
        setTimeout(() => {
            resolve(value);
        }, seconds * 1000);
    });

describe("Pushes of several hosts", () => {
    it("Slow push: they run in parallel and end before the pull", async () => {
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
        const started = Date.now();
        const events: string[] = [];
        const note = (event: string): void => {
            events.push(`${event} at ${(Date.now() - started) / 1000} s`);
        };
        const { contract } = answeringHosts(
            async (label, launches) =>
                after(
                    label === "studio" ? 6 : 4,
                    status({ launches: noneOf(launches), beads: UNPUSHED }),
                ),
            async (label) => {
                note(`${label} starts`);
                const report = await after(label === "studio" ? 70 : 20, {
                    outcome: "pushed",
                } as const);
                note(`${label} ends`);
                return report;
            },
        );
        const hosts = await asking(contract, ["studio", "laptop"]);
        const ctx = contextOf(hosts, () => {
            note("the pull starts");
        });
        const steps = runSteps(STEPS, ctx);
        for (const ms of [4000, 2000, 18_000, 51_999, 1]) {
            await settleReads();
            await vi.advanceTimersByTimeAsync(ms);
        }

        const { results } = await steps;
        expect(events).toEqual([
            "laptop starts at 4 s",
            "studio starts at 6 s",
            "laptop ends at 24 s",
            "studio ends at 76 s",
            "the pull starts at 76 s",
        ]);
        expect((results[0]?.data as ReconcileData).pushes).toEqual([
            { host: "studio", outcome: "pushed" },
            { host: "laptop", outcome: "pushed" },
        ]);
        expect(await hosts[0]?.status).toMatchObject({ kind: "answered" });
    });
});

describe("A push after a status answer that runs out of time", () => {
    it.each([
        "the time ran out before the push",
        "bd dolt push --no-adopt: bd dolt push timed out after 225 s",
    ])("puts no host out: %s", async (reason) => {
        const { contract } = answeringHosts(
            (_label, launches) => status({ launches: noneOf(launches), beads: UNPUSHED }),
            () => ({ outcome: "failed", reason }),
        );
        const memory = { ...hostMemory(), hostInventory: [hostIn("studio")] };

        const hosts = rememberedHosts(memory, await asking(contract));

        expect(await hosts[0]?.push).toMatchObject({ outcome: "failed", reason });
        expect(memory.hostInventory).toEqual([hostIn("studio")]);
    });

    it("puts no host out: a push the loop gives up on", async () => {
        const answering = answeringHosts((_label, launches) =>
            status({ launches: noneOf(launches), beads: UNPUSHED }),
        );
        const contract: HostContract = {
            ...answering.contract,
            run: async (label, argv, limitMs) =>
                argv.at(-1)?.includes('"op":"push"')
                    ? { kind: "timed-out", reason: "studio: run sh did not end" }
                    : answering.contract.run(label, argv, limitMs),
        };
        const memory = { ...hostMemory(), hostInventory: [hostIn("studio")] };

        const hosts = rememberedHosts(memory, await asking(contract));

        expect(await hosts[0]?.push).toMatchObject({
            outcome: "failed",
            reason: "no answer within 300 s",
        });
        expect(memory.hostInventory).toEqual([hostIn("studio")]);
    });
});

// Iterations of the loop as `main` runs them, with `studio` listed.
const loop = async (
    answering: Answering,
    iterations = 1,
    onPull: () => void = vi.fn<() => void>(),
): Promise<{ asked: string[]; reconciled: RunReport["steps"] }> => {
    const copyDirectory = await writeCopy(machine.state, "3.9.0");
    const edges = { answering, tasks: (): [] => [], iterations, steps: STEPS };
    const { deps, requests } = loopEdges(machine, copyDirectory, edges);
    const beadsSync = (): ReturnType<typeof fakeBeadsSync> => fakeBeadsSync([], { onPull });
    await main(["--loop", "--apply", "--json"], { ...deps, beadsSync });
    const reports = loopFile(machine, "loop.log")
        .split("\n")
        .filter((line) => line.includes('"autonomous.run.v2"'))
        .map((line) => JSON.parse(line) as RunReport);
    return {
        asked: requests.map(({ request }) => request.op),
        reconciled: reports.map((report) => report.steps[0]!),
    };
};

const readPushes = (steps: RunReport["steps"]): ReconcileData["pushes"][] =>
    steps.map(({ data }) => (data as ReconcileData).pushes);

describe("An iteration with a host that has Beads writes to push", () => {
    it("Next stage in the same iteration: its pull brings what the push sent", async () => {
        await dispatched(machine.state, {
            task: { source: "beads", id: "X-12", title: "Dispatch" },
            attempt: "beads:X-12:implement:1",
        });
        const there = ["AFK", "verify"];
        let remote = ["AFK", "implement", "taken"];
        let here = remote;
        const ended = followed({
            id: "beads:X-12:implement:1",
            state: "completed",
            action: "finalised",
            stageNow: "verify",
        });
        const { asked } = await loop(
            (_label, request) => {
                if (request.op === "push") {
                    remote = there;
                    return pushAnswer({ outcome: "pushed" });
                }
                return status({ launches: [ended], beads: UNPUSHED });
            },
            1,
            () => {
                here = remote;
            },
        );

        expect(asked).toEqual(["status", "push"]);
        expect(here).toEqual(["AFK", "verify"]);
    });

    it("Three failures in a row: each report gives the reason, and the fourth says it pushed", async () => {
        let pushes = 0;
        const { asked, reconciled } = await loop((_label, request) => {
            if (request.op === "push") {
                pushes += 1;
                return pushAnswer(pushes < 4 ? REFUSED : { outcome: "pushed" });
            }
            return status({ launches: [], beads: { ...UNPUSHED, unpushed: pushes < 4 } });
        }, 5);

        expect(asked).toEqual([
            ...Array.from({ length: 4 }, () => ["status", "push"]).flat(),
            "status",
        ]);
        expect(reconciled.map(({ outcome }) => outcome)).toEqual(
            Array.from({ length: 5 }, () => "advance"),
        );
        const told = reconciled.map(({ reasons }) => reasons.includes(CANNOT));
        expect(told).toEqual([true, true, true, false, false]);
        const failed = { host: "studio", ...REFUSED };
        expect(readPushes(reconciled)).toEqual([
            [failed],
            [failed],
            [failed],
            [{ host: "studio", outcome: "pushed" }],
            undefined,
        ]);
    });

    it("sends no push to a host that says it has nothing to push", async () => {
        const { asked } = await loop((_label, request) =>
            request.op === "status" ? noAttempts(request) : pushAnswer(REFUSED),
        );

        expect(asked).toEqual(["status"]);
    });
});

describe("Which runs call hosts", () => {
    it.each([
        ["a dry iteration", ["--loop"]],
        ["a run outside the loop", ["--apply"]],
        ["a run with a task", ["--apply", "--task", "linear:DOT-9"]],
        ["a task loop", ["--loop", "--apply", "--task", "linear:DOT-9"]],
    ])("%s asks for no push", async (_, argv) => {
        await dispatched(machine.state);
        const copyDirectory = await writeCopy(machine.state, "3.9.0");
        const { deps, requests } = loopEdges(machine, copyDirectory, {
            answering: () => status({ beads: UNPUSHED }),
            tasks: () => [],
            steps: STEPS,
        });
        await main([...argv, "--json"], deps);

        expect(requests).toEqual([]);
    });
});
