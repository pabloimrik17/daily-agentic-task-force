// T5: /autonomous:loop --apply and /autonomous:loop-restart run `--update-check --apply --json` with
// the Bash tool's timeout set to 600000 (commands/loop.md step 1). The mode waits up to 8 minutes
// for the run lock (design D5) and then makes its `claude plugin` calls. One deadline bounds the
// whole mode: each call gets the time left as its timeout, and when no time is left to install,
// the check does not install and shows the holds. Its worst case must fit within the Bash
// timeout, or the tool kills it, possibly in the middle of `claude plugin update`.

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { CLI_TIMEOUT_MS, type Exec } from "./exec.ts";
import { NOW } from "./loop/test-fixtures.ts";
import { main, type MainDeps as MainDependencies } from "./run.ts";
import { applyAnswers, fakeClaude, writeCopy } from "./update/fixtures/fake-cache.ts";
import { UPDATE_SCHEMA, type UpdateCheck } from "./update/types.ts";

const BASH_TIMEOUT_MS = 600_000;
const LOCK_WAIT_MS = 8 * 60_000;
const HOLD = { id: "state-v2", reason: "2.7.0 rewrites the attempt files" };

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
        stderr: () => {},
        wait: async () => Promise.resolve(),
        stopSignal: () => new AbortController().signal,
        signalLoop: () => {},
        ...overrides,
    };
    return { d, out };
}

describe("--update-check within the Bash tool's timeout", () => {
    it("prints its check within 600 s when the run lock frees at the end of its wait and every CLI call runs to its timeout", async () => {
        const home = temporary("autonomous-update-deadline-cache-");
        // The installed copy, which runs, declares a hold this machine has not accepted.
        const copy = await writeCopy(home, "2.7.0", [HOLD]);
        await writeCopy(home, "2.8.0");
        const claude = fakeClaude(await applyAnswers(home, "2.7.0", "2.8.0"));
        const stateDir = temporary("autonomous-update-deadline-state-");
        const runLock = join(stateDir, "run.lock");
        // A live owner, an iteration of the loop, holds the run lock.
        writeFileSync(runLock, JSON.stringify({ pid: process.pid, startedAt: NOW.toISOString() }));

        // One fake clock, driven by the waits and by the CLI calls.
        let elapsed = 0;
        let printedAt: number | null = null;
        // The current code's shared timeout: each call runs to CLI_TIMEOUT_MS.
        const sharedTimeout: Exec = async (args) => {
            elapsed += CLI_TIMEOUT_MS;
            return claude.exec(args);
        };
        // Each call runs for the whole timeout it is given: the worst case.
        const claudeWithin =
            (timeoutMs: number): Exec =>
            async (args) => {
                elapsed += Math.max(0, timeoutMs);
                return claude.exec(args);
            };
        const { d, out } = checkDependencies({
            claude: sharedTimeout,
            copyDir: copy,
            env: {
                AUTONOMOUS_CONFIG: join(stateDir, "absent", "config.json"),
                AUTONOMOUS_STATE: stateDir,
                HOME: join(stateDir, "absent-home"),
            },
            now: () => new Date(NOW.getTime() + elapsed),
            stdout: (t) => {
                printedAt ??= elapsed;
                out.push(t);
            },
            // The iteration ends, and frees the run lock, just before the 8-minute wait runs out.
            wait: async (ms) => {
                elapsed += ms;
                if (elapsed >= LOCK_WAIT_MS - 250) {
                    rmSync(runLock, { force: true });
                }
                return Promise.resolve();
            },
        });
        const dependencies = Object.assign(d, { claudeWithin });

        expect(await main(["--update-check", "--apply", "--json"], dependencies)).toBe(0);

        expect(printedAt).not.toBeNull();
        expect(printedAt).toBeLessThanOrEqual(BASH_TIMEOUT_MS);
        expect(elapsed).toBeLessThanOrEqual(BASH_TIMEOUT_MS);

        const check = JSON.parse(out[0]!) as UpdateCheck;
        expect(check.schema).toBe(UPDATE_SCHEMA);
        if (check.outcome !== "installed") {
            expect(check.holds).toEqual([HOLD]);
        }
    }, 30_000);
});
