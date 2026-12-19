// The host inventory as `--loop --apply` wires it (change add-host-inventory, design D7): the
// hosts of the configuration and the host contract reach the loop, and a task loop makes none.

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import type { AutonomousConfig } from "../config.ts";
import type { HostContract } from "../hosts/contract.ts";
import { config } from "../label-triage/test-fixtures.ts";
import { main, type MainDeps } from "../run.ts";
import type { Step } from "../runner.ts";
import { copyPath, writeCopy } from "../update/fixtures/fake-cache.ts";
import { taskLoopDir } from "./task-loops.ts";
import { NOW } from "./test-fixtures.ts";

const RUNNER = "~/src/autonomous/plugins/autonomous/src/run.ts";

const DIRS: string[] = [];
afterAll(() => {
    for (const dir of DIRS) {
        rmSync(dir, { recursive: true, force: true });
    }
});

function temp(): string {
    const dir = mkdtempSync(join(tmpdir(), "autonomous-loop-hosts-"));
    DIRS.push(dir);
    return dir;
}

const unused = (): never => {
    throw new Error("unused");
};
const refused = () => Promise.resolve({ ok: false as const, error: "unused" });

// One host listed, and the update checks off, so no test reaches `claude`.
function configFile(): string {
    const base = config();
    const path = join(temp(), "config.json");
    const settings: AutonomousConfig = {
        ...base,
        hosts: [{ label: "studio" }],
        workspace: { root: temp() },
        runner: { ...base.runner, updateCheckMinutes: 0 },
    };
    writeFileSync(path, JSON.stringify(settings));
    return path;
}

const reconcile: Step = {
    id: "reconcile",
    run: () =>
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
async function loopDeps(stateDir: string) {
    const home = temp();
    await writeCopy(home, "2.7.0");
    const calls: string[] = [];
    const contract: HostContract = {
        run: (label, argv) => {
            calls.push(`${label}: ${argv.join(" ")}`);
            return Promise.resolve({ kind: "unreachable", reason: `${label}: no Rex server` });
        },
        copyTo: () => Promise.resolve({ kind: "error", reason: "unused" }),
        copyFrom: () => Promise.resolve({ kind: "error", reason: "unused" }),
    };
    const controller = new AbortController();
    const d: MainDeps = {
        now: () => NOW,
        env: {
            AUTONOMOUS_CONFIG: configFile(),
            AUTONOMOUS_STATE: stateDir,
            AUTONOMOUS_HOST_RUNNER: RUNNER,
            HOME: join(stateDir, "absent-home"),
        },
        quota: { read: refused },
        login: refused,
        trackers: unused,
        judgement: refused,
        chezmoi: refused,
        work: unused,
        selection: refused,
        sessions: unused,
        workspace: unused,
        naming: refused,
        pullRequests: () => unused(),
        context: unused,
        openspec: refused,
        openspecIn: () => refused,
        git: refused,
        plannotatorIn: () => refused,
        stdout: () => undefined,
        stderr: () => undefined,
        wait: () => {
            controller.abort("received SIGTERM");
            return Promise.resolve();
        },
        stopSignal: () => controller.signal,
        signalLoop: () => {},
        claude: refused,
        copyDir: copyPath(home, "2.7.0"),
        hostContract: contract,
        steps: [reconcile],
    };
    return { d, calls };
}

const notices = (dir: string) =>
    readFileSync(join(dir, "loop.notices"), "utf8").split("\n").filter(Boolean);

describe("--loop --apply with a host listed", () => {
    it("makes the inventory through the host contract, from AUTONOMOUS_HOST_RUNNER", async () => {
        const stateDir = temp();
        const { d, calls } = await loopDeps(stateDir);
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
        const stateDir = temp();
        const { d, calls } = await loopDeps(stateDir);
        await main(["--loop", "--apply", "--task", "linear:DOT-120"], d);
        expect(calls).toEqual([]);
        const dir = taskLoopDir(stateDir, { source: "linear", id: "DOT-120" });
        expect(notices(dir)[0]).toMatch(/ ▷ loop started · first iteration running$/);
        expect(notices(dir).some((line) => line.includes("⌂"))).toBe(false);
    });
});
