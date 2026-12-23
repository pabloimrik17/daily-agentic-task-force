// Task 7.1 of add-loop-update-check: --restart-loop against a real loop process, as
// stop.process.test.ts does for --stop-loop. Checks are turned off, so no real `claude` runs.

import { execFile, spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

import { afterEach, describe, expect, it } from "vitest";

import { config } from "../label-triage/test-fixtures.ts";
import { ACCEPTED_FILE, readDeclaredHolds } from "../update/holds.ts";

const run = promisify(execFile);
const PLUGIN = join(import.meta.dirname, "..", "..");
const RUN = join(PLUGIN, "src", "run.ts");

// Holds the loop lock until a signal ends its wait, then releases it as runLoop does.
const FIXTURE = `
import { acquireLoopLock } from ${JSON.stringify(join(import.meta.dirname, "..", "attempts", "lock.ts"))};
import { sleep, stopOnSignals } from ${JSON.stringify(join(import.meta.dirname, "signals.ts"))};

const held = await acquireLoopLock(process.env.AUTONOMOUS_STATE, process.pid, new Date());
if (!held.ok) {
    throw new Error(held.error);
}
const stop = stopOnSignals();
console.log("holding");
await sleep(60_000, stop);
await held.release();
`;

const cleanup: (() => void)[] = [];

afterEach(() => {
    for (const undo of cleanup.splice(0).reverse()) {
        undo();
    }
});

function tempDir(prefix: string): string {
    const dir = mkdtempSync(join(tmpdir(), prefix));
    cleanup.push(() => {
        rmSync(dir, { recursive: true, force: true });
    });
    return dir;
}

// The state and configuration of one test: checks turned off, and every hold the shipped
// update-holds.json declares already accepted, so a declared hold cannot change the output.
async function environment(): Promise<{ state: string; env: NodeJS.ProcessEnv }> {
    const state = tempDir("autonomous-restart-process-");
    const configPath = join(state, "config.json");
    const base = config();
    writeFileSync(
        configPath,
        JSON.stringify({ ...base, runner: { ...base.runner, updateCheckMinutes: 0 } }),
    );
    const declared = await readDeclaredHolds(PLUGIN);
    writeFileSync(
        join(state, ACCEPTED_FILE),
        JSON.stringify({ accepted: declared.map((hold) => hold.id) }),
    );
    return {
        state,
        env: { ...process.env, AUTONOMOUS_STATE: state, AUTONOMOUS_CONFIG: configPath },
    };
}

async function holdLoop(env: NodeJS.ProcessEnv): Promise<void> {
    const child: ChildProcess = spawn("bun", ["-e", FIXTURE], {
        env,
        stdio: ["ignore", "pipe", "inherit"],
    });
    cleanup.push(() => child.kill("SIGKILL"));
    return new Promise((resolve, reject) => {
        child.once("error", reject);
        child.once("exit", (code) => {
            reject(new Error(`the loop fixture ended with ${code}`));
        });
        child.stdout?.on("data", (chunk: Buffer) => {
            if (chunk.toString().includes("holding")) {
                resolve();
            }
        });
    });
}

describe("--restart-loop against a real loop process", () => {
    it("stops the loop and prints the line that starts it with its recorded flags", async () => {
        const { state, env } = await environment();
        await holdLoop(env);
        writeFileSync(
            join(state, "loop.args.json"),
            JSON.stringify({ args: ["--apply", "--parallel", "3"] }),
        );

        const { stdout } = await run("bun", [RUN, "--restart-loop"], { env });

        expect(stdout).toBe(
            [
                "update check off",
                "loop stopped",
                `start: bun '${RUN}' --loop --apply --parallel 3`,
                "",
            ].join("\n"),
        );
        expect(existsSync(join(state, "loop.lock"))).toBe(false);
    }, 30_000);

    it("says the loop is not running, with code 2, when none is alive", async () => {
        const { env } = await environment();

        const failed = await run("bun", [RUN, "--restart-loop"], { env }).catch(
            (error: unknown) => error as { code: number; stdout: string },
        );

        expect(failed).toMatchObject({
            code: 2,
            stdout: "loop stopped: not running\nstart one with /autonomous:loop --apply\n",
        });
    }, 30_000);
});
