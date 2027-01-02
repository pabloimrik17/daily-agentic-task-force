// Refutation of code-review-3: a restart whose update check read no other installed version (off,
// skipped or failed before the install was read) must not move the loop onto the restarting
// session's own copy when the loop recorded the copy it runs from (design D10).

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { config } from "../label-triage/test-fixtures.ts";
import { main, type MainDeps as MainDependencies } from "../run.ts";
import { copyPath, fakeClaude, writeCopy } from "../update/fixtures/fake-cache.ts";
import { NOW } from "./test-fixtures.ts";

const DIRS: string[] = [];
afterAll(() => {
    for (const dir of DIRS) {
        rmSync(dir, { recursive: true, force: true });
    }
});

function temporary(): string {
    const dir = mkdtempSync(join(tmpdir(), "autonomous-restart-root-fallback-"));
    DIRS.push(dir);
    return dir;
}

const unused = (): never => {
    throw new Error("unused");
};
const refused = async () => Promise.resolve({ ok: false as const, error: "unused" });

function restartDependencies(
    overrides: Pick<MainDependencies, "claude" | "copyDir" | "env" | "signalLoop">,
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
        ...overrides,
    };
    return { d, out, err };
}

describe("--restart-loop whose check read no other installed version", () => {
    it("starts the loop again on the copy it recorded, not on the session's older copy", async () => {
        // The session that runs the restart still loads 2.7.0; the loop was started on the
        // installed 2.8.0 and recorded it. Update checks are then turned off.
        const home = temporary();
        const session = await writeCopy(home, "2.7.0");
        const loopCopy = await writeCopy(home, "2.8.0");

        const stateDir = temporary();
        const loopLock = join(stateDir, "loop.lock");
        writeFileSync(loopLock, JSON.stringify({ pid: process.pid, startedAt: NOW.toISOString() }));
        writeFileSync(
            join(stateDir, "loop.args.json"),
            `${JSON.stringify({ args: ["--apply", "--parallel", "3"], root: loopCopy })}\n`,
        );
        const configFile = join(temporary(), "config.json");
        const base = config();
        writeFileSync(
            configFile,
            JSON.stringify({ ...base, runner: { ...base.runner, updateCheckMinutes: 0 } }),
        );
        const { d, out } = restartDependencies({
            claude: fakeClaude({}).exec,
            copyDir: session,
            env: {
                AUTONOMOUS_CONFIG: configFile,
                AUTONOMOUS_STATE: stateDir,
                HOME: join(temporary(), "absent-home"),
            },
            signalLoop: () => {
                rmSync(loopLock, { force: true });
            },
        });

        const code = await main(["--restart-loop", "--parallel", "1"], d);

        expect(out).toContain("update check off");
        expect(out.find((line) => line.startsWith("start: "))).toBe(
            `start: bun '${join(copyPath(home, "2.8.0"), "src", "run.ts")}' --loop --apply --parallel 1`,
        );
        expect(code).toBe(0);
    });
});
