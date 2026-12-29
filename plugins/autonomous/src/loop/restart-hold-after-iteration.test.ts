// Spec autonomous-loop, "Restarting the loop", and DOT-182's acceptance criterion that a pending
// update hold is never passed without a person's Use answer. A restart asked while an iteration
// holds the run lock must either ask the hold before anything stops, or, when the hold is found
// only after the stop, leave the loop running on the version it ran, never stopped.
//
// (1) --update-check, the step the commands run first, waits for the run lock through deps.wait
//     instead of skipping at once, so it settles and carries the installed copy's hold question.
// (2) A restart whose check after the stop meets a pending hold starts the loop again on the copy
//     it ran from, which the loop records in loop.args.json with its arguments.

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { config } from "../label-triage/test-fixtures.ts";
import { main, type MainDeps as MainDependencies } from "../run.ts";
import type { Step } from "../runner.ts";
import { applyAnswers, copyPath, fakeClaude, writeCopy } from "../update/fixtures/fake-cache.ts";
import { NOW } from "./test-fixtures.ts";
import { fakeForges } from "../pull-request/test-fixtures.ts";

const QA = { id: "qa-stage", reason: "the QA stage needs its labels created first" };

const DIRS: string[] = [];
afterAll(() => {
    for (const dir of DIRS) {
        rmSync(dir, { recursive: true, force: true });
    }
});

function temporary(): string {
    const dir = mkdtempSync(join(tmpdir(), "autonomous-restart-hold-"));
    DIRS.push(dir);
    return dir;
}

const unused = (): never => {
    throw new Error("unused");
};
const refused = async () => Promise.resolve({ ok: false as const, error: "unused" });

function mainDependencies(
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
        forges: () => fakeForges(unused),
        context: unused,
        openspec: refused,
        openspecIn: () => refused,
        git: refused,
        plannotatorIn: () => refused,
        stdout: (t) => out.push(t),
        stderr: (t) => err.push(t),
        wait: async () => Promise.resolve(),
        stopSignal: () => new AbortController().signal,
        signalLoop: () => {
            throw new Error("no signal was expected");
        },
        ...overrides,
    };
    return { d, out, err };
}

function isolatedEnv(stateDir: string): Record<string, string> {
    return {
        AUTONOMOUS_CONFIG: join(temporary(), "absent", "config.json"),
        AUTONOMOUS_STATE: stateDir,
        HOME: join(temporary(), "absent-home"),
    };
}

const owner = () => JSON.stringify({ pid: process.pid, startedAt: NOW.toISOString() });

// A restart asked while an iteration holds the run lock. The session's copy, which runs
// --restart-loop, is 2.6.0; the installed 2.8.0 declares a hold nobody accepted, found only after
// the stop. `record` is the version of the copy the loop recorded in loop.args.json, or null for
// no root; `recordedHolds` are the holds that copy declares.
async function restartAfterIteration(options: {
    record: string | null;
    recordedHolds?: { id: string; reason: string }[];
}) {
    const home = temporary();
    const session = await writeCopy(home, "2.6.0");
    const loopCopy =
        options.record === null
            ? null
            : await writeCopy(home, options.record, options.recordedHolds);
    await writeCopy(home, "2.8.0", [QA]);
    const claude = fakeClaude(await applyAnswers(home, "2.8.0", "2.8.0"));

    const stateDir = temporary();
    const loopLock = join(stateDir, "loop.lock");
    const runLock = join(stateDir, "run.lock");
    writeFileSync(loopLock, owner());
    writeFileSync(runLock, owner()); // the loop's iteration holds the run lock
    writeFileSync(
        join(stateDir, "loop.args.json"),
        `${JSON.stringify({ args: ["--apply", "--parallel", "3"], ...(loopCopy !== null && { root: loopCopy }) })}\n`,
    );
    const signals: number[] = [];
    const { d, out } = mainDependencies({
        claude: claude.exec,
        copyDir: session,
        env: isolatedEnv(stateDir),
        // The loop finishes its iteration and ends, releasing both of its locks.
        signalLoop: (pid) => {
            signals.push(pid);
            rmSync(runLock, { force: true });
            rmSync(loopLock, { force: true });
        },
    });

    const code = await main(["--restart-loop"], d);
    return { home, code, out, signals };
}

describe("a restart asked while an iteration holds the run lock", () => {
    it("--update-check waits for the iteration to end and asks the installed copy's hold", async () => {
        // The session's copy runs 2.7.0 and declares no hold; the installed 2.8.0 declares one.
        const home = temporary();
        const session = await writeCopy(home, "2.7.0");
        await writeCopy(home, "2.8.0", [QA]);
        const claude = fakeClaude(await applyAnswers(home, "2.8.0", "2.8.0"));

        const stateDir = temporary();
        const runLock = join(stateDir, "run.lock");
        writeFileSync(runLock, owner()); // the loop's iteration holds the run lock
        let waits = 0;
        const { d, out } = mainDependencies({
            claude: claude.exec,
            copyDir: session,
            env: isolatedEnv(stateDir),
            // The iteration ends after a few polls and releases the run lock.
            wait: async () => {
                waits += 1;
                if (waits === 3) {
                    rmSync(runLock, { force: true });
                }
                return Promise.resolve();
            },
        });

        expect(await main(["--update-check", "--apply", "--json"], d)).toBe(0);

        const document = JSON.parse(out[0]!) as Record<string, unknown>;
        expect(document.line).not.toMatch(/^update check skipped/);
        expect(document.outcome).not.toBe("skipped");
        expect(document.holds).toEqual([QA]);
        expect(document.question).toMatchObject({
            header: "Update",
            options: [
                { label: "Use 2.8.0", value: QA.id },
                { label: "Later", value: null },
            ],
        });
    });

    it("--restart-loop starts the loop again on its recorded copy when the hold is found after the stop", async () => {
        const { home, code, out, signals } = await restartAfterIteration({ record: "2.7.0" });

        expect(signals).toEqual([process.pid]);
        expect(out.some((line) => line.includes(`waits for you: ${QA.reason}`))).toBe(true);
        expect(out.some((line) => line.includes("nothing started"))).toBe(false);
        expect(out.find((line) => line.startsWith("start: "))).toBe(
            `start: bun '${join(copyPath(home, "2.7.0"), "src", "run.ts")}' --loop --apply --parallel 3`,
        );
        expect(code).toBe(0);
    });

    it("--restart-loop starts nothing when the recorded copy declares a pending hold too", async () => {
        const { out, code } = await restartAfterIteration({ record: "2.7.0", recordedHolds: [QA] });

        expect(out).toContain(
            "loop restart: waiting for you; the loop stopped and nothing started",
        );
        expect(out.some((line) => line.startsWith("start: "))).toBe(false);
        expect(code).toBe(2);
    });

    it("--restart-loop starts the loop again on the restarting copy when no copy was recorded", async () => {
        const { home, out, code } = await restartAfterIteration({ record: null });

        expect(out.some((line) => line.includes("nothing started"))).toBe(false);
        expect(out.find((line) => line.startsWith("start: "))).toBe(
            `start: bun '${join(copyPath(home, "2.6.0"), "src", "run.ts")}' --loop --apply --parallel 3`,
        );
        expect(code).toBe(0);
    });

    it("a loop started with --loop --apply records its own plugin directory with its arguments", async () => {
        const home = temporary();
        const copy = await writeCopy(home, "2.7.0");
        const stateDir = temporary();
        const configFile = join(temporary(), "config.json");
        const base = config();
        writeFileSync(
            configFile,
            JSON.stringify({ ...base, runner: { ...base.runner, updateCheckMinutes: 0 } }),
        );
        const step: Step = {
            id: "fake",
            run: async () =>
                Promise.resolve({
                    step: "fake",
                    tier: "code",
                    outcome: "advance",
                    reasons: [],
                    data: null,
                }),
            render: (result) => `[fake] ${result.outcome}`,
        };
        const controller = new AbortController();
        let recorded: unknown = null;
        const { d } = mainDependencies({
            claude: fakeClaude({}).exec,
            copyDir: copy,
            env: { ...isolatedEnv(stateDir), AUTONOMOUS_CONFIG: configFile },
            steps: [step],
            stopSignal: () => controller.signal,
            // One iteration, then the loop is asked to stop while it waits.
            wait: async () => {
                recorded = JSON.parse(readFileSync(join(stateDir, "loop.args.json"), "utf8"));
                controller.abort("received SIGTERM");
                return Promise.resolve();
            },
        });

        expect(await main(["--loop", "--apply", "--parallel", "3"], d)).toBe(0);

        expect(recorded).toEqual({ args: ["--apply", "--parallel", "3"], root: copy });
    });
});
