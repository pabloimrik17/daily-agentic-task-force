import { copyFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
    copyPath,
    fixture,
    LIST,
    MARKETPLACE_LIST,
    MARKETPLACE_UPDATE,
    PLUGIN_UPDATE,
    pluginList,
    resultLine,
    updateLine,
    writeMarketplace,
} from "../update/fixtures/fake-cache.ts";
import type { ExecResult } from "../exec.ts";
import { TELL_COMPUTER } from "./computer.ts";
import type { CopyResult, HostContract, HostRunResult } from "./contract.ts";
import {
    hostRunner,
    makeInventory,
    type HostState,
    type Inventory,
    type InventoryInput,
    type StickyHosts,
} from "./inventory.ts";
import { rexHostContract } from "./rex.ts";

const MARKETPLACE = "daily-agentic-task-force";
const STATUS = "--host-status";
const EMAIL = "person@example.com";
const RUNNER = "~/src/autonomous/plugins/autonomous/src/run.ts";
const RUNNER_ARGV = `sh -c exec bun "$HOME/$1" --host-status sh src/autonomous/plugins/autonomous/src/run.ts`;

// A `delay` of Infinity never answers, whatever the limit.
interface Answer {
    result: HostRunResult;
    delay?: number;
}

type Answers = Record<string, Answer | Answer[]>;

let home = "";

beforeEach(async () => {
    home = await mkdtemp(join(tmpdir(), "inventory-"));
});

afterEach(async () => {
    vi.useRealTimers();
    await rm(home, { recursive: true, force: true });
});

function ok(stdout: string, delay?: number): Answer {
    return { result: { kind: "succeeded", stdout, stderr: "" }, delay };
}

function status(fields: Record<string, unknown> = {}, delay?: number): Answer {
    const answer = {
        schema: "autonomous.host-status.v1",
        version: "3.9.0",
        login: { ok: true, email: EMAIL },
        scope: { ok: true, scope: "work" },
        quota: { outcome: "advance", reason: "5h window at 10%" },
        ...fields,
    };
    return ok(JSON.stringify(answer), delay);
}

function keyOf(argv: readonly string[]): string {
    return argv.some((word) => word.includes(STATUS)) ? STATUS : argv.slice(1).join(" ");
}

function nextAnswer(queues: Map<string, Answer[]>, key: string): Answer {
    const queue = queues.get(key) ?? [];
    const answer = queue.length > 1 ? queue.shift() : queue[0];
    return answer ?? { result: { kind: "error", reason: `unexpected call ${key}` } };
}

function queuesOf(hosts: Record<string, Answers>): Map<string, Answer[]> {
    return new Map(
        Object.entries(hosts).flatMap(([label, answers]) =>
            Object.entries(answers).map(([key, answer]): [string, Answer[]] => [
                `${label} ${key}`,
                Array.isArray(answer) ? [...answer] : [answer],
            ]),
        ),
    );
}

function timedOut(label: string, limitMs: number): HostRunResult {
    return { kind: "timed-out", reason: `${label}: did not end within ${limitMs / 1000} s` };
}

// Fake hosts answering from a table per label. A delayed call honours its limit, as the real
// contract does; `waiting` counts the calls a timer still holds. A file copied back comes from
// the temporary home.
function fakeHosts(hosts: Record<string, Answers>) {
    const calls: string[] = [];
    const limits: number[] = [];
    const queues = queuesOf(hosts);
    let waiting = 0;
    const answerAfter = async (label: string, answer: Answer, limitMs: number) => {
        const ms = (answer.delay ?? 0) * 1000;
        if (ms === 0) return Promise.resolve(answer.result);
        waiting += 1;
        if (ms === Infinity) return new Promise<HostRunResult>(() => {});
        return new Promise<HostRunResult>((resolve) => {
            setTimeout(
                () => {
                    waiting -= 1;
                    resolve(ms > limitMs ? timedOut(label, limitMs) : answer.result);
                },
                Math.min(ms, limitMs),
            );
        });
    };
    const contract: HostContract = {
        run: async (label, argv, limitMs) => {
            calls.push(`${label}: ${argv.join(" ").replace(`${TELL_COMPUTER}; `, "")}`);
            limits.push(limitMs);
            return answerAfter(label, nextAnswer(queues, `${label} ${keyOf(argv)}`), limitMs);
        },
        copyTo: async () => Promise.resolve({ kind: "error", reason: "no copy to a host here" }),
        copyFrom: async (label, remote, local, limitMs): Promise<CopyResult> => {
            calls.push(`${label}: copy`);
            limits.push(limitMs);
            await copyFile(remote, local);
            return { kind: "succeeded" };
        },
    };
    return { contract, calls, limits, waiting: () => waiting };
}

function input(
    contract: HostContract,
    labels: string[],
    fields: Partial<InventoryInput> = {},
): InventoryInput {
    return {
        hosts: labels.map((label) => ({ label })),
        target: "3.9.0",
        marketplace: MARKETPLACE,
        sticky: new Map(),
        runner: null,
        contract,
        signal: new AbortController().signal,
        ...fields,
    };
}

function absoluteCall(label: string, runner: string): string {
    return `${label}: sh -c exec bun "$1" ${STATUS} sh ${runner}`;
}

function statusCall(label: string, version = "3.9.0"): string {
    return absoluteCall(label, `${copyPath(home, version)}/src/run.ts`);
}

async function atTarget(answer: Answer = status(), delay?: number): Promise<Answers> {
    return { [LIST]: ok(await pluginList(home, "3.9.0"), delay), [STATUS]: answer };
}

async function behind(from: string, answer: Answer = status()): Promise<Answers> {
    await writeMarketplace(home, "3.9.0");
    return {
        [LIST]: [ok(await pluginList(home, from)), ok(await pluginList(home, "3.9.0"))],
        [MARKETPLACE_UPDATE]: ok(await resultLine("marketplace-update.json", home)),
        [MARKETPLACE_LIST]: ok(await fixture("marketplace-list.json", home)),
        [PLUGIN_UPDATE]: ok(updateLine("ok")),
        [STATUS]: answer,
    };
}

const IN = { state: "in", version: "3.9.0", scope: "work", email: EMAIL } as const;

function hostIn(label: string): HostState {
    return { label, ...IN };
}

function stickyOf(inventory: Inventory): StickyHosts {
    return inventory.kind === "done" ? inventory.sticky : new Map();
}

const realSetTimeout = globalThis.setTimeout;

async function realTick(): Promise<void> {
    return new Promise((resolve) => realSetTimeout(resolve, 2));
}

// Fake time moves only once every running call waits on a timer, so a file copied back in real
// time never lets the clock skip ahead of it.
async function idle(waiting: () => number, isSettled: () => boolean): Promise<void> {
    for (let tick = 0; tick < 500 && !isSettled() && waiting() === 0; tick += 1) {
        await realTick();
    }
    await realTick();
}

async function timed<T>(work: Promise<T>, waiting: () => number) {
    const start = Date.now();
    let isSettled = false;
    const result = work.finally(() => {
        isSettled = true;
    });
    await idle(waiting, () => isSettled);
    while (!isSettled) {
        await vi.advanceTimersToNextTimerAsync();
        await idle(waiting, () => isSettled);
    }
    return { value: await result, seconds: (Date.now() - start) / 1000 };
}

function fakeTime(): void {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
}

describe("Listed hosts", () => {
    it("No hosts block", async () => {
        const hosts = fakeHosts({});

        expect(await makeInventory(input(hosts.contract, []))).toEqual({
            kind: "done",
            hosts: [],
            sticky: new Map(),
        });
        expect(hosts.calls).toEqual([]);
    });

    it("Host known to Rex but not listed", async () => {
        const hosts = fakeHosts({ "host-a": await atTarget(), "host-b": await atTarget() });

        const inventory = await makeInventory(input(hosts.contract, ["host-a"]));

        expect(inventory).toMatchObject({ kind: "done", hosts: [hostIn("host-a")] });
        expect(hosts.calls.every((call) => call.startsWith("host-a: "))).toBe(true);
    });

    it("keeps the configuration's order", async () => {
        const unreachable: Answer = { result: { kind: "unreachable", reason: "host-a: refused" } };
        const hosts = fakeHosts({
            "host-a": { [LIST]: unreachable },
            "host-b": await atTarget(),
            "host-c": await atTarget(),
        });

        const inventory = await makeInventory(
            input(hosts.contract, ["host-c", "host-a", "host-b"]),
        );

        expect(inventory).toMatchObject({
            hosts: [{ label: "host-c" }, { label: "host-a" }, { label: "host-b" }],
        });
    });
});

describe("Hosts are probed in parallel", () => {
    it("Three hosts", async () => {
        fakeTime();
        const hosts = fakeHosts({
            "host-a": await atTarget(status({}, 1), 1),
            "host-b": await atTarget(status({}, 1), 2),
            "host-c": await atTarget(status({}, 20), 20),
        });

        const run = makeInventory(input(hosts.contract, ["host-a", "host-b", "host-c"]));
        const { value, seconds } = await timed(run, hosts.waiting);

        expect(seconds).toBe(40);
        expect(value).toMatchObject({
            hosts: [hostIn("host-a"), hostIn("host-b"), hostIn("host-c")],
        });
    });

    it("Host that hangs", async () => {
        fakeTime();
        const never: Answer = { result: { kind: "error", reason: "never" }, delay: Infinity };
        const hosts = fakeHosts({ "host-a": await atTarget(), "host-b": { [LIST]: never } });

        const run = makeInventory(input(hosts.contract, ["host-a", "host-b"]));
        const { value, seconds } = await timed(run, hosts.waiting);

        expect(seconds).toBe(300);
        expect(value).toMatchObject({
            hosts: [
                hostIn("host-a"),
                {
                    label: "host-b",
                    state: "out",
                    reason: "unreachable",
                    detail: "the probe did not end within 5 minutes",
                },
            ],
        });
    });

    it("caps each call's limit by what is left of the 5 minutes", async () => {
        fakeTime();
        const answers = await behind("3.8.0");
        const hosts = fakeHosts({
            "host-a": {
                ...answers,
                [LIST]: ok(await pluginList(home, "3.8.0"), 29),
                [MARKETPLACE_UPDATE]: ok(await resultLine("marketplace-update.json", home), 179),
                [MARKETPLACE_LIST]: ok(await fixture("marketplace-list.json", home), 29),
                [PLUGIN_UPDATE]: { result: { kind: "error", reason: "never" }, delay: Infinity },
            },
        });

        const run = makeInventory(input(hosts.contract, ["host-a"]));
        const { value, seconds } = await timed(run, hosts.waiting);

        expect(seconds).toBe(300);
        expect(hosts.limits).toEqual([30_000, 180_000, 30_000, 30_000, 63_000]);
        expect(value).toMatchObject({
            hosts: [{ label: "host-a", state: "out", reason: "plugin install failed" }],
        });
    });

    it("the status command times out at its limit as version unreadable", async () => {
        fakeTime();
        const hosts = fakeHosts({ "host-a": await atTarget(status({}, 45)) });

        const run = makeInventory(input(hosts.contract, ["host-a"]));
        const { value, seconds } = await timed(run, hosts.waiting);

        expect(seconds).toBe(30);
        expect(value).toMatchObject({
            hosts: [{ label: "host-a", state: "out", reason: "version unreadable" }],
        });
    });
});

describe("A stop during the inventory", () => {
    it("Stop while a host updates", async () => {
        fakeTime();
        const answers = await behind("3.8.0");
        const hosts = fakeHosts({
            "host-a": {
                ...answers,
                [MARKETPLACE_UPDATE]: ok(await resultLine("marketplace-update.json", home), 100),
            },
            "host-b": await atTarget(),
        });
        const stop = new AbortController();
        const sticky: StickyHosts = new Map([["host-c", "autonomous.host-status.v2"]]);

        const run = makeInventory(
            input(hosts.contract, ["host-a", "host-b", "host-c"], { signal: stop.signal, sticky }),
        );
        await vi.advanceTimersByTimeAsync(10_000);
        stop.abort();

        expect(await run).toEqual({ kind: "aborted" });
        await vi.advanceTimersByTimeAsync(100_000);
        expect(hosts.calls.filter((call) => call.startsWith("host-a: "))).toEqual([
            `host-a: claude ${LIST}`,
            `host-a: claude ${MARKETPLACE_UPDATE}`,
        ]);
        expect(sticky).toEqual(new Map([["host-c", "autonomous.host-status.v2"]]));
    });

    it("a stop before the inventory probes nothing", async () => {
        const hosts = fakeHosts({ "host-a": await atTarget() });
        const stop = new AbortController();
        stop.abort();

        const inventory = await makeInventory(
            input(hosts.contract, ["host-a"], { signal: stop.signal }),
        );

        expect(inventory).toEqual({ kind: "aborted" });
        expect(hosts.calls).toEqual([]);
    });
});

describe("The target version", () => {
    it("New release at an update check", async () => {
        const hosts = fakeHosts({ "host-a": await behind("3.8.0") });

        const inventory = await makeInventory(input(hosts.contract, ["host-a"]));

        expect(inventory).toMatchObject({ hosts: [hostIn("host-a")] });
        expect(hosts.calls).toContain(`host-a: claude ${PLUGIN_UPDATE}`);
        expect(hosts.calls.at(-1)).toBe(statusCall("host-a"));
    });

    it("Held release", async () => {
        const answers = {
            [LIST]: ok(await pluginList(home, "3.8.0")),
            [STATUS]: status({ version: "3.8.0" }),
        };
        const held = fakeHosts({ "host-a": answers });

        const inventory = await makeInventory(
            input(held.contract, ["host-a"], { target: "3.8.0" }),
        );

        expect(inventory).toMatchObject({ hosts: [{ label: "host-a", version: "3.8.0" }] });
        expect(held.calls).toEqual([`host-a: claude ${LIST}`, statusCall("host-a", "3.8.0")]);
    });

    it("Hold accepted on the loop's machine", async () => {
        const hosts = fakeHosts({ "host-a": await behind("3.8.0") });

        const inventory = await makeInventory(input(hosts.contract, ["host-a"]));

        expect(inventory).toMatchObject({ hosts: [hostIn("host-a")] });
        const asked = hosts.calls.filter((call) => /\s(?:-y|--accept-command)\b|hold/.test(call));
        expect(asked).toEqual([]);
    });
});

// Rex's answer to every call for a known host whose network is gone (Tailscale off).
const HOST_AWAY: ExecResult = {
    ok: false,
    error: [
        'rex failed: Error: host "host-a" could not be reached:',
        '  https://host-a.invalid: https://host-a.invalid: connecting to API control: failed to WebSocket dial: failed to send handshake request: Get "https://host-a.invalid/api/control": dial tcp: lookup host-a.invalid: no such host',
    ].join("\n"),
};

describe("The reasons a host is left out", () => {
    it.each([
        ["installs through the marketplace", null],
        ["runs from a checkout", RUNNER],
    ])(
        "a host Rex cannot reach for its first call is unreachable when the loop %s",
        async (_, runner) => {
            const contract = rexHostContract(
                () => async () => Promise.resolve(HOST_AWAY),
                { now: () => 0 },
                () => "id",
                "loop-box",
            );

            const inventory = await makeInventory(input(contract, ["host-a"], { runner }));

            expect(inventory).toMatchObject({
                hosts: [{ label: "host-a", state: "out", reason: "unreachable" }],
            });
        },
    );

    it("Unreachable host", async () => {
        const refused: HostRunResult = {
            kind: "unreachable",
            reason: "host-a: error connecting to Rex server",
        };
        const hosts = fakeHosts({ "host-a": { [LIST]: { result: refused } } });

        const inventory = await makeInventory(input(hosts.contract, ["host-a"]));

        expect(inventory).toMatchObject({
            hosts: [
                { label: "host-a", state: "out", reason: "unreachable", detail: refused.reason },
            ],
        });
        expect(hosts.calls).toEqual([`host-a: claude ${LIST}`]);
    });

    it("Plugin install failed", async () => {
        const hosts = fakeHosts({ "host-a": { [LIST]: ok("[]") } });

        const inventory = await makeInventory(input(hosts.contract, ["host-a"]));

        expect(inventory).toMatchObject({
            hosts: [
                {
                    state: "out",
                    reason: "plugin install failed",
                    detail: `autonomous is not installed from the marketplace ${MARKETPLACE} there`,
                },
            ],
        });
        expect(hosts.calls).toEqual([`host-a: claude ${LIST}`]);
    });

    it("Status command that fails", async () => {
        const failed: HostRunResult = {
            kind: "failed",
            code: 1,
            stdout: "",
            stderr: "error: something broke\n  at run.ts\n",
        };
        const hosts = fakeHosts({ "host-a": await atTarget({ result: failed }) });

        const inventory = await makeInventory(input(hosts.contract, ["host-a"]));

        expect(inventory).toEqual({
            kind: "done",
            hosts: [
                {
                    label: "host-a",
                    state: "out",
                    reason: "version unreadable",
                    detail: "--host-status failed: error: something broke at run.ts",
                },
            ],
            sticky: new Map(),
        });
    });

    it("Status command that prints no valid object", async () => {
        const hosts = fakeHosts({
            "host-a": await atTarget(ok('{"schema":"autonomous.host-status.v1"}')),
        });

        const inventory = await makeInventory(input(hosts.contract, ["host-a"]));

        expect(inventory).toMatchObject({
            hosts: [
                {
                    state: "out",
                    reason: "version unreadable",
                    detail: "--host-status: $.version must be a string",
                },
            ],
            sticky: new Map(),
        });
    });

    it("Status from a newer schema", async () => {
        const hosts = fakeHosts({
            "host-a": await atTarget(status({ schema: "autonomous.host-status.v2" })),
        });

        const inventory = await makeInventory(input(hosts.contract, ["host-a"]));

        expect(inventory).toEqual({
            kind: "done",
            hosts: [
                {
                    label: "host-a",
                    state: "out",
                    reason: "version unreadable",
                    detail: "the host answers with autonomous.host-status.v2, which this loop does not read",
                },
            ],
            sticky: new Map([["host-a", "autonomous.host-status.v2"]]),
        });
    });

    it("Not logged in", async () => {
        const login = { ok: false, reason: "claude auth status: loggedIn is false" };
        const hosts = fakeHosts({ "host-a": await atTarget(status({ login })) });

        const inventory = await makeInventory(input(hosts.contract, ["host-a"]));

        expect(inventory).toMatchObject({
            hosts: [{ state: "out", reason: "not logged in", detail: login.reason }],
        });
    });
});

describe("A host in the inventory", () => {
    it("Host ready for work", async () => {
        const hosts = fakeHosts({ "host-a": await atTarget() });

        const inventory = await makeInventory(input(hosts.contract, ["host-a"]));

        expect(inventory).toEqual({
            kind: "done",
            hosts: [{ ...hostIn("host-a"), runner: `${copyPath(home, "3.9.0")}/src/run.ts` }],
            sticky: new Map(),
        });
        expect(hosts.calls).toEqual([`host-a: claude ${LIST}`, statusCall("host-a")]);
        expect(hosts.limits).toEqual([30_000, 30_000]);
    });

    it("Quota exhausted", async () => {
        const quota = { outcome: "wait", reason: "weekly window at 100% until Monday" };
        const hosts = fakeHosts({ "host-a": await atTarget(status({ quota })) });

        const inventory = await makeInventory(input(hosts.contract, ["host-a"]));

        expect(inventory).toMatchObject({
            hosts: [{ state: "out", reason: "no quota", detail: quota.reason }],
        });
    });

    it("Quota not evaluable", async () => {
        const quota = { outcome: "not-evaluable", reason: "openusage: command not found" };
        const hosts = fakeHosts({ "host-a": await atTarget(status({ quota })) });

        const inventory = await makeInventory(input(hosts.contract, ["host-a"]));

        expect(inventory).toMatchObject({
            hosts: [{ state: "out", reason: "no quota", detail: quota.reason }],
        });
    });

    it("Scope unreadable", async () => {
        const scope = { ok: false, reason: "chezmoi data has no machineType" };
        const hosts = fakeHosts({ "host-a": await atTarget(status({ scope })) });

        const inventory = await makeInventory(input(hosts.contract, ["host-a"]));

        expect(inventory).toMatchObject({
            hosts: [{ state: "out", reason: "scope unreadable", detail: scope.reason }],
        });
    });
});

describe("The path of a host's runner", () => {
    it("is kept for every host whose status was read, in or out", async () => {
        const quota = { outcome: "wait", reason: "weekly window at 100%" };
        const hosts = fakeHosts({
            studio: await atTarget(),
            laptop: await atTarget(status({ quota })),
        });

        const inventory = await makeInventory(input(hosts.contract, ["studio", "laptop"]));

        const runner = `${copyPath(home, "3.9.0")}/src/run.ts`;
        expect(inventory).toMatchObject({
            hosts: [
                { label: "studio", state: "in", runner },
                { label: "laptop", state: "out", reason: "no quota", runner },
            ],
        });
    });

    it("is AUTONOMOUS_HOST_RUNNER's as it was given", async () => {
        const hosts = fakeHosts({ studio: { [STATUS]: status() } });

        const inventory = await makeInventory(
            input(hosts.contract, ["studio"], { runner: RUNNER }),
        );

        expect(inventory).toMatchObject({ hosts: [{ label: "studio", runner: RUNNER }] });
    });
});

describe("How long a host stays out", () => {
    it("Host back after a reboot", async () => {
        const refused: Answer = { result: { kind: "unreachable", reason: "host-a: refused" } };
        const answers = await atTarget();
        const hosts = fakeHosts({
            "host-a": { ...answers, [LIST]: [refused, answers[LIST] as Answer] },
        });

        const first = await makeInventory(input(hosts.contract, ["host-a"]));
        const second = await makeInventory(input(hosts.contract, ["host-a"]));

        expect(first).toMatchObject({ hosts: [{ state: "out", reason: "unreachable" }] });
        expect(second).toMatchObject({ hosts: [hostIn("host-a")] });
    });

    it("Host on a status schema the loop cannot read", async () => {
        const v2 = status({ schema: "autonomous.host-status.v2" });
        const hosts = fakeHosts({ "host-a": await atTarget(v2), "host-b": await atTarget() });
        const labels = ["host-a", "host-b"];

        const first = await makeInventory(input(hosts.contract, labels));
        const sticky = stickyOf(first);
        hosts.calls.length = 0;
        const later = await makeInventory(input(hosts.contract, labels, { sticky }));

        expect(later).toEqual({
            kind: "done",
            hosts: [
                {
                    label: "host-a",
                    state: "out",
                    reason: "version unreadable",
                    detail: "the host answers with autonomous.host-status.v2, which this loop does not read",
                },
                { ...hostIn("host-b"), runner: `${copyPath(home, "3.9.0")}/src/run.ts` },
            ],
            sticky: new Map([["host-a", "autonomous.host-status.v2"]]),
        });
        expect(hosts.calls.some((call) => call.startsWith("host-a: "))).toBe(false);
        const restarted = await makeInventory(input(hosts.contract, labels));
        expect(hosts.calls.some((call) => call.startsWith("host-a: "))).toBe(true);
        expect(restarted).toMatchObject({
            sticky: new Map([["host-a", "autonomous.host-status.v2"]]),
        });
    });

    it("Release that changes the status schema", async () => {
        const v2 = status({ schema: "autonomous.host-status.v2" });
        const hosts = fakeHosts({ "host-a": await behind("3.8.0", v2) });

        const after = await makeInventory(input(hosts.contract, ["host-a"]));
        const restarted = fakeHosts({ "host-a": await atTarget() });
        const atRestart = await makeInventory(input(restarted.contract, ["host-a"]));

        expect(after).toMatchObject({
            hosts: [{ state: "out", reason: "version unreadable" }],
            sticky: new Map([["host-a", "autonomous.host-status.v2"]]),
        });
        expect(atRestart).toMatchObject({ hosts: [hostIn("host-a")], sticky: new Map() });
    });
});

describe("A loop that does not run from an installed copy", () => {
    it("Loop from a checkout", async () => {
        const hosts = fakeHosts({ "host-a": { [LIST]: ok(await pluginList(home, "3.8.0")) } });

        const inventory = await makeInventory(
            input(hosts.contract, ["host-a"], { marketplace: null }),
        );

        expect(inventory).toMatchObject({
            hosts: [
                {
                    state: "out",
                    reason: "plugin install failed",
                    detail: `the loop does not run from an installed copy, so it installs nothing: it has 3.8.0 from ${MARKETPLACE}, 3.9.0 wanted`,
                },
            ],
        });
        expect(hosts.calls).toEqual([`host-a: claude ${LIST}`]);
    });

    it("passes a host already on the target from any marketplace", async () => {
        const hosts = fakeHosts({ "host-a": await atTarget() });

        const inventory = await makeInventory(
            input(hosts.contract, ["host-a"], { marketplace: null }),
        );

        expect(inventory).toMatchObject({ hosts: [hostIn("host-a")] });
        expect(hosts.calls).toEqual([`host-a: claude ${LIST}`, statusCall("host-a")]);
    });

    it("leaves out a host with no install, saying so", async () => {
        const hosts = fakeHosts({ "host-a": { [LIST]: ok("[]") } });

        const inventory = await makeInventory(
            input(hosts.contract, ["host-a"], { marketplace: null }),
        );

        expect(inventory).toMatchObject({
            hosts: [
                {
                    reason: "plugin install failed",
                    detail: "the loop does not run from an installed copy, so it installs nothing: autonomous is not installed there, 3.9.0 wanted",
                },
            ],
        });
    });

    it("an unreachable host is unreachable", async () => {
        const refused: Answer = { result: { kind: "timed-out", reason: "host-a: list timed out" } };
        const hosts = fakeHosts({ "host-a": { [LIST]: refused } });

        const inventory = await makeInventory(
            input(hosts.contract, ["host-a"], { marketplace: null }),
        );

        expect(inventory).toMatchObject({
            hosts: [{ reason: "unreachable", detail: "host-a: list timed out" }],
        });
    });
});

describe("Host runner from a checkout, for tests", () => {
    it("QA of a branch", async () => {
        const hosts = fakeHosts({
            "host-a": { [STATUS]: status() },
            "host-b": { [STATUS]: status() },
        });

        const inventory = await makeInventory(
            input(hosts.contract, ["host-a", "host-b"], { runner: RUNNER }),
        );

        expect(inventory).toMatchObject({ hosts: [hostIn("host-a"), hostIn("host-b")] });
        expect(hosts.calls).toEqual([`host-a: ${RUNNER_ARGV}`, `host-b: ${RUNNER_ARGV}`]);
    });

    it("runs an absolute runner path as it is", async () => {
        const hosts = fakeHosts({ "host-a": { [STATUS]: status() } });

        await makeInventory(input(hosts.contract, ["host-a"], { runner: join(home, "run.ts") }));

        expect(hosts.calls).toEqual([absoluteCall("host-a", join(home, "run.ts"))]);
    });

    it("a status command that fails never tells the computer in its reason", async () => {
        const mark = "autonomous-computer: ID-1 /state\n";
        const failing = (stderr: string): Answer => ({
            result: { kind: "failed", code: 1, stdout: "", stderr },
        });
        const hosts = fakeHosts({
            "host-a": { [STATUS]: failing(`${mark}error: broke\n`) },
            "host-b": { [STATUS]: failing(mark) },
        });

        const inventory = await makeInventory(
            input(hosts.contract, ["host-a", "host-b"], { runner: RUNNER }),
        );

        expect(inventory).toMatchObject({
            hosts: [
                { detail: "--host-status failed: error: broke" },
                { detail: "--host-status failed: exit code 1", computer: { sameAs: "host-a" } },
            ],
        });
    });

    it("Path missing on a host", async () => {
        const missing: HostRunResult = {
            kind: "failed",
            code: 1,
            stdout: "",
            stderr: 'error: Module not found "src/run.ts"',
        };
        const hosts = fakeHosts({ "host-a": { [STATUS]: [{ result: missing }, status()] } });

        const first = await makeInventory(input(hosts.contract, ["host-a"], { runner: RUNNER }));
        const next = await makeInventory(input(hosts.contract, ["host-a"], { runner: RUNNER }));

        expect(first).toEqual({
            kind: "done",
            hosts: [
                {
                    label: "host-a",
                    state: "out",
                    reason: "version unreadable",
                    detail: `--host-status failed: ${missing.stderr}`,
                },
            ],
            sticky: new Map(),
        });
        expect(next).toMatchObject({ hosts: [hostIn("host-a")] });
    });

    it("an unreachable host is unreachable", async () => {
        const refused: Answer = { result: { kind: "unreachable", reason: "host-a: refused" } };
        const hosts = fakeHosts({ "host-a": { [STATUS]: refused } });

        const inventory = await makeInventory(
            input(hosts.contract, ["host-a"], { runner: RUNNER }),
        );

        expect(inventory).toMatchObject({
            hosts: [{ reason: "unreachable", detail: "host-a: refused" }],
        });
    });

    it("a status that times out before any answer is unreachable", async () => {
        const hosts = fakeHosts({ "host-a": { [STATUS]: { result: timedOut("host-a", 30_000) } } });

        const inventory = await makeInventory(
            input(hosts.contract, ["host-a"], { runner: RUNNER }),
        );

        expect(inventory).toMatchObject({
            hosts: [
                {
                    state: "out",
                    reason: "unreachable",
                    detail: "host-a: did not end within 30 s",
                },
            ],
        });
    });

    it("a call that throws before any answer is unreachable", async () => {
        const contract: HostContract = {
            run: async () => Promise.reject(new Error("the transport broke")),
            copyTo: async () =>
                Promise.resolve({ kind: "error", reason: "no copy to a host here" }),
            copyFrom: async () =>
                Promise.resolve({ kind: "error", reason: "no copy from a host here" }),
        };

        const inventory = await makeInventory(input(contract, ["host-a"], { runner: RUNNER }));

        expect(inventory).toMatchObject({
            hosts: [{ state: "out", reason: "unreachable", detail: "the transport broke" }],
        });
    });

    it("reads the runner from the environment", () => {
        expect(hostRunner({ AUTONOMOUS_HOST_RUNNER: ` ${RUNNER} ` })).toBe(RUNNER);
        expect(hostRunner({ AUTONOMOUS_HOST_RUNNER: "" })).toBeNull();
        expect(hostRunner({})).toBeNull();
    });
});
