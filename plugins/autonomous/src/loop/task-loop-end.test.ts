import { describe, expect, it } from "vitest";

import type { ReconciledAttempt } from "../attempts/reconcile.ts";
import type { AttemptId } from "../attempts/record.ts";
import type { Dispatched } from "../dispatch/follow.ts";
import type { RunReport } from "../report.ts";
import type { StepResult } from "../runner.ts";
import type { Excluded, Exclusion } from "../select/types.ts";
import { stopNotice } from "./notices.ts";
import { taskLoopEnd, taskLoopWaitMs, type TaskLoopMemory } from "./task-loop-end.ts";
import { attempt, launched, launchWaited, reconciled, report, stopStep } from "./test-fixtures.ts";

const TASK = { source: "linear" as const, id: "DOT-120" };
const REF = "linear:DOT-120";
const IMPLEMENT = "linear:DOT-120:implement:1" as AttemptId;

function excluded(reason: Exclusion, detail: string | null = null): Excluded {
    return {
        source: "linear",
        id: "DOT-120",
        title: "Task DOT-120",
        reason,
        detail,
        stuck: false,
        scope: reason === "classification" ? null : "personal",
    };
}

// launch waits with the exclusion, as readUnit reports it; `said` is what follows "is excluded: ".
function excludedAs(
    reason: Exclusion,
    detail: string | null = null,
    said: string = reason,
): StepResult {
    return launchWaited(`${REF} is excluded: ${said}`, {
        waited: "excluded",
        excluded: excluded(reason, detail),
    });
}

const own = (overrides: Partial<ReconciledAttempt> = {}) =>
    attempt({ id: IMPLEMENT, ...overrides });

// An iteration: reconcile with the task's attempts, then launch's result.
function iteration(launch: StepResult, attempts: ReconciledAttempt[] = []): RunReport {
    return report(launch.outcome, [reconciled(attempts), launch]);
}

function end(done: RunReport, memory: TaskLoopMemory = { unreadable: false }): string | null {
    return taskLoopEnd(done, TASK, memory);
}

const TAKEN = excludedAs("taken");
const NOT_OPEN = launchWaited(`${REF} is not an open task`, { waited: "not-open" });

describe("taskLoopEnd: the rows of design D3", () => {
    it("ends on an attempt the iteration retains, naming it and the reason", () => {
        const retained = own({ before: "started", state: "retained", detail: "session exited" });
        expect(end(iteration(TAKEN, [retained]))).toBe(
            `${REF} needs you: ${IMPLEMENT} retained: session exited`,
        );
    });

    it("ends on an attempt retained before, without a reason when none is known", () => {
        const retained = own({ before: "retained", state: "retained", action: "none" });
        expect(end(iteration(TAKEN, [retained]))).toBe(`${REF} needs you: ${IMPLEMENT} retained`);
    });

    it("puts a retained attempt before every other row", () => {
        const retained = own({ before: "retained", state: "retained", action: "none" });
        expect(end(iteration(NOT_OPEN, [retained]))).toBe(
            `${REF} needs you: ${IMPLEMENT} retained`,
        );
    });

    it("ignores another task's retained attempt", () => {
        const other = attempt({ id: "beads:X-12:implement:1" as AttemptId, state: "retained" });
        expect(end(iteration(launched("implement", "X-1"), [other]))).toBeNull();
    });

    it("ends on a task that is not open (scenario Task not found)", () => {
        expect(end(iteration(NOT_OPEN))).toBe(`${REF} is not an open task`);
    });

    it("ends on a task never found, with no attempt and reconcile through (nothing to reconcile)", () => {
        const nothing = reconciled([]);
        nothing.reasons = ["nothing to reconcile"];
        expect(end(report("wait", [nothing, NOT_OPEN]))).toBe(`${REF} is not an open task`);
    });

    it("ends on a merged task once its last stage is finalised (scenario Task merged)", () => {
        const merge = own({
            id: "linear:DOT-120:ready-to-merge:1" as AttemptId,
            state: "completed",
            action: "finalised",
            stageNow: "closed",
        });
        expect(end(iteration(NOT_OPEN, [merge]))).toBe(`${REF} is not an open task`);
    });

    it("ends on a task merged by hand", () => {
        expect(end(iteration(excludedAs("merged", "pull request #12 merged")))).toBe(
            `${REF} merged by hand`,
        );
    });

    it("names the stage the finalised attempt reached when it has no stage yet (scenario Next stage without an implementation)", () => {
        const review = own({
            id: "linear:DOT-120:external-review:1" as AttemptId,
            state: "completed",
            action: "finalised",
            stageNow: "wrap-up",
        });
        expect(
            end(iteration(excludedAs("unsupported-stage", null, "unsupported stage"), [review])),
        ).toBe(`${REF} reached wrap-up, which has no stage yet`);
    });

    it("names the stage the exclusion's detail gives for a task loop started at it", () => {
        expect(
            end(iteration(excludedAs("unsupported-stage", "wrap-up", "unsupported stage"))),
        ).toBe(`${REF} reached wrap-up, which has no stage yet`);
    });

    it("names the stage launch reports with no implementation", () => {
        const waited = launchWaited("stage qa has no implementation", {
            waited: "no-implementation",
            stage: "qa",
        });
        expect(end(iteration(waited))).toBe(`${REF} reached qa, which has no stage yet`);
    });

    it("ends on a task that lacks a label group", () => {
        expect(end(iteration(excludedAs("classification")))).toBe(
            `${REF} needs you: lacks a label group`,
        );
        expect(end(iteration(excludedAs("classification", "scope, autonomy")))).toBe(
            `${REF} needs you: scope, autonomy`,
        );
    });

    it("ends on a marked task (scenario Marked task)", () => {
        expect(end(iteration(excludedAs("triage-me")))).toBe(`${REF} needs you: marked triage-me`);
    });

    it("names both open subtasks of a split task (scenario Split by its grill)", () => {
        expect(end(iteration(excludedAs("split", "linear:DOT-121, linear:DOT-122")))).toBe(
            `${REF} split into linear:DOT-121, linear:DOT-122`,
        );
    });

    it("ends on taken while no attempt of the task is open (scenario Taken by someone else)", () => {
        const done = own({ before: "completed", state: "completed", action: "none" });
        expect(end(iteration(TAKEN, [done]))).toBe(`${REF} taken by someone else`);
        expect(end(iteration(TAKEN))).toBe(`${REF} taken by someone else`);
    });

    it("ends on taken when launch's own check found it, with no attempt of the task open", () => {
        const carriesTaken = launchWaited(`${REF} carries taken`, { waited: "taken" });
        expect(end(iteration(carriesTaken))).toBe(`${REF} taken by someone else`);
    });

    it("gives the stuck reason of a task with no repository (scenario No repository)", () => {
        const reason = "no repository label names a directory of the workspace";
        expect(end(iteration(launchWaited(reason, { waited: "repository" })))).toBe(
            `${REF} needs you: ${reason}`,
        );
    });

    it.each([
        "implement is not supported on Bitbucket yet",
        "origin is on git.example.com, which is not a known forge",
    ])("ends on a forge the stage cannot use: %s", (reason) => {
        expect(end(iteration(launchWaited(reason, { waited: "prerequisites" })))).toBe(
            `${REF} needs you: ${reason}`,
        );
    });

    it("gives the reason of prerequisites that failed", () => {
        const reason = "the proposal has no tasks.md";
        expect(end(iteration(launchWaited(reason, { waited: "prerequisites" })))).toBe(
            `${REF} needs you: ${reason}`,
        );
    });
});

describe("taskLoopEnd: a closed task whose attempt is still open", () => {
    const MERGE = "linear:DOT-120:ready-to-merge:1" as AttemptId;

    it("waits while the task's ready-to-merge attempt is started", () => {
        const merge = own({ id: MERGE, before: "started", state: "started" });
        expect(end(iteration(NOT_OPEN, [merge]))).toBeNull();
    });

    it("waits while the attempt is completed with a cleanup pending", () => {
        const merge = own({
            id: MERGE,
            before: "started",
            state: "completed",
            action: "cleanup-pending",
            stageNow: "closed",
        });
        const step = reconciled([merge]);
        step.data.cleanups = [MERGE];
        expect(end(report("wait", [step, NOT_OPEN]))).toBeNull();
    });

    it("waits when reconcile did not run through", () => {
        const failed = stopStep("reconcile", "not-evaluable", ["cannot list attempts"]);
        expect(end(report("not-evaluable", [failed, NOT_OPEN]))).toBeNull();
    });

    it("ends on the iteration that finalises the attempt (scenario Task merged)", () => {
        const running = own({ id: MERGE, before: "started", state: "started" });
        expect(end(iteration(NOT_OPEN, [running]))).toBeNull();
        const finalised = own({
            id: MERGE,
            before: "started",
            state: "completed",
            action: "finalised",
            stageNow: "closed",
        });
        expect(end(iteration(NOT_OPEN, [finalised]))).toBe(`${REF} is not an open task`);
    });
});

describe("taskLoopEnd: unreadable prerequisites (design D4)", () => {
    const reason = "cannot read the pull request: gh exited 1";
    const unreadable = () =>
        iteration(launchWaited(reason, { waited: "unreadable-prerequisites" }));

    it("waits the first time and ends the second iteration in a row", () => {
        const memory = { unreadable: false };
        expect(end(unreadable(), memory)).toBeNull();
        expect(memory.unreadable).toBe(true);
        expect(end(unreadable(), memory)).toBe(`${REF} needs you: ${reason}`);
    });

    it("starts again after a readable iteration in between", () => {
        const memory = { unreadable: false };
        expect(end(unreadable(), memory)).toBeNull();
        expect(end(iteration(TAKEN, [own()]), memory)).toBeNull();
        expect(memory.unreadable).toBe(false);
        expect(end(unreadable(), memory)).toBeNull();
    });

    it("goes on through any number of forge failures (scenario Forge that cannot be used)", () => {
        const memory = { unreadable: false };
        const failed = iteration(
            launchWaited("gh pr list: error connecting to api.github.com", {
                waited: "forge-failure",
            }),
        );
        expect([1, 2, 3].map(() => end(failed, memory))).toEqual([null, null, null]);

        // It neither counts as an unreadable read nor joins the two around it.
        expect(end(unreadable(), memory)).toBeNull();
        expect(end(failed, memory)).toBeNull();
        expect(end(unreadable(), memory)).toBeNull();
        expect(end(unreadable(), memory)).toBe(`${REF} needs you: ${reason}`);
    });

    it("starts again after an iteration that found the run lock held", () => {
        const memory = { unreadable: false };
        expect(end(unreadable(), memory)).toBeNull();
        expect(
            end(
                { ...report("not-evaluable"), lock: { error: "another run holds run.lock" } },
                memory,
            ),
        ).toBeNull();
        expect(end(unreadable(), memory)).toBeNull();
    });
});

describe("taskLoopEnd: a host that is another machine, with the iteration stopped before launch", () => {
    const detail =
        "the task's attempts are on studio, and only the loop with --apply launches there";
    const THERE: Dispatched = {
        launch: "launch-1",
        task: REF,
        stage: "implement",
        attempt: IMPLEMENT,
        state: "started",
        needsHuman: false,
    };
    const gate = (outcome: "wait" | "not-evaluable" = "wait") =>
        stopStep("quota-gate", outcome, ["weekly window at 100%"]);

    // reconcile as it reports the task's host, with what is still open there.
    function heldThere(open: Dispatched[] = [], attempts: ReconciledAttempt[] = []) {
        const unanswered = { kind: "not-asked" as const, reason: "no host is asked" };
        const hosts = [{ host: "studio", unanswered, errors: [], notes: [], open }];
        const step = reconciled(attempts, open.length === 0 ? undefined : hosts);
        step.data.taskHost = { host: "studio", detail };
        return step;
    }

    it.each(["wait", "not-evaluable"] as const)("ends when the quota gate is %s", (outcome) => {
        expect(end(report(outcome, [heldThere(), gate(outcome)]))).toBe(`${REF} ${detail}`);
    });

    it.each<[string, Partial<Dispatched>]>([
        ["an attempt open there", {}],
        ["a launch there that is not settled", { attempt: null, state: null }],
        ["a cleanup pending there", { state: "completed" }],
    ])("waits on %s", (_, changes) => {
        expect(end(report("wait", [heldThere([{ ...THERE, ...changes }]), gate()]))).toBeNull();
    });

    it("waits on an attempt open here", () => {
        expect(end(report("wait", [heldThere([], [own()]), gate()]))).toBeNull();
    });

    it("waits when reconcile did not run through", () => {
        const failed = { ...heldThere(), outcome: "not-evaluable" as const };
        expect(end(report("not-evaluable", [failed, gate()]))).toBeNull();
    });

    it("waits when capacity is what stopped the iteration", () => {
        const capacity = stopStep("capacity", "not-evaluable", ["the slots cannot be counted"]);
        expect(end(report("not-evaluable", [heldThere(), capacity]))).toBeNull();
    });

    it("leaves the end to launch when it ran", () => {
        const blocked = excludedAs("blocked", "DOT-119", "blocked by DOT-119");
        const passed = stopStep("quota-gate", "advance", []);
        expect(end(report("wait", [heldThere(), passed, blocked]))).toBeNull();
    });
});

describe("taskLoopEnd: the waits that do not end it", () => {
    it("waits at the quota gate (scenario Quota exhausted)", () => {
        const quota = stopStep("quota-gate", "wait", ["5-hour window at 97%"]);
        expect(end(report("wait", [reconciled([]), quota]))).toBeNull();
    });

    it("waits on an unreachable tracker", () => {
        const broken = stopStep("launch", "not-evaluable", ["linear: request failed"]);
        expect(end(iteration(broken))).toBeNull();
    });

    it("waits on a held run lock", () => {
        expect(
            end({ ...report("not-evaluable"), lock: { error: "another run holds run.lock" } }),
        ).toBeNull();
    });

    it("waits on its own running attempt, which launch reports as taken (scenario Stage still running)", () => {
        expect(end(iteration(TAKEN, [own()]))).toBeNull();
    });

    it("waits on a started attempt launch reports as open", () => {
        const open = launchWaited(`attempt ${IMPLEMENT} is started`, { waited: "open-attempt" });
        expect(end(iteration(open, [own()]))).toBeNull();
    });

    it("waits while the session waits for the person (scenario Session waiting for the person)", () => {
        const grill = own({
            id: "linear:DOT-120:grill-me:1" as AttemptId,
            session: { state: "open", status: "waiting", busy: false, needsHuman: true },
        });
        expect(end(iteration(TAKEN, [grill]))).toBeNull();
    });

    it("waits on a pending cleanup though launch reports taken (scenario Cleanup pending)", () => {
        const done = own({ before: "started", state: "completed", action: "cleanup-pending" });
        const step = reconciled([done]);
        step.data.cleanups = [IMPLEMENT];
        expect(end(report("wait", [step, TAKEN]))).toBeNull();
    });

    it("waits on taken when reconcile did not run through", () => {
        const failed = stopStep("reconcile", "not-evaluable", ["cannot list attempts"]);
        expect(end(report("not-evaluable", [failed, TAKEN]))).toBeNull();
    });

    it("waits for the review bots (scenario Review bots still reviewing)", () => {
        expect(end(iteration(excludedAs("waiting-for-review-bots")))).toBeNull();
    });

    it("waits for replies in decision threads (scenario Decision threads without a reply)", () => {
        const said = "waiting for your replies in 2 decision threads";
        expect(end(iteration(excludedAs("waiting-for-replies", said, said)))).toBeNull();
    });

    it("waits for a person's new review (scenario Task loop waiting for a review)", () => {
        const said = "waiting for a new review from octocat";
        expect(end(iteration(excludedAs("waiting-for-review", said, said)))).toBeNull();
    });

    it("waits on an open blocker (scenario Open blocker)", () => {
        expect(end(iteration(excludedAs("blocked", "DOT-119", "blocked by DOT-119")))).toBeNull();
    });

    it("waits on a merge asked later (scenario Merge left for later)", () => {
        expect(end(iteration(excludedAs("asked-later")))).toBeNull();
    });

    it("goes on after a launch", () => {
        expect(end(iteration(launched("implement", "DOT-120")))).toBeNull();
    });
});

describe("the stop line of a task loop that ends", () => {
    it("starts with the time and the task and names the retained attempt (scenario Retained attempt)", () => {
        const retained = own({ before: "started", state: "retained", detail: "session exited" });
        const line = stopNotice("11:02", end(iteration(TAKEN, [retained])) ?? "");
        expect(line).toBe(
            `11:02 ■ loop stopped: ${REF} needs you: ${IMPLEMENT} retained: session exited`,
        );
    });
});

describe("taskLoopWaitMs (design D6)", () => {
    it("waits a minute after a held run lock and the interval otherwise", () => {
        const held = { ...report("not-evaluable"), lock: { error: "another run holds run.lock" } };
        expect(taskLoopWaitMs(held, 600_000)).toBe(60_000);
        expect(taskLoopWaitMs(report("wait"), 600_000)).toBe(600_000);
    });
});
