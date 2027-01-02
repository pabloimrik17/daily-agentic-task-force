// Repro of A2: a task loop's restart that starts it again on its recorded copy must read the
// holds this machine accepted from the state directory, where accepting a hold writes them,
// not from the task loop's directory (design D2 of add-task-loop; spec autonomous-loop,
// "A restart whose check read no install").

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { config } from "../label-triage/test-fixtures.ts";
import { main, type MainDeps as MainDependencies } from "../run.ts";
import { fakeClaude, writeCopy } from "../update/fixtures/fake-cache.ts";
import { ACCEPTED_FILE, HOLDS_FILE } from "../update/holds.ts";
import { taskLoopDir } from "./task-loops.ts";
import { NOW } from "./test-fixtures.ts";

const DIRS: string[] = [];
afterAll(() => {
    for (const dir of DIRS) {
        rmSync(dir, { recursive: true, force: true });
    }
});

function temporary(): string {
    const dir = mkdtempSync(join(tmpdir(), "autonomous-repro-a2-"));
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

describe("--restart-loop --task on a copy whose hold this machine accepted", () => {
    it("reads the acceptance from the state directory and prints the start line", async () => {
        const home = temporary();
        const session = await writeCopy(home, "2.7.0");
        const loopCopy = await writeCopy(home, "2.8.0");
        writeFileSync(
            join(loopCopy, HOLDS_FILE),
            JSON.stringify({ holds: [{ id: "foo", reason: "foo needs a person" }] }),
        );

        const stateDir = temporary();
        writeFileSync(join(stateDir, ACCEPTED_FILE), JSON.stringify({ accepted: ["foo"] }));
        const dir = taskLoopDir(stateDir, { source: "linear", id: "DOT-120" });
        mkdirSync(dir, { recursive: true });
        const lock = join(dir, "loop.lock");
        writeFileSync(lock, JSON.stringify({ pid: process.pid, startedAt: NOW.toISOString() }));
        writeFileSync(
            join(dir, "loop.args.json"),
            `${JSON.stringify({ args: ["--apply", "--task", "linear:DOT-120"], root: loopCopy })}\n`,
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
                rmSync(lock, { force: true });
            },
        });

        const code = await main(["--restart-loop", "--task", "linear:DOT-120"], d);

        expect(out).toContain("loop stopped");
        expect(out).not.toContain(
            "loop restart: waiting for you; the loop stopped and nothing started",
        );
        expect(out.find((line) => line.startsWith("start: "))).toMatch(/--task/);
        expect(code).toBe(0);
    });
});
