import { readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { tempState as temporaryState } from "../attempts/test-fixtures.ts";
import type { HostContract, HostRunResult } from "../hosts/contract.ts";
import type { UpdateCheck } from "../update/types.ts";
import { copyPath, fakeClaude, LIST, pluginList, stdout } from "../update/fixtures/fake-cache.ts";
import { hostMemory, ownMarketplace, takeInventory, type LoopHosts } from "./host-inventory.ts";
import { inventoryLogEntry } from "./notices.ts";
import { runLoop, type LoopIo, type LoopUpdate } from "./loop.ts";
import { report, RUNNING, updateResult } from "./test-fixtures.ts";

const STATES: string[] = [];
afterAll(() => {
    for (const dir of STATES) {
        rmSync(dir, { recursive: true, force: true });
    }
});

const MINUTE_MS = 60_000;
const START = new Date("2026-11-14T10:37:00.000Z");
const MARKETPLACE = "datf";
const EMAIL = "person@example.com";
const STATUS = "--host-status";
const START_LINE = "10:37 ▷ loop started · host inventory running";
// A held check leaves the target at the version the loop runs, which the fake hosts have.
const HELD = `⚠ update 2.7.0 → 2.8.0 waits for you: the QA stage needs a person to set it up · /autonomous:loop-restart when ready`;

interface FakeHost {
    version?: string;
    unreachable?: boolean;
    schema?: string;
}

function installsOf(version: string): string {
    const installPath = `/fake/cache/${MARKETPLACE}/autonomous/${version}`;
    return JSON.stringify([
        { id: `autonomous@${MARKETPLACE}`, scope: "user", version, installPath },
    ]);
}

function statusOf(host: FakeHost): string {
    return JSON.stringify({
        schema: host.schema ?? "autonomous.host-status.v1",
        version: host.version ?? RUNNING,
        login: { ok: true, email: EMAIL },
        scope: { ok: true, scope: "work" },
        quota: { outcome: "advance", reason: "" },
    });
}

// The status command is the only call that names the flag, in one of its words.
const isStatus = (argv: readonly string[]) => argv.some((word) => word.includes(STATUS));

function answer(label: string, host: FakeHost | undefined, argv: readonly string[]): HostRunResult {
    if (host === undefined || host.unreachable === true) {
        return { kind: "unreachable", reason: `${label}: connecting to Rex server failed` };
    }
    const succeeded = (stdout: string): HostRunResult => ({
        kind: "succeeded",
        stdout,
        stderr: "",
    });
    if (isStatus(argv)) {
        return succeeded(statusOf(host));
    }
    if (argv.join(" ").endsWith("plugin list --json")) {
        return succeeded(installsOf(host.version ?? RUNNING));
    }
    return { kind: "error", reason: `unexpected call ${argv.join(" ")}` };
}

// `during` replaces one call's answer, to stop the loop while it runs.
function fakeContract(
    hosts: Record<string, FakeHost>,
    during?: (
        label: string,
        argv: readonly string[],
    ) => Promise<HostRunResult | undefined> | undefined,
) {
    const calls: string[] = [];
    const contract: HostContract = {
        run: async (label, argv) => {
            calls.push(`${label}: ${argv.join(" ")}`);
            return (await during?.(label, argv)) ?? answer(label, hosts[label], argv);
        },
        copyTo: async () => Promise.resolve({ kind: "error", reason: "no copy to a host here" }),
        copyFrom: async () =>
            Promise.resolve({ kind: "error", reason: "no copy from a host here" }),
    };
    return { contract, calls };
}

const formatTime = (date: Date) => date.toISOString().slice(11, 16);

function state(): string {
    const dir = temporaryState();
    STATES.push(dir);
    return dir;
}

const read = (dir: string, name: string) => readFileSync(join(dir, name), "utf8");
const notices = (dir: string) => read(dir, "loop.notices").split("\n").filter(Boolean);

interface Harness {
    io: LoopIo;
    controller: AbortController;
    clock: { now: Date };
    events: string[]; // what happened, in order: inventory calls, steps, checks, waits
}

// A loop on a ticking clock: each wait moves it by its length, and the loop is asked to stop in
// the wait after `iterations` iterations. Each iteration runs its `reconcile` step.
function harness(dir: string, iterations: number, overrides: Partial<LoopIo> = {}): Harness {
    const controller = new AbortController();
    const clock = { now: START };
    const events: string[] = [];
    let waits = 0;
    const io: LoopIo = {
        state: dir,
        json: false,
        now: () => clock.now,
        wait: async (ms) => {
            events.push("wait");
            clock.now = new Date(clock.now.getTime() + ms);
            waits += 1;
            if (waits >= iterations) {
                controller.abort("received SIGTERM");
            }
            return Promise.resolve();
        },
        stopSignal: () => controller.signal,
        iterate: async (observer) => {
            events.push("reconcile");
            await observer.started("reconcile", undefined);
            return report("wait", [], clock.now);
        },
        render: (done) => `outcome: ${done.outcome}`,
        intervalMs: () => 10 * MINUTE_MS,
        formatTime,
        stdout: () => undefined,
        stderr: () => undefined,
        args: [],
        version: RUNNING,
        updateMinutes: () => 0,
        updateCheck: async () => Promise.reject(new Error("no update check is expected")),
        orphanedAt: async () => Promise.resolve(null),
        ...overrides,
    };
    return { io, controller, clock, events };
}

function withHosts(h: Harness, hosts: Partial<LoopHosts>): void {
    h.io.hosts = {
        listed: () => [],
        marketplace: async () => Promise.resolve({ ok: true, value: MARKETPLACE }),
        runner: null,
        contract: fakeContract({}).contract,
        ...hosts,
    };
}

const listed =
    (...labels: string[]) =>
    () =>
        labels.map((label) => ({ label }));

function probing(h: Harness, hosts: Record<string, FakeHost>, statusMs = 0) {
    const fake = fakeContract(hosts, (label, argv) => {
        if (isStatus(argv) || hosts[label]?.unreachable === true) {
            h.events.push(`${label} probed`);
            h.clock.now = new Date(h.clock.now.getTime() + statusMs);
        }
        return undefined;
    });
    return fake;
}

// A stop signalled while a call runs, as a signal handler does, after the call has started; the
// call never answers.
async function stopNow(h: Harness): Promise<HostRunResult> {
    setTimeout(() => {
        h.controller.abort("received SIGTERM");
    }, 0);
    return new Promise<HostRunResult>(() => {});
}

const ran = (check: UpdateCheck): LoopUpdate => ({ ran: true, check });

function checks(h: Harness, ...answers: LoopUpdate[]): () => Promise<LoopUpdate> {
    let calls = 0;
    return async () => {
        h.events.push("check");
        calls += 1;
        const next = answers[Math.min(calls, answers.length) - 1];
        return next === undefined ? Promise.reject(new Error("no answer")) : Promise.resolve(next);
    };
}

const inLine = (label: string) => `  ⌂ ${label} in · autonomous ${RUNNING} · work · ${EMAIL}`;
const outLine = (label: string) =>
    `  ⚠ ${label} out: unreachable: ${label}: connecting to Rex server failed`;

describe("the path of a host's runner", () => {
    it("stays in the loop's memory and out of the text and JSON logs", async () => {
        const memory = hostMemory();
        const hosts: LoopHosts = {
            listed: listed("studio"),
            marketplace: async () => Promise.resolve({ ok: true, value: MARKETPLACE }),
            runner: null,
            contract: fakeContract({ studio: {} }).contract,
        };

        const told = await takeInventory(
            hosts,
            memory,
            null,
            RUNNING,
            new AbortController().signal,
        );

        expect(memory.hostInventory).toMatchObject([
            {
                label: "studio",
                runner: expect.stringMatching(/^\/fake\/cache\/.*run\.ts$/) as string,
            },
        ]);
        for (const json of [true, false]) {
            const entry = inventoryLogEntry(START, told ?? [], null, json);
            expect(entry).toContain("studio");
            expect(entry).not.toContain("/fake/cache");
        }
    });
});

describe("runLoop host inventory at the start", () => {
    it("records the start line, probes both hosts, records the inventory lines and only then runs reconcile (loop start)", async () => {
        const dir = state();
        const h = harness(dir, 1);
        const fake = probing(h, { studio: {}, laptop: { unreachable: true } });
        withHosts(h, { listed: listed("studio", "laptop"), contract: fake.contract });
        expect(await runLoop(h.io)).toBe(0);
        expect(h.events.slice(0, 2).toSorted()).toEqual(["laptop probed", "studio probed"]);
        expect(h.events[2]).toBe("reconcile");
        expect(notices(dir).slice(0, 5)).toEqual([
            START_LINE,
            "10:37 ⌂ hosts: 1 of 2 in",
            inLine("studio"),
            outLine("laptop"),
            "10:37 ⋯ reconcile",
        ]);
    });

    it("opens with the host inventory start line, the inventory's lines before the reconcile step line (hosts listed)", async () => {
        const dir = state();
        const h = harness(dir, 1);
        const fake = probing(h, { studio: {} }, MINUTE_MS);
        withHosts(h, { listed: listed("studio"), contract: fake.contract });
        await runLoop(h.io);
        expect(notices(dir).slice(0, 4)).toEqual([
            START_LINE,
            "10:38 ⌂ hosts: 1 of 1 in",
            inLine("studio"),
            "10:38 ⋯ reconcile",
        ]);
    });

    it("records the inventory's lines in a record of their own, timed when it ended, to the notices, standard output and log (inventory at the start)", async () => {
        const dir = state();
        const out: string[] = [];
        let atReconcile: string[] = [];
        const h = harness(dir, 1, { stdout: (text) => out.push(text) });
        const iterate = h.io.iterate;
        h.io.iterate = async (...given) => {
            atReconcile = notices(dir);
            return iterate(...given);
        };
        const fake = probing(h, { studio: {} }, MINUTE_MS);
        withHosts(h, { listed: listed("studio"), contract: fake.contract });
        await runLoop(h.io);
        const lines = [START_LINE, "10:38 ⌂ hosts: 1 of 1 in", inLine("studio")];
        expect(atReconcile).toEqual(lines);
        expect(out.slice(0, 3)).toEqual(lines);
        expect(read(dir, "loop.log")).toContain(
            `2026-11-14T10:38:00Z ⌂ hosts: 1 of 1 in\n${inLine("studio")}\n`,
        );
    });

    it("records no start line and calls no host when another loop holds the lock (another loop alive)", async () => {
        const dir = state();
        const startedAt = "2026-11-14T08:00:00.000Z";
        writeFileSync(join(dir, "loop.lock"), JSON.stringify({ pid: process.pid, startedAt }));
        writeFileSync(join(dir, "loop.notices"), "the other loop's notice\n");
        const h = harness(dir, 1);
        const fake = probing(h, { studio: {} });
        withHosts(h, { listed: listed("studio"), contract: fake.contract });
        expect(await runLoop(h.io)).toBe(3);
        expect(fake.calls).toEqual([]);
        expect(read(dir, "loop.notices")).toBe("the other loop's notice\n");
    });

    it("says the hosts run from AUTONOMOUS_HOST_RUNNER and reads no marketplace then", async () => {
        const dir = state();
        const runner = "~/src/autonomous/plugins/autonomous/src/run.ts";
        const h = harness(dir, 1);
        const fake = probing(h, { studio: {} });
        withHosts(h, {
            listed: listed("studio"),
            runner,
            marketplace: async () => Promise.reject(new Error("no marketplace is read")),
            contract: fake.contract,
        });
        await runLoop(h.io);
        expect(notices(dir)[1]).toBe(`10:37 ⌂ hosts: 1 of 1 in · running from ${runner}`);
        expect(fake.calls.every((call) => !call.includes("plugin list"))).toBe(true);
    });

    it("leaves every host out with plugin install failed, calling none, when the version it runs cannot be read", async () => {
        const dir = state();
        const h = harness(dir, 1, { version: null });
        const fake = probing(h, { studio: {} });
        withHosts(h, { listed: listed("studio"), contract: fake.contract });
        await runLoop(h.io);
        expect(fake.calls).toEqual([]);
        expect(notices(dir).slice(1, 3)).toEqual([
            "10:37 ⌂ hosts: 0 of 1 in",
            "  ⚠ studio out: plugin install failed: the version of the copy the loop runs cannot be read",
        ]);
    });

    it("leaves every host out with plugin install failed when its own install cannot be read", async () => {
        const dir = state();
        const h = harness(dir, 1);
        const fake = probing(h, { studio: {} });
        withHosts(h, {
            listed: listed("studio"),
            marketplace: async () =>
                Promise.resolve({ ok: false, error: "plugin list: timed out" }),
            contract: fake.contract,
        });
        await runLoop(h.io);
        expect(fake.calls).toEqual([]);
        expect(notices(dir)[2]).toBe(
            "  ⚠ studio out: plugin install failed: the loop's own install cannot be read: plugin list: timed out",
        );
    });
});

describe("runLoop host inventory between iterations", () => {
    it("runs the update check after the first iteration, then the inventory, before it waits (first iteration)", async () => {
        const dir = state();
        const h = harness(dir, 1, { updateMinutes: () => 60 });
        h.io.updateCheck = checks(h, ran(updateResult("current")));
        const fake = probing(h, { studio: {} });
        withHosts(h, { listed: listed("studio"), contract: fake.contract });
        await runLoop(h.io);
        expect(h.events).toEqual(["studio probed", "reconcile", "check", "studio probed", "wait"]);
    });

    it("records the check's lines, makes the inventory and records its lines, then waits (update check due)", async () => {
        const dir = state();
        let atWait: string[] = [];
        let atProbe: string[] = [];
        const h = harness(dir, 1, { updateMinutes: () => 60 });
        h.io.updateCheck = checks(h, ran(updateResult("held")));
        const wait = h.io.wait;
        h.io.wait = async (ms, signal) => {
            atWait = notices(dir);
            return wait(ms, signal);
        };
        const fake = fakeContract({ studio: {}, laptop: { unreachable: true } }, () => {
            atProbe = notices(dir);
            return undefined;
        });
        withHosts(h, { listed: listed("studio", "laptop"), contract: fake.contract });
        await runLoop(h.io);
        expect(atProbe).toHaveLength(5); // the start record and the reconcile step line
        expect(atWait.slice(5)).toEqual([
            "10:37 ⏸ nothing to launch · next 10:47",
            `10:37 ${HELD}`,
            "10:37 ⌂ hosts: 1 of 2 in",
            inLine("studio"),
            outLine("laptop"),
        ]);
    });

    it("receives the iteration's lines, the check's lines and the inventory's lines together, in that order (inventory after the check)", async () => {
        const dir = state();
        const h = harness(dir, 1, { updateMinutes: () => 60 });
        h.io.updateCheck = checks(h, ran(updateResult("held")));
        const fake = probing(h, { studio: {}, laptop: {} }, MINUTE_MS);
        withHosts(h, { listed: listed("studio", "laptop"), contract: fake.contract });
        await runLoop(h.io);
        const record = notices(dir).slice(5, -1);
        expect(record).toEqual([
            "10:41 ⏸ nothing to launch · next 10:51",
            `10:41 ${HELD}`,
            "10:41 ⌂ hosts: 2 of 2 in",
            inLine("studio"),
            inLine("laptop"),
        ]);
    });

    it("makes no inventory when the check is not due, and keeps the last one (update check not due)", async () => {
        const dir = state();
        const h = harness(dir, 3, { updateMinutes: () => 60, intervalMs: () => 30 * MINUTE_MS });
        h.io.updateCheck = checks(h, ran(updateResult("current")));
        const fake = probing(h, { studio: {} });
        withHosts(h, { listed: listed("studio"), contract: fake.contract });
        await runLoop(h.io);
        // The checks at 10:37 and 11:37; the iteration at 11:07 is 30 minutes after the last one.
        expect(h.events.filter((event) => event !== "wait")).toEqual([
            "studio probed",
            "reconcile",
            "check",
            "studio probed",
            "reconcile",
            "reconcile",
            "check",
            "studio probed",
        ]);
        expect(notices(dir).filter((line) => line.includes("⌂ hosts:"))).toHaveLength(3);
    });

    it("makes the inventory only when it starts with updateCheckMinutes at 0 (update checks off)", async () => {
        const dir = state();
        const h = harness(dir, 3, { updateMinutes: () => 0 });
        const fake = probing(h, { studio: {} });
        withHosts(h, { listed: listed("studio"), contract: fake.contract });
        await runLoop(h.io);
        expect(h.events.filter((event) => event.endsWith("probed"))).toEqual(["studio probed"]);
    });

    it("makes no inventory after a check that did not run because the run lock was held", async () => {
        const dir = state();
        const h = harness(dir, 1, { updateMinutes: () => 60 });
        h.io.updateCheck = checks(h, { ran: false, reason: "another run holds the lock" });
        const fake = probing(h, { studio: {} });
        withHosts(h, { listed: listed("studio"), contract: fake.contract });
        await runLoop(h.io);
        expect(h.events).toEqual(["studio probed", "reconcile", "check", "wait"]);
    });

    it("brings the hosts to the version an installed check reports, from the loop's marketplace", async () => {
        const dir = state();
        const h = harness(dir, 1, { updateMinutes: () => 60 });
        h.io.updateCheck = checks(h, ran(updateResult("installed")));
        const fake = probing(h, { studio: {} });
        withHosts(h, { listed: listed("studio"), contract: fake.contract });
        await runLoop(h.io);
        expect(fake.calls).toContain(
            `studio: claude plugin marketplace update ${MARKETPLACE} --json`,
        );
        expect(notices(dir).at(-2)).toMatch(/^ {2}⚠ studio out: plugin install failed: /);
    });

    it("asks the host for the version the installed check reports, and no other", async () => {
        const dir = state();
        const h = harness(dir, 1, { updateMinutes: () => 60 });
        h.io.updateCheck = checks(h, ran(updateResult("installed", "2.8.0")));
        const fake = fakeContract({ studio: {} }, async (label, argv) => {
            const call = argv.join(" ");
            if (call.endsWith(`marketplace update ${MARKETPLACE} --json`)) {
                return Promise.resolve({
                    kind: "succeeded",
                    stdout: JSON.stringify({ outcome: "ok" }),
                    stderr: "",
                });
            }
            if (call.endsWith("marketplace list --json")) {
                return Promise.resolve({
                    kind: "succeeded",
                    stdout: JSON.stringify([
                        { name: MARKETPLACE, installLocation: "/fake/market" },
                    ]),
                    stderr: "",
                });
            }
            return undefined;
        });
        fake.contract.copyFrom = async (_label, _remote, local) => {
            writeFileSync(
                local,
                JSON.stringify({ plugins: [{ name: "autonomous", version: "2.9.0" }] }),
            );
            return Promise.resolve({ kind: "succeeded" });
        };
        withHosts(h, { listed: listed("studio"), contract: fake.contract });
        await runLoop(h.io);
        expect(notices(dir).at(-2)).toBe(
            "  ⚠ studio out: plugin install failed: the marketplace offers 2.9.0, 2.8.0 wanted",
        );
    });
});

describe("runLoop host inventory and a stop", () => {
    it("records its stop line and no inventory line when a stop comes while a host updates (stop while a host updates)", async () => {
        const dir = state();
        const h = harness(dir, 1, { updateMinutes: () => 60 });
        h.io.updateCheck = checks(h, ran(updateResult("installed")));
        const update = `studio: claude plugin marketplace update ${MARKETPLACE} --json`;
        const fake = fakeContract({ studio: {} }, async (label, argv) =>
            `${label}: ${argv.join(" ")}` === update ? stopNow(h) : undefined,
        );
        withHosts(h, { listed: listed("studio"), contract: fake.contract });
        expect(await runLoop(h.io)).toBe(0);
        expect(fake.calls.at(-1)).toBe(update);
        expect(notices(dir).at(-1)).toBe("10:37 ■ loop stopped: received SIGTERM");
        expect(notices(dir).filter((line) => line.includes("⌂ hosts:"))).toHaveLength(1);
        expect(read(dir, "loop.log").split("⌂ hosts:")).toHaveLength(2);
    });

    it("records the iteration's lines and the stop line, and no inventory line, when a stop comes during the inventory after a check", async () => {
        const dir = state();
        const h = harness(dir, 2, { updateMinutes: () => 60 });
        h.io.updateCheck = checks(h, ran(updateResult("held")));
        let probes = 0;
        const fake = fakeContract({ studio: {} }, async (label, argv) => {
            probes += isStatus(argv) ? 1 : 0;
            return probes < 2 ? undefined : stopNow(h);
        });
        withHosts(h, { listed: listed("studio"), contract: fake.contract });
        await runLoop(h.io);
        expect(notices(dir).slice(3)).toEqual([
            "10:37 ⋯ reconcile",
            "10:37 ⏸ nothing to launch · next 10:47",
            "10:37 ■ loop stopped: received SIGTERM",
        ]);
    });

    it("records no restart line and makes no inventory when a stop comes during the check (stop during the check)", async () => {
        const dir = state();
        const h = harness(dir, 2, { updateMinutes: () => 60 });
        h.io.updateCheck = async () => {
            h.controller.abort("received SIGTERM");
            return Promise.resolve(ran(updateResult("installed")));
        };
        const fake = probing(h, { studio: {} });
        withHosts(h, { listed: listed("studio"), contract: fake.contract });
        await runLoop(h.io);
        expect(h.events.filter((event) => event.endsWith("probed"))).toEqual(["studio probed"]);
        expect(notices(dir).slice(4)).toEqual([
            "10:37 ⏸ nothing to launch · next 10:47",
            "10:37 ■ loop stopped: received SIGTERM",
        ]);
    });
});

describe("runLoop host inventory in memory", () => {
    it("writes nothing of the inventory to the state directory, and a restarted loop makes it again at its start (restart)", async () => {
        const plain = state();
        await runLoop(harness(plain, 1).io);
        const dir = state();
        const first = harness(dir, 1);
        const fake = probing(first, { studio: { schema: "autonomous.host-status.v2" } });
        withHosts(first, { listed: listed("studio"), contract: fake.contract });
        await runLoop(first.io);
        expect(readdirSync(dir).toSorted()).toEqual(readdirSync(plain).toSorted());
        const again = harness(dir, 1);
        const restarted = probing(again, { studio: {} });
        withHosts(again, {
            listed: listed("studio"),
            contract: restarted.contract,
        });
        await runLoop(again.io);
        expect(again.events.slice(0, 2)).toEqual(["studio probed", "reconcile"]);
        expect(notices(dir)[2]).toBe(inLine("studio"));
    });

    it("does not probe again a host on a status schema it cannot read, and reports it out at each inventory", async () => {
        const dir = state();
        const h = harness(dir, 1, { updateMinutes: () => 60 });
        h.io.updateCheck = checks(h, ran(updateResult("current")));
        const fake = probing(h, { studio: { schema: "autonomous.host-status.v2" } });
        withHosts(h, { listed: listed("studio"), contract: fake.contract });
        await runLoop(h.io);
        expect(h.events.filter((event) => event.endsWith("probed"))).toEqual(["studio probed"]);
        const unreadable = notices(dir).filter((line) => line.includes("version unreadable"));
        expect(unreadable).toHaveLength(2);
    });
});

describe("runLoop with no host listed", () => {
    it("calls no host and records the same notices as a loop without hosts", async () => {
        const plain = state();
        const without = harness(plain, 2, { updateMinutes: () => 60 });
        without.io.updateCheck = checks(without, ran(updateResult("held")));
        await runLoop(without.io);
        const dir = state();
        const h = harness(dir, 2, { updateMinutes: () => 60 });
        h.io.updateCheck = checks(h, ran(updateResult("held")));
        const fake = fakeContract({ studio: {} });
        withHosts(h, {
            listed: () => [],
            marketplace: async () => Promise.reject(new Error("no marketplace is read")),
            contract: fake.contract,
        });
        await runLoop(h.io);
        expect(fake.calls).toEqual([]);
        expect(notices(dir)).toEqual(notices(plain));
        expect(notices(dir)[0]).toBe("10:37 ▷ loop started · first iteration running");
    });
});

describe("ownMarketplace", () => {
    const HOME = "/fake/plugins";

    it("is the marketplace of the install the copy that runs belongs to", async () => {
        const claude = fakeClaude({ [LIST]: stdout(await pluginList(HOME, "2.8.0")) });
        expect(await ownMarketplace(claude.exec, copyPath(HOME, RUNNING))).toEqual({
            ok: true,
            value: "daily-agentic-task-force",
        });
    });

    it("is none for a copy no install holds, such as a checkout", async () => {
        const claude = fakeClaude({ [LIST]: stdout(await pluginList(HOME, RUNNING)) });
        expect(await ownMarketplace(claude.exec, "/repo/plugins/autonomous")).toEqual({
            ok: true,
            value: null,
        });
    });

    it("says why when the installs cannot be listed", async () => {
        const claude = fakeClaude({ [LIST]: { ok: false, error: "timed out" } });
        expect(await ownMarketplace(claude.exec, copyPath(HOME, RUNNING))).toEqual({
            ok: false,
            error: "plugin list: timed out",
        });
    });
});
