import { copyFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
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
import type { CopyResult, HostContract, HostRunResult } from "./contract.ts";
import { bringHostToTarget, hostClaude } from "./host-install.ts";

const MARKETPLACE = "daily-agentic-task-force";

const LIMITS = { read: () => 30_000, change: () => 180_000 };

const MANIFEST = `${MARKETPLACE}/.claude-plugin/marketplace.json`;

let home = "";

beforeEach(async () => {
    home = await mkdtemp(join(tmpdir(), "host-install-"));
});

afterEach(async () => {
    await rm(home, { recursive: true, force: true });
});

function ok(stdout: string): HostRunResult {
    return { kind: "succeeded", stdout, stderr: "" };
}

// A host whose `claude` answers from a table keyed on the joined argv after `claude`; a list
// answers successive calls in order, and an unexpected call fails. The host's files are the
// temporary home, so copying a file back copies it from there.
function fakeHost(answers: Record<string, HostRunResult | HostRunResult[]>, copied?: CopyResult) {
    const calls: string[] = [];
    const limits: number[] = [];
    const queues = new Map(
        Object.entries(answers).map(([key, answer]) => [
            key,
            Array.isArray(answer) ? [...answer] : [answer],
        ]),
    );
    const unexpected = (key: string): HostRunResult => ({
        kind: "error",
        reason: `unexpected call ${key}`,
    });
    const contract: HostContract = {
        run: (label, argv, limitMs) => {
            const key = argv.slice(1).join(" ");
            calls.push(`${label}: ${argv.join(" ")}`);
            limits.push(limitMs);
            const queue = queues.get(key) ?? [];
            return Promise.resolve(
                (queue.length > 1 ? queue.shift() : queue[0]) ?? unexpected(key),
            );
        },
        copyTo: () => Promise.resolve({ kind: "error", reason: "no copy to a host here" }),
        copyFrom: async (label, remote, local, limitMs): Promise<CopyResult> => {
            calls.push(`${label}: copy ${remote.slice(home.length + 1)}`);
            limits.push(limitMs);
            if (copied !== undefined) {
                return copied;
            }
            await copyFile(remote, local);
            return { kind: "succeeded" };
        },
    };
    return { contract, calls, limits };
}

// The answers of a host with `from` installed, whose refreshed marketplace offers `offered`, and
// with `after` installed once updated.
async function behind(from: string, offered: string, after = offered) {
    await writeMarketplace(home, offered);
    return {
        [LIST]: [ok(await pluginList(home, from)), ok(await pluginList(home, after))],
        [MARKETPLACE_UPDATE]: ok(await resultLine("marketplace-update.json", home)),
        [MARKETPLACE_LIST]: ok(await fixture("marketplace-list.json", home)),
        [PLUGIN_UPDATE]: ok(updateLine("ok")),
    };
}

function claudeCall(args: string): string {
    return `host-a: claude ${args}`;
}

describe("Bringing a host to the target version", () => {
    it("Host one release behind", async () => {
        const host = fakeHost(await behind("3.8.0", "3.9.0"));

        const result = await bringHostToTarget(
            host.contract,
            "host-a",
            MARKETPLACE,
            "3.9.0",
            LIMITS,
        );

        expect(result).toEqual({
            kind: "ready",
            version: "3.9.0",
            installPath: join(home, "cache", MARKETPLACE, "autonomous", "3.9.0"),
        });
        expect(host.calls).toEqual([
            claudeCall(LIST),
            claudeCall(MARKETPLACE_UPDATE),
            claudeCall(MARKETPLACE_LIST),
            `host-a: copy marketplaces/${MANIFEST}`,
            claudeCall(PLUGIN_UPDATE),
            claudeCall(LIST),
        ]);
        expect(host.limits).toEqual([30_000, 180_000, 30_000, 30_000, 180_000, 30_000]);
    });

    it("Host already on the target installs nothing", async () => {
        const host = fakeHost({ [LIST]: ok(await pluginList(home, "3.9.0")) });

        const result = await bringHostToTarget(
            host.contract,
            "host-a",
            MARKETPLACE,
            "3.9.0",
            LIMITS,
        );

        expect(result).toMatchObject({ kind: "ready", version: "3.9.0" });
        expect(host.calls).toEqual([claudeCall(LIST)]);
    });

    it("Host whose install is not the target after the update", async () => {
        const host = fakeHost(await behind("3.8.0", "3.9.0", "3.8.0"));

        const result = await bringHostToTarget(
            host.contract,
            "host-a",
            MARKETPLACE,
            "3.9.0",
            LIMITS,
        );

        expect(result).toEqual({
            kind: "install-failed",
            reason: "plugin list: 3.8.0 after the update, 3.9.0 wanted",
        });
    });

    it("Host whose plugin list fails after the update", async () => {
        const answers = await behind("3.8.0", "3.9.0");
        const reason = "run claude on host-a timed out after 30 s";
        const host = fakeHost({
            ...answers,
            [LIST]: [ok(await pluginList(home, "3.8.0")), { kind: "timed-out", reason }],
        });

        const result = await bringHostToTarget(
            host.contract,
            "host-a",
            MARKETPLACE,
            "3.9.0",
            LIMITS,
        );

        expect(result).toMatchObject({ kind: "install-failed" });
        expect(host.calls.at(-1)).toBe(claudeCall(LIST));
    });

    it("Host whose marketplace declares a command", async () => {
        const answers = await behind("3.8.0", "3.9.0");
        const declared = updateLine("failed", { shownCommand: "bun install" });
        const failed: HostRunResult = {
            kind: "failed",
            code: 1,
            stdout: `${declared}\n`,
            stderr: "",
        };
        const host = fakeHost({ ...answers, [PLUGIN_UPDATE]: failed });

        const result = await bringHostToTarget(
            host.contract,
            "host-a",
            MARKETPLACE,
            "3.9.0",
            LIMITS,
        );

        expect(result).toEqual({
            kind: "install-failed",
            reason: "plugin update: the marketplace declares a command, which the check does not accept",
        });
    });

    it("Unreachable host on its first call", async () => {
        const reason = "rex could not reach host-a: connecting to Rex server";
        const host = fakeHost({ [LIST]: { kind: "unreachable", reason } });

        const result = await bringHostToTarget(
            host.contract,
            "host-a",
            MARKETPLACE,
            "3.9.0",
            LIMITS,
        );

        expect(result).toEqual({ kind: "unreachable", reason });
        expect(host.calls).toEqual([claudeCall(LIST)]);
    });

    it.each(["timed-out", "unreachable"] as const)(
        "Host %s on its first call is unreachable",
        async (kind) => {
            const reason = `host-a: ${kind}`;
            const host = fakeHost({ [LIST]: { kind, reason } });

            const result = await bringHostToTarget(
                host.contract,
                "host-a",
                MARKETPLACE,
                "3.9.0",
                LIMITS,
            );

            expect(result).toEqual({ kind: "unreachable", reason });
        },
    );

    it("Host with another failure on its first call fails the install step", async () => {
        const host = fakeHost({ [LIST]: { kind: "error", reason: "host-a: no exit code file" } });

        const result = await bringHostToTarget(
            host.contract,
            "host-a",
            MARKETPLACE,
            "3.9.0",
            LIMITS,
        );

        expect(result).toEqual({
            kind: "install-failed",
            reason: "plugin list: host-a: no exit code file",
        });
    });

    it("Host whose manifest cannot be copied back", async () => {
        const answers = await behind("3.8.0", "3.9.0");
        const host = fakeHost(answers, { kind: "unreachable", reason: "host-a is unreachable" });

        const result = await bringHostToTarget(
            host.contract,
            "host-a",
            MARKETPLACE,
            "3.9.0",
            LIMITS,
        );

        expect(result).toMatchObject({ kind: "install-failed" });
        expect(result).toHaveProperty(
            "reason",
            expect.stringMatching(/^marketplace manifest: .*: host-a is unreachable$/),
        );
        expect(host.calls).not.toContain(claudeCall(PLUGIN_UPDATE));
    });

    it("Host that stops answering after its first call", async () => {
        const answers = await behind("3.8.0", "3.9.0");
        const reason = "run claude on host-a timed out after 180 s";
        const host = fakeHost({ ...answers, [MARKETPLACE_UPDATE]: { kind: "timed-out", reason } });

        const result = await bringHostToTarget(
            host.contract,
            "host-a",
            MARKETPLACE,
            "3.9.0",
            LIMITS,
        );

        expect(result).toEqual({
            kind: "install-failed",
            reason: `marketplace update: ${reason}`,
        });
    });
});

describe("The inventory prepares no host", () => {
    it("Release published between the two checks", async () => {
        const host = fakeHost(await behind("3.8.0", "3.10.0"));

        const result = await bringHostToTarget(
            host.contract,
            "host-a",
            MARKETPLACE,
            "3.9.0",
            LIMITS,
        );

        expect(result).toEqual({
            kind: "install-failed",
            reason: "the marketplace offers 3.10.0, 3.9.0 wanted",
        });
        expect(host.calls).not.toContain(claudeCall(PLUGIN_UPDATE));
    });

    it("Plugin missing on the host", async () => {
        const host = fakeHost({ [LIST]: ok("[]") });

        const result = await bringHostToTarget(
            host.contract,
            "host-a",
            MARKETPLACE,
            "3.9.0",
            LIMITS,
        );

        expect(result).toEqual({
            kind: "install-failed",
            reason: `autonomous is not installed from the marketplace ${MARKETPLACE} there`,
        });
        expect(host.calls).toEqual([claudeCall(LIST)]);
    });

    it("Plugin installed on the host from another marketplace", async () => {
        const host = fakeHost({ [LIST]: ok(await pluginList(home, "3.8.0")) });

        const result = await bringHostToTarget(
            host.contract,
            "host-a",
            "other-market",
            "3.9.0",
            LIMITS,
        );

        expect(result).toEqual({
            kind: "install-failed",
            reason: `autonomous is installed from ${MARKETPLACE}, not from the marketplace other-market`,
        });
        expect(host.calls).toEqual([claudeCall(LIST)]);
    });
});

describe("hostClaude", () => {
    it("keeps a non-zero exit's output for its result line", async () => {
        const failed: HostRunResult = {
            kind: "failed",
            code: 1,
            stdout: "{}\n",
            stderr: " boom \n",
        };
        const host = fakeHost({ [PLUGIN_UPDATE]: failed });
        const claude = hostClaude(host.contract, "host-a", LIMITS);

        expect(await claude.exec(PLUGIN_UPDATE.split(" "))).toEqual({
            ok: false,
            error: "claude failed: boom",
            exit: { code: 1, stdout: "{}\n" },
        });
        expect(claude.failure()).toBeNull();
    });

    it("keeps the host's failure beside the result", async () => {
        const failure: HostRunResult = { kind: "unreachable", reason: "host-a is unreachable" };
        const host = fakeHost({ [LIST]: failure });
        const claude = hostClaude(host.contract, "host-a", LIMITS);

        expect(await claude.exec(LIST.split(" "))).toEqual({
            ok: false,
            error: "host-a is unreachable",
        });
        expect(claude.failure()).toEqual(failure);
    });
});
