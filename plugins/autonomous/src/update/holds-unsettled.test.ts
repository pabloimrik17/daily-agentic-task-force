// Spec update-check, "Update holds", and DOT-182's acceptance criterion: a pending update hold
// is never passed without a person's Use answer, at a start, a restart or in the loop. A check
// that is off, skipped or failed still keeps the copy that will start, so it must still report
// the pending holds that copy declares, and the question that asks for them.

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import type { ContextReader } from "../context/types.ts";
import { config } from "../label-triage/test-fixtures.ts";
import type { PullRequests } from "../pull-request/port.ts";
import { NOW } from "../quota-gate/test-fixtures.ts";
import { main, type MainDeps as MainDependencies } from "../run.ts";
import { fakeTextTrust } from "../trust-fixtures.ts";
import {
    applyAnswers,
    copyPath,
    fakeClaude,
    LIST,
    MARKETPLACE_UPDATE,
    PLUGIN_UPDATE,
    pluginList,
    writeCopy,
} from "./fixtures/fake-cache.ts";

const QA = { id: "qa-stage", reason: "the QA stage needs its labels created first" };

const DIRS: string[] = [];
afterAll(() => {
    for (const dir of DIRS) {
        rmSync(dir, { recursive: true, force: true });
    }
});

function tempDir(prefix: string): string {
    const dir = mkdtempSync(join(tmpdir(), prefix));
    DIRS.push(dir);
    return dir;
}

const inertContext: ContextReader = {
    source: "linear",
    read: async () => Promise.resolve({ ok: false, error: "unused" }),
};

const inertPullRequests = new Proxy({} as PullRequests, {
    get: () => async () => Promise.resolve({ ok: false, error: "unused" }),
});

function dependencies(
    overrides: Partial<MainDependencies> & Pick<MainDependencies, "claude" | "copyDir">,
) {
    const out: string[] = [];
    const err: string[] = [];
    const signals: number[] = [];
    const d: MainDependencies = {
        now: () => NOW,
        env: {},
        quota: { read: async () => Promise.resolve({ ok: false, error: "unused" }) },
        login: async () => Promise.resolve({ ok: false, error: "unused" }),
        trackers: () => {
            throw new Error("unused");
        },
        judgement: async () => Promise.resolve({ ok: false, error: "unused" }),
        chezmoi: async () => Promise.resolve({ ok: false, error: "unused" }),
        work: () => {
            throw new Error("unused");
        },
        selection: async () => Promise.resolve({ ok: false, error: "unused" }),
        sessions: () => {
            throw new Error("unused");
        },
        workspace: () => {
            throw new Error("unused");
        },
        naming: async () => Promise.resolve({ ok: false, error: "unused" }),
        advice: async () => Promise.resolve({ ok: false, error: "unused" }),
        pullRequests: () => inertPullRequests,
        context: () => ({ beads: inertContext, github: inertContext, linear: inertContext }),
        textTrust: fakeTextTrust,
        openspec: async () => Promise.resolve({ ok: false, error: "unused" }),
        openspecIn: () => async () => Promise.resolve({ ok: false, error: "unused" }),
        git: async () => Promise.resolve({ ok: false, error: "unused" }),
        plannotatorIn: () => async () => Promise.resolve({ ok: false, error: "unused" }),
        stdout: (t) => out.push(t),
        stderr: (t) => err.push(t),
        wait: async () => Promise.resolve(),
        stopSignal: () => new AbortController().signal,
        signalLoop: (pid) => {
            signals.push(pid);
        },
        ...overrides,
    };
    const absent = join(tmpdir(), "autonomous-holds-unsettled-absent");
    d.env = {
        AUTONOMOUS_CONFIG: join(absent, "config.json"),
        AUTONOMOUS_STATE: tempDir("autonomous-holds-unsettled-state-"),
        HOME: join(absent, "home"),
        ...d.env,
    };
    return { d, out, err, signals };
}

// The running 2.7.0 is the installed copy, so it is the copy that starts, and it declares
// `qa-stage`, which this state directory never accepted: the start after a reboot of design D8.
async function heldInstalledCopy() {
    const home = tempDir("autonomous-holds-unsettled-cache-");
    const copy = await writeCopy(home, "2.7.0", [QA]);
    return { home, copy };
}

// The running 2.7.0 declares no hold; the install holds 2.8.0, which declares `qa-stage`. The
// refresh fails, so the loop would start the installed 2.8.0, whose hold nobody accepted.
async function heldOtherInstalledCopy() {
    const home = tempDir("autonomous-holds-unsettled-cache-");
    const copy = await writeCopy(home, "2.7.0");
    await writeCopy(home, "2.8.0", [QA]);
    return { home, copy };
}

describe("a pending hold when the update check does not settle", () => {
    it("is reported, with its question, when update checks are turned off", async () => {
        const { copy } = await heldInstalledCopy();
        const configDir = tempDir("autonomous-holds-unsettled-config-");
        const offConfig = join(configDir, "off.json");
        const base = config();
        writeFileSync(
            offConfig,
            JSON.stringify({ ...base, runner: { ...base.runner, updateCheckMinutes: 0 } }),
        );
        const claude = fakeClaude({});
        const { d, out } = dependencies({
            claude: claude.exec,
            copyDir: copy,
            env: { AUTONOMOUS_CONFIG: offConfig },
        });

        expect(await main(["--update-check", "--apply", "--json"], d)).toBe(0);

        expect(claude.calls).toEqual([]);
        const document = JSON.parse(out[0]!) as Record<string, unknown>;
        expect(document.root).toBe(copy);
        expect(document.holds).toEqual([QA]);
        expect(document.question).toMatchObject({
            header: "Update",
            options: [
                { label: "Use 2.7.0", value: QA.id },
                { label: "Later", value: null },
            ],
        });
    });

    it("is reported, with its question, when the marketplace cannot be refreshed", async () => {
        const { home, copy } = await heldInstalledCopy();
        const claude = fakeClaude({
            ...(await applyAnswers(home, "2.7.0", "2.7.0")),
            [MARKETPLACE_UPDATE]: { ok: false, error: "claude failed: network unreachable" },
        });
        const { d, out } = dependencies({ claude: claude.exec, copyDir: copy });

        expect(await main(["--update-check", "--apply", "--json"], d)).toBe(0);

        expect(claude.calls).not.toContain(PLUGIN_UPDATE);
        const document = JSON.parse(out[0]!) as Record<string, unknown>;
        expect(document.outcome).toBe("failed");
        expect(document.root).toBe(copy);
        expect(document.holds).toEqual([QA]);
        expect(document.question).toMatchObject({
            header: "Update",
            options: [
                { label: "Use 2.7.0", value: QA.id },
                { label: "Later", value: null },
            ],
        });
    });

    it("is read from the installed copy when the refresh fails and another copy is installed", async () => {
        const { home, copy } = await heldOtherInstalledCopy();
        const claude = fakeClaude({
            [LIST]: { ok: true, stdout: await pluginList(home, "2.8.0") },
            [MARKETPLACE_UPDATE]: { ok: false, error: "claude failed: network unreachable" },
        });
        const { d, out } = dependencies({ claude: claude.exec, copyDir: copy });

        expect(await main(["--update-check", "--apply", "--json"], d)).toBe(0);

        const document = JSON.parse(out[0]!) as Record<string, unknown>;
        expect(document.outcome).toBe("failed");
        expect(document.root).toBe(copyPath(home, "2.8.0"));
        expect(document.holds).toEqual([QA]);
        expect(document.question).toMatchObject({ id: "update:2.8.0" });
    });

    it("stops a restart while an iteration holds the run lock", async () => {
        const { copy } = await heldInstalledCopy();
        const stateDir = tempDir("autonomous-holds-unsettled-state-");
        const startedAt = NOW.toISOString();
        writeFileSync(join(stateDir, "loop.lock"), JSON.stringify({ pid: process.pid, startedAt }));
        writeFileSync(join(stateDir, "run.lock"), JSON.stringify({ pid: process.pid, startedAt }));
        const claude = fakeClaude({});
        const { d, out, signals } = dependencies({
            claude: claude.exec,
            copyDir: copy,
            env: { AUTONOMOUS_STATE: stateDir },
            signalLoop: (pid) => {
                signals.push(pid);
                rmSync(join(stateDir, "loop.lock"), { force: true });
            },
        });

        const code = await main(["--restart-loop"], d);

        expect(signals).toEqual([]);
        expect(out.some((line) => line.startsWith("start:"))).toBe(false);
        expect(out[0]).toContain(`waits for you: ${QA.reason}`);
        expect(out).toContain("loop restart: waiting for you; nothing stopped");
        expect(code).toBe(2);
    });

    it("stops a restart when the refresh fails and the installed copy declares one", async () => {
        const { home, copy } = await heldOtherInstalledCopy();
        const stateDir = tempDir("autonomous-holds-unsettled-state-");
        const startedAt = NOW.toISOString();
        writeFileSync(join(stateDir, "loop.lock"), JSON.stringify({ pid: process.pid, startedAt }));
        const claude = fakeClaude({
            [LIST]: { ok: true, stdout: await pluginList(home, "2.8.0") },
            [MARKETPLACE_UPDATE]: { ok: false, error: "claude failed: network unreachable" },
        });
        const { d, out, signals } = dependencies({
            claude: claude.exec,
            copyDir: copy,
            env: { AUTONOMOUS_STATE: stateDir },
            signalLoop: (pid) => {
                signals.push(pid);
                rmSync(join(stateDir, "loop.lock"), { force: true });
            },
        });

        const code = await main(["--restart-loop"], d);

        expect(signals).toEqual([]);
        expect(out.some((line) => line.startsWith("start:"))).toBe(false);
        expect(out[0]).toContain(`waits for you: ${QA.reason}`);
        expect(out).toContain("loop restart: waiting for you; nothing stopped");
        expect(code).toBe(2);
    });
});
