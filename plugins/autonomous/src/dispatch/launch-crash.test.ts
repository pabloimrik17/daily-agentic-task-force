// A launch on another host cut short at each point, on either machine, and the iteration after it.
// The host is the real `answerHostRequest` over a state directory of its own.

import { mkdirSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { launchStep } from "../attempts/launch.ts";
import { reconcileStep } from "../attempts/reconcile.ts";
import { listRecords } from "../attempts/state.ts";
import {
    fakeSessions,
    fakeWorkspace,
    resolverOf,
    tempState as temporaryState,
} from "../attempts/test-fixtures.ts";
import { answerHostRequest } from "../hosts/answer.ts";
import { askHost, type HostAsker } from "../hosts/ask.ts";
import type { HostContract, HostRunResult } from "../hosts/contract.ts";
import { parseHostRequest, type HostRequest } from "../hosts/request.ts";
import { config, trackers } from "../label-triage/test-fixtures.ts";
import { DEAD } from "../loop/test-fixtures.ts";
import {
    fakeChezmoi,
    holdPrerequisites,
    locatedReader,
    selectContext,
    selectWorkspace,
    workTask,
    type SelectWorkspace,
} from "../select/test-fixtures.ts";
import type { SessionSpec } from "../sessions/manager.ts";
import { STAGES } from "../stages/registry.ts";
import { writeCopy } from "../update/fixtures/fake-cache.ts";
import { discardOnHost } from "./discard.ts";
import { askHosts } from "./iteration-hosts.ts";
import { loopContext, selecting, sentTo, STUDIO } from "./launch-fixtures.ts";
import { ATTEMPT, hostIn, pointersOf } from "./test-fixtures.ts";

let loop: string; // the state directory of the loop's machine
let studio: SelectWorkspace;
let copyDir: string;

beforeEach(async () => {
    loop = temporaryState();
    studio = selectWorkspace();
    copyDir = await writeCopy(studio.state, "3.9.0");
    mkdirSync(join(studio.root, "worktree"));
    holdPrerequisites();
});

afterEach(async () => {
    vi.restoreAllMocks();
    await studio.remove();
    await rm(loop, { recursive: true, force: true });
});

const succeed = async <T>(value: T) => Promise.resolve({ ok: true as const, value });
const fail = async (error: string) => Promise.resolve({ ok: false as const, error });

// Where the host stops, after the action before it.
type HostStop =
    | "before its record"
    | "after its record"
    | "after taken"
    | "after its session was created, unrecorded"
    | "after its session was recorded";

function makeStudio() {
    const sessions = new Map<string, SessionSpec>();
    let stop: HostStop | null = null;
    const isStoppedAt = (point: HostStop) => stop === point;
    const tasks = [workTask("linear", "DOT-9", ["personal", "AFK", "implement"])];
    const tracked = trackers([], { linear: tasks });
    const addLabel = tracked.linear.addLabel.bind(tracked.linear);
    tracked.linear.addLabel = async (...given) =>
        isStoppedAt("after its record") ? fail("stopped") : addLabel(...given);
    vi.spyOn(STAGES.get("implement")!, "prompt").mockImplementation(() => {
        if (isStoppedAt("after taken")) {
            throw new Error("stopped");
        }
        return "the prompt";
    });
    const manager = fakeSessions({
        placement: async () => succeed("Repo"),
        create: async (spec) => {
            const id = `session-${sessions.size + 1}`;
            sessions.set(id, spec);
            return isStoppedAt("after its session was created, unrecorded")
                ? fail("stopped")
                : succeed({ id, group: "Repo" });
        },
        start: async () =>
            isStoppedAt("after its session was recorded") ? fail("stopped") : succeed(undefined),
        find: async ({ attempt }) =>
            succeed(
                [...sessions]
                    .filter(([, spec]) => spec.attempt === attempt)
                    .map(([id]) => ({ id })),
            ),
        observe: async () =>
            succeed({
                state: "open",
                status: "running",
                busy: true,
                needsHuman: false,
                agentSessionId: null,
            }),
        capture: async () => succeed("the pane"),
        remove: async (id) => {
            sessions.delete(id);
            return succeed(undefined);
        },
    });
    const workspace = fakeWorkspace({
        prepare: async () =>
            isStoppedAt("before its record")
                ? fail("stopped")
                : succeed({ path: join(studio.root, "worktree"), created: true }),
    });
    const base = selectContext({
        calls: [],
        readers: [locatedReader("linear", tasks, [])],
        workspace: studio,
        trackers: tracked,
        chezmoi: fakeChezmoi({ machineType: "personal" }, []),
        config: { ...config(), workspace: { root: studio.root } },
        args: { apply: true },
    });
    const ctx = {
        ...base,
        io: {
            ...base.io,
            login: async () => fail("no login"),
            quota: { read: async () => fail("no quota") },
            sessions: () => resolverOf(manager),
            workspace: () => workspace,
            naming: async () => fail("no model"),
            advice: async () => fail("no model"),
        },
    };
    return {
        sessions,
        stopAt: (point: HostStop | null) => {
            stop = point;
        },
        answer: async (text: string) =>
            JSON.stringify(
                await answerHostRequest(text, {
                    ctx,
                    now: () => ctx.now,
                    copyDir,
                    openspecIn: () => async () => fail("unused"),
                }),
            ),
    };
}

type Studio = ReturnType<typeof makeStudio>;

// What becomes of a launch's call on its way: `carry` hands the request to the host.
type Launching = (carry: () => Promise<HostRunResult>) => Promise<HostRunResult>;

const DROPPED: HostRunResult = { kind: "unreachable", reason: "studio: connection lost" };

class LoopDied extends Error {
    override name = "LoopDied";
}

function contractTo(host: Studio, launching: Launching): HostContract {
    const unused = async () => Promise.resolve({ kind: "error" as const, reason: "unused" });
    return {
        run: async (_label, argv) => {
            const text = argv.at(-1)!;
            const parsed = parseHostRequest(text);
            if (parsed.kind !== "request") {
                throw new Error(`not a request: ${text}`);
            }
            const carry = async (): Promise<HostRunResult> => ({
                kind: "succeeded",
                stdout: await host.answer(text),
                stderr: "",
            });
            return parsed.request.op === "launch" ? launching(carry) : carry();
        },
        copyTo: unused,
        copyFrom: unused,
    };
}

function askerTo(host: Studio, launching: Launching): HostAsker {
    return {
        contract: contractTo(host, launching),
        runner: "/opt/autonomous/src/run.ts",
        inventory: [hostIn("studio")],
        marketplace: async () => Promise.reject(new Error("unused")),
        version: "3.9.0",
    };
}

// The launch of an iteration that sent DOT-9 to `studio`; null when the loop's process died in it.
async function launch(
    host: Studio,
    launching: Launching = async (carry) => carry(),
    shouldDie = false,
) {
    const asker = askerTo(host, launching);
    // `askHost` turns whatever its call throws into a reply, so the loop dies around it.
    const ask = async <R extends HostRequest>(label: string, request: R) => {
        const reply = await askHost(asker, label, request);
        if (shouldDie) {
            throw new LoopDied();
        }
        return reply;
    };
    try {
        return await launchStep.run(loopContext(loop, [selecting(undefined), sentTo(STUDIO)], ask));
    } catch (error) {
        if (error instanceof LoopDied) {
            return null;
        }
        throw error;
    }
}

// The start of the next iteration, in this process or another: only the disk carries over.
async function follow(host: Studio) {
    const asker = askerTo(host, async () => Promise.reject(new Error("no launch here")));
    const settings = { ...config(), hosts: [{ label: "studio" }] };
    const hosts = await askHosts(
        asker,
        { config: settings, defaulted: [] },
        { grills: undefined, parallel: undefined, interval: undefined },
        loop,
    );
    const base = loopContext(loop, []);
    const reconciled = await reconcileStep.run({ ...base, hosts });
    expect(reconciled.outcome).toBe("advance");
    return pointersOf(loop);
}

// A person's `--discard linear:DOT-9` on the loop's machine.
async function discard(host: Studio) {
    const asker = askerTo(host, async () => Promise.reject(new Error("no launch here")));
    const asking = {
        state: loop,
        ask: async <R extends HostRequest>(label: string, request: R) =>
            askHost(asker, label, request),
    };
    return discardOnHost("linear:DOT-9", false, asking, new Date("2026-09-23T12:00:00.000Z"));
}

const openOnes = async () => (await pointersOf(loop)).filter(({ open }) => open);

// Every session there is, is followed by the loop; with none, the task is free and its next launch
// makes the only one.
async function expectOneSessionFollowed(host: Studio, before: number) {
    host.stopAt(null);
    await follow(host);
    expect(host.sessions.size).toBe(before);
    if (before === 0) {
        expect(await openOnes()).toEqual([]);
        expect((await launch(host))?.outcome).toBe("advance");
    } else {
        expect((await launch(host))?.data.waited).toBe("open-attempt");
    }
    expect(host.sessions.size).toBe(1);
    const [record, ...others] = (await listRecords(studio.state)).filter(
        ({ session }) => (session?.id ?? null) !== null,
    );
    expect(others).toEqual([]);
    expect(await openOnes()).toMatchObject([{ attempt: record!.id, session: true }]);
    expect(await follow(host)).toHaveLength(before === 0 ? 2 : 1);
    expect(await openOnes()).toMatchObject([{ attempt: record!.id, state: "started" }]);
}

const STOPS: [HostStop, number][] = [
    ["before its record", 0],
    ["after its record", 0],
    ["after taken", 0],
    ["after its session was created, unrecorded", 1],
    ["after its session was recorded", 1],
];

describe("A launch whose answer is lost", () => {
    it("Launched, but the answer was lost", async () => {
        const host = makeStudio();
        const lost = await launch(host, async (carry) => {
            await carry();
            return DROPPED;
        });
        expect(lost?.outcome).toBe("not-evaluable");
        expect(await openOnes()).toMatchObject([{ attempt: null }]);
        await expectOneSessionFollowed(host, 1);
        expect((await pointersOf(loop))[0]?.attempt).toBe(ATTEMPT);
    });

    it("Never launched", async () => {
        const host = makeStudio();
        const lost = await launch(host, async () => Promise.resolve(DROPPED));
        expect(lost?.outcome).toBe("not-evaluable");
        expect(await openOnes()).toHaveLength(1);
        await expectOneSessionFollowed(host, 0);
    });

    it.each(STOPS)("Failed: the host stops %s and answers so", async (point, sessions) => {
        const host = makeStudio();
        host.stopAt(point);
        const failed = await launch(host);
        expect(failed?.outcome).toBe("not-evaluable");
        expect(failed?.reasons).toEqual([expect.stringContaining("stopped")]);
        await expectOneSessionFollowed(host, sessions);
    });

    it.each(STOPS)("the host dies %s, its run lock left behind", async (point, sessions) => {
        const host = makeStudio();
        host.stopAt(point);
        await launch(host, async (carry) => {
            await carry();
            const owner = { pid: DEAD, startedAt: "2026-01-01T10:00:00.000Z" };
            writeFileSync(join(studio.state, "run.lock"), JSON.stringify(owner));
            return DROPPED;
        });
        await expectOneSessionFollowed(host, sessions);
    });

    it("the launch still runs there when the next iteration asks", async () => {
        const host = makeStudio();
        await launch(host, async () => Promise.resolve(DROPPED));
        const lock = join(studio.state, "run.lock");
        const owner = { pid: process.pid, startedAt: "2026-01-01T10:00:00.000Z" };
        writeFileSync(lock, JSON.stringify(owner));
        await follow(host);
        expect(await openOnes()).toMatchObject([{ attempt: null }]);
        expect((await launch(host))?.data.waited).toBe("open-attempt");
        await rm(lock);
        await expectOneSessionFollowed(host, 0);
    });
});

describe("The loop dies", () => {
    it("after it wrote the pointer, before the host heard of the launch", async () => {
        const host = makeStudio();
        expect(await launch(host, async () => Promise.resolve(DROPPED), true)).toBeNull();
        await expectOneSessionFollowed(host, 0);
    });

    it("after the host launched, before the attempt was saved", async () => {
        const host = makeStudio();
        expect(await launch(host, async (carry) => carry(), true)).toBeNull();
        expect(await openOnes()).toMatchObject([{ attempt: null }]);
        await expectOneSessionFollowed(host, 1);
    });

    it("after the attempt was saved: Loop restarted", async () => {
        const host = makeStudio();
        expect((await launch(host))?.outcome).toBe("advance");
        await expectOneSessionFollowed(host, 1);
    });

    it("after a host that waits answered, before the pointer was closed", async () => {
        const host = makeStudio();
        const prerequisites = vi.spyOn(STAGES.get("implement")!, "prerequisites");
        prerequisites.mockResolvedValue({ ok: false, reason: "no proposal" });
        expect(await launch(host, async (carry) => carry(), true)).toBeNull();
        expect(await openOnes()).toHaveLength(1);
        prerequisites.mockResolvedValue({ ok: true, context: {} });
        await expectOneSessionFollowed(host, 0);
    });
});

describe("A discard before the next iteration asks", () => {
    it.each<HostStop>([
        "after its session was created, unrecorded",
        "after its session was recorded",
    ])("leaves no session that the loop does not follow: the host stopped %s", async (point) => {
        const host = makeStudio();
        host.stopAt(point);
        await launch(host);
        expect(host.sessions.size).toBe(1);
        host.stopAt(null);
        await discard(host);
        expect(await openOnes()).toHaveLength(host.sessions.size);
        await follow(host);
        await launch(host);
        expect(host.sessions.size).toBe(1);
    });
});
