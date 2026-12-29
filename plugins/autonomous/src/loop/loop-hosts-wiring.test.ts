import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import type { AutonomousConfig } from "../config.ts";
import type { HostContract } from "../hosts/contract.ts";
import { config } from "../label-triage/test-fixtures.ts";
import { main, type MainDeps as MainDependencies } from "../run.ts";
import type { Step } from "../runner.ts";
import { copyPath, writeCopy } from "../update/fixtures/fake-cache.ts";
import { taskLoopDir } from "./task-loops.ts";
import { NOW } from "./test-fixtures.ts";
import { fakeForges } from "../pull-request/test-fixtures.ts";

const RUNNER = "~/src/autonomous/plugins/autonomous/src/run.ts";

const DIRS: string[] = [];
afterAll(() => {
    for (const dir of DIRS) {
        rmSync(dir, { recursive: true, force: true });
    }
});

function temporary(): string {
    const dir = mkdtempSync(join(tmpdir(), "autonomous-loop-hosts-"));
    DIRS.push(dir);
    return dir;
}

const unused = (): never => {
    throw new Error("unused");
};
const refused = async () => Promise.resolve({ ok: false as const, error: "unused" });

// One host listed unless the test says otherwise, and the update checks off, so no test reaches
// `claude`. "absent" leaves the `hosts` block out of the file; "unreadable" writes no JSON at all.
type Hosts = AutonomousConfig["hosts"] | "absent" | "unreadable";

function configFile(hosts: Hosts): string {
    const base = config();
    const path = join(temporary(), "config.json");
    if (hosts === "unreadable") {
        writeFileSync(path, "{ not json");
        return path;
    }
    const { hosts: _listed, ...rest } = base;
    const settings = {
        ...rest,
        ...(hosts !== "absent" && { hosts }),
        workspace: { root: temporary() },
        runner: { ...base.runner, updateCheckMinutes: 0 },
    };
    writeFileSync(path, JSON.stringify(settings));
    return path;
}

const reconcile: Step = {
    id: "reconcile",
    run: async () =>
        Promise.resolve({
            step: "reconcile",
            tier: "code",
            outcome: "wait",
            reasons: [],
            data: null,
        }),
    render: () => "[reconcile]",
};

// Every host call answers unreachable, so the host runner is the only setting it needs.
async function loopDependencies(stateDir: string, hosts: Hosts = [{ label: "studio" }]) {
    const home = temporary();
    await writeCopy(home, "2.7.0");
    const calls: string[] = [];
    const claudeCalls: string[][] = [];
    const contract: HostContract = {
        run: async (label, argv) => {
            calls.push(`${label}: ${argv.join(" ")}`);
            return Promise.resolve({ kind: "unreachable", reason: `${label}: no Rex server` });
        },
        copyTo: async () => Promise.resolve({ kind: "error", reason: "unused" }),
        copyFrom: async () => Promise.resolve({ kind: "error", reason: "unused" }),
    };
    const controller = new AbortController();
    const d: MainDependencies = {
        now: () => NOW,
        env: {
            AUTONOMOUS_CONFIG: configFile(hosts),
            AUTONOMOUS_STATE: stateDir,
            AUTONOMOUS_HOST_RUNNER: RUNNER,
            HOME: join(stateDir, "absent-home"),
        },
        quota: { read: refused },
        login: refused,
        advice: refused,
        trackers: unused,
        judgement: refused,
        chezmoi: refused,
        work: unused,
        selection: refused,
        sessions: unused,
        workspace: unused,
        naming: refused,
        forges: () => fakeForges(unused),
        context: unused,
        openspec: refused,
        openspecIn: () => refused,
        git: refused,
        plannotatorIn: () => refused,
        stdout: () => undefined,
        stderr: () => undefined,
        wait: async () => {
            controller.abort("received SIGTERM");
            return Promise.resolve();
        },
        stopSignal: () => controller.signal,
        signalLoop: () => {},
        claude: async (argv) => {
            claudeCalls.push([...argv]);
            return refused();
        },
        copyDir: copyPath(home, "2.7.0"),
        hostContract: contract,
        steps: [reconcile],
    };
    return { d, calls, claudeCalls };
}

const notices = (dir: string) =>
    readFileSync(join(dir, "loop.notices"), "utf8").split("\n").filter(Boolean);

describe("--loop --apply with a host listed", () => {
    it("makes the inventory through the host contract, from AUTONOMOUS_HOST_RUNNER", async () => {
        const stateDir = temporary();
        const { d, calls } = await loopDependencies(stateDir);
        expect(await main(["--loop", "--apply"], d)).toBe(0);
        expect(calls).toHaveLength(1);
        expect(calls[0]).toContain("--host-status");
        expect(notices(stateDir).slice(1, 3)).toEqual([
            expect.stringMatching(/ ⌂ hosts: 0 of 1 in · running from ~\/src\/autonomous\//),
            "  ⚠ studio out: unreachable: studio: no Rex server",
        ]);
        expect(notices(stateDir)[0]).toMatch(/ ▷ loop started · host inventory running$/);
    });

    it("makes none in a task loop", async () => {
        const stateDir = temporary();
        const { d, calls } = await loopDependencies(stateDir);
        await main(["--loop", "--apply", "--task", "linear:DOT-120"], d);
        expect(calls).toEqual([]);
        const dir = taskLoopDir(stateDir, { source: "linear", id: "DOT-120" });
        expect(notices(dir)[0]).toMatch(/ ▷ loop started · first iteration running$/);
        expect(notices(dir).some((line) => line.includes("⌂"))).toBe(false);
    });
});

describe("--loop --apply with no host listed", () => {
    it.each([
        ["no hosts block", "absent" as const],
        ["hosts: []", [] as const],
    ])("behaves as a loop without hosts with %s", async (_name, hosts) => {
        const stateDir = temporary();
        const { d, calls, claudeCalls } = await loopDependencies(stateDir, hosts);
        expect(await main(["--loop", "--apply"], d)).toBe(0);
        expect(calls).toEqual([]);
        expect(claudeCalls).toEqual([]);
        expect(notices(stateDir)[0]).toMatch(/ ▷ loop started · first iteration running$/);
        expect(notices(stateDir).some((line) => line.includes("⌂"))).toBe(false);
    });

    it("lists none when the configuration does not load", async () => {
        const stateDir = temporary();
        const { d, calls } = await loopDependencies(stateDir, "unreadable");
        await main(["--loop", "--apply"], d);
        expect(calls).toEqual([]);
        expect(notices(stateDir)[0]).toMatch(/ ▷ loop started · first iteration running$/);
        expect(notices(stateDir).some((line) => line.includes("⌂"))).toBe(false);
    });
});
