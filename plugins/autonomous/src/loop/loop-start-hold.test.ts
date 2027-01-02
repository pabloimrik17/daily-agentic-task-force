// T6: when `--update-check --apply --json` does not finish within the Bash tool's timeout,
// /autonomous:loop --apply (commands/loop.md step 1) uses ${CLAUDE_PLUGIN_ROOT} as the root and goes
// on to start `--loop --apply` from it, asking nothing. After a reboot that copy is the held
// release (design D8, "Start after a reboot"), and nothing between that start and the first
// iteration asks its pending hold: the loop's own check runs only after the iteration.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { main, type MainDeps as MainDependencies } from "../run.ts";
import type { Step } from "../runner.ts";
import { applyAnswers, fakeClaude, writeCopy } from "../update/fixtures/fake-cache.ts";
import { NOW } from "./test-fixtures.ts";

const QA = { id: "qa-stage", reason: "the QA stage needs its labels created first" };

const DIRS: string[] = [];
afterAll(() => {
    for (const dir of DIRS) {
        rmSync(dir, { recursive: true, force: true });
    }
});

function temporary(prefix: string): string {
    const dir = mkdtempSync(join(tmpdir(), prefix));
    DIRS.push(dir);
    return dir;
}

const unused = (): never => {
    throw new Error("unused");
};
const refused = async () => Promise.resolve({ ok: false as const, error: "unused" });

function checkDependencies(
    overrides: Partial<MainDependencies> & Pick<MainDependencies, "claude" | "copyDir" | "env">,
) {
    const out: string[] = [];
    const err: string[] = [];
    const d: MainDependencies = {
        now: () => NOW,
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
        advice: refused,
        pullRequests: () => unused(),
        context: unused,
        textTrust: unused,
        openspec: refused,
        openspecIn: () => refused,
        git: refused,
        plannotatorIn: () => refused,
        stdout: (t) => out.push(t),
        stderr: (t) => err.push(t),
        wait: async () => Promise.resolve(),
        stopSignal: () => new AbortController().signal,
        signalLoop: () => {},
        ...overrides,
    };
    return { d, out, err };
}

describe("a loop started from a copy with a pending hold", () => {
    it("runs no iteration before a person answers Use", async () => {
        // The session loaded 2.8.0 after a reboot; it is the user-scope install and declares the
        // unaccepted `qa-stage`. The start's update check timed out, so the command starts this copy.
        const home = temporary("autonomous-loop-start-hold-cache-");
        const copy = await writeCopy(home, "2.8.0", [QA]);
        const claude = fakeClaude(await applyAnswers(home, "2.8.0", "2.8.0"));
        const stateDir = temporary("autonomous-loop-start-hold-state-");
        const ran: string[] = [];
        const launch: Step = {
            id: "launch",
            run: async () => {
                ran.push("launch");
                return Promise.resolve({
                    step: "launch",
                    tier: "code",
                    outcome: "advance",
                    reasons: ["launched"],
                    data: null,
                });
            },
            render: () => "[launch]",
        };
        const controller = new AbortController();
        const { d } = checkDependencies({
            claude: claude.exec,
            copyDir: copy,
            steps: [launch],
            env: {
                AUTONOMOUS_CONFIG: join(stateDir, "absent", "config.json"),
                AUTONOMOUS_STATE: stateDir,
                HOME: join(stateDir, "absent-home"),
            },
            wait: async () => {
                controller.abort("received SIGTERM");
                return Promise.resolve();
            },
            stopSignal: () => controller.signal,
        });

        await main(["--loop", "--apply"], d);

        expect(ran).toEqual([]);
    });
});
