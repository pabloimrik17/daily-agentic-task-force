import { describe, expect, it } from "vitest";

import type { Exec, ExecResult } from "../exec.ts";
import { rexManager } from "./rex.ts";

// Shapes recorded from Rex 1.0.1.
const BLOCK = "block:01a246da-cfd9-77cc-a0b4-d98242775d10";
const LOGIN = { pid: 63_946, name: "login", path: "/usr/bin/login" };
const ZSH = { pid: 63_963, name: "zsh", path: "/bin/zsh", argv0: "-zsh", cwd: "~" };
const RESUMED = {
    pid: 65_671,
    name: "2.1.337",
    path: "~/.local/share/claude/versions/2.1.337",
    invoked_path: "~/.local/bin/claude",
    argv0: "~/.local/bin/claude",
};

// While Rex restores the terminal its login shell holds the foreground; then the agent resumes.
const RESTORING = { last_exit: null, child: LOGIN, foreground: ZSH, home: "~" };
const RESTORED = { last_exit: null, child: LOGIN, foreground: RESUMED, home: "~" };

// The agent resumes between the `process` and the `program_status` reading: `process` reads the
// shell until the agent has reported its status, and the resumed agent from then on.
function resumingBetweenReads(): Exec {
    let hasReported = false;
    const json = (value: unknown): ExecResult => ({ ok: true, stdout: JSON.stringify(value) });
    return async (args: string[]) => {
        const method = args.at(-1);
        if (method === "process") {
            return Promise.resolve(json(hasReported ? RESTORED : RESTORING));
        }
        if (method === "program_status") {
            hasReported = true;
            return Promise.resolve(
                json({
                    records: [
                        {
                            state: "working",
                            app: "claude-code",
                            owner: { pid: RESUMED.pid, name: RESUMED.name },
                        },
                    ],
                }),
            );
        }
        return Promise.resolve(json({ records: [] }));
    };
}

describe("Rex observation across a restore", () => {
    it("reads a resumed agent that reports working as open and busy, not exited", async () => {
        const rex = rexManager(resumingBetweenReads(), { tool: "claude", binary: null });

        expect(await rex.observe(BLOCK)).toMatchObject({
            ok: true,
            value: { state: "open", status: "working", busy: true },
        });
    });
});
