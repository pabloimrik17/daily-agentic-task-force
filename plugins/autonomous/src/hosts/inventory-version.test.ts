import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, expect, it } from "vitest";

import { LIST, pluginList } from "../update/fixtures/fake-cache.ts";
import type { HostContract, HostRunResult } from "./contract.ts";
import { makeInventory } from "./inventory.ts";

let home = "";

beforeEach(async () => {
    home = await mkdtemp(join(tmpdir(), "cr-t2-"));
});

afterEach(async () => {
    await rm(home, { recursive: true, force: true });
});

function statusAnswer(version: string): string {
    return JSON.stringify({
        schema: "autonomous.host-status.v1",
        version,
        login: { ok: true, email: "person@example.com" },
        scope: { ok: true, scope: "work" },
        quota: { outcome: "advance", reason: "5h window at 10%" },
    });
}

function contract(list: string, status: string): HostContract {
    const ok = (stdout: string): HostRunResult => ({ kind: "succeeded", stdout, stderr: "" });
    return {
        run: async (_label, argv) =>
            Promise.resolve(
                argv.some((word) => word.includes("--host-status"))
                    ? ok(status)
                    : argv.slice(1).join(" ") === LIST
                      ? ok(list)
                      : { kind: "error", reason: `unexpected call ${argv.join(" ")}` },
            ),
        copyTo: async () => Promise.resolve({ kind: "error", reason: "no copy" }),
        copyFrom: async () => Promise.resolve({ kind: "error", reason: "no copy" }),
    };
}

it("leaves out a host whose status reports a version other than the target", async () => {
    const hosts = contract(await pluginList(home, "3.9.0"), statusAnswer("3.10.0"));

    const inventory = await makeInventory({
        hosts: [{ label: "host-a" }],
        target: "3.9.0",
        marketplace: "daily-agentic-task-force",
        sticky: new Map(),
        runner: null,
        contract: hosts,
        signal: new AbortController().signal,
    });

    expect(inventory).toMatchObject({
        kind: "done",
        hosts: [{ label: "host-a", state: "out", reason: "plugin install failed" }],
    });
});
