// Spec autonomous-loop, "The restart's start line" and "Restarting the loop", scenario
// "Iteration in progress": a restart asked while an iteration holds the run lock still starts
// the loop from the installed copy, never from the restarting copy's own older version.

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { main, type MainDeps as MainDependencies } from "../run.ts";
import { applyAnswers, copyPath, fakeClaude, writeCopy } from "../update/fixtures/fake-cache.ts";
import { NOW } from "./test-fixtures.ts";

const DIRS: string[] = [];
afterAll(() => {
    for (const dir of DIRS) {
        rmSync(dir, { recursive: true, force: true });
    }
});

function temporary(): string {
    const dir = mkdtempSync(join(tmpdir(), "autonomous-restart-run-lock-"));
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

describe("--restart-loop during an iteration", () => {
    it("starts the loop from the installed copy although the iteration held the run lock", async () => {
        // The session's copy, which runs --restart-loop, is 2.7.0; the user-scope install and the
        // running loop are 2.8.0.
        const home = temporary();
        const session = await writeCopy(home, "2.7.0");
        await writeCopy(home, "2.8.0");
        const claude = fakeClaude(await applyAnswers(home, "2.8.0", "2.8.0"));

        const stateDir = temporary();
        const loopLock = join(stateDir, "loop.lock");
        const runLock = join(stateDir, "run.lock");
        const owner = JSON.stringify({ pid: process.pid, startedAt: NOW.toISOString() });
        writeFileSync(loopLock, owner);
        writeFileSync(runLock, owner); // the loop's iteration holds the run lock
        const signals: number[] = [];
        const { d, out } = restartDependencies({
            claude: claude.exec,
            copyDir: session,
            env: {
                AUTONOMOUS_CONFIG: join(temporary(), "absent", "config.json"),
                AUTONOMOUS_STATE: stateDir,
                HOME: join(temporary(), "absent-home"),
            },
            // The loop finishes its iteration and ends, releasing both of its locks.
            signalLoop: (pid) => {
                signals.push(pid);
                rmSync(runLock, { force: true });
                rmSync(loopLock, { force: true });
            },
        });

        const code = await main(["--restart-loop"], d);

        expect(signals).toEqual([process.pid]);
        expect(out.find((line) => line.startsWith("start: "))).toBe(
            `start: bun '${join(copyPath(home, "2.8.0"), "src", "run.ts")}' --loop --apply`,
        );
        expect(code).toBe(0);
    });
});
