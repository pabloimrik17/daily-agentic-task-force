import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";

import { lockWhenFree } from "../attempts/lock-wait.ts";
import { lockClock, tempState as temporaryState } from "../attempts/test-fixtures.ts";
import type { BeadsPullData } from "../beads-pull/result.ts";
import { beadsPull } from "../beads-pull/test-fixtures.ts";
import { labelTriageStep } from "../label-triage/step.ts";
import { trackers, triageContext } from "../label-triage/test-fixtures.ts";
import { gateOverLogins } from "../quota-gate/iteration-fixtures.ts";
import { quotaGateStep } from "../quota-gate/step.ts";
import { renderText, type RunReport } from "../report.ts";
import { runSteps, type Step, type StepOutcome, type StepResult } from "../runner.ts";
import { selectStep } from "../select/step.ts";
import {
    fakeReader,
    selectContext,
    selectWorkspace,
    workTask,
    type SelectWorkspace,
} from "../select/test-fixtures.ts";
import type { UpdateCheck } from "../update/types.ts";
import { readLoopArgs } from "./files.ts";
import { loopFlags } from "./loop-args.ts";
import { runLoop, type LoopIo, type LoopUpdate } from "./loop.ts";
import {
    afterStart,
    attempt,
    DEAD,
    launched,
    NOW,
    reconciled,
    report,
    RUNNING,
    selected,
    stopStep,
    stuckTask,
    updateResult,
} from "./test-fixtures.ts";
import { observeSteps, type StepFact, type StepObserver } from "./step-observer.ts";
import type { FormatTime } from "./time.ts";

const STATES: string[] = [];
afterAll(() => {
    for (const dir of STATES) {
        rmSync(dir, { recursive: true, force: true });
    }
});

function state(): string {
    const dir = temporaryState();
    STATES.push(dir);
    return dir;
}

const INTERVAL_MS = 600_000;

// The times read the same on every machine: UTC, hours and minutes.
const formatTime: FormatTime = (date) => date.toISOString().slice(11, 16);

// The summary line of an iteration that ended at 09:00 with the 10-minute interval, and the stop line.
const summary = (what = "⏸ nothing to launch") => `09:00 ${what} · next 09:10`;
const SELECT = "⏸ nothing to launch: select";
const START = "09:00 ▷ loop started · first iteration running";
const STARTED_JSON = { at: "2026-11-14T09:00:00Z", event: "loop-started" };
const stopLine = (reason = "received SIGTERM") => `09:00 ■ loop stopped: ${reason}`;

// Each iteration starts a minute after the one before; the loop stops in the wait
// after `iterations` iterations, unless `iterate` stops or throws first.
function harness(
    dir: string,
    iterate: (n: number, stop: AbortController, observer: StepObserver) => Promise<RunReport>,
    iterations: number,
    overrides: Partial<LoopIo> = {},
) {
    const controller = new AbortController();
    const waits: number[] = [];
    const err: string[] = [];
    const out: string[] = [];
    let count = 0;
    const io: LoopIo = {
        state: dir,
        json: false,
        now: () => NOW,
        wait: async (ms, stop) => {
            waits.push(ms);
            if (stop !== controller.signal) {
                return Promise.reject(new Error("the wait is not given the stop signal"));
            }
            if (waits.length >= iterations) {
                controller.abort("received SIGTERM");
            }
            return Promise.resolve();
        },
        stopSignal: () => controller.signal,
        iterate: async (observer) => iterate(++count, controller, observer),
        render: (done) => `autonomous run — started ${done.startedAt}\noutcome: ${done.outcome}`,
        intervalMs: () => INTERVAL_MS,
        formatTime,
        stdout: (text) => out.push(text),
        stderr: (text) => err.push(text),
        args: [],
        version: RUNNING,
        updateMinutes: () => 0,
        updateCheck: async () => Promise.reject(new Error("no update check is expected")),
        orphanedAt: async () => Promise.resolve(null),
        ...overrides,
    };
    return { io, waits, err, out, iterations: () => count };
}

const at = (n: number) => new Date(NOW.getTime() + (n - 1) * 60_000);

const outcomes =
    (...each: StepOutcome[]) =>
    async (n: number) =>
        Promise.resolve(report(each[(n - 1) % each.length] ?? "advance", [], at(n)));

const read = (dir: string, name: string) => readFileSync(join(dir, name), "utf8");
const allNotices = (dir: string) => read(dir, "loop.notices").split("\n").filter(Boolean);
const notices = (dir: string) => afterStart(allNotices(dir));

describe("runLoop", () => {
    it("goes on through advance, wait and not-evaluable, the interval apart", async () => {
        const dir = state();
        const h = harness(dir, outcomes("advance", "wait", "not-evaluable"), 3);
        expect(await runLoop(h.io)).toBe(0);
        expect(h.iterations()).toBe(3);
        expect(h.waits).toEqual([INTERVAL_MS, INTERVAL_MS, INTERVAL_MS]);
    });

    it("ends the wait on a stop request, writes the stop notice and releases its lock", async () => {
        const dir = state();
        const h = harness(dir, outcomes("advance"), 1);
        expect(await runLoop(h.io)).toBe(0);
        expect(h.iterations()).toBe(1);
        expect(notices(dir)).toEqual([summary(), stopLine()]);
        expect(existsSync(join(dir, "loop.lock"))).toBe(false);
    });

    it("finishes an iteration during which a stop is asked, then stops without waiting", async () => {
        const dir = state();
        const h = harness(
            dir,
            async (n, stop) => {
                stop.abort("received SIGINT");
                return outcomes("advance")(n);
            },
            9,
        );
        expect(await runLoop(h.io)).toBe(0);
        expect(h.iterations()).toBe(1);
        expect(h.waits).toEqual([]);
        expect(read(dir, "loop.log")).toContain("outcome: advance");
        expect(notices(dir)).toEqual([summary(), stopLine("received SIGINT")]);
    });

    it("stops with code 1 on a thrown error, after the stop notice", async () => {
        const dir = state();
        const h = harness(
            dir,
            async (n) => (n === 2 ? Promise.reject(new Error("boom")) : outcomes("advance")(n)),
            9,
        );
        expect(await runLoop(h.io)).toBe(1);
        expect(h.iterations()).toBe(2);
        expect(h.err).toEqual(["autonomous loop failed: boom"]);
        expect(notices(dir)).toEqual([summary(), stopLine("runner error: boom")]);
        expect(existsSync(join(dir, "loop.lock"))).toBe(false);
    });

    it("refuses to start while another loop is alive, naming it, with code 3", async () => {
        const dir = state();
        const startedAt = "2026-11-14T08:00:00.000Z";
        writeFileSync(join(dir, "loop.lock"), JSON.stringify({ pid: process.pid, startedAt }));
        writeFileSync(join(dir, "loop.log"), "the other loop's log\n");
        writeFileSync(join(dir, "loop.notices"), "the other loop's notice\n");
        const h = harness(dir, outcomes("advance"), 1);
        expect(await runLoop(h.io)).toBe(3);
        expect(h.iterations()).toBe(0);
        expect(h.err).toEqual([
            `another loop holds ${join(dir, "loop.lock")} (pid ${process.pid}, started ${startedAt})`,
        ]);
        expect(read(dir, "loop.log")).toBe("the other loop's log\n");
        expect(read(dir, "loop.notices")).toBe("the other loop's notice\n");
        expect(h.out).toEqual([]);
        expect(existsSync(join(dir, "loop.log.1"))).toBe(false);
        expect(existsSync(join(dir, "loop.lock"))).toBe(true);
    });

    it("reclaims the lock of a loop that died, and starts", async () => {
        const dir = state();
        const startedAt = "2026-11-14T08:00:00.000Z";
        writeFileSync(join(dir, "loop.lock"), JSON.stringify({ pid: DEAD, startedAt }));
        const h = harness(dir, outcomes("advance"), 1);
        expect(await runLoop(h.io)).toBe(0);
        expect(h.iterations()).toBe(1);
    });

    it("holds the loop lock with its own pid while it runs", async () => {
        const dir = state();
        let owner: unknown = null;
        const h = harness(
            dir,
            async (n) => {
                owner = JSON.parse(read(dir, "loop.lock"));
                return outcomes("advance")(n);
            },
            1,
        );
        await runLoop(h.io);
        expect(owner).toEqual({ pid: process.pid, startedAt: NOW.toISOString() });
    });
});

describe("runLoop log", () => {
    it("appends one text entry per iteration, with its start time", async () => {
        const dir = state();
        const h = harness(dir, outcomes("wait", "advance"), 2);
        await runLoop(h.io);
        expect(read(dir, "loop.log")).toBe(
            [
                "2026-11-14T09:00:00Z ▷ loop started",
                `autonomous run — started ${at(1).toISOString()}\noutcome: wait\n`,
                `autonomous run — started ${at(2).toISOString()}\noutcome: advance\n`,
                "",
            ].join("\n"),
        );
    });

    it("appends one JSON line per iteration with --json", async () => {
        const dir = state();
        const h = harness(dir, outcomes("wait", "advance"), 2, { json: true });
        await runLoop(h.io);
        const lines = read(dir, "loop.log").split("\n").filter(Boolean);
        expect(lines.map((line) => JSON.parse(line) as unknown)).toEqual([
            STARTED_JSON,
            report("wait", [], at(1)),
            report("advance", [], at(2)),
        ]);
    });

    it("renames the previous loop's log to loop.log.1", async () => {
        const dir = state();
        await runLoop(harness(dir, outcomes("wait"), 1).io);
        const first = read(dir, "loop.log");
        await runLoop(harness(dir, outcomes("advance"), 1).io);
        expect(read(dir, "loop.log.1")).toBe(first);
        expect(read(dir, "loop.log")).toContain("outcome: advance");
        expect(read(dir, "loop.log")).not.toContain("outcome: wait");
    });
});

describe("runLoop notices", () => {
    it("empties the previous loop's notices when it starts", async () => {
        const dir = state();
        writeFileSync(join(dir, "loop.notices"), "09:00 ■ loop stopped: received SIGINT\n");
        await runLoop(harness(dir, outcomes("advance"), 1).io);
        expect(notices(dir)).toEqual([summary(), stopLine()]);
    });

    it("records the lines of each iteration, then the stop line", async () => {
        const dir = state();
        const finalised = attempt({
            state: "completed",
            action: "finalised",
            stageNow: "proposal",
        });
        const retained = attempt({
            id: "linear:DOT-77:grill-me:1",
            state: "retained",
            action: "retained",
            detail: "session exited; stage grill-me check does not hold",
        });
        const still = { ...retained, before: "retained" as const, action: "none" as const };
        const byIteration = [[retained], [still, finalised], [still]];
        const h = harness(
            dir,
            async (n) => Promise.resolve(report("advance", [reconciled(byIteration[n - 1] ?? [])])),
            3,
        );
        await runLoop(h.io);
        expect(notices(dir)).toEqual([
            summary(),
            "  ⚠ retained linear:DOT-77:grill-me:1: session exited; stage grill-me check does not hold",
            summary(),
            "  ✔ linear:DOT-98 grill-me → proposal",
            summary(),
            stopLine(),
        ]);
    });

    it("records the summary line alone for an iteration with nothing else to tell", async () => {
        const dir = state();
        const waiting = attempt({
            session: { state: "open", status: "waiting", busy: false, needsHuman: true },
        });
        const h = harness(
            dir,
            async () => Promise.resolve(report("advance", [reconciled([waiting])])),
            2,
        );
        await runLoop(h.io);
        expect(notices(dir)).toEqual([summary(), summary(), stopLine()]);
    });
});

// Moves the clock by each wait, as the loop's own waits would.
function ticking(h: ReturnType<typeof harness>, clock: { now: Date }): void {
    const wait = h.io.wait;
    h.io.now = () => clock.now;
    h.io.wait = async (ms, signal) => {
        clock.now = new Date(clock.now.getTime() + ms);
        return wait(ms, signal);
    };
}

describe("runLoop stop line", () => {
    it("carries the time of the stop and the symbol, for a stop request", async () => {
        const dir = state();
        const h = harness(dir, outcomes("advance"), 1);
        ticking(h, { now: NOW });
        await runLoop(h.io);
        expect(notices(dir)).toEqual([summary(), "09:10 ■ loop stopped: received SIGTERM"]);
    });

    it("carries the time of the failure, for a runner error", async () => {
        const dir = state();
        const h = harness(
            dir,
            async (n) => (n === 2 ? Promise.reject(new Error("boom")) : outcomes("advance")(n)),
            9,
        );
        ticking(h, { now: NOW });
        expect(await runLoop(h.io)).toBe(1);
        expect(notices(dir)).toEqual([summary(), "09:10 ■ loop stopped: runner error: boom"]);
    });

    it("has no next time", async () => {
        const dir = state();
        await runLoop(harness(dir, outcomes("advance"), 1).io);
        expect(notices(dir).at(-1)).not.toContain("next");
    });
});

describe("runLoop lines of an iteration", () => {
    const REASON_LINE =
        "  ⚠ stuck beads:X-12: no repository label names a directory of the workspace";

    it("records the summary line and its detail lines together, in order", async () => {
        const dir = state();
        const finalised = attempt({
            state: "completed",
            action: "finalised",
            stageNow: "proposal",
        });
        const h = harness(
            dir,
            async () =>
                Promise.resolve(
                    report("advance", [reconciled([finalised]), selected([stuckTask("X-12")])]),
                ),
            1,
        );
        let before = "";
        const wait = h.io.wait;
        h.io.wait = async (ms, signal) => {
            before = read(dir, "loop.notices");
            return wait(ms, signal);
        };
        await runLoop(h.io);
        expect(afterStart(before.split("\n").filter(Boolean))).toEqual([
            summary("⏸ nothing to launch: select · 1 need you"),
            "  ✔ linear:DOT-98 grill-me → proposal",
            REASON_LINE,
        ]);
    });

    it("tells nothing between iterations: one summary line each, the details, then the stop line", async () => {
        const dir = state();
        const clock = { now: NOW };
        const h = harness(dir, outcomes("wait", "advance", "not-evaluable", "wait"), 4);
        ticking(h, clock);
        await runLoop(h.io);
        expect(notices(dir)).toEqual([
            "09:00 ⏸ nothing to launch · next 09:10",
            "09:10 ⏸ nothing to launch · next 09:20",
            "09:20 ✖ not evaluable · next 09:30",
            "09:30 ⏸ nothing to launch · next 09:40",
            "09:40 ■ loop stopped: received SIGTERM",
        ]);
    });

    it("takes the next time from the end of the iteration plus a 5-minute interval", async () => {
        const dir = state();
        const h = harness(dir, outcomes("wait"), 2, { intervalMs: () => 300_000 });
        await runLoop(h.io);
        expect(h.waits).toEqual([300_000, 300_000]);
        expect(notices(dir)[0]).toBe("09:00 ⏸ nothing to launch · next 09:05");
    });

    it("reads the interval once an iteration: the next time is the interval it then waits", async () => {
        const dir = state();
        let reads = 0;
        const h = harness(dir, outcomes("wait"), 2, { intervalMs: () => ++reads * 60_000 });
        await runLoop(h.io);
        expect(h.waits).toEqual([60_000, 120_000]);
        expect(notices(dir).slice(0, 2)).toEqual([
            "09:00 ⏸ nothing to launch · next 09:01",
            "09:00 ⏸ nothing to launch · next 09:02",
        ]);
    });
});

describe("runLoop stuck notices", () => {
    const REASON = "no repository label names a directory of the workspace";
    const NEED_YOU = `${SELECT} · 1 need you`;
    const stuckReport = async (...tasks: Parameters<typeof selected>[0]) =>
        Promise.resolve(report("wait", [selected(tasks)]));

    it("tells a stuck task once, not in the iterations after", async () => {
        const dir = state();
        await runLoop(harness(dir, async () => stuckReport(stuckTask("X-12")), 3).io);
        expect(notices(dir)).toEqual([
            summary(NEED_YOU),
            `  ⚠ stuck beads:X-12: ${REASON}`,
            summary(NEED_YOU),
            summary(NEED_YOU),
            stopLine(),
        ]);
    });

    it("tells the task again when its reason changes", async () => {
        const dir = state();
        const later = stuckTask("X-12", {
            reason: "repository-prerequisites",
            detail: "no OpenSpec root",
        });
        const h = harness(dir, async (n) => stuckReport(n === 1 ? stuckTask("X-12") : later), 3);
        await runLoop(h.io);
        expect(notices(dir)).toEqual([
            summary(NEED_YOU),
            `  ⚠ stuck beads:X-12: ${REASON}`,
            summary(NEED_YOU),
            "  ⚠ stuck beads:X-12: no OpenSpec root",
            summary(NEED_YOU),
            stopLine(),
        ]);
    });

    it("names five of 56 and counts the rest, once", async () => {
        const dir = state();
        const tasks = Array.from({ length: 56 }, (_, n) => stuckTask(`X-${n}`));
        await runLoop(harness(dir, async () => stuckReport(...tasks), 2).io);
        expect(notices(dir)).toEqual([
            summary(`${SELECT} · 56 need you`),
            ...[0, 1, 2, 3, 4].map((n) => `  ⚠ stuck beads:X-${n}: ${REASON}`),
            "  ⚠ stuck +51 more: see loop.log",
            summary(`${SELECT} · 56 need you`),
            stopLine(),
        ]);
    });

    it("records a task of another scope without a detail line or a count", async () => {
        const dir = state();
        await runLoop(
            harness(dir, async () => stuckReport(stuckTask("W-1", { scope: "work" })), 2).io,
        );
        expect(notices(dir)).toEqual([summary(SELECT), summary(SELECT), stopLine()]);
        expect(
            read(dir, "loop.stuck")
                .split("\n")
                .filter(Boolean)
                .map((line) => JSON.parse(line) as unknown),
        ).toEqual([{ task: "beads:W-1", exclusion: "repository", detail: REASON, scope: "work" }]);
    });

    it("remembers a task whose prerequisites could not be read, with no detail line", async () => {
        const dir = state();
        const unreadable = { source: "linear" as const, id: "DOT-1", reason: "cannot read" };
        const iteration = report("not-evaluable", [selected([], "personal", unreadable)]);
        await runLoop(harness(dir, async () => Promise.resolve(iteration), 2).io);
        expect(notices(dir)).toEqual([summary(SELECT), summary(SELECT), stopLine()]);
        expect(read(dir, "loop.stuck").trim().split("\n")).toEqual([
            JSON.stringify({
                task: "linear:DOT-1",
                exclusion: "unreadable-once",
                detail: "cannot read",
            }),
        ]);
    });

    it("tells the task again in a new loop", async () => {
        const dir = state();
        await runLoop(harness(dir, async () => stuckReport(stuckTask("X-12")), 1).io);
        await runLoop(harness(dir, async () => stuckReport(stuckTask("X-12")), 1).io);
        expect(notices(dir)).toEqual([
            summary(NEED_YOU),
            `  ⚠ stuck beads:X-12: ${REASON}`,
            stopLine(),
        ]);
    });

    it("follows the other detail lines of the iteration", async () => {
        const dir = state();
        const finalised = attempt({
            state: "completed",
            action: "finalised",
            stageNow: "proposal",
        });
        const h = harness(
            dir,
            async () =>
                Promise.resolve(
                    report("advance", [reconciled([finalised]), selected([stuckTask("X-12")])]),
                ),
            1,
        );
        await runLoop(h.io);
        expect(notices(dir).slice(1, 3)).toEqual([
            "  ✔ linear:DOT-98 grill-me → proposal",
            `  ⚠ stuck beads:X-12: ${REASON}`,
        ]);
    });
});

describe("runLoop and the active account", () => {
    it("evaluates, in each iteration, the account Claude Code is logged in as then", async () => {
        const dir = state();
        // The login is switched from ana to luis between the two iterations.
        const gate = gateOverLogins("ana@example.com", "luis@example.com");
        const h = harness(
            dir,
            async (n) => {
                const result = await gate.run();
                return report(result.outcome, [result], at(n));
            },
            2,
            { render: (done) => renderText(done, [quotaGateStep]) },
        );
        expect(await runLoop(h.io)).toBe(0);
        expect(gate.login.calls).toHaveLength(2);
        const accounts = read(dir, "loop.log")
            .split("\n")
            .filter((line) => line.startsWith("  account "));
        expect(accounts).toEqual([
            "  account   ana@example.com — claude@1a2b3c4d · Claude · ana@example.com · Pro",
            "  account   luis@example.com — claude@9f8e7d6c · Claude · luis@example.com · Pro",
        ]);
    });
});

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;

const ran = (check: UpdateCheck): LoopUpdate => ({ ran: true, check });
const LOCK_HELD: LoopUpdate = { ran: false, reason: "another run holds the run lock" };

// The update checks answer in turn, the last one again once they run out.
function updates(...each: LoopUpdate[]) {
    const calls: Date[] = [];
    return {
        calls,
        bind: (clock: { now: Date }) => async () => {
            calls.push(clock.now);
            const next = each[Math.min(calls.length, each.length) - 1];
            return next === undefined
                ? Promise.reject(new Error("no answer"))
                : Promise.resolve(next);
        },
    };
}

// A loop on a ticking clock that checks after every iteration (a 1-minute check interval,
// a 10-minute wait) unless `overrides` say otherwise.
function checking(
    dir: string,
    answers: ReturnType<typeof updates>,
    iterations: number,
    overrides: Partial<LoopIo> = {},
) {
    const clock = { now: NOW };
    const h = harness(dir, outcomes("wait"), iterations, {
        updateMinutes: () => 1,
        ...overrides,
    });
    ticking(h, clock);
    h.io.updateCheck = overrides.updateCheck ?? answers.bind(clock);
    return { ...h, clock };
}

const RESTART = "↻ update 2.7.0 → 2.8.0: restarting the loop · /reload-plugins to load it here";
const logLines = (dir: string) => read(dir, "loop.log").split("\n").filter(Boolean);

describe("runLoop update check between iterations", () => {
    it("checks after the first iteration, before it waits (first iteration)", async () => {
        const dir = state();
        const answers = updates(ran(updateResult("current")));
        let waitedAfter = 0;
        const h = checking(dir, answers, 1);
        const wait = h.io.wait;
        h.io.wait = async (ms, signal) => {
            waitedAfter = answers.calls.length;
            return wait(ms, signal);
        };
        expect(await runLoop(h.io)).toBe(0);
        expect(waitedAfter).toBe(1);
        expect(notices(dir)).toEqual([summary(), "09:10 ■ loop stopped: received SIGTERM"]);
    });

    it("waits without a check 30 minutes after the last one, at 60 minutes (not due)", async () => {
        const dir = state();
        const answers = updates(ran(updateResult("current")));
        const h = checking(dir, answers, 4, {
            updateMinutes: () => 60,
            intervalMs: () => 30 * MINUTE_MS,
        });
        await runLoop(h.io);
        expect(answers.calls.map((at) => formatTime(at))).toEqual(["09:00", "10:00"]);
    });

    it("records the iteration's lines and the check's lines in one write (one record per iteration)", async () => {
        const dir = state();
        const finalised = attempt({
            state: "completed",
            action: "finalised",
            stageNow: "proposal",
        });
        const iteration = report("advance", [
            reconciled([finalised]),
            launched("proposal", "X-12"),
        ]);
        let during: string[] = [];
        const h = harness(dir, async () => Promise.resolve(iteration), 1, {
            updateMinutes: () => 60,
            updateCheck: async () => {
                during = notices(dir);
                return Promise.resolve(ran(updateResult("installed")));
            },
        });
        let before: string[] = [];
        const wait = h.io.wait;
        h.io.wait = async (ms, signal) => {
            before = notices(dir);
            return wait(ms, signal);
        };
        await runLoop(h.io);
        expect(during).toEqual([]);
        expect(before).toHaveLength(3);
        expect(before[0]).toMatch(/^09:00 ▶ launched .*proposal beads:X-12 · next 09:10$/);
        expect(before.slice(1)).toEqual([
            "  ✔ linear:DOT-98 grill-me → proposal",
            `09:00 ${RESTART}`,
        ]);
    });

    it("never calls the check when updateCheckMinutes is 0 (turned off)", async () => {
        const dir = state();
        const answers = updates(ran(updateResult("installed")));
        const h = checking(dir, answers, 3, { updateMinutes: () => 0 });
        expect(await runLoop(h.io)).toBe(0);
        expect(answers.calls).toEqual([]);
        expect(read(dir, "loop.log")).not.toContain("update");
    });

    it("tries again at the next iteration when the run lock was held, and logs it", async () => {
        const dir = state();
        const answers = updates(LOCK_HELD, ran(updateResult("current")));
        const h = checking(dir, answers, 3, { updateMinutes: () => 60 });
        await runLoop(h.io);
        expect(answers.calls.map((at) => formatTime(at))).toEqual(["09:00", "09:10"]);
        expect(logLines(dir)).toContain("update check skipped: another run holds the run lock");
        expect(notices(dir).filter((line) => line.includes("update"))).toEqual([]);
    });

    it("runs no check after a stop request", async () => {
        const dir = state();
        const answers = updates(ran(updateResult("installed")));
        const h = checking(dir, answers, 9);
        const controller = new AbortController();
        h.io.stopSignal = () => controller.signal;
        h.io.iterate = async () => {
            controller.abort("received SIGINT");
            return outcomes("wait")(1);
        };
        expect(await runLoop(h.io)).toBe(0);
        expect(answers.calls).toEqual([]);
        expect(notices(dir)).toEqual([summary(), stopLine("received SIGINT")]);
    });

    it("records none of the check's lines when a stop is asked during it (stop during the check)", async () => {
        const dir = state();
        const controller = new AbortController();
        const h = checking(dir, updates(), 9, {
            updateCheck: async () => {
                controller.abort("received SIGTERM");
                return Promise.resolve(ran(updateResult("installed")));
            },
        });
        h.io.stopSignal = () => controller.signal;
        expect(await runLoop(h.io)).toBe(0);
        expect(notices(dir)).toEqual([summary(), stopLine()]);
    });

    it("logs each check's document as one JSON line with --json", async () => {
        const dir = state();
        const check = updateResult("current");
        const h = checking(dir, updates(ran(check), LOCK_HELD), 2, { json: true });
        await runLoop(h.io);
        expect(logLines(dir).map((line) => JSON.parse(line) as unknown)).toEqual([
            STARTED_JSON,
            report("wait", [], at(1)),
            check,
            report("wait", [], at(2)),
            LOCK_HELD,
        ]);
    });
});

describe("runLoop restart line", () => {
    it("records the restart line and goes on iterating on its own version (new release)", async () => {
        const dir = state();
        const h = checking(dir, updates(ran(updateResult("installed"))), 2);
        h.clock.now = new Date("2026-11-14T11:00:00.000Z");
        await runLoop(h.io);
        expect(h.iterations()).toBe(2);
        expect(notices(dir)).toEqual([
            "11:00 ⏸ nothing to launch · next 11:10",
            `11:00 ${RESTART}`,
            "11:10 ⏸ nothing to launch · next 11:20",
            "11:20 ■ loop stopped: received SIGTERM",
        ]);
    });

    it("records nothing when the next check finds the same version (next check, same version)", async () => {
        const dir = state();
        const answers = updates(ran(updateResult("installed")));
        await runLoop(checking(dir, answers, 3).io);
        expect(answers.calls).toHaveLength(3);
        expect(notices(dir).filter((line) => line.includes("↻"))).toEqual([`09:00 ${RESTART}`]);
    });

    it("records the line again 24 hours after it (a day without a restart)", async () => {
        const dir = state();
        const answers = updates(ran(updateResult("installed")));
        await runLoop(checking(dir, answers, 3, { intervalMs: () => DAY_MS / 2 }).io);
        expect(answers.calls).toHaveLength(3);
        expect(notices(dir).filter((line) => line.includes("↻"))).toEqual([
            `09:00 ${RESTART}`,
            `09:00 ${RESTART}`,
        ]);
        expect(notices(dir)[3]).toBe("09:00 ⏸ nothing to launch · next 21:00");
    });

    it("records the line for another installed version (second release)", async () => {
        const dir = state();
        const answers = updates(
            ran(updateResult("installed")),
            ran(updateResult("installed", "2.9.0")),
        );
        await runLoop(checking(dir, answers, 3).io);
        expect(notices(dir).filter((line) => line.includes("↻"))).toEqual([
            `09:00 ${RESTART}`,
            "09:10 ↻ update 2.7.0 → 2.9.0: restarting the loop · /reload-plugins to load it here",
        ]);
    });
});

describe("runLoop held update", () => {
    it("records the held line in place of the restart line, once (release that waits for a person)", async () => {
        const dir = state();
        const h = checking(dir, updates(ran(updateResult("held"))), 2);
        await runLoop(h.io);
        expect(h.iterations()).toBe(2);
        expect(notices(dir)).toEqual([
            summary(),
            "09:00 ⚠ update 2.7.0 → 2.8.0 waits for you: the QA stage needs a person to set it up · /autonomous:loop-restart when ready",
            "09:10 ⏸ nothing to launch · next 09:20",
            "09:20 ■ loop stopped: received SIGTERM",
        ]);
    });
});

describe("runLoop failed update checks", () => {
    const FAILED = "  ⚠ update check failed: cannot refresh the marketplace datf";

    it("tells the first of five failures and logs all five (outage across five checks)", async () => {
        const dir = state();
        const answers = updates(ran(updateResult("failed")));
        const h = checking(dir, answers, 5);
        await runLoop(h.io);
        expect(answers.calls).toHaveLength(5);
        expect(h.iterations()).toBe(5);
        expect(notices(dir).filter((line) => line.includes("update"))).toEqual([FAILED]);
        expect(notices(dir).slice(0, 2)).toEqual([summary(), FAILED]);
        expect(
            logLines(dir).filter(
                (line) => line === "update check failed: cannot refresh the marketplace datf",
            ),
        ).toHaveLength(5);
    });

    it("tells a failure again after a check that did not fail (failure after a recovery)", async () => {
        const dir = state();
        const failed = ran(updateResult("failed"));
        const answers = updates(failed, failed, ran(updateResult("current")), failed);
        await runLoop(checking(dir, answers, 4).io);
        expect(notices(dir).filter((line) => line.includes("update"))).toEqual([FAILED, FAILED]);
        expect(notices(dir)).toEqual([
            summary(),
            FAILED,
            "09:10 ⏸ nothing to launch · next 09:20",
            "09:20 ⏸ nothing to launch · next 09:30",
            "09:30 ⏸ nothing to launch · next 09:40",
            FAILED,
            "09:40 ■ loop stopped: received SIGTERM",
        ]);
    });
});

describe("runLoop from a copy that is not installed", () => {
    it("tells the skipped check once, at its first check (loop from a checkout)", async () => {
        const dir = state();
        const answers = updates(ran(updateResult("skipped")));
        await runLoop(checking(dir, answers, 3).io);
        expect(answers.calls).toHaveLength(3);
        expect(notices(dir).filter((line) => line.includes("update"))).toEqual([
            "  ↻ update check skipped: not an installed copy (/repo/plugins/autonomous)",
        ]);
        expect(notices(dir)[1]).toContain("skipped");
    });
});

describe("runLoop stop before its files are removed", () => {
    const REPLACED =
        "autonomous 2.7.0 was replaced 13 days ago and its files are removed tomorrow; run /autonomous:loop --apply";

    const HEDGED =
        "autonomous 2.7.0 may have been replaced 13 days ago, so its files may be removed soon; run /autonomous:loop --apply";

    it("stops after its next iteration when the mark is 13 days old (thirteen days without a restart)", async () => {
        const dir = state();
        const mark = new Date(NOW.getTime() - 13 * DAY_MS + 5 * MINUTE_MS);
        const h = checking(dir, updates(ran(updateResult("installed"))), 9, {
            orphanedAt: async () => Promise.resolve(mark),
        });
        expect(await runLoop(h.io)).toBe(0);
        expect(h.iterations()).toBe(2);
        expect(notices(dir)[0]).toBe("09:00 ⏸ nothing to launch · next 09:05");
        expect(notices(dir).slice(-2)).toEqual([
            "09:05 ⏸ nothing to launch · next 09:15",
            `09:05 ■ loop stopped: ${REPLACED}`,
        ]);
        expect(existsSync(join(dir, "loop.lock"))).toBe(false);
    });

    it("ends a wait longer than the time left at 13 days (an interval longer than the time left)", async () => {
        const dir = state();
        const mark = new Date(NOW.getTime() - 12 * DAY_MS + 30 * MINUTE_MS);
        const h = checking(dir, updates(ran(updateResult("installed"))), 9, {
            intervalMs: () => 2 * DAY_MS,
            orphanedAt: async () => Promise.resolve(mark),
        });
        await runLoop(h.io);
        expect(h.iterations()).toBe(2);
        expect(h.clock.now.getTime() - mark.getTime()).toBe(13 * DAY_MS);
        expect(notices(dir)[0]).toBe("09:00 ⏸ nothing to launch · next 09:30");
        expect(notices(dir).at(-1)).toBe(`09:30 ■ loop stopped: ${REPLACED}`);
    });

    it("counts from the first check that found another version without a mark (no mark on the directory)", async () => {
        const dir = state();
        const answers = updates(ran(updateResult("current")), ran(updateResult("installed")));
        const h = checking(dir, answers, 9, { intervalMs: () => 13 * DAY_MS });
        await runLoop(h.io);
        expect(h.iterations()).toBe(3);
        expect(notices(dir).at(-1)).toBe(`09:00 ■ loop stopped: ${HEDGED}`);
    });

    it("stops with checks turned off (update checks turned off)", async () => {
        const dir = state();
        const answers = updates(ran(updateResult("installed")));
        const h = checking(dir, answers, 9, {
            updateMinutes: () => 0,
            orphanedAt: async () => Promise.resolve(new Date(NOW.getTime() - 13 * DAY_MS)),
        });
        await runLoop(h.io);
        expect(answers.calls).toEqual([]);
        expect(notices(dir)).toEqual([summary(), `09:00 ■ loop stopped: ${REPLACED}`]);
    });

    it("counts a mark that cannot be read as none, and names no version it does not know", async () => {
        const dir = state();
        const answers = updates(ran(updateResult("installed")));
        const h = checking(dir, answers, 9, {
            version: null,
            intervalMs: () => 13 * DAY_MS,
            orphanedAt: async () => Promise.reject(new Error("EACCES")),
        });
        await runLoop(h.io);
        expect(h.iterations()).toBe(2);
        expect(notices(dir).at(-1)).toBe(
            "09:00 ■ loop stopped: autonomous may have been replaced 13 days ago, so its files may be removed soon; run /autonomous:loop --apply",
        );
    });
});

describe("runLoop recorded arguments", () => {
    const flags = {
        apply: true,
        force: false,
        json: false,
        grills: undefined,
        parallel: 3,
        interval: undefined,
    };

    it("records the loop's flags once it holds the lock, replacing an earlier loop's (arguments of the live loop)", async () => {
        const dir = state();
        writeFileSync(
            join(dir, "loop.args.json"),
            JSON.stringify({ args: ["--apply", "--force"] }),
        );
        let during: string[] | null = null;
        const h = harness(
            dir,
            async (n) => {
                during = await readLoopArgs(dir);
                return outcomes("wait")(n);
            },
            1,
            { args: loopFlags(flags) },
        );
        await runLoop(h.io);
        expect(during).toEqual(["--apply", "--parallel", "3"]);
    });

    it("stops with a runner error when the arguments cannot be written", async () => {
        const dir = state();
        mkdirSync(join(dir, "loop.args.json", "taken"), { recursive: true });
        const h = harness(dir, outcomes("wait"), 1, { args: loopFlags(flags) });
        expect(await runLoop(h.io)).toBe(1);
        expect(h.iterations()).toBe(0);
        expect(allNotices(dir)).toHaveLength(1);
        expect(allNotices(dir).at(-1)).toMatch(/^09:00 ■ loop stopped: runner error: /);
    });
});

// Change report-loop-activity: the start line, the step lines and the step log lines.
const REASONS = { text: "4 open attempts", separator: " · " } as const satisfies StepFact;
const LAUNCHING = {
    text: "🔥 grill-me linear:DOT-227",
    separator: " ",
} as const satisfies StepFact;
const FACTS: Partial<Record<string, StepFact>> = { reconcile: REASONS, launch: LAUNCHING };
const EVERY_STEP = ["reconcile", "capacity", "quota-gate", "select", "launch", "label-triage"];
const step = (id: string) => {
    const fact = FACTS[id];
    return `09:00 ⋯ ${id}${fact === undefined ? "" : `${fact.separator}${fact.text}`}`;
};
const isStep = (line: string) => line.includes(" ⋯ ");

// An iteration that runs `steps`, each taking 7.4 seconds, and ends with the last one's outcome;
// `during` is called once each step has started.
function running(
    steps: readonly string[],
    last: StepOutcome = "advance",
    during: (id: string) => void = () => undefined,
) {
    return async (n: number, _stop: AbortController, observer: StepObserver) => {
        for (const [i, id] of steps.entries()) {
            await observer.started(id, FACTS[id]);
            during(id);
            await observer.ended(id, i === steps.length - 1 ? last : "advance", 7400);
        }
        return report(last, [], at(n));
    };
}

describe("runLoop start line", () => {
    it("opens the notices, before the first step runs (first notice)", async () => {
        const dir = state();
        let before: string[] = [];
        const h = harness(
            dir,
            async (n, stop, observer) => {
                before = allNotices(dir);
                return running(["reconcile"])(n, stop, observer);
            },
            1,
        );
        await runLoop(h.io);
        expect(before).toEqual([START]);
        expect(h.out[0]).toBe(START);
        expect(logLines(dir)[0]).toBe("2026-11-14T09:00:00Z ▷ loop started");
    });

    it("carries no escape character, and neither does a step line (start and step lines)", async () => {
        const dir = state();
        await runLoop(harness(dir, running(["reconcile"]), 1).io);
        const [start, reconcile] = allNotices(dir);
        expect(start).toMatch(/^09:00 ▷ /);
        expect(reconcile).toMatch(/^09:00 ⋯ /);
        expect(`${start}${reconcile}`).not.toContain(String.fromCharCode(27));
    });
});

// An iteration of steps with these results, run and observed as the loop runs its own.
function piped(results: readonly StepResult[]) {
    const steps = results.map((result): Step => {
        const base = result.step === "label-triage" ? labelTriageStep : { id: result.step };
        return { ...base, run: async () => Promise.resolve(result), render: () => "" };
    });
    return async (n: number, _stop: AbortController, observer: StepObserver) => {
        const observed = observeSteps(steps, observer, () => NOW);
        const run = await runSteps(observed, triageContext({ trackers: trackers([], {}) }));
        return report(run.outcome, run.results, at(n));
    };
}

const PASSED = ["reconcile", "capacity", "quota-gate"].map((id) => stopStep(id, "advance", []));
const stepIds = (dir: string) =>
    allNotices(dir)
        .filter(isStep)
        .map((line) => line.split(" ", 3)[2]);

describe("runLoop with the triage after the launch", () => {
    it("Triage after a launch: the step lines in order, ▶ launched, and the triage's outcome in the log", async () => {
        const dir = state();
        const results = [
            ...PASSED,
            stopStep("select", "advance", []),
            launched("proposal", "X-12"),
            stopStep("label-triage", "not-evaluable", ["beads: bd failed"]),
        ];
        await runLoop(harness(dir, piped(results), 1).io);
        expect(stepIds(dir)).toEqual(EVERY_STEP);
        expect(notices(dir).at(-2)).toBe(summary("▶ launched ❔📝 proposal beads:X-12"));
        expect(logLines(dir)).toContain(
            "2026-11-14T09:00:00Z ⋯ label-triage ended: not-evaluable in 0.0s",
        );
    });

    it("First iteration with nothing to launch: label-triage's step line follows select's, and the summary names select", async () => {
        const dir = state();
        const results = [
            ...PASSED,
            stopStep("select", "wait", ["no candidate"]),
            launched("proposal", "X-12"),
            stopStep("label-triage", "not-evaluable", ["beads: bd failed"]),
        ];
        await runLoop(harness(dir, piped(results), 1).io);
        expect(stepIds(dir)).toEqual([
            "reconcile",
            "capacity",
            "quota-gate",
            "select",
            "label-triage",
        ]);
        expect(notices(dir).at(-2)).toBe(summary(`${SELECT}: no candidate`));
    });

    it("Dispatch with no host for the task: label-triage runs, launch does not, and the summary names dispatch", async () => {
        const dir = state();
        const results = [
            ...PASSED,
            stopStep("select", "advance", []),
            stopStep("dispatch", "wait", ["no host can take beads:X-12"]),
            launched("proposal", "X-12"),
            stopStep("label-triage", "advance", []),
        ];
        await runLoop(harness(dir, piped(results), 1).io);
        expect(stepIds(dir)).toEqual([
            "reconcile",
            "capacity",
            "quota-gate",
            "select",
            "dispatch",
            "label-triage",
        ]);
        expect(notices(dir).at(-2)).toBe(
            summary("⏸ nothing to launch: dispatch: no host can take beads:X-12"),
        );
    });
});

describe("runLoop step lines in the notices", () => {
    it("records each step of the first iteration in order, then the summary line (first iteration that launches)", async () => {
        const dir = state();
        await runLoop(harness(dir, running(EVERY_STEP), 1).io);
        expect(allNotices(dir)).toEqual([START, ...EVERY_STEP.map(step), summary(), stopLine()]);
    });

    it("records only the steps that run (only the steps that run)", async () => {
        const dir = state();
        const ran = ["reconcile", "capacity", "quota-gate"];
        await runLoop(harness(dir, running(ran, "wait"), 1).io);
        expect(allNotices(dir).filter(isStep)).toEqual(ran.map(step));
    });

    it("records no step line in a later iteration (later iteration)", async () => {
        const dir = state();
        await runLoop(harness(dir, running(["reconcile", "capacity"], "wait"), 2).io);
        expect(allNotices(dir)).toEqual([
            START,
            step("reconcile"),
            step("capacity"),
            summary(),
            summary(),
            stopLine(),
        ]);
    });

    it("records them again in a new loop's first iteration (after a restart)", async () => {
        const dir = state();
        await runLoop(harness(dir, running(["reconcile"]), 2).io);
        await runLoop(harness(dir, running(["reconcile"]), 1).io);
        expect(allNotices(dir)).toEqual([START, step("reconcile"), summary(), stopLine()]);
    });

    it("spends the first iteration on a held run lock: no step line in either (first iteration finds the run lock held)", async () => {
        const dir = state();
        const held = { ...report("not-evaluable"), lock: { error: "another run holds the lock" } };
        const h = harness(
            dir,
            async (n, stop, observer) =>
                n === 1 ? Promise.resolve(held) : running(["reconcile"])(n, stop, observer),
            2,
        );
        await runLoop(h.io);
        expect(allNotices(dir)).toEqual([
            START,
            summary("✖ not evaluable: another run holds the lock"),
            summary(),
            stopLine(),
        ]);
        expect(h.out.filter(isStep)).toEqual([step("reconcile")]);
    });
});

describe("runLoop lines of an iteration, as they happen", () => {
    it("records each step line in its own write, before the summary line (step lines before the summary)", async () => {
        const dir = state();
        const seen: string[][] = [];
        const during = () => {
            seen.push(allNotices(dir));
        };
        await runLoop(harness(dir, running(["reconcile", "capacity"], "wait", during), 1).io);
        expect(seen).toEqual([
            [START, step("reconcile")],
            [START, step("reconcile"), step("capacity")],
        ]);
        expect(allNotices(dir)).toEqual([
            START,
            step("reconcile"),
            step("capacity"),
            summary(),
            stopLine(),
        ]);
    });
});

describe("runLoop waiting for the run lock", () => {
    const LIMIT_MS = 5 * 60_000;
    const TASK_LOOP = "the task loop of linear:DOT-120";
    const waitingLine =
        "09:01 ⋯ busy: run lock held by the task loop of linear:DOT-120 since 08:59 · waiting until 09:05";

    function holdRunLock(dir: string, holder: string): void {
        const startedAt = "2026-11-14T08:59:00.000Z";
        writeFileSync(
            join(dir, "run.lock"),
            JSON.stringify({ pid: process.pid, startedAt, holder }),
        );
    }
    const freeRunLock = (dir: string) => {
        rmSync(join(dir, "run.lock"));
    };

    // A loop whose iteration takes the run lock as a run does, on a clock that only its waits move:
    // `onPoll` hears the time waited for the lock, and the loop stops in the interval that follows.
    function contended(
        dir: string,
        onPoll: (elapsedMs: number, stop: AbortController) => void,
        overrides: Partial<LoopIo> = {},
    ) {
        const controller = new AbortController();
        const clock = lockClock(NOW, (elapsed) => {
            onPoll(elapsed, controller);
        });
        const time = {
            now: clock.now,
            wait: async (ms: number) => {
                if (ms !== INTERVAL_MS) {
                    return clock.wait(ms);
                }
                controller.abort("received SIGTERM");
                return Promise.resolve();
            },
        };
        const h = harness(dir, outcomes("wait"), 1, {
            ...time,
            stopSignal: () => controller.signal,
            iterate: async (_, stop, onBusy) => {
                const options = { limitMs: LIMIT_MS, heldAs: "the loop", stop, onBusy };
                const lock = await lockWhenFree(dir, time, options);
                if (!lock.ok) {
                    return lock.stopped
                        ? null
                        : { ...report("not-evaluable"), lock: { error: lock.error } };
                }
                await lock.release();
                return report("wait");
            },
            ...overrides,
        });
        return { ...h, elapsed: clock.elapsed };
    }

    it("records one waiting line at the minute, with its holder and end (wait of over one minute)", async () => {
        const dir = state();
        holdRunLock(dir, TASK_LOOP);
        // The try at the minute writes the line, so it is there at the poll that follows.
        const meanwhile: Record<number, string[]> = {};
        const h = contended(dir, (elapsed) => {
            if (elapsed === 60_000 || elapsed === 65_000) {
                meanwhile[elapsed] = notices(dir);
            }
            if (elapsed === 240_000) {
                freeRunLock(dir);
            }
        });
        expect(await runLoop(h.io)).toBe(0);
        expect(meanwhile).toEqual({ 60_000: [], 65_000: [waitingLine] });
        const lines = [
            waitingLine,
            "09:04 ⏸ nothing to launch · next 09:14",
            "09:04 ■ loop stopped: received SIGTERM",
        ];
        expect(notices(dir)).toEqual(lines);
        expect(h.out).toEqual([START, ...lines]);
        expect(read(dir, "loop.log").split("\n", 2)[1]).toBe(
            "2026-11-14T09:01:00Z ⋯ busy: run lock held by the task loop of linear:DOT-120 since 2026-11-14T08:59:00Z · waiting until 2026-11-14T09:05:00Z",
        );
    });

    it("records none for a wait of 40 seconds (short wait)", async () => {
        const dir = state();
        holdRunLock(dir, TASK_LOOP);
        await runLoop(
            contended(dir, (elapsed) => {
                if (elapsed === 40_000) {
                    freeRunLock(dir);
                }
            }).io,
        );
        expect(notices(dir)).toEqual([summary(), stopLine()]);
        expect(read(dir, "loop.log")).not.toContain("busy");
    });

    it("adds none when the holder changes (holder changes)", async () => {
        const dir = state();
        holdRunLock(dir, TASK_LOOP);
        await runLoop(
            contended(dir, (elapsed) => {
                if (elapsed === 120_000) {
                    holdRunLock(dir, "the task loop of linear:DOT-98");
                }
                if (elapsed === 240_000) {
                    freeRunLock(dir);
                }
            }).io,
        );
        expect(notices(dir).filter((line) => line.includes("busy"))).toEqual([waitingLine]);
        expect(read(dir, "loop.log").split("busy")).toHaveLength(2);
    });

    it("ends on a stop during the wait, without waiting it out (stopped while waiting)", async () => {
        const dir = state();
        holdRunLock(dir, TASK_LOOP);
        const h = contended(dir, (elapsed, stop) => {
            if (elapsed === 120_000) {
                stop.abort("received SIGTERM");
            }
        });
        expect(await runLoop(h.io)).toBe(0);
        expect(h.elapsed()).toBe(120_000);
        expect(notices(dir)).toEqual([waitingLine, "09:02 ■ loop stopped: received SIGTERM"]);
        expect(read(dir, "loop.log")).not.toContain("outcome:");
        expect(existsSync(join(dir, "loop.lock"))).toBe(false);
    });

    it("logs the waiting line as one JSON object with --json (waiting line in the log)", async () => {
        const dir = state();
        holdRunLock(dir, TASK_LOOP);
        const h = contended(
            dir,
            (elapsed) => {
                if (elapsed === 120_000) {
                    freeRunLock(dir);
                }
            },
            { json: true },
        );

        expect(await runLoop(h.io)).toBe(0);

        const busy = read(dir, "loop.log").split("\n", 2)[1] ?? "";
        expect(JSON.parse(busy)).toEqual({
            at: "2026-11-14T09:01:00Z",
            event: "lock-wait",
            holder: TASK_LOOP,
            since: "2026-11-14T08:59:00Z",
            until: "2026-11-14T09:05:00Z",
        });
    });
});

describe("runLoop standard output", () => {
    it("prints every step line of every iteration and every notice, once (later iteration on the console)", async () => {
        const dir = state();
        const ran = ["reconcile", "capacity", "quota-gate"];
        const h = harness(dir, running(ran, "wait"), 3);
        await runLoop(h.io);
        const iteration = [...ran.map(step), summary()];
        expect(h.out).toEqual([START, ...iteration, ...iteration, ...iteration, stopLine()]);
        expect(allNotices(dir)).toEqual([START, ...iteration, summary(), summary(), stopLine()]);
    });

    it("prints a step line it also records only once (first iteration on the console)", async () => {
        const dir = state();
        const h = harness(dir, running(["reconcile"]), 1);
        await runLoop(h.io);
        expect(h.out.filter((line) => line === step("reconcile"))).toHaveLength(1);
    });

    it("prints no iteration report", async () => {
        const dir = state();
        const h = harness(dir, running(["reconcile"]), 1);
        await runLoop(h.io);
        expect(h.out.join("\n")).not.toContain("autonomous run");
    });
});

describe("runLoop step log lines", () => {
    it("logs a step's start and end in UTC to the second, with its outcome and duration (step that advances)", async () => {
        const dir = state();
        const clock = { now: new Date("2026-12-12T09:37:01.000Z") };
        const iterate = async (n: number, _stop: AbortController, observer: StepObserver) => {
            clock.now = new Date("2026-12-12T09:37:05.200Z");
            await observer.started("reconcile", REASONS);
            clock.now = new Date("2026-12-12T09:37:12.600Z");
            await observer.ended("reconcile", "advance", 7400);
            return report("advance", [], at(n));
        };
        await runLoop(harness(dir, iterate, 1, { now: () => clock.now }).io);
        expect(logLines(dir).slice(0, 3)).toEqual([
            "2026-12-12T09:37:01Z ▷ loop started",
            "2026-12-12T09:37:05Z ⋯ reconcile started · 4 open attempts",
            "2026-12-12T09:37:12Z ⋯ reconcile ended: advance in 7.4s",
        ]);
    });

    it("logs the steps of every iteration before its report (every iteration)", async () => {
        const dir = state();
        const ran = ["reconcile", "capacity", "quota-gate", "label-triage"];
        const h = harness(
            dir,
            async (n, stop, observer) => running(n === 1 ? ["reconcile"] : ran)(n, stop, observer),
            2,
        );
        await runLoop(h.io);
        const lines = logLines(dir);
        const second = lines.slice(lines.indexOf("outcome: advance") + 1);
        const logged = (id: string) => [
            `2026-11-14T09:00:00Z ⋯ ${id} started${id === "reconcile" ? " · 4 open attempts" : ""}`,
            `2026-11-14T09:00:00Z ⋯ ${id} ended: advance in 7.4s`,
        ];
        expect(second).toEqual([
            ...ran.flatMap(logged),
            `autonomous run — started ${at(2).toISOString()}`,
            "outcome: advance",
        ]);
        expect(allNotices(dir).filter(isStep)).toEqual([step("reconcile")]);
    });

    it("logs error as the outcome of a step that threw", async () => {
        const dir = state();
        const iterate = async (n: number, _stop: AbortController, observer: StepObserver) => {
            await observer.started("capacity", undefined);
            await observer.ended("capacity", "error", 1200);
            return report("not-evaluable", [], at(n));
        };
        await runLoop(harness(dir, iterate, 1).io);
        expect(logLines(dir)[2]).toBe("2026-11-14T09:00:00Z ⋯ capacity ended: error in 1.2s");
    });

    it("logs the step's report after its step lines, and prints only the step and summary lines (iteration recorded)", async () => {
        const dir = state();
        const h = harness(dir, running(["reconcile", "capacity"], "wait"), 1);
        await runLoop(h.io);
        expect(logLines(dir)).toEqual([
            "2026-11-14T09:00:00Z ▷ loop started",
            "2026-11-14T09:00:00Z ⋯ reconcile started · 4 open attempts",
            "2026-11-14T09:00:00Z ⋯ reconcile ended: advance in 7.4s",
            "2026-11-14T09:00:00Z ⋯ capacity started",
            "2026-11-14T09:00:00Z ⋯ capacity ended: wait in 7.4s",
            `autonomous run — started ${at(1).toISOString()}`,
            "outcome: wait",
        ]);
        expect(h.out).toEqual([START, step("reconcile"), step("capacity"), summary(), stopLine()]);
    });

    it("logs one JSON object per line with --json", async () => {
        const dir = state();
        await runLoop(
            harness(dir, running(["reconcile", "capacity"], "wait"), 1, { json: true }).io,
        );
        const at0 = "2026-11-14T09:00:00Z";
        expect(logLines(dir).map((line) => JSON.parse(line) as unknown)).toEqual([
            STARTED_JSON,
            { at: at0, event: "step-started", step: "reconcile", fact: "4 open attempts" },
            { at: at0, event: "step-ended", step: "reconcile", outcome: "advance", ms: 7400 },
            { at: at0, event: "step-started", step: "capacity" },
            { at: at0, event: "step-ended", step: "capacity", outcome: "wait", ms: 7400 },
            report("wait", [], at(1)),
        ]);
    });
});

describe("runLoop with the Beads pull step", () => {
    const failure = {
        result: "failed",
        kind: "pull",
        error: "cannot reach the remote",
    } as const;

    let workspace: SelectWorkspace;
    beforeEach(() => {
        workspace = selectWorkspace();
    });
    afterEach(async () => {
        await workspace.remove();
    });

    // The select step's own output after `pull`, over a Beads task that names no repository.
    const afterPull = async (pull: BeadsPullData): Promise<RunReport> => {
        const calls: string[] = [];
        const tasks = [workTask("beads", "X-12", ["personal", "AFK", "implement"])];
        const readers = [fakeReader("beads", tasks, calls)];
        const results = [beadsPull(pull)];
        const selection = await selectStep.run(
            selectContext({ workspace, calls, readers, results }),
        );
        return report(selection.outcome, [beadsPull(pull), selection]);
    };

    it("records its step lines between quota-gate's and select's (first iteration with Beads enabled)", async () => {
        const directory = state();
        const results = [
            ...PASSED,
            beadsPull(failure),
            stopStep("select", "advance", []),
            launched("proposal", "X-12"),
            stopStep("label-triage", "advance", []),
        ];
        await runLoop(harness(directory, piped(results), 1).io);
        expect(stepIds(directory)).toEqual([
            "reconcile",
            "capacity",
            "quota-gate",
            "beads-pull",
            "select",
            "launch",
            "label-triage",
        ]);
        expect(logLines(directory)).toEqual(
            expect.arrayContaining([
                "2026-11-14T09:00:00Z ⋯ beads-pull started",
                "2026-11-14T09:00:00Z ⋯ beads-pull ended: advance in 0.0s",
            ]),
        );
    });

    it("does not tell a stuck task again after a failed pull", async () => {
        const directory = state();
        const each = [
            await afterPull({ result: "pulled" }),
            await afterPull(failure),
            await afterPull({ result: "pulled" }),
        ];
        const looping = harness(
            directory,
            async (count) => Promise.resolve(each[count - 1] ?? report("wait")),
            3,
        );
        await runLoop(looping.io);
        expect(notices(directory).filter((line) => line.includes("⚠ stuck"))).toEqual([
            "  ⚠ stuck beads:X-12: no repository under the workspace root matches beads signals [none]",
        ]);
        expect(read(directory, "loop.stuck").split("\n").filter(Boolean)).toHaveLength(1);
    });

    it("writes no stuck task for a failed pull", async () => {
        const directory = state();
        const failed = await afterPull(failure);
        await runLoop(harness(directory, async () => Promise.resolve(failed), 2).io);
        expect(read(directory, "loop.stuck")).toBe("");
    });
});

const beadsNotices = (directory: string): string[] =>
    notices(directory).filter((line) => line.includes("Beads:"));

describe("runLoop lines about the Beads pull", () => {
    const WARNING =
        "  ⚠ Beads: the pull failed: cannot reach the remote · no Beads task is launched until a pull works";
    const WORKS = "  ✔ Beads: the pull no longer fails · its tasks can be launched again";
    const failed = report("wait", [
        beadsPull({ result: "failed", kind: "pull", error: "cannot reach the remote" }),
    ]);
    const pulled = report("wait", [beadsPull({ result: "pulled" })]);

    it("tells three failures and a success with one line each (three failures in a row)", async () => {
        const directory = state();
        const looping = harness(
            directory,
            async (count) => Promise.resolve(count < 4 ? failed : pulled),
            4,
        );
        await runLoop(looping.io);
        expect(notices(directory)).toEqual([
            summary(),
            WARNING,
            summary(),
            summary(),
            summary(),
            WORKS,
            stopLine(),
        ]);
    });

    it("tells the failure again in a new loop (new loop while the pull still fails)", async () => {
        const directory = state();
        await runLoop(harness(directory, async () => Promise.resolve(failed), 2).io);
        expect(beadsNotices(directory)).toEqual([WARNING]);
        await runLoop(harness(directory, async () => Promise.resolve(failed), 1).io);
        expect(beadsNotices(directory)).toEqual([WARNING]);
    });

    it("keeps what it told through an iteration that does not reach the pull", async () => {
        const directory = state();
        const waited = report("wait", [stopStep("quota-gate", "wait", [])]);
        const looping = harness(
            directory,
            async (count) => Promise.resolve(count === 2 ? waited : failed),
            3,
        );
        await runLoop(looping.io);
        expect(beadsNotices(directory)).toEqual([WARNING]);
    });

    it("records the line after the other detail lines", async () => {
        const directory = state();
        const iteration = report("wait", [
            beadsPull({ result: "failed", kind: "pull", error: "cannot reach the remote" }),
            selected([stuckTask("X-12")], "personal", null, [
                { source: "linear", id: "DOT-142", title: "Task DOT-142" },
            ]),
        ]);
        await runLoop(harness(directory, async () => Promise.resolve(iteration), 1).io);
        expect(notices(directory).slice(1, -1)).toEqual([
            "  ⚠ stuck beads:X-12: no repository label names a directory of the workspace",
            "  ⏭ no-loop 1: linear:DOT-142",
            WARNING,
        ]);
    });
});
