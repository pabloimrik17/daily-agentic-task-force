import { describe, expect, it } from "vitest";

import type { Exec, ExecResult } from "../exec.ts";
import type { SessionSpec } from "./manager.ts";
import { aoeManager } from "./aoe.ts";

const SPEC: SessionSpec = {
    path: "/repos/dotfiles-worktrees/feature-DOT-109",
    title: "auto 🧪 Stage manager (DOT-109)",
    project: "dotfiles",
    attempt: "linear:DOT-109:test:1",
    tool: "claude",
    binary: null,
    args: [],
    instruction: "Read /state/prompt.md and follow it.",
};

function fakeAoe(): Exec & { calls: string[][] } {
    const calls: string[][] = [];
    const exec = async (args: string[]): Promise<ExecResult> => {
        calls.push(args);
        if (args[0] === "group") {
            return Promise.resolve({ ok: true, stdout: "[]" });
        }
        if (args[0] === "add") {
            return Promise.resolve({ ok: true, stdout: "  ID:      336c83018fca4d13\n" });
        }
        return Promise.resolve({ ok: true, stdout: JSON.stringify({ status: "idle" }) });
    };
    return Object.assign(exec, { calls });
}

describe("aoeManager: one launch", () => {
    // The launch asks for the placement (launch.ts `place`), then creates the session.
    it("lists AoE's groups once, as before the session manager contract", async () => {
        const exec = fakeAoe();
        const manager = aoeManager(exec, null);

        await manager.placement(SPEC.project);
        await manager.create(SPEC);

        expect(exec.calls.filter((args) => args[0] === "group")).toHaveLength(1);
    });
});
