import { homedir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import type { Exec, ExecResult } from "../exec.ts";
import type { SessionSpec } from "./manager.ts";
import { rexManager } from "./rex.ts";

const BLOCK = "block:01a246da-cfd9-77cc-a0b4-d98242775d10";

const SPEC: SessionSpec = {
    path: "/repos/repo-worktrees/feature-X-1-fixture",
    title: "auto 🧪 Fixture (X-1)",
    project: "someNewRepo",
    attempt: "linear:X-1:test:1",
    tool: "claude",
    binary: "~/x",
    args: [],
    instruction: "Read the prompt.",
};

function reply(args: string[]): ExecResult {
    const method = args.at(3);
    if (method === "ls") {
        return { ok: true, stdout: JSON.stringify({ sessions: [] }) };
    }
    if (method === "api") {
        const created = { initial_windows: [{ block_ids: [BLOCK] }] };
        return { ok: true, stdout: JSON.stringify(created) };
    }
    return { ok: true, stdout: "" };
}

describe("rexManager with a binary written with a tilde", () => {
    it("hands Rex the home-expanded path, as AoE's shell does", async () => {
        const calls: string[][] = [];
        const exec: Exec = async (args) => {
            calls.push(args);
            return Promise.resolve(reply(args));
        };

        await rexManager(exec, { tool: "claude", binary: "~/x" }).create(SPEC);

        const api = calls.find((args) => args.includes("session.create"))!;
        const sent = JSON.parse(api.at(-1)!) as {
            initial_windows: { layout: { block: { options: { command: string[] } } } }[];
        };
        expect(sent.initial_windows[0]!.layout.block.options.command[0]).toBe(join(homedir(), "x"));
    });
});
