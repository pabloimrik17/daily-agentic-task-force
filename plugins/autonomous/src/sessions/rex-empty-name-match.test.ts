import { describe, expect, it } from "vitest";

import type { Exec, ExecResult } from "../exec.ts";
import { rexManager } from "./rex.ts";

// A Rex server with one session the person labelled in another script, unrelated to the project.
const BLOCK = "block:01a246da-cfd9-77cc-a0b4-d98242775d10";
const RUNNING = {
    last_exit: null,
    foreground: { pid: 28403, name: "claude", path: "~/.local/bin/claude" },
    home: "~",
};

function rexServer(): Exec & { calls: string[] } {
    const sessions = [{ session_id: "session:other", label: "中文" }];
    const calls: string[] = [];
    const json = (value: unknown): ExecResult => ({ ok: true, stdout: JSON.stringify(value) });
    const exec = (args: string[]) => {
        const command = args.slice(3, 6).join(" ");
        if (command === "ls --json") {
            return Promise.resolve(json({ sessions }));
        }
        if (command === "api call session.create") {
            calls.push("session.create");
            return Promise.resolve(
                json({ session_id: "session:new", initial_windows: [{ block_ids: [BLOCK] }] }),
            );
        }
        if (command === "api call session.new_window") {
            const { session_id } = JSON.parse(args.at(-1)!) as { session_id: string };
            calls.push(`session.new_window ${session_id}`);
            return Promise.resolve(json({ block_ids: [BLOCK] }));
        }
        if (args.at(-1) === "process") {
            return Promise.resolve(json(RUNNING));
        }
        return Promise.resolve<ExecResult>({ ok: true, stdout: "" });
    };
    return Object.assign(exec, { calls });
}

describe("Rex placement of a project whose name has no ASCII letters", () => {
    it("does not pick an unrelated session whose label also has none", async () => {
        const exec = rexServer();
        const rex = rexManager(exec, { tool: "claude", binary: null });

        expect(await rex.placement("日本")).toEqual({ ok: true, value: "日本" });
        await rex.create({
            path: "/repos/日本-worktrees/feature-X-1",
            title: "auto X-1",
            project: "日本",
            attempt: "linear:X-1:test:1",
            tool: "claude",
            binary: null,
            args: [],
            instruction: "Read the prompt and follow it.",
        });
        expect(exec.calls).toEqual(["session.create"]);
    });
});
