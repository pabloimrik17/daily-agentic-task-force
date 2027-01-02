import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { tempState as temporaryState } from "../attempts/test-fixtures.ts";
import type { Exec } from "../exec.ts";
import { openUsageSource } from "../quota-gate/openusage.ts";
import {
    ANA,
    fakeExec,
    fakeLogin,
    limits,
    NOW,
    provider,
    session,
    weekly,
} from "../quota-gate/test-fixtures.ts";
import { main, type MainDeps as MainDependencies } from "../run.ts";
import { fakeChezmoi } from "../select/test-fixtures.ts";
import { writeCopy } from "../update/fixtures/fake-cache.ts";
import { HOST_STATUS_SCHEMA, parseHostStatus } from "./host-status.ts";

const DIRECTORIES: string[] = [];
afterAll(() => {
    for (const directory of DIRECTORIES) rmSync(directory, { recursive: true, force: true });
});

function directory(): string {
    const made = mkdtempSync(join(tmpdir(), "autonomous-host-status-"));
    DIRECTORIES.push(made);
    return made;
}

function state(): string {
    const made = temporaryState();
    DIRECTORIES.push(made);
    return made;
}

const CAPACITY = limits({ claude: provider({ session: session(20), weekly: weekly(30) }) });
const EXHAUSTED = limits({ claude: provider({ session: session(100), weekly: weekly(30) }) });

const unused = async () => Promise.resolve({ ok: false as const, error: "unused" });

interface Machine {
    version?: string;
    login?: Exec;
    chezmoi?: Exec;
    quota?: ReturnType<typeof fakeExec>;
    env?: Record<string, string | undefined>;
}

// A machine whose every port but the three the status reads (login, `chezmoi data`, the quota
// source) throws or fails when used, so a call to the tracker, the update check or the loop's
// wait fails the test. By default it runs 3.8.0, is logged in as ANA, has `machineType` `work`
// and a quota gate that would advance.
async function machine({ version = "3.8.0", ...ports }: Machine = {}) {
    const out: string[] = [];
    const err: string[] = [];
    const claude: string[][] = [];
    const copyDir = await writeCopy(directory(), version);
    const dependencies: MainDependencies = {
        now: () => NOW,
        env: { AUTONOMOUS_STATE: state(), ...ports.env },
        quota: openUsageSource(ports.quota ?? fakeExec(CAPACITY)),
        login: ports.login ?? fakeLogin(ANA),
        advice: async () => Promise.resolve({ ok: false, error: "unused" }),
        trackers: () => {
            throw new Error("a tracker was read");
        },
        judgement: unused,
        chezmoi: ports.chezmoi ?? fakeChezmoi({ machineType: "work" }, []),
        work: () => {
            throw new Error("a task was read");
        },
        selection: unused,
        sessions: () => {
            throw new Error("a session was resolved");
        },
        workspace: () => {
            throw new Error("a workspace was used");
        },
        naming: unused,
        pullRequests: () => {
            throw new Error("a pull request was read");
        },
        context: () => {
            throw new Error("a context was read");
        },
        textTrust: () => {
            throw new Error("who wrote a text was read");
        },
        openspec: unused,
        openspecIn: () => unused,
        git: unused,
        plannotatorIn: () => unused,
        stdout: (text) => out.push(text),
        stderr: (text) => err.push(text),
        wait: async () => Promise.reject(new Error("wait was not expected")),
        stopSignal: () => new AbortController().signal,
        signalLoop: () => {
            throw new Error("no signal was expected");
        },
        claude: async (args) => {
            claude.push(args);
            return unused();
        },
        copyDir,
    };
    return { deps: dependencies, out, err, claude, state: dependencies.env.AUTONOMOUS_STATE! };
}

describe("--host-status", () => {
    it("prints the schema, version, login, scope and quota of a host ready for work, exiting 0", async () => {
        const { deps, out, err } = await machine();

        expect(await main(["--host-status"], deps)).toBe(0);

        expect(out).toHaveLength(1);
        const printed = JSON.parse(out[0]!) as Record<string, unknown>;
        expect(printed).toMatchObject({
            schema: "autonomous.host-status.v1",
            version: "3.8.0",
            login: { ok: true, email: ANA },
            scope: { ok: true, scope: "work" },
            quota: { outcome: "advance" },
        });
        expect(printed.quota).toEqual({
            outcome: "advance",
            reason: expect.stringMatching(/^session window has capacity: /) as string,
        });
        expect(err).toEqual([]);
        expect(parseHostStatus(out[0]!)).toEqual({ kind: "status", status: printed });
    });

    it("reports a quota that waits and a personal scope, exiting 0", async () => {
        const { deps, out } = await machine({
            quota: fakeExec(EXHAUSTED),
            chezmoi: fakeChezmoi({ machineType: "personal" }, []),
        });

        expect(await main(["--host-status"], deps)).toBe(0);

        expect(JSON.parse(out[0]!)).toMatchObject({
            scope: { ok: true, scope: "personal" },
            quota: {
                outcome: "wait",
                reason: expect.stringMatching(/^session window exhausted/) as string,
            },
        });
    });

    it("still prints its object and exits 0 while the run lock of the machine is held", async () => {
        const held = state();
        const lock = JSON.stringify({ pid: process.pid, startedAt: "2026-10-17T08:59:00.000Z" });
        writeFileSync(join(held, "run.lock"), lock);
        const { deps, out, err } = await machine({ env: { AUTONOMOUS_STATE: held } });

        expect(await main(["--host-status"], deps)).toBe(0);

        expect(JSON.parse(out[0]!)).toMatchObject({ login: { ok: true, email: ANA } });
        expect(err).toEqual([]);
        expect(readdirSync(held)).toEqual(["run.lock"]);
        expect(readFileSync(join(held, "run.lock"), "utf8")).toBe(lock);
    });

    it("reports a missing login with its reason, still reports scope and quota, and exits 0", async () => {
        const { deps, out } = await machine({ login: fakeLogin() });

        expect(await main(["--host-status"], deps)).toBe(0);

        expect(JSON.parse(out[0]!)).toEqual({
            schema: HOST_STATUS_SCHEMA,
            version: "3.8.0",
            login: {
                ok: false,
                reason: "Claude Code has no login: claude auth status reports loggedIn false",
            },
            scope: { ok: true, scope: "work" },
            quota: {
                outcome: "not-evaluable",
                reason: "Claude Code has no login: claude auth status reports loggedIn false",
            },
        });
    });

    it("reports a scope that cannot be read and a quota that cannot be evaluated, exiting 0", async () => {
        const { deps, out } = await machine({
            chezmoi: fakeChezmoi("chezmoi: not found", []),
            quota: fakeExec(limits({})),
        });

        expect(await main(["--host-status"], deps)).toBe(0);

        expect(JSON.parse(out[0]!)).toMatchObject({
            login: { ok: true, email: ANA },
            scope: { ok: false, reason: "chezmoi data: chezmoi: not found" },
            quota: { outcome: "not-evaluable" },
        });
    });

    it("runs no update check, reads no tracker, takes no lock and writes nothing to the state directory", async () => {
        const { deps, out, claude, state: directoryOfState } = await machine();

        expect(await main(["--host-status"], deps)).toBe(0);

        expect(out).toHaveLength(1);
        expect(claude).toEqual([]);
        expect(readdirSync(directoryOfState)).toEqual([]);
    });

    it("prints nothing and exits 1 when the version of its own copy cannot be read", async () => {
        const { deps, out, err } = await machine();
        const broken = { ...deps, copyDir: join(directory(), "missing") };

        expect(await main(["--host-status"], broken)).toBe(1);

        expect(out).toEqual([]);
        expect(err.join("\n")).toContain("host status: the plugin version could not be read");
    });

    it("rejects another flag with the usage text, printing no object", async () => {
        const { deps, out, err } = await machine();

        expect(await main(["--host-status", "--json"], deps)).toBe(1);

        expect(out).toEqual([]);
        expect(err[0]).toContain("--host-status cannot be combined with any other flag");
    });
});

const READY = {
    schema: HOST_STATUS_SCHEMA,
    version: "3.8.0",
    login: { ok: true, email: ANA },
    scope: { ok: true, scope: "work" },
    quota: { outcome: "advance", reason: "session window has capacity" },
};

describe("parseHostStatus", () => {
    it("accepts a v1 object", () => {
        expect(parseHostStatus(JSON.stringify(READY))).toEqual({ kind: "status", status: READY });
    });

    it("tolerates a trailing newline and surrounding whitespace", () => {
        expect(parseHostStatus(`${JSON.stringify(READY)}\n`)).toEqual({
            kind: "status",
            status: READY,
        });
        expect(parseHostStatus(`  \n${JSON.stringify(READY)}\r\n\n`)).toMatchObject({
            kind: "status",
        });
    });

    it("accepts the failed checks with their reasons", () => {
        const status = {
            ...READY,
            login: { ok: false, reason: "no login" },
            scope: { ok: false, reason: "chezmoi data: not found" },
            quota: { outcome: "not-evaluable", reason: "no login" },
        };
        expect(parseHostStatus(JSON.stringify(status))).toEqual({ kind: "status", status });
    });

    it.each(["advance", "wait", "not-evaluable"])("accepts the quota outcome %s", (outcome) => {
        const status = { ...READY, quota: { outcome, reason: "why" } };
        expect(parseHostStatus(JSON.stringify(status))).toEqual({ kind: "status", status });
    });

    it("distinguishes a valid object with another schema, naming it", () => {
        const text = JSON.stringify({ schema: "autonomous.host-status.v2", host: { ready: true } });
        expect(parseHostStatus(text)).toEqual({
            kind: "other-schema",
            schema: "autonomous.host-status.v2",
        });
    });

    it("distinguishes another schema even when the rest is v1-shaped", () => {
        const text = JSON.stringify({ ...READY, schema: "autonomous.host-status.v0" });
        expect(parseHostStatus(text)).toEqual({
            kind: "other-schema",
            schema: "autonomous.host-status.v0",
        });
    });

    it.each<[string, string]>([
        ["not JSON", "bun: command not found"],
        ["empty output", ""],
        ["truncated JSON", JSON.stringify(READY).slice(0, 40)],
        ["two objects", `${JSON.stringify(READY)}\n${JSON.stringify(READY)}`],
        ["null", "null"],
        ["an array", "[]"],
        ["a string", '"autonomous.host-status.v1"'],
        ["an object without a schema", "{}"],
        ["a schema that is not a string", JSON.stringify({ ...READY, schema: 1 })],
    ])("rejects %s", (_, text) => {
        expect(parseHostStatus(text)).toMatchObject({ kind: "invalid" });
    });

    it.each<[string, Record<string, unknown>, string]>([
        ["a missing version", { version: undefined }, "$.version must be a string"],
        ["a version that is not a string", { version: 3 }, "$.version must be a string"],
        ["an empty version", { version: " " }, "$.version is empty"],
        ["a missing login", { login: undefined }, "$.login must be an object"],
        ["a login without ok", { login: { email: ANA } }, "$.login.ok must be a boolean"],
        ["a login that is ok without an email", { login: { ok: true } }, "$.login.email"],
        [
            "a login with an empty email",
            { login: { ok: true, email: "" } },
            "$.login.email is empty",
        ],
        ["a failed login without a reason", { login: { ok: false } }, "$.login.reason"],
        [
            "a failed login that carries an email",
            { login: { ok: false, reason: "x", email: ANA } },
            "$.login.email is not a recognised field",
        ],
        [
            "a scope that is neither personal nor work",
            { scope: { ok: true, scope: "home" } },
            '$.scope.scope "home" is not personal or work',
        ],
        ["a scope that is not an object", { scope: "work" }, "$.scope must be an object"],
        ["a missing quota", { quota: undefined }, "$.quota must be an object"],
        [
            "a quota outcome it does not know",
            { quota: { outcome: "stop", reason: "x" } },
            "$.quota.outcome must be one of",
        ],
        [
            "a quota without a reason",
            { quota: { outcome: "advance" } },
            "$.quota.reason must be a string",
        ],
        ["an unknown field", { extra: 1 }, "$.extra is not a recognised field"],
    ])("rejects %s", (_, change, error) => {
        const text = JSON.stringify({ ...READY, ...change });
        const parsed = parseHostStatus(text);
        expect(parsed.kind).toBe("invalid");
        expect(parsed).toEqual({
            kind: "invalid",
            error: expect.stringContaining(error) as string,
        });
    });
});
