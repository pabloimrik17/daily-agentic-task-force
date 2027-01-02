import { tmpdir } from "node:os";
import path from "node:path";

import { describe, expect, it } from "vitest";

import type { Asking } from "../dispatch/ask-for.ts";
import {
    answered,
    answeringHosts,
    asleep,
    hostIn,
    hostOut,
    iterationHost,
    noneOf,
} from "../dispatch/test-fixtures.ts";
import type { HostPush } from "../dispatch/host-push.ts";
import { askHosts, type StatusReply } from "../dispatch/iteration-hosts.ts";
import type { HostReply } from "../hosts/ask.ts";
import type { HostState } from "../hosts/inventory.ts";
import type { PushReport } from "../hosts/request-beads.ts";
import type { LaunchReport } from "../hosts/request-launch.ts";
import {
    answers,
    COMPARE,
    LAUNCH,
    NOTHING_UNPUSHED,
    PUSH,
    status as statusAnswer,
} from "../hosts/request-fixtures.ts";
import {
    failedAnswer,
    HOST_REQUEST_SCHEMA,
    type HostRequest,
    type LaunchRequest,
    type PushRequest,
} from "../hosts/request.ts";
import { config } from "../label-triage/test-fixtures.ts";
import {
    hostMemory,
    rememberedHosts,
    rememberingAsk,
    takeInventory,
    type HostMemory,
} from "./host-inventory.ts";

const HOST_STATUS = JSON.stringify({
    schema: "autonomous.host-status.v1",
    version: "3.9.0",
    login: { ok: true, email: "person@example.com" },
    scope: { ok: true, scope: "work" },
    quota: { outcome: "advance", reason: "" },
});

const RUNNER = "/opt/autonomous/src/run.ts";

function memoryOf(...hosts: HostState[]): HostMemory {
    return { ...hostMemory(), hostInventory: hosts };
}

// An inventory in which every host probed is in; the labels it probed.
async function inventory(memory: HostMemory, stop = new AbortController().signal) {
    const probed: string[] = [];
    const unused = async () => Promise.resolve({ kind: "error" as const, reason: "unused" });
    const hosts = await takeInventory(
        {
            listed: () => [{ label: "studio" }, { label: "laptop" }],
            marketplace: async () => Promise.reject(new Error("unused")),
            runner: RUNNER,
            contract: {
                run: async (label) => {
                    probed.push(label);
                    return Promise.resolve({ kind: "succeeded", stdout: HOST_STATUS, stderr: "" });
                },
                copyTo: unused,
                copyFrom: unused,
            },
        },
        memory,
        null,
        "3.9.0",
        stop,
    );
    return { hosts, probed: probed.toSorted() };
}

const replying = (reply: unknown): Asking["ask"] =>
    (async () => Promise.resolve(reply)) as Asking["ask"];

const launch = async (memory: HostMemory, reply: HostReply<LaunchRequest>, label = "studio") =>
    rememberingAsk(memory, replying(reply))(label, LAUNCH);

const said = (report: LaunchReport): HostReply<LaunchRequest> => ({
    kind: "answered",
    answer: { ...answers, ...NOTHING_UNPUSHED, op: "launch", ...report },
});

const waits = (waited: "prerequisites" | "taken" | "unreadable-prerequisites") =>
    said({ outcome: "waits", waited, reason: "no proposal" });

const NOT_READ = {
    kind: "other-schema",
    schema: HOST_REQUEST_SCHEMA,
    reason: `studio does not read ${HOST_REQUEST_SCHEMA}, which this loop asks with`,
} as const;
const NOT_READ_HERE = {
    kind: "other-schema",
    schema: "autonomous.host-answer.v1",
    reason: "studio answers with autonomous.host-answer.v1, which this loop does not read",
} as const;

const seen = (memory: HostMemory) =>
    rememberedHosts(
        memory,
        (memory.hostInventory ?? []).map((host) => iterationHost(host.label, [], null, host)),
    );

describe("A launch that fails puts the host out", () => {
    it.each<[string, HostReply<LaunchRequest>, string]>([
        [
            "Worktree cannot be prepared",
            { kind: "answered", answer: failedAnswer("launch", "wt: no\nspace left") },
            "wt: no space left",
        ],
        ["no answer within the limit", asleep("studio"), "studio: no answer within 120 s"],
        [
            "a runner that failed",
            { kind: "failed", reason: "studio: the runner failed" },
            "studio: the runner failed",
        ],
    ])("%s: out with launch failed and the reason", async (_, reply, detail) => {
        const memory = memoryOf(hostIn("Studio"), hostIn("laptop"));
        expect(await launch(memory, reply)).toBe(reply);
        expect(memory.hostInventory).toEqual([
            { label: "Studio", state: "out", reason: "launch failed", detail, runner: RUNNER },
            hostIn("laptop"),
        ]);
        expect(seen(memory)[0]?.inventory).toMatchObject({ state: "out", reason: "launch failed" });
    });

    it("puts no host out when another request fails", async () => {
        const memory = memoryOf(hostIn("studio"));
        const failed = { kind: "failed", reason: "studio: claude: no model" };
        await rememberingAsk(memory, replying(failed))("studio", COMPARE);
        expect(memory.hostInventory).toEqual([hostIn("studio")]);
    });

    it("Launch that failed, Next inventory: out until it, which probes the host and puts it in again", async () => {
        const memory = memoryOf(hostIn("studio"), hostIn("laptop"));
        await launch(memory, asleep("studio"));
        const { hosts, probed } = await inventory(memory);
        expect(probed).toEqual(["laptop", "studio"]);
        expect(hosts?.map(({ state }) => state)).toEqual(["in", "in"]);
        expect(memory.hostInventory?.[0]?.state).toBe("in");
    });
});

describe("A launch that waits on a host", () => {
    const WAIT = { task: LAUNCH.task, stage: "implement", reason: "no proposal" };

    it("Prerequisite missing on the task's host, and on one host: the next iterations hear of it, until the next inventory", async () => {
        const memory = memoryOf(hostIn("studio"), hostIn("laptop"));
        await launch(memory, waits("prerequisites"), "STUDIO");
        expect(seen(memory).map((host) => host.waits)).toEqual([[WAIT], undefined]);
        expect(memory.hostInventory?.[0]?.state).toBe("in");

        const second = { ...LAUNCH, task: { source: "linear", id: "DOT-8" } } as const;
        await rememberingAsk(memory, replying(waits("prerequisites")))("studio", second);
        expect(seen(memory)[0]?.waits).toEqual([WAIT, { ...WAIT, task: second.task }]);

        await inventory(memory);
        expect(seen(memory)[0]?.waits).toBeUndefined();
    });

    it.each([
        ["taken", waits("taken")],
        ["prerequisites that could not be read", waits("unreadable-prerequisites")],
        ["busy", said({ outcome: "busy" })],
    ])("keeps nothing of a launch that waits for another reason: %s", async (_, reply) => {
        const memory = memoryOf(hostIn("studio"));
        await launch(memory, reply);
        expect(seen(memory)).toEqual([iterationHost("studio", [], null)]);
    });

    it("keeps everything when a stop ends the inventory", async () => {
        const memory = memoryOf(hostIn("studio"), hostIn("laptop"));
        await launch(memory, waits("prerequisites"));
        await launch(memory, asleep("laptop"), "laptop");
        await inventory(memory, AbortSignal.abort());
        expect(seen(memory)[0]?.waits).toEqual([WAIT]);
        expect(memory.hostInventory?.[1]).toMatchObject({ reason: "launch failed" });
    });
});

describe("A Beads task that a host reads differently", () => {
    const ON_BEADS: LaunchRequest = { ...LAUNCH, task: { source: "beads", id: "X-20" } };
    const answering = (
        waited: "not-open" | "stage-moved" | "beads-pull",
    ): HostReply<LaunchRequest> => said({ outcome: "waits", waited, reason: "no such task" });
    const waitsAfter = async (
        request: LaunchRequest,
        reply: HostReply<LaunchRequest>,
    ): Promise<{ memory: HostMemory; waits: object | undefined }> => {
        const memory = memoryOf(hostIn("studio"), hostIn("laptop"));
        await rememberingAsk(memory, replying(reply))("STUDIO", request);
        const [studio] = seen(memory);
        return { memory, waits: studio?.waits };
    };

    it.each(["not-open", "stage-moved"] as const)(
        "%s is remembered for that task, stage and host until the next inventory",
        async (waited) => {
            const { memory, waits: told } = await waitsAfter(ON_BEADS, answering(waited));
            const { task, stage } = ON_BEADS;
            expect(told).toEqual([{ task, stage, reason: "no such task", differs: true }]);
            expect(seen(memory)[1]?.waits).toBeUndefined();

            await inventory(memory);
            expect(seen(memory)[0]?.waits).toBeUndefined();
        },
    );

    it.each<[string, LaunchRequest, HostReply<LaunchRequest>]>([
        ["a pull that failed there", ON_BEADS, answering("beads-pull")],
        ["a task of another source", LAUNCH, answering("not-open")],
    ])("keeps nothing of %s", async (_, request, reply) => {
        const { waits: told } = await waitsAfter(request, reply);
        expect(told).toBeUndefined();
    });
});

const pushReply = (report: PushReport): HostReply<PushRequest> => ({
    kind: "answered",
    answer: { ...answers, op: "push", ...report },
});

describe("The Beads pushes that failed", () => {
    const FAILED = { outcome: "failed", reason: "timed out" } as const;
    const failing = async (): Promise<HostMemory> => {
        const memory = memoryOf(hostIn("Studio"), hostIn("laptop"));
        await rememberingAsk(memory, replying(pushReply(FAILED)))("Studio", PUSH);
        return { ...memory, ownPushFailure: "timed out" };
    };
    // The next iteration, in which the host answers `status` so and then that push, if any.
    const hearing = async (
        memory: HostMemory,
        reply: StatusReply,
        push: HostPush | null,
    ): Promise<string[]> => {
        const host = { ...iterationHost("studio", [], reply), push: Promise.resolve(push) };
        await Promise.all(rememberedHosts(memory, [host]).map(async (each) => each.push));
        return memory.pushFailures.keys().toArray();
    };
    const beads = (isUnpushed: boolean): StatusReply =>
        answered({ beads: { state: "in step", unpushed: isUnpushed } });

    it("outlive an inventory, and keep the host in", async () => {
        const memory = await failing();
        expect(memory.pushFailures).toEqual(new Map([["studio", { host: "Studio", ...FAILED }]]));
        await inventory(memory);
        expect(memory.pushFailures.keys().toArray()).toEqual(["studio"]);
        expect(memory.ownPushFailure).toBe("timed out");
        expect(memory.hostInventory?.[0]?.state).toBe("in");
    });

    it.each<[string, StatusReply, HostPush | null, string[]]>([
        ["a push that works", beads(true), { host: "studio", outcome: "pushed" }, []],
        ["an answer with nothing to push", beads(false), null, []],
        ["another failure", beads(true), { host: "studio", ...FAILED }, ["studio"]],
        ["no answer", asleep("studio"), null, ["studio"]],
    ])("after %s", async (_, reply, push, left) => {
        expect(await hearing(await failing(), reply, push)).toEqual(left);
    });

    it("Host out with nothing on it: not called, and asked again once an inventory brings it in", async () => {
        const memory = await failing();
        memory.hostInventory = [hostOut("studio", "launch failed")];
        const { contract, requests } = answeringHosts(
            (_label, launches) =>
                statusAnswer({
                    launches: noneOf(launches),
                    beads: { state: "in step", unpushed: true },
                }),
            () => ({ outcome: "pushed" }),
        );
        const iterate = async (): Promise<string[]> => {
            const hosts = await askHosts(
                {
                    contract,
                    runner: RUNNER,
                    inventory: memory.hostInventory,
                    marketplace: async () => Promise.reject(new Error("unused")),
                    version: "3.9.0",
                },
                { config: { ...config(), hosts: [{ label: "studio" }] }, defaulted: [] },
                { grills: undefined, parallel: undefined, interval: undefined },
                path.join(tmpdir(), "no-pointers-here"),
            );
            await Promise.all(rememberedHosts(memory, hosts ?? []).map(async ({ push }) => push));
            return requests.splice(0).map(({ request }) => request.op);
        };

        expect(await iterate()).toEqual([]);
        expect(memory.pushFailures.size).toBe(1);

        await inventory(memory);
        expect(await iterate()).toEqual(["status", "push"]);
        expect(memory.pushFailures.size).toBe(0);
    });

    it("of a host that does not read the loop put it out, and the next inventory keeps it out", async () => {
        const memory = memoryOf(hostIn("studio"), hostIn("laptop"));
        const host = {
            ...iterationHost("studio", [], beads(true)),
            push: Promise.resolve({
                host: "studio",
                outcome: "failed" as const,
                reason: NOT_READ.reason,
            }),
            unread: Promise.resolve(NOT_READ),
        };
        await Promise.all(rememberedHosts(memory, [host]).map(async ({ push }) => push));

        const out = { state: "out", reason: "version unreadable", detail: NOT_READ.reason };
        expect(memory.hostInventory).toMatchObject([out, { state: "in" }]);
        await inventory(memory);
        expect(memory.hostInventory).toMatchObject([out, { state: "in" }]);
    });

    it("are kept of a push that follows a launch too, until one works", async () => {
        const memory = await failing();
        await rememberingAsk(memory, replying(pushReply({ outcome: "pushed" })))("studio", PUSH);
        expect(memory.pushFailures.size).toBe(0);
    });
});

describe("Prerequisites that a host cannot read", () => {
    const UNREAD = waits("unreadable-prerequisites");
    const requestOf = (id: string, stage: LaunchRequest["stage"] = "implement"): LaunchRequest => ({
        ...LAUNCH,
        task: { source: "linear", id },
        stage,
    });
    const ask = async (
        memory: HostMemory,
        request: LaunchRequest,
        reply = UNREAD,
        label = "studio",
    ) => rememberingAsk(memory, replying(reply))(label, request);
    const aside = (memory: HostMemory) =>
        seen(memory).map((host) => (host.waits ?? []).map(({ task }) => task.id));

    it("sets the task aside there at the second launch in a row, other tasks between them or not", async () => {
        const memory = memoryOf(hostIn("studio"), hostIn("laptop"));
        await ask(memory, requestOf("DOT-1"), UNREAD, "STUDIO");
        await ask(memory, requestOf("DOT-2"), said({ outcome: "busy" }));
        await ask(memory, requestOf("DOT-1"), UNREAD, "laptop");
        expect(aside(memory)).toEqual([[], []]);
        await ask(memory, requestOf("DOT-1"));
        expect(aside(memory)).toEqual([["DOT-1"], []]);
        expect(seen(memory)[0]?.waits?.[0]).toMatchObject({
            stage: "implement",
            reason: "no proposal",
        });
        expect(memory.hostInventory?.[0]?.state).toBe("in");
    });

    it.each<[string, HostReply<LaunchRequest>, LaunchRequest["stage"]]>([
        ["busy", said({ outcome: "busy" }), "implement"],
        ["another wait", waits("taken"), "implement"],
        ["another stage", UNREAD, "verify"],
    ])("starts the count again after %s", async (_, reply, stage) => {
        const memory = memoryOf(hostIn("studio"));
        await ask(memory, requestOf("DOT-1"));
        await ask(memory, requestOf("DOT-1", stage), reply);
        await ask(memory, requestOf("DOT-1"));
        expect(aside(memory)).toEqual([[]]);
        await ask(memory, requestOf("DOT-1"));
        expect(aside(memory)).toEqual([["DOT-1"]]);
    });

    it("sets at most 3 aside at once on a host, the unmet prerequisites not counted", async () => {
        const memory = memoryOf(hostIn("studio"), hostIn("laptop"));
        await ask(memory, requestOf("DOT-0"), waits("prerequisites"));
        for (const id of ["DOT-1", "DOT-2", "DOT-3", "DOT-4"]) {
            await ask(memory, requestOf(id));
            await ask(memory, requestOf(id));
        }
        await ask(memory, requestOf("DOT-4"), UNREAD, "laptop");
        await ask(memory, requestOf("DOT-4"), UNREAD, "laptop");
        expect(aside(memory)).toEqual([["DOT-0", "DOT-1", "DOT-2", "DOT-3"], ["DOT-4"]]);
    });

    it("is tried again after the next inventory, and set aside with the same reason if it fails again", async () => {
        const failing = (reason: string) =>
            said({ outcome: "waits", waited: "unreadable-prerequisites", reason });
        const memory = memoryOf(hostIn("studio"), hostIn("laptop"));
        await ask(memory, requestOf("DOT-1"), failing("gh: request 1"));
        await ask(memory, requestOf("DOT-1"), failing("gh: request 2"));
        const first = seen(memory)[0]?.waits;
        expect(first).toHaveLength(1);
        await inventory(memory);
        expect(aside(memory)).toEqual([[], []]);
        await ask(memory, requestOf("DOT-1"), failing("gh: request 3"));
        expect(seen(memory)[0]?.waits).toEqual(first);
    });
});

describe("A schema the other side does not read", () => {
    const asked = (request: HostRequest) => async (memory: HostMemory, reply: StatusReply) => {
        await rememberingAsk(memory, replying(reply))("studio", request);
    };
    const status = async (memory: HostMemory, reply: StatusReply) => {
        const [host] = rememberedHosts(memory, [iterationHost("studio", [], reply)]);
        expect(await host?.status).toBe(reply);
    };

    it.each([
        ["status", NOT_READ, status],
        ["status", NOT_READ_HERE, status],
        ["launch", NOT_READ, asked(LAUNCH)],
        ["launch", NOT_READ_HERE, asked(LAUNCH)],
        ["compare", NOT_READ_HERE, asked(COMPARE)],
    ])(
        "Host updated before the loop restarts: a %s keeps the host out until the process ends (%o)",
        async (_, reply, ask) => {
            const memory = memoryOf(hostIn("studio"), hostIn("laptop"));
            await ask(memory, reply);
            const out = { label: "studio", state: "out", reason: "version unreadable" };
            expect(memory.hostInventory?.[0]).toMatchObject({ ...out, detail: reply.reason });

            for (const _later of [1, 2]) {
                const { hosts, probed } = await inventory(memory);
                expect(probed).toEqual(["laptop"]);
                expect(hosts?.[0]).toMatchObject({ ...out, detail: reply.reason });
            }
            expect((await inventory(memoryOf(hostIn("studio")))).probed).toContain("studio");
        },
    );

    it("remembers it of a host that no inventory has", async () => {
        const memory = hostMemory();
        await status(memory, NOT_READ_HERE);
        expect((await inventory(memory)).probed).toEqual(["laptop"]);
    });

    it("leaves a host that only failed to answer its status call as it was", async () => {
        const memory = memoryOf(hostOut("studio", "no quota"));
        await status(memory, asleep("studio"));
        expect(memory.hostInventory).toEqual([hostOut("studio", "no quota")]);
    });
});
