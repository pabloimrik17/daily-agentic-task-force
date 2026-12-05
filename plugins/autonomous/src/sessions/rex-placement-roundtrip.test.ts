import { describe, expect, it } from "vitest";

import { humanise } from "../comparable-name.ts";
import type { Exec, ExecResult } from "../exec.ts";
import type { SessionSpec } from "./manager.ts";
import { rexManager } from "./rex.ts";

// A Rex server that keeps the sessions `session.create` makes, so a second launch for the same
// repository sees the session the first one created (spec stage-sessions, "Session placement").
const BLOCK = "block:01a246da-cfd9-77cc-a0b4-d98242775d10";
const RUNNING = {
    last_exit: null,
    foreground: { pid: 28403, name: "claude", path: "~/.local/bin/claude" },
    home: "~",
};

function rexServer(): Exec & { methods: string[] } {
    const sessions: { session_id: string; label: string }[] = [];
    const methods: string[] = [];
    const json = (value: unknown): ExecResult => ({ ok: true, stdout: JSON.stringify(value) });
    const exec = (args: string[]) => {
        const command = args.slice(3, 6).join(" ");
        if (command === "ls --json") {
            return Promise.resolve(json({ sessions }));
        }
        if (command === "api call session.create") {
            methods.push("session.create");
            const { label } = JSON.parse(args.at(-1)!) as { label: string };
            const id = `session:${sessions.length}`;
            sessions.push({ session_id: id, label });
            return Promise.resolve(
                json({ session_id: id, initial_windows: [{ block_ids: [BLOCK] }] }),
            );
        }
        if (command === "api call session.new_window") {
            methods.push("session.new_window");
            return Promise.resolve(json({ block_ids: [BLOCK] }));
        }
        if (args.at(-1) === "process") {
            return Promise.resolve(json(RUNNING));
        }
        return Promise.resolve<ExecResult>({ ok: true, stdout: "" });
    };
    return Object.assign(exec, { methods });
}

function spec(project: string, n: number): SessionSpec {
    return {
        path: `/repos/${project}-worktrees/feature-X-${n}`,
        title: `auto X-${n}`,
        project,
        attempt: `linear:X-${n}:test:1`,
        tool: "claude",
        binary: null,
        args: [],
        instruction: "Read the prompt and follow it.",
    };
}

describe("Rex placement round trip", () => {
    it.each(["someNewRepo", "my_repo.name", "next.js"])(
        "adds a tab to the Rex session an earlier launch created for %s",
        async (project) => {
            const exec = rexServer();
            const rex = rexManager(exec, { tool: "claude", binary: null });

            const first = await rex.create(spec(project, 1));
            expect(first).toEqual({ ok: true, value: { id: BLOCK, group: humanise(project) } });
            const second = await rex.create(spec(project, 2));

            expect(second).toEqual({ ok: true, value: { id: BLOCK, group: humanise(project) } });
            expect(exec.methods).toEqual(["session.create", "session.new_window"]);
        },
    );
});
