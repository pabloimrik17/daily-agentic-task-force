// QA finding F2 of report-loop-activity: a loop whose standard output is a closed pipe (`run.ts
// --loop --apply | head -1`) must still end with code 0 when a person stops it (autonomous-loop
// spec), as the loop did before it wrote its notices to the standard output. Limits of 0 and no
// source enabled: every iteration ends at capacity, so no tracker or CLI is called.

import { execFile, spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

import { afterEach, describe, expect, it } from "vitest";

import { config } from "../label-triage/test-fixtures.ts";
import { ACCEPTED_FILE, readDeclaredHolds } from "../update/holds.ts";

const run = promisify(execFile);
const PLUGIN = join(import.meta.dirname, "..", "..");
const RUN = join(PLUGIN, "src", "run.ts");

const cleanup: (() => void)[] = [];

afterEach(() => {
    for (const undo of cleanup.splice(0).reverse()) {
        undo();
    }
});

// The state and configuration of the loop: checks off, no slot, no source, every declared hold
// accepted.
async function environment(): Promise<{ state: string; env: NodeJS.ProcessEnv }> {
    const state = mkdtempSync(join(tmpdir(), "autonomous-closed-stdout-"));
    cleanup.push(() => {
        rmSync(state, { recursive: true, force: true });
    });
    const configPath = join(state, "config.json");
    const base = config();
    writeFileSync(
        configPath,
        JSON.stringify({
            ...base,
            sources: {
                linear: { enabled: false, scope: "personal" },
                beads: { enabled: false, directory: state },
                github: { enabled: false, repos: [] },
            },
            runner: { ...base.runner, grills: 0, parallel: 0, merges: 0, updateCheckMinutes: 0 },
        }),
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

async function untilSummary(state: string): Promise<void> {
    const notices = join(state, "loop.notices");
    for (let tries = 0; tries < 200; tries += 1) {
        if (existsSync(notices) && readFileSync(notices, "utf8").includes(" · next ")) {
            return;
        }
        await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error("the loop wrote no summary line");
}

describe("a loop whose standard output is closed", () => {
    it("ends with code 0 and no error when a person stops it", async () => {
        const { state, env } = await environment();
        const child = spawn("bun", [RUN, "--loop", "--apply", "--interval", "1"], {
            env,
            stdio: ["ignore", "pipe", "pipe"],
        });
        cleanup.push(() => child.kill("SIGKILL"));
        const exited = new Promise<number | null>((resolve) => child.once("exit", resolve));
        let stderr = "";
        child.stderr.on("data", (chunk: Buffer) => {
            stderr += chunk.toString();
        });
        // The reader goes away, as `head -1` does once it has its line.
        child.stdout.destroy();

        await untilSummary(state);
        await run("bun", [RUN, "--stop-loop"], { env });

        expect({ code: await exited, stderr }).toEqual({ code: 0, stderr: "" });
        expect(readFileSync(join(state, "loop.notices"), "utf8")).toMatch(
            /■ loop stopped: received SIGTERM\n$/,
        );
    }, 60_000);
});
