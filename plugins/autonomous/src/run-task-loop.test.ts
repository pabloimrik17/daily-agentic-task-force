import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { launchStep } from "./attempts/launch.ts";
import { reconcileStep } from "./attempts/reconcile.ts";
import type { AttemptId, AttemptRecord, TaskRef } from "./attempts/record.ts";
import { RESULT_SCHEMA } from "./attempts/result.ts";
import { attemptDir, resultPath, writeRecord } from "./attempts/state.ts";
import {
    fakeSessions,
    fakeWorkspace,
    LOCK_POLL_MS,
    lockClock,
    record,
    resolverOf,
    tempState as temporaryState,
} from "./attempts/test-fixtures.ts";
import { capacityStep } from "./capacity/step.ts";
import type { AutonomousConfig } from "./config.ts";
import type { ContextReader } from "./context/types.ts";
import { labelTriageStep } from "./label-triage/step.ts";
import { config, task, trackers } from "./label-triage/test-fixtures.ts";
import type { TriageQuestionsReport } from "./label-triage/questions-mode.ts";
import { fakeBeadsSync } from "./label-triage/sync-fixtures.ts";
import type { PullResult } from "./label-triage/trackers/beads-sync.ts";
import type { Trackers } from "./label-triage/trackers/tracker.ts";
import { readLoopArgs, writeLoopArgs } from "./loop/files.ts";
import { taskLoopDir } from "./loop/task-loops.ts";
import {
    afterStart,
    attempt,
    DEAD,
    launched,
    launchWaited,
    NOW,
    reconciled,
} from "./loop/test-fixtures.ts";
import { localeFromEnv, timeFormatter } from "./loop/time.ts";
import type { PullRequests } from "./pull-request/port.ts";
import type { QuotaResource, QuotaSource } from "./quota-gate/source.ts";
import type { RunReport } from "./report.ts";
import { main, type MainDeps as MainDependencies } from "./run.ts";
import type { RunContext, Step, StepOutcome, StepResult } from "./runner.ts";
import { renderMarker } from "./publish/markers.ts";
import { ALL_PASSED, comment, thread } from "./review-bots/test-fixtures.ts";
import {
    fakeChezmoi,
    fakePullRequests,
    fakeReader,
    workTask,
    type PullRequestFacts,
} from "./select/test-fixtures.ts";
import type { WorkTask } from "./select/types.ts";
import type { Observed } from "./sessions/manager.ts";
import type { SessionManagerName } from "./sessions/names.ts";
import { implementStage } from "./stages/implement/stage.ts";
import { wrapUpStage } from "./stages/wrap-up/stage.ts";
import { applyAnswers, copyPath, fakeClaude, writeCopy } from "./update/fixtures/fake-cache.ts";

// The task loop mode of run.ts (spec task-loop; design D1, D2, D6, D10 of add-task-loop): a task
// loop is the loop's driver over the supplied-task pass, with its files in its own directory.

const TASK = "linear:DOT-120";
const REF = { source: "linear" as const, id: "DOT-120" };

const DIRS: string[] = [];
afterAll(() => {
    for (const dir of DIRS) {
        rmSync(dir, { recursive: true, force: true });
    }
});

afterEach(() => {
    vi.restoreAllMocks();
});

function state(): string {
    const dir = temporaryState();
    DIRS.push(dir);
    return dir;
}

// The copy that runs, current and holding nothing, so no start is held.
let COPY = "";
// A workspace root holding the repository a Linear task of the Dotfiles project infers.
let ROOT = "";
beforeAll(async () => {
    const home = state();
    await writeCopy(home, "2.7.0");
    COPY = copyPath(home, "2.7.0");
    ROOT = state();
    mkdirSync(join(ROOT, "dotfiles", ".git"), { recursive: true });
});

// The update checks turned off, so no test reaches the plugin cache through `claude`.
function configFile(runner: Partial<AutonomousConfig["runner"]> = {}): string {
    const base = config();
    const path = join(state(), "config.json");
    const settings: AutonomousConfig = {
        ...base,
        workspace: { root: ROOT },
        runner: { ...base.runner, updateCheckMinutes: 0, ...runner },
    };
    writeFileSync(path, JSON.stringify(settings));
    return path;
}

const unexpected = (name: string) => () => {
    throw new Error(`${name} was not expected`);
};
const failing = async () => Promise.resolve({ ok: false as const, error: "unused" });
const inertContext: ContextReader = { source: "linear", read: failing };
const inertPullRequests = new Proxy({} as PullRequests, { get: () => failing });

// What the task loop modes reach; every other member throws or fails when called.
function dependencies(stateDir: string, overrides: Partial<MainDependencies> = {}) {
    const out: string[] = [];
    const err: string[] = [];
    const d: MainDependencies = {
        now: () => NOW,
        env: { AUTONOMOUS_STATE: stateDir, AUTONOMOUS_CONFIG: configFile() },
        quota: { read: failing },
        login: failing,
        trackers: unexpected("trackers"),
        judgement: failing,
        chezmoi: fakeChezmoi({ machineType: "personal" }, []),
        work: unexpected("work"),
        selection: failing,
        sessions: unexpected("sessions"),
        workspace: unexpected("workspace"),
        naming: failing,
        advice: failing,
        // Launch builds the stage's readers before its prerequisites, so these are inert.
        pullRequests: () => inertPullRequests,
        context: () => ({ beads: inertContext, github: inertContext, linear: inertContext }),
        openspec: failing,
        openspecIn: () => failing,
        git: failing,
        plannotatorIn: () => failing,
        stdout: (text) => out.push(text),
        stderr: (text) => err.push(text),
        wait: async () => Promise.reject(new Error("wait was not expected")),
        stopSignal: () => new AbortController().signal,
        signalLoop: unexpected("signalLoop"),
        claude: failing,
        copyDir: COPY,
        ...overrides,
    };
    return { d, out, err };
}

// Stops the loop in the wait that follows its `iterations`-th iteration.
function looped(iterations: number, onWait: (n: number) => Promise<void> = async () => {}) {
    const controller = new AbortController();
    const waits: number[] = [];
    return {
        waits,
        overrides: {
            wait: async (ms: number) => {
                waits.push(ms);
                await onWait(waits.length);
                if (waits.length >= iterations) {
                    controller.abort("received SIGTERM");
                }
            },
            stopSignal: () => controller.signal,
        },
    };
}

const LOCKED_AT = "2026-11-14T08:59:00.000Z";

// The run lock, held by the loop in this live process.
function holdRunLock(stateDir: string): void {
    writeFileSync(
        join(stateDir, "run.lock"),
        JSON.stringify({ pid: process.pid, startedAt: LOCKED_AT, holder: "the loop" }),
    );
}

// The polls of the run lock move the clock, and `onPoll` hears the time they waited; every other
// wait is the loop's own.
function polling(interval: MainDependencies["wait"], onPoll?: (elapsedMs: number) => void) {
    const clock = lockClock(NOW, onPoll);
    return {
        elapsed: clock.elapsed,
        overrides: {
            now: clock.now,
            wait: async (ms: number) => (ms === LOCK_POLL_MS ? clock.wait(ms) : interval(ms)),
        },
    };
}

// A step that records its id and the context of each run it is given.
function probe(
    id: string,
    ran: string[],
    seen: RunContext[] = [],
    outcome: StepOutcome = "advance",
): Step {
    return {
        id,
        run: async (ctx) => {
            ran.push(id);
            seen.push(ctx);
            return Promise.resolve({ step: id, tier: "code", outcome, reasons: [id], data: null });
        },
        render: (result) => `[${id}] ${result.outcome}`,
    };
}

function fixed(result: StepResult): Step {
    return {
        id: result.step,
        run: async () => Promise.resolve(result),
        render: () => `[${result.step}]`,
    };
}

const loopDirOf = (stateDir: string, ref: TaskRef = REF) => taskLoopDir(stateDir, ref);
const read = (dir: string, name: string) => readFileSync(join(dir, name), "utf8");
const allNotices = (dir: string) => read(dir, "loop.notices").split("\n").filter(Boolean);
// What the iterations record: the lines after the start line, without the first iteration's step
// lines, which "Task loop started" reads.
const notices = (dir: string) =>
    afterStart(allNotices(dir)).filter((line) => !line.startsWith(`${clock(0)} ⋯ `));

// The loop formats in the machine's zone and the runtime's locale, as the test does from NOW.
const clock = (minutes: number) =>
    timeFormatter(localeFromEnv({}))(new Date(NOW.getTime() + minutes * 60_000));

// The waiting line of an iteration that found the lock of `holdRunLock`.
const WAITING = `${clock(1)} ⋯ busy: run lock held by the loop since ${clock(-1)} · waiting until ${clock(5)}`;

// A loop lock owned by `pid`, with the arguments its loop recorded.
function lockOf(
    dir: string,
    pid: number,
    args?: string[],
    startedAt = "2026-11-14T08:00:00.000Z",
): void {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "loop.lock"), JSON.stringify({ pid, startedAt }));
    if (args !== undefined) {
        writeFileSync(join(dir, "loop.args.json"), JSON.stringify({ args }));
    }
}

// The loop's own files in the state directory: a live owner other than this process.
const LOOP_FILES = ["loop.lock", "loop.args.json"];

describe("main --loop --task: starting a task loop", () => {
    it("Task loop started: iterates the supplied-task steps against the shared state, its files in its own directory", async () => {
        const stateDir = state();
        const seen: RunContext[] = [];
        const log: string[] = [];
        const steps = [
            "reconcile",
            "capacity",
            "quota-gate",
            "select",
            "launch",
            "label-triage",
        ].map((id) => probe(id, log, seen));
        const loop = looped(2);
        const { d, out, err } = dependencies(stateDir, { steps, ...loop.overrides });

        expect(await main(["--loop", "--apply", "--task", TASK, "--interval", "5"], d)).toBe(0);

        const start = `${clock(0)} ▷ loop started · first iteration running`;
        const stepLines = [
            `${clock(0)} ⋯ reconcile · 0 open attempts`,
            `${clock(0)} ⋯ capacity`,
            `${clock(0)} ⋯ quota-gate`,
            `${clock(0)} ⋯ launch ${TASK}`,
        ];
        const summary = `${clock(0)} ⏸ nothing to launch: launch: launch · next ${clock(5)}`;
        const stop = `${clock(0)} ■ loop stopped: received SIGTERM`;
        expect(out).toEqual([start, ...stepLines, summary, ...stepLines, summary, stop]);
        expect(err).toEqual([]);
        expect(log).toEqual([
            "reconcile",
            "capacity",
            "quota-gate",
            "launch",
            "reconcile",
            "capacity",
            "quota-gate",
            "launch",
        ]);
        expect(loop.waits).toEqual([300_000, 300_000]);
        const [ctx] = seen;
        expect(ctx?.io.state).toBe(stateDir);
        expect(ctx?.args).toMatchObject({ loop: true, apply: true, task: REF, noHandoff: true });
        const dir = loopDirOf(stateDir);
        expect(await readLoopArgs(dir)).toEqual(["--apply", "--task", TASK, "--interval", "5"]);
        expect(read(dir, "loop.log").split("autonomous run — started ")).toHaveLength(3);
        expect(allNotices(dir)).toEqual([start, ...stepLines, summary, summary, stop]);
        expect(existsSync(join(dir, "loop.lock"))).toBe(false);
        expect(readdirSync(stateDir)).toEqual(["task-loops"]);
    });

    it("runs no triage after a launch that waits", async () => {
        const stateDir = state();
        const log: string[] = [];
        const triage = { ...probe("label-triage", log), runsDespite: labelTriageStep.runsDespite };
        const { d } = dependencies(stateDir, {
            steps: [probe("reconcile", log), probe("launch", log, [], "wait"), triage],
            ...looped(1).overrides,
        });

        expect(await main(["--loop", "--apply", "--task", TASK], d)).toBe(0);

        expect(log).toEqual(["reconcile", "launch"]);
    });

    it("Dry iteration of a task loop: runs the supplied-task pass once, prints it, writes nothing and takes no loop lock", async () => {
        const stateDir = state();
        const seen: RunContext[] = [];
        const { d, out, err } = dependencies(stateDir, {
            steps: [
                probe("reconcile", [], seen),
                probe("select", [], seen),
                probe("launch", [], seen, "wait"),
            ],
            stopSignal: unexpected("a stop signal"),
        });

        expect(await main(["--loop", "--task", TASK], d)).toBe(2);

        expect(seen.map((ctx) => ctx.args)).toEqual([
            expect.objectContaining({ loop: true, apply: false, task: REF }),
            expect.objectContaining({ loop: true, apply: false, task: REF }),
        ]);
        expect(seen[0]?.io.state).toBe(stateDir);
        expect(err).toEqual([]);
        expect(out).toHaveLength(1);
        expect(out[0]).toContain("[launch] wait");
        expect(out[0]).not.toMatch(/[▷⋯]/);
        expect(readdirSync(stateDir)).toEqual([]);
    });
});

describe("main --loop --task: what a task loop shares with the loop", () => {
    it("Summary line of a launch: ▶ launched, the stage's emoji, the stage, the task and the next time", async () => {
        const stateDir = state();
        const start = launched("implement", "DOT-120", "AFK");
        const data = {
            ...(start.data as object),
            task: { ...REF, title: "Task" },
            attempt: { id: "linear:DOT-120:implement:1", state: "started", session: null },
        };
        const loop = looped(1);
        const { d } = dependencies(stateDir, {
            steps: [fixed({ ...start, data })],
            ...loop.overrides,
        });

        expect(await main(["--loop", "--apply", "--task", TASK], d)).toBe(0);

        expect(notices(loopDirOf(stateDir))[0]).toBe(
            `${clock(0)} ▶ launched 🌴${implementStage.emoji} implement ${TASK} · next ${clock(10)}`,
        );
    });

    it("A run lock held for 5 minutes: not evaluable, the next iteration a minute later, and the summary line says so", async () => {
        const stateDir = state();
        holdRunLock(stateDir);
        const log: string[] = [];
        // The lock is freed during the wait that follows the refusal, so the second iteration runs.
        const loop = looped(2, async (n) => {
            if (n === 1) {
                rmSync(join(stateDir, "run.lock"));
            }
            return Promise.resolve();
        });
        const time = polling(loop.overrides.wait);
        const { d } = dependencies(stateDir, {
            steps: [probe("reconcile", log)],
            ...loop.overrides,
            ...time.overrides,
        });

        expect(await main(["--loop", "--apply", "--task", TASK], d)).toBe(0);

        expect(time.elapsed()).toBe(300_000);
        expect(loop.waits).toEqual([60_000, 600_000]);
        expect(log).toEqual(["reconcile"]);
        const [waiting, summary] = notices(loopDirOf(stateDir));
        expect(waiting).toBe(WAITING);
        expect(summary?.startsWith(`${clock(5)} ✖ not evaluable: another run holds`)).toBe(true);
        expect(summary?.endsWith(` · next ${clock(6)}`)).toBe(true);
    });

    it("Stopped while waiting: it ends without waiting the 5 minutes out, with its stop line and no summary line", async () => {
        const stateDir = state();
        holdRunLock(stateDir);
        const log: string[] = [];
        const controller = new AbortController();
        const time = polling(unexpected("the interval"), (elapsed) => {
            if (elapsed === 120_000) {
                controller.abort("received SIGTERM");
            }
        });
        const { d } = dependencies(stateDir, {
            steps: [probe("reconcile", log)],
            stopSignal: () => controller.signal,
            ...time.overrides,
        });

        expect(await main(["--loop", "--apply", "--task", TASK], d)).toBe(0);

        expect(time.elapsed()).toBe(120_000);
        expect(log).toEqual([]);
        const dir = loopDirOf(stateDir);
        expect(notices(dir)).toEqual([WAITING, `${clock(2)} ■ loop stopped: received SIGTERM`]);
        expect(read(dir, "loop.log")).not.toContain("autonomous run — started");
        expect(existsSync(join(dir, "loop.lock"))).toBe(false);
        expect(existsSync(join(stateDir, "run.lock"))).toBe(true);
    });

    it("Stopped after the lock is taken: the iteration that waited ends as usual before the loop stops", async () => {
        const stateDir = state();
        holdRunLock(stateDir);
        const log: string[] = [];
        const controller = new AbortController();
        const time = polling(unexpected("the interval"), (elapsed) => {
            if (elapsed === 120_000) {
                rmSync(join(stateDir, "run.lock"));
            }
        });
        const reconcile = probe("reconcile", log);
        const { d } = dependencies(stateDir, {
            steps: [
                {
                    ...reconcile,
                    run: async (ctx) => {
                        controller.abort("received SIGTERM");
                        return reconcile.run(ctx);
                    },
                },
                probe("launch", log),
            ],
            stopSignal: () => controller.signal,
            ...time.overrides,
        });

        expect(await main(["--loop", "--apply", "--task", TASK], d)).toBe(0);

        expect(log).toEqual(["reconcile", "launch"]);
        expect(notices(loopDirOf(stateDir)).filter((line) => !line.includes(" ⋯ "))).toEqual([
            `${clock(2)} ⏸ nothing to launch: launch: launch · next ${clock(12)}`,
            `${clock(2)} ■ loop stopped: received SIGTERM`,
        ]);
    });

    it("Release published while the task loop runs: its notices carry the restart line, and it keeps iterating", async () => {
        const home = state();
        const running = await writeCopy(home, "2.7.0");
        await writeCopy(home, "2.8.0");
        const claude = fakeClaude(await applyAnswers(home, "2.7.0", "2.8.0"));
        const stateDir = state();
        const log: string[] = [];
        const loop = looped(2);
        const { d } = dependencies(stateDir, {
            env: {
                AUTONOMOUS_STATE: stateDir,
                AUTONOMOUS_CONFIG: configFile({ updateCheckMinutes: 60 }),
            },
            steps: [probe("reconcile", log)],
            claude: claude.exec,
            copyDir: running,
            ...loop.overrides,
        });

        expect(await main(["--loop", "--apply", "--task", TASK], d)).toBe(0);

        expect(log).toEqual(["reconcile", "reconcile"]);
        const told = notices(loopDirOf(stateDir));
        expect(told.filter((line) => line.includes("2.8.0"))).toHaveLength(1);
        expect(told.at(-1)).toBe(`${clock(0)} ■ loop stopped: received SIGTERM`);
        expect(existsSync(join(stateDir, "loop.notices"))).toBe(false);
        expect(existsSync(join(stateDir, "run.lock"))).toBe(false);
    });

    it("ends with its stop line, exit 0 and its lock released when its task cannot advance", async () => {
        const stateDir = state();
        const reason = `${TASK} is not an open task`;
        const { d } = dependencies(stateDir, {
            steps: [fixed(reconciled([])), fixed(launchWaited(reason, { waited: "not-open" }))],
        });

        expect(await main(["--loop", "--apply", "--task", TASK], d)).toBe(0);

        const dir = loopDirOf(stateDir);
        expect(notices(dir)).toEqual([
            `${clock(0)} ⏸ nothing to launch: launch: ${reason} · next ${clock(10)}`,
            `${clock(0)} ■ loop stopped: ${reason}`,
        ]);
        expect(existsSync(join(dir, "loop.lock"))).toBe(false);
    });

    it("keeps its memory across iterations: waits on a first unreadable read, ends on the second in a row", async () => {
        const stateDir = state();
        const reason = "cannot read the pull request: gh exited 1";
        const loop = looped(3);
        const { d } = dependencies(stateDir, {
            steps: [
                fixed(reconciled([])),
                fixed(launchWaited(reason, { waited: "unreadable-prerequisites" })),
            ],
            ...loop.overrides,
        });

        expect(await main(["--loop", "--apply", "--task", TASK], d)).toBe(0);

        expect(loop.waits).toEqual([600_000]);
        const dir = loopDirOf(stateDir);
        expect(notices(dir)).toEqual([
            `${clock(0)} ⏸ nothing to launch: launch: ${reason} · next ${clock(10)}`,
            `${clock(0)} ⏸ nothing to launch: launch: ${reason} · next ${clock(10)}`,
            `${clock(0)} ■ loop stopped: ${TASK} needs you: ${reason}`,
        ]);
        expect(existsSync(join(dir, "loop.lock"))).toBe(false);
    });
});

describe("main --loop --task: a merged task", () => {
    it("Task merged: keeps iterating while the ready-to-merge attempt runs, then tells it and stops", async () => {
        const stateDir = state();
        const reason = `${TASK} is not an open task`;
        const merge = "linear:DOT-120:ready-to-merge:1" as AttemptId;
        const running = attempt({ id: merge, before: "started", state: "started" });
        const finalised = attempt({
            id: merge,
            before: "started",
            state: "completed",
            action: "finalised",
            session: null,
            stageNow: "closed",
        });
        let iteration = 0;
        // The first iteration finds the attempt busy, the second finalises it.
        const reconcile: Step = {
            id: "reconcile",
            run: async () => {
                iteration += 1;
                return Promise.resolve(reconciled([iteration === 1 ? running : finalised]));
            },
            render: () => "[reconcile]",
        };
        const { d } = dependencies(stateDir, {
            steps: [reconcile, fixed(launchWaited(reason, { waited: "not-open" }))],
            wait: async () => Promise.resolve(),
        });

        expect(await main(["--loop", "--apply", "--task", TASK], d)).toBe(0);

        expect(iteration).toBe(2);
        expect(notices(loopDirOf(stateDir))).toEqual([
            `${clock(0)} ⏸ nothing to launch: launch: ${reason} · next ${clock(10)}`,
            `${clock(0)} ⏸ nothing to launch: launch: ${reason} · next ${clock(10)}`,
            `  ✔ ${TASK} ready-to-merge → closed`,
            `${clock(0)} ■ loop stopped: ${reason}`,
        ]);
    });
});

describe("main --loop --task: task loops beside the loop", () => {
    const started = (stateDir: string, ref: string, onWait?: (n: number) => Promise<void>) => {
        const loop = looped(1, onWait);
        const { d, err } = dependencies(stateDir, {
            steps: [probe("reconcile", [])],
            ...loop.overrides,
        });
        return { run: async () => main(["--loop", "--apply", "--task", ref], d), err };
    };

    it("Beside the loop: starts while the loop is alive, and leaves the loop's files untouched", async () => {
        const stateDir = state();
        lockOf(stateDir, process.ppid, ["--apply"]);
        writeFileSync(join(stateDir, "loop.notices"), "the loop's notice\n");
        const before = [...LOOP_FILES, "loop.notices"].map((name) => read(stateDir, name));

        expect(await started(stateDir, TASK).run()).toBe(0);

        expect(notices(loopDirOf(stateDir))).toHaveLength(2);
        expect([...LOOP_FILES, "loop.notices"].map((name) => read(stateDir, name))).toEqual(before);
        expect(existsSync(join(stateDir, "loop.log"))).toBe(false);
    });

    it("Two tasks at once: a task loop of beads:X-12 runs while the one of linear:DOT-120 waits", async () => {
        const stateDir = state();
        const codes: number[] = [];
        const first = started(stateDir, TASK, async () => {
            codes.push(await started(stateDir, "beads:X-12").run());
        });

        expect(await first.run()).toBe(0);

        expect(codes).toEqual([0]);
        expect(notices(loopDirOf(stateDir))).toHaveLength(2);
        expect(notices(loopDirOf(stateDir, { source: "beads", id: "X-12" }))).toHaveLength(2);
    });

    it("Same task twice: exits 3 naming the first and runs no iteration", async () => {
        const stateDir = state();
        const dir = loopDirOf(stateDir);
        lockOf(dir, process.pid);
        const log: string[] = [];
        const { d, err } = dependencies(stateDir, {
            steps: [probe("reconcile", log)],
        });

        expect(await main(["--loop", "--apply", "--task", TASK], d)).toBe(3);

        expect(log).toEqual([]);
        expect(err).toEqual([
            `another task loop of ${TASK} holds ${join(dir, "loop.lock")} (pid ${process.pid}, started 2026-11-14T08:00:00.000Z)`,
        ]);
        expect(existsSync(join(dir, "loop.notices"))).toBe(false);
    });

    it("Task loop that died: a new one reclaims the lock and starts", async () => {
        const stateDir = state();
        lockOf(loopDirOf(stateDir), DEAD, ["--apply", "--task", TASK]);

        expect(await started(stateDir, TASK).run()).toBe(0);

        expect(notices(loopDirOf(stateDir))).toHaveLength(2);
    });
});

describe("main --notices, --stop-loop and --restart-loop with --task", () => {
    it("Notice of a task loop: prints that task loop's notices, not the loop's", async () => {
        const stateDir = state();
        lockOf(stateDir, process.ppid);
        writeFileSync(join(stateDir, "loop.notices"), "the loop's notice\n");
        const dir = loopDirOf(stateDir);
        lockOf(dir, process.pid);
        writeFileSync(join(dir, "loop.notices"), "the task loop's notice\n");
        const { d, out } = dependencies(stateDir);

        expect(await main(["--notices", "0", "--task", TASK], d)).toBe(0);

        expect(out).toEqual(["the task loop's notice\nnext: 1"]);
    });

    it("Task loop waiting between iterations: only that task loop is signalled, and the loop keeps running", async () => {
        const stateDir = state();
        lockOf(stateDir, process.ppid);
        const dir = loopDirOf(stateDir);
        lockOf(dir, process.pid);
        const signals: number[] = [];
        const { d, out } = dependencies(stateDir, {
            signalLoop: (pid) => {
                signals.push(pid);
                rmSync(join(dir, "loop.lock"));
            },
        });

        expect(await main(["--stop-loop", "--task", TASK], d)).toBe(0);

        expect(out).toEqual(["loop stopped"]);
        expect(signals).toEqual([process.pid]);
        expect(existsSync(join(stateDir, "loop.lock"))).toBe(true);
    });

    it("No task loop of that task: not running, exit 2, while the loop is alive", async () => {
        const stateDir = state();
        lockOf(stateDir, process.ppid);
        const { d, out } = dependencies(stateDir);

        expect(await main(["--stop-loop", "--task", TASK], d)).toBe(2);

        expect(out).toEqual(["loop stopped: not running"]);
    });

    it("Recorded task: restarts the task loop with its recorded --task, and the loop receives no signal", async () => {
        const stateDir = state();
        lockOf(stateDir, process.ppid, ["--apply", "--interval", "30"]);
        const dir = loopDirOf(stateDir);
        lockOf(dir, process.pid);
        await writeLoopArgs(dir, ["--apply", "--task", TASK, "--interval", "5"], COPY);
        const signals: number[] = [];
        const { d, out } = dependencies(stateDir, {
            signalLoop: (pid) => {
                signals.push(pid);
                rmSync(join(dir, "loop.lock"));
            },
        });

        expect(await main(["--restart-loop", "--task", TASK], d)).toBe(0);

        expect(out).toEqual([
            "update check off",
            "loop stopped",
            `start: bun '${join(COPY, "src", "run.ts")}' --loop --apply --task ${TASK} --interval 5`,
        ]);
        expect(signals).toEqual([process.pid]);
        expect(existsSync(join(stateDir, "loop.lock"))).toBe(true);
    });

    it("No task loop to restart: the two lines name the task, exit 2", async () => {
        const stateDir = state();
        lockOf(stateDir, process.ppid);
        const { d, out } = dependencies(stateDir);

        expect(await main(["--restart-loop", "--task", TASK], d)).toBe(2);

        expect(out).toEqual([
            "loop stopped: not running",
            `start one with /autonomous:loop --apply --task ${TASK}`,
        ]);
    });
});

describe("main --triage-questions --task", () => {
    it("lists only that task's question in one JSON document", async () => {
        const stateDir = state();
        const calls: string[] = [];
        const marked = ["DOT-119", "DOT-120"].map((id) =>
            task("linear", id, ["triage-me", "proposal"]),
        );
        const { d, out } = dependencies(stateDir, {
            trackers: () => trackers(calls, { linear: marked }),
        });

        expect(await main(["--triage-questions", "--task", TASK, "--json"], d)).toBe(0);

        expect(out).toHaveLength(1);
        const report = JSON.parse(out[0] ?? "") as TriageQuestionsReport;
        expect(report.marked).toBe(1);
        expect(report.questions).toHaveLength(1);
        expect(JSON.stringify(report.questions)).toContain("DOT-120");
        expect(JSON.stringify(report.questions)).not.toContain("DOT-119");
    });
});

const fromNow = (hours: number): string => {
    const date = new Date(NOW.getTime() + hours * 3_600_000);
    return date.toISOString();
};

// A window hardly used, with half of its hours gone.
const quotaWindow = (hours: number): QuotaResource => ({
    unit: "percent",
    used: 10,
    limit: 100,
    resetsAt: fromNow(hours / 2),
    windowSeconds: hours * 3600,
});

// One account with capacity at NOW, so that the real quota gate advances.
const WITH_CAPACITY: QuotaSource = {
    read: async () =>
        Promise.resolve({
            ok: true,
            accounts: [
                {
                    id: "claude@1a2b3c4d",
                    email: "ana@example.com",
                    displayName: "Claude",
                    plan: "Pro",
                    fetchedAt: fromNow(0),
                    expiresAt: fromNow(1),
                    stale: false,
                    resources: { session: quotaWindow(5), weekly: quotaWindow(168) },
                },
            ],
        }),
};

const startsOf = (calls: string[]): string[] => calls.filter((call) => call.startsWith("start "));

// The real reconcile and launch over a state directory (design D10 of add-task-loop).
describe("main --loop --task with the real steps", () => {
    const PROPOSAL: AttemptId = "linear:DOT-120:proposal:1";
    const OTHER: AttemptId = "beads:X-12:proposal:1";
    const SESSION = "336c83018fca4d13";
    const SESSION_OF_RECORD = record().session?.id ?? "";

    const gone: Observed = {
        state: "gone",
        status: "gone",
        busy: false,
        needsHuman: false,
        agentSessionId: null,
    };
    const running: Observed = { ...gone, state: "open", status: "running", busy: true };

    function attemptOf(id: AttemptId, overrides: Partial<AttemptRecord> = {}): AttemptRecord {
        const [source, taskId, stage] = id.split(":") as ["linear" | "beads", string, "proposal"];
        return record({
            id,
            task: { source, id: taskId, title: `Task ${taskId}` },
            stage,
            ...overrides,
        });
    }

    // A started attempt whose session is gone and whose agent wrote its completion marker.
    async function done(
        stateDir: string,
        id: AttemptId,
        overrides: Partial<AttemptRecord> = {},
    ): Promise<void> {
        await writeRecord(stateDir, attemptOf(id, overrides));
        writeFileSync(
            resultPath(attemptDir(stateDir, id)),
            JSON.stringify({
                schema: RESULT_SCHEMA,
                attempt: id,
                outcome: "completed",
                summary: "done",
                artifacts: [],
                finishedAt: NOW.toISOString(),
            }),
        );
    }

    const recordText = (stateDir: string, id: AttemptId) =>
        read(attemptDir(stateDir, id), "record.json");

    // The task as its tracker and its reader show it: past the proposal, free.
    const IMPLEMENT = ["personal", "AFK", "implement"];

    function world(labels: string[], observed: Observed = gone) {
        const calls: string[] = [];
        const listing = [
            task("linear", "DOT-120", labels),
            task("beads", "X-12", ["personal", "AFK", "implement"]),
        ];
        const tracked: Trackers = trackers(calls, {
            linear: listing.slice(0, 1),
            beads: listing.slice(1),
        });
        const sessions = fakeSessions({
            calls,
            observe: async () => Promise.resolve({ ok: true, value: observed }),
            placement: async () => Promise.resolve({ ok: true, value: "Dotfiles" }),
            create: async () =>
                Promise.resolve({ ok: true, value: { id: SESSION, group: "Dotfiles" } }),
            start: async () => Promise.resolve({ ok: true, value: undefined }),
        });
        const worktree = state();
        const workspace = fakeWorkspace({
            prepare: async () =>
                Promise.resolve({ ok: true, value: { path: worktree, created: true } }),
        });
        const work: WorkTask = workTask("linear", "DOT-120", labels, { project: "Dotfiles" });
        return {
            calls,
            sessions,
            overrides: {
                trackers: () => tracked,
                sessions: () => resolverOf(sessions),
                workspace: () => workspace,
                work: () => [fakeReader("linear", [work], calls)],
            } satisfies Partial<MainDependencies>,
        };
    }

    const loggedReports = (dir: string) =>
        read(dir, "loop.log")
            .split("\n")
            .filter((line) => line.includes('"autonomous.run.v2"'))
            .map((line) => JSON.parse(line) as RunReport);

    const stepOf = (report: RunReport | undefined, step: string) =>
        report?.steps.find((result) => result.step === step);

    it("Stage completed and the next one launched: the iteration that finalises proposal launches implement", async () => {
        vi.spyOn(implementStage, "prerequisites").mockResolvedValue({ ok: true, context: {} });
        vi.spyOn(implementStage, "prompt").mockReturnValue("the prompt");
        const stateDir = state();
        await done(stateDir, PROPOSAL);
        const w = world(IMPLEMENT);
        const loop = looped(1);
        const { d, err } = dependencies(stateDir, {
            ...w.overrides,
            steps: [reconcileStep, launchStep],
            ...loop.overrides,
        });

        expect(await main(["--loop", "--apply", "--json", "--task", TASK], d), err.join(",")).toBe(
            0,
        );

        const dir = loopDirOf(stateDir);
        const [report] = loggedReports(dir);
        expect(stepOf(report, "reconcile")?.data).toMatchObject({
            attempts: [{ id: PROPOSAL, action: "finalised", stageNow: "implement" }],
        });
        expect(stepOf(report, "launch")).toMatchObject({
            outcome: "advance",
            data: { attempt: { id: "linear:DOT-120:implement:1", state: "started" } },
        });
        expect(notices(dir)).toEqual([
            `${clock(0)} ▶ launched 🌴${implementStage.emoji} implement ${TASK} · next ${clock(10)}`,
            `  ✔ ${TASK} proposal → implement`,
            `${clock(0)} ■ loop stopped: received SIGTERM`,
        ]);
    });

    // A configuration file whose sessions.manager is `manager`, or absent.
    function configWith(manager: SessionManagerName | undefined): string {
        const path = configFile();
        const settings = JSON.parse(readFileSync(path, "utf8")) as AutonomousConfig;
        writeFileSync(
            path,
            JSON.stringify({ ...settings, sessions: { ...settings.sessions, manager } }),
        );
        return path;
    }

    it.each([
        [["--session-manager", "aoe"], "rex", "aoe"],
        [[], "aoe", "aoe"],
        [[], undefined, "rex"],
    ] as const)(
        "Flag, then file, then default: a run given %j over the file's %s launches in %s",
        async (flag, file, expected) => {
            vi.spyOn(implementStage, "prerequisites").mockResolvedValue({ ok: true, context: {} });
            vi.spyOn(implementStage, "prompt").mockReturnValue("the prompt");
            const stateDir = state();
            const w = world(IMPLEMENT);
            const asked: SessionManagerName[] = [];
            const { d, out, err } = dependencies(stateDir, {
                ...w.overrides,
                env: { AUTONOMOUS_STATE: stateDir, AUTONOMOUS_CONFIG: configWith(file) },
                sessions: () => (name) => {
                    asked.push(name);
                    return w.sessions;
                },
                steps: [launchStep],
            });

            expect(
                await main(["--task", TASK, "--apply", "--json", ...flag], d),
                err.join(","),
            ).toBe(0);

            const report = JSON.parse(out[0] ?? "") as RunReport;
            expect(stepOf(report, "launch")).toMatchObject({
                outcome: "advance",
                data: { manager: expected, attempt: { state: "started" } },
            });
            expect(asked).toEqual([expected]);
            expect(report.config?.defaulted.includes("sessions.manager") ?? false).toBe(
                file === undefined,
            );
            const launched = JSON.parse(
                recordText(stateDir, "linear:DOT-120:implement:1"),
            ) as AttemptRecord;
            expect(launched.session?.manager).toBe(expected);
        },
    );

    it("Flag over the file in a task loop: its launch takes --session-manager", async () => {
        vi.spyOn(implementStage, "prerequisites").mockResolvedValue({ ok: true, context: {} });
        vi.spyOn(implementStage, "prompt").mockReturnValue("the prompt");
        const stateDir = state();
        const w = world(IMPLEMENT);
        const asked: SessionManagerName[] = [];
        const loop = looped(1);
        const { d, err } = dependencies(stateDir, {
            ...w.overrides,
            env: { AUTONOMOUS_STATE: stateDir, AUTONOMOUS_CONFIG: configWith("rex") },
            sessions: () => (name) => {
                asked.push(name);
                return w.sessions;
            },
            steps: [launchStep],
            ...loop.overrides,
        });
        const argv = ["--loop", "--apply", "--json", "--task", TASK, "--session-manager", "aoe"];

        expect(await main(argv, d), err.join(",")).toBe(0);

        const [report] = loggedReports(loopDirOf(stateDir));
        expect(stepOf(report, "launch")).toMatchObject({
            outcome: "advance",
            data: { manager: "aoe", attempt: { state: "started" } },
        });
        expect(asked).toEqual(["aoe"]);
    });

    it("Stage still running: the task's own started attempt holds taken, and the task loop waits the interval", async () => {
        const stateDir = state();
        const implement: AttemptId = "linear:DOT-120:implement:1";
        await writeRecord(stateDir, attemptOf(implement, { stage: "implement" }));
        const w = world(["personal", "AFK", "implement", "taken"], running);
        const loop = looped(1);
        const { d } = dependencies(stateDir, {
            ...w.overrides,
            steps: [reconcileStep, launchStep],
            ...loop.overrides,
        });

        expect(await main(["--loop", "--apply", "--task", TASK], d)).toBe(0);

        expect(loop.waits).toEqual([600_000]);
        expect(notices(loopDirOf(stateDir)).at(-1)).toBe(
            `${clock(0)} ■ loop stopped: received SIGTERM`,
        );
        expect(w.sessions.calls.filter((call) => /^(?:observe|create|start)\b/.test(call))).toEqual(
            [`observe ${SESSION_OF_RECORD}`],
        );
        expect(existsSync(attemptDir(stateDir, "linear:DOT-120:implement:2"))).toBe(false);
    });

    it("Another task's attempt completed: the task loop leaves it alone, and the loop's next iteration finalises and tells it", async () => {
        const stateDir = state();
        await done(stateDir, OTHER);
        const before = recordText(stateDir, OTHER);
        const w = world(["personal", "AFK", "implement", "taken"]);
        const taskLoop = looped(1);
        const one = dependencies(stateDir, {
            ...w.overrides,
            steps: [reconcileStep],
            ...taskLoop.overrides,
        });

        expect(await main(["--loop", "--apply", "--task", TASK], one.d)).toBe(0);

        expect(recordText(stateDir, OTHER)).toBe(before);
        expect(w.sessions.calls).toEqual([]);
        expect(notices(loopDirOf(stateDir)).join("\n")).not.toContain("X-12");

        const theLoop = looped(1);
        const two = dependencies(stateDir, {
            ...w.overrides,
            steps: [reconcileStep],
            ...theLoop.overrides,
        });
        expect(await main(["--loop", "--apply"], two.d)).toBe(0);

        expect(notices(stateDir)).toContain("  ✔ beads:X-12 proposal → implement");
    });

    it("Attempt of a followed task: the loop's iteration leaves it alone, and capacity still counts it", async () => {
        const stateDir = state();
        await writeRecord(stateDir, attemptOf(PROPOSAL));
        const before = recordText(stateDir, PROPOSAL);
        // Taken now: a lock taken before this process started names a pid it reused.
        const taken = new Date().toISOString();
        lockOf(loopDirOf(stateDir), process.pid, ["--apply", "--task", TASK], taken);
        const w = world(IMPLEMENT, running);
        const loop = looped(1);
        const { d } = dependencies(stateDir, {
            ...w.overrides,
            steps: [reconcileStep, capacityStep],
            ...loop.overrides,
        });

        expect(await main(["--loop", "--apply", "--json"], d)).toBe(0);

        const [report] = loggedReports(stateDir);
        expect(stepOf(report, "reconcile")?.data).toMatchObject({
            attempts: [],
            leftOpen: [PROPOSAL],
        });
        expect(stepOf(report, "capacity")?.data).toMatchObject({
            work: { occupied: 1, attempts: [PROPOSAL] },
        });
        expect(recordText(stateDir, PROPOSAL)).toBe(before);
        expect(w.sessions.calls).toEqual([]);
    });

    it("Same reason in a run: a task loop ended on a retained attempt and a run given its task report the same launch", async () => {
        const stateDir = state();
        const retained = {
            at: "2026-11-14T08:30:00.000Z",
            reason: "session exited; stage not completed",
        };
        await writeRecord(
            stateDir,
            attemptOf("linear:DOT-120:implement:1", {
                stage: "implement",
                state: "retained",
                retained,
            }),
        );
        const w = world(["personal", "AFK", "implement", "taken"]);
        const taskLoop = dependencies(stateDir, {
            ...w.overrides,
            steps: [reconcileStep, launchStep],
        });

        expect(await main(["--loop", "--apply", "--json", "--task", TASK], taskLoop.d)).toBe(0);

        const dir = loopDirOf(stateDir);
        const [looping] = loggedReports(dir);
        expect(notices(dir).at(-1)).toBe(
            `${clock(0)} ■ loop stopped: ${TASK} needs you: linear:DOT-120:implement:1 retained: ${retained.reason}`,
        );

        const run = dependencies(stateDir, { ...w.overrides, steps: [reconcileStep, launchStep] });
        expect(await main(["--task", TASK, "--json"], run.d)).toBe(2);

        const manual = JSON.parse(run.out[0] ?? "") as RunReport;
        const launch = (report: RunReport | undefined) => {
            const found = stepOf(report, "launch");
            return { outcome: found?.outcome, reason: found?.reasons[0] };
        };
        const reason = "attempt linear:DOT-120:implement:1 is retained";
        expect(launch(looping)).toEqual({ outcome: "wait", reason });
        expect(launch(manual)).toEqual(launch(looping));
        expect(stepOf(looping, "launch")?.data).toMatchObject({ waited: "open-attempt" });
        expect(stepOf(manual, "launch")?.data).toMatchObject({ waited: "open-attempt" });
    });

    // Spec task-loop, "A task loop of a Beads task pulls in each iteration", with every real step.
    describe("a Beads task", () => {
        const BEADS_TASK = "beads:X-12";
        const BEADS_REF: TaskRef = { source: "beads", id: "X-12" };
        const LABELS = ["personal", "AFK", "implement", "dotfiles"];
        const FREE = workTask("beads", "X-12", LABELS);

        // Runs the task loop of `ref` for at most `iterations`, whose pulls answer `pulls` in order.
        const pulling = async ({
            iterations,
            pulls,
            brought = FREE,
            ref = BEADS_REF,
        }: {
            iterations: number;
            pulls: readonly PullResult[];
            brought?: WorkTask;
            ref?: TaskRef;
        }): Promise<{ calls: string[]; told: string[]; reports: RunReport[] }> => {
            vi.spyOn(implementStage, "prerequisites").mockResolvedValue({ ok: true, context: {} });
            vi.spyOn(implementStage, "prompt").mockReturnValue("the prompt");
            const stateDirectory = state();
            const { calls, overrides } = world(IMPLEMENT);
            const listed = [FREE];
            let pulled = 0;
            const { d, err } = dependencies(stateDirectory, {
                ...overrides,
                quota: WITH_CAPACITY,
                login: async () =>
                    Promise.resolve({
                        ok: true,
                        stdout: JSON.stringify({ loggedIn: true, email: "ana@example.com" }),
                    }),
                work: () => [
                    fakeReader("beads", listed, calls),
                    fakeReader(
                        "linear",
                        [workTask("linear", "DOT-120", IMPLEMENT, { project: "Dotfiles" })],
                        calls,
                    ),
                ],
                // Built once per iteration.
                beadsSync: () => {
                    const pull = pulls[pulled];
                    pulled += 1;
                    return fakeBeadsSync(calls, {
                        ...(pull !== undefined && { pull }),
                        onPull: () => {
                            listed[0] = brought;
                        },
                    });
                },
                ...looped(iterations).overrides,
            });
            const named = `${ref.source}:${ref.id}`;
            const exit = await main(["--loop", "--apply", "--json", "--task", named], d);
            expect(exit, err.join("\n")).toBe(0);
            const loopFiles = loopDirOf(stateDirectory, ref);
            return { calls, told: allNotices(loopFiles), reports: loggedReports(loopFiles) };
        };

        it("Pull fails and then works: the first iteration launches nothing, the loop goes on and the second launches", async () => {
            const { calls, told, reports } = await pulling({
                iterations: 2,
                pulls: [{ ok: false, kind: "pull", error: "exit 1" }, { ok: true }],
            });
            expect(reports).toHaveLength(2);
            const [first, second] = reports;
            expect(first?.steps.at(-1)).toMatchObject({
                step: "beads-pull",
                outcome: "not-evaluable",
            });
            expect(stepOf(second, "launch")).toMatchObject({
                outcome: "advance",
                data: { attempt: { id: "beads:X-12:implement:1", state: "started" } },
            });
            expect(startsOf(calls)).toEqual([`start ${SESSION}`]);
            expect(calls.filter((call) => call === "beads-sync:pull")).toHaveLength(2);
            expect(told.join("\n")).toContain(
                "✖ not evaluable: beads-pull: the pull failed: exit 1",
            );
            expect(told.at(-1)).toContain("■ loop stopped: received SIGTERM");
        });

        it.each([
            ["Closed", workTask("beads", "X-12", LABELS, { closed: true }), "is not an open task"],
            ["Taken", workTask("beads", "X-12", [...LABELS, "taken"]), "taken by someone else"],
        ])(
            "%s on another machine: launches nothing and the task loop ends",
            async (_name, brought, why) => {
                const { calls, told, reports } = await pulling({
                    iterations: 1,
                    pulls: [{ ok: true }],
                    brought,
                });
                expect(startsOf(calls)).toEqual([]);
                expect(reports).toHaveLength(1);
                expect(told.at(-1)).toContain(`■ loop stopped: ${BEADS_TASK} ${why}`);
                expect(calls.indexOf("beads-sync:pull")).toBeGreaterThan(-1);
                expect(calls.indexOf("beads-sync:pull")).toBeLessThan(calls.indexOf("beads:list"));
            },
        );

        it("Task loop of another source: launches and makes no sync call", async () => {
            const { calls } = await pulling({ iterations: 1, pulls: [], ref: REF });
            expect(startsOf(calls)).toEqual([`start ${SESSION}`]);
            expect(calls.filter((call) => call.startsWith("beads-sync:"))).toEqual([]);
        });
    });

    // A task in wrap-up waits, in its task loop's launch, for its review bots and for replies in its
    // decision threads, read from the pull request of its last attempt's workspace, which must exist.
    describe("a task in wrap-up", () => {
        const WRAP_UP = ["personal", "AFK", "wrap-up"];
        const OWNER = { association: "OWNER" };

        function inWorkspace(stage: AttemptRecord["stage"]): Partial<AttemptRecord> {
            return { stage, workspace: { ...record().workspace, path: state() } };
        }

        function stubWrapUp(): void {
            vi.spyOn(wrapUpStage, "prerequisites").mockResolvedValue({ ok: true, context: {} });
            vi.spyOn(wrapUpStage, "prompt").mockReturnValue("the prompt");
        }

        const decisionThread = (finding: string, reply?: string) => {
            const marker = renderMarker({
                kind: "decision",
                attempt: "linear:DOT-120:wrap-up:1",
                finding,
            });
            const asked = { ...comment("octocat", `Fix or defer?\n${marker}`), ...OWNER };
            return thread(
                reply === undefined ? [asked] : [asked, { ...comment("octocat", reply), ...OWNER }],
            );
        };

        function withPullRequests(labels: string[], facts: () => PullRequestFacts) {
            const w = world(labels);
            const calls: string[] = [];
            const pullRequests: MainDependencies["pullRequests"] = (directory) =>
                fakePullRequests(calls, facts())(directory);
            return { ...w, overrides: { ...w.overrides, pullRequests } };
        }

        it("External review followed by wrap-up: the iteration that finalises external-review launches wrap-up, and the task loop goes on", async () => {
            stubWrapUp();
            const stateDir = state();
            const review: AttemptId = "linear:DOT-120:external-review:1";
            await done(stateDir, review, inWorkspace("external-review"));
            const w = withPullRequests(WRAP_UP, () => ({ checkRuns: ALL_PASSED }));
            const loop = looped(1);
            const { d, err } = dependencies(stateDir, {
                ...w.overrides,
                steps: [reconcileStep, launchStep],
                ...loop.overrides,
            });

            expect(
                await main(["--loop", "--apply", "--json", "--task", TASK], d),
                err.join(","),
            ).toBe(0);

            const dir = loopDirOf(stateDir);
            const [report] = loggedReports(dir);
            expect(stepOf(report, "reconcile")?.data).toMatchObject({
                attempts: [{ id: review, action: "finalised", stageNow: "wrap-up" }],
            });
            expect(stepOf(report, "launch")).toMatchObject({
                outcome: "advance",
                data: { attempt: { id: "linear:DOT-120:wrap-up:1", state: "started" } },
            });
            expect(notices(dir)).toEqual([
                `${clock(0)} ▶ launched 🌴${wrapUpStage.emoji} wrap-up ${TASK} · next ${clock(10)}`,
                `  ✔ ${TASK} external-review → wrap-up`,
                `${clock(0)} ■ loop stopped: received SIGTERM`,
            ]);
        });

        it("Waiting for replies in decision threads: launches nothing while neither has a reply, and the iteration that finds both replied launches the next round", async () => {
            stubWrapUp();
            const stateDir = state();
            const round: AttemptId = "linear:DOT-120:wrap-up:1";
            let hasReplied = false;
            const w = withPullRequests(WRAP_UP, () => ({
                checkRuns: ALL_PASSED,
                threads: [
                    decisionThread("f1", hasReplied ? "fix" : undefined),
                    decisionThread("f2", hasReplied ? "defer out of scope" : undefined),
                ],
            }));
            const loop = looped(2, async (waits) => {
                hasReplied = waits >= 1;
                return Promise.resolve();
            });
            // The round ended and was finalised, its decision threads open: only launch runs.
            await writeRecord(
                stateDir,
                attemptOf(round, {
                    ...inWorkspace("wrap-up"),
                    state: "completed",
                    taken: {
                        added: "2026-11-14T08:00:00.000Z",
                        removed: "2026-11-14T08:30:00.000Z",
                    },
                }),
            );
            const { d, err } = dependencies(stateDir, {
                ...w.overrides,
                steps: [launchStep],
                ...loop.overrides,
            });

            expect(
                await main(["--loop", "--apply", "--json", "--task", TASK], d),
                err.join(","),
            ).toBe(0);

            const [first, second] = loggedReports(loopDirOf(stateDir));
            expect(stepOf(first, "launch")).toMatchObject({
                outcome: "wait",
                reasons: [`${TASK} is excluded: waiting for your replies in 2 decision threads`],
            });
            expect(stepOf(second, "launch")).toMatchObject({
                outcome: "advance",
                data: { attempt: { id: "linear:DOT-120:wrap-up:2", state: "started" } },
            });
            expect(loop.waits).toHaveLength(2);
        });
    });
});
