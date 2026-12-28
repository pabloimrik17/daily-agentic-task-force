import { rmSync } from "node:fs";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { ReconcileData } from "../attempts/reconcile.ts";
import { tempState as temporaryState } from "../attempts/test-fixtures.ts";
import type { Scope, Source } from "../config.ts";
import type { DispatchData } from "../dispatch/step.ts";
import { ATTEMPT } from "../hosts/request-fixtures.ts";
import { LABEL_TRIAGE } from "../label-triage/question-id.ts";
import { trackers, triageContext } from "../label-triage/test-fixtures.ts";
import type { HostState } from "../hosts/inventory.ts";
import type { LabelTriageData } from "../label-triage/step.ts";
import type { MarkRecord } from "../label-triage/write.ts";
import type { RunReport } from "../report.ts";
import type { Excluded, SelectData } from "../select/types.ts";
import { runSteps, type Step, type StepResult } from "../runner.ts";
import { timeFormatter } from "./time.ts";
import { withoutImplementation } from "../stages/test-fixtures.ts";
import { readNotices, TOLD_FORGE, UNREAD_ONCE, type StuckEntry } from "./files.ts";
import { runLoop, type LoopIo } from "./loop.ts";
import {
    forgeFailureNotices,
    heldNotice,
    inventoryLogEntry,
    inventoryNotices,
    iterationNotices,
    replacedReason,
    restartNotice,
    startLogLine,
    startNotice,
    stepEndedLogLine,
    stepNotice,
    stepStartedLogLine,
    stopNotice,
    stuckNotices,
    updateFailedDetail,
    updateSkippedDetail,
    waitingLogLine,
    waitingNotice,
} from "./notices.ts";
import { silentHostNotices } from "./silent-hosts.ts";
import { observeSteps } from "./step-observer.ts";
import {
    attempt,
    forgeFailure,
    launched,
    launchWaited,
    NO_TWG,
    reconciled,
    report,
    selected,
    selectedWithFailures,
    setAsideBy,
    stopStep,
    stuckTask,
    updateResult,
} from "./test-fixtures.ts";

function mark(
    source: Source,
    taskId: string,
    status: MarkRecord["status"] = "applied",
): MarkRecord {
    return { source, taskId, status, detail: null };
}

function triage(marked: MarkRecord[], markedRead = marked.length): StepResult<LabelTriageData> {
    return {
        step: LABEL_TRIAGE,
        tier: "code",
        outcome: "advance",
        reasons: [],
        data: {
            sources: [],
            records: [],
            conflicts: [],
            notJudged: [],
            remainder: 0,
            judgement: null,
            failures: [],
            marked,
            unmarked: [],
            markedRead,
        },
    };
}

const TIMES = { ended: "10:40", next: "10:50" };

const details = (iteration: RunReport, stuck: readonly string[] = []) =>
    iterationNotices(iteration, stuck, TIMES).slice(1);

const summary = (iteration: RunReport) => iterationNotices(iteration, [], TIMES)[0];

const finalised = attempt({ state: "completed", action: "finalised", stageNow: "proposal" });

describe("iterationNotices", () => {
    it("names the task, the stage it completed and the label it now carries", () => {
        expect(details(report("advance", [reconciled([finalised])]))).toEqual([
            "  ✔ linear:DOT-98 grill-me → proposal",
        ]);
    });

    it("says closed for a finalised attempt whose task is closed", () => {
        const closed = { ...finalised, stageNow: "closed" as const };
        expect(details(report("advance", [reconciled([closed])]))).toEqual([
            "  ✔ linear:DOT-98 grill-me → closed",
        ]);
    });

    it("tells a finalised attempt whose cleanup is still pending", () => {
        const pending = { ...finalised, action: "cleanup-pending" as const };
        expect(details(report("advance", [reconciled([pending])]))).toEqual([
            "  ✔ linear:DOT-98 grill-me → proposal",
        ]);
    });

    it("says so when the task carries no single stage label", () => {
        const unlabelled = { ...finalised, stageNow: null };
        expect(details(report("advance", [reconciled([unlabelled])]))).toEqual([
            "  ✔ linear:DOT-98 grill-me → no single stage label",
        ]);
    });

    it("names a newly retained attempt with its reason", () => {
        const retained = attempt({
            id: "linear:DOT-77:grill-me:1",
            state: "retained",
            action: "retained",
            detail: "session exited; stage grill-me check does not hold",
        });
        expect(details(report("advance", [reconciled([retained])]))).toEqual([
            "  ⚠ retained linear:DOT-77:grill-me:1: session exited; stage grill-me check does not hold",
        ]);
    });

    it("tells a pending attempt retained as ambiguous", () => {
        const ambiguous = attempt({
            before: "pending",
            state: "retained",
            action: "ambiguous",
            detail: "2 sessions share /w/x: a, b",
        });
        expect(details(report("advance", [reconciled([ambiguous])]))).toEqual([
            "  ⚠ retained linear:DOT-98:grill-me:1: 2 sessions share /w/x: a, b",
        ]);
    });

    it("ends a finalised QA attempt's line with what it left out", () => {
        const qa = attempt({
            id: "linear:DOT-121:qa:1",
            state: "completed",
            action: "finalised",
            stageNow: "external-review",
            qa: "QA skip: an iOS device",
        });
        expect(details(report("advance", [reconciled([qa])]))).toEqual([
            "  ✔ linear:DOT-121 qa → external-review · QA skip: an iOS device",
        ]);
    });

    it("ends a newly retained QA attempt's line with what it did not run, told once", () => {
        const qa = attempt({
            id: "linear:DOT-121:qa:1",
            state: "retained",
            action: "retained",
            detail: "session stopped; no result marker",
            qa: "QA did not run 2 of 3 scenarios: the terminal recorder is missing",
        });
        const still = { ...qa, before: "retained" as const, action: "none" as const };
        expect(details(report("advance", [reconciled([qa])]))).toEqual([
            "  ⚠ retained linear:DOT-121:qa:1: session stopped; no result marker · QA did not run 2 of 3 scenarios: the terminal recorder is missing",
        ]);
        expect(details(report("advance", [reconciled([still])]))).toEqual([]);
    });

    it("tells a retained attempt once, not in the iterations after", () => {
        const still = attempt({ before: "retained", state: "retained", action: "none" });
        expect(details(report("advance", [reconciled([still])]))).toEqual([]);
    });

    it("records nothing for a session waiting for the person", () => {
        const waiting = attempt({
            session: { state: "open", status: "waiting", busy: false, needsHuman: true },
        });
        expect(details(report("advance", [reconciled([waiting])]))).toEqual([]);
    });

    it("keeps the attempts' order", () => {
        const retained = attempt({
            id: "linear:DOT-99:grill-me:2",
            state: "retained",
            action: "retained",
            detail: "gone",
        });
        expect(details(report("advance", [reconciled([finalised, retained])]))).toEqual([
            "  ✔ linear:DOT-98 grill-me → proposal",
            "  ⚠ retained linear:DOT-99:grill-me:2: gone",
        ]);
    });
});

describe("iterationNotices summary line", () => {
    it("names the stage with its emoji and the task of a launch (launch)", () => {
        const steps = [reconciled([]), launched("proposal", "X-12")];
        expect(summary(report("advance", steps))).toBe(
            "10:40 ▶ launched 📝 proposal beads:X-12 · next 10:50",
        );
    });

    it("records the same launch line when the launch warns that by-autonomous was not added", () => {
        const step = launched("proposal", "X-12");
        const warned = { ...step, reasons: [...step.reasons, "warning: by-autonomous: exit 1"] };
        const plain = report("advance", [reconciled([]), step]);
        const iteration = report("advance", [reconciled([]), warned]);
        expect(summary(iteration)).toBe("10:40 ▶ launched 📝 proposal beads:X-12 · next 10:50");
        expect(summary(iteration)).toBe(summary(plain));
        expect(details(iteration)).toEqual(details(plain));
    });

    it("leaves out the emoji and its space for a stage that declares none", () => {
        withoutImplementation("wrap-up");
        const steps = [launched("wrap-up", "X-12")];
        expect(summary(report("advance", steps))).toBe(
            "10:40 ▶ launched wrap-up beads:X-12 · next 10:50",
        );
    });

    const unread = stopStep(LABEL_TRIAGE, "not-evaluable", ["beads: bd failed"]);

    it("names the launch when the triage after it is not evaluable (triage after a launch)", () => {
        const steps = [launched("proposal", "X-12"), unread];
        expect(summary(report("not-evaluable", steps))).toBe(
            "10:40 ▶ launched 📝 proposal beads:X-12 · next 10:50",
        );
    });

    it.each([
        ["advanced", triage([])],
        ["was not evaluable", unread],
    ])(
        "names the select that waited when the triage after it %s (triage after nothing to launch)",
        (_, after) => {
            const steps = [stopStep("select", "wait", ["no candidate"]), after];
            expect(summary(report("wait", steps))).toBe(
                "10:40 ⏸ nothing to launch: select: no candidate · next 10:50",
            );
        },
    );

    it("names the step that waited and its first reason (slots full)", () => {
        const steps = [
            reconciled([]),
            stopStep("capacity", "wait", ["every slot kind is full", "second reason"]),
        ];
        expect(summary(report("wait", steps))).toBe(
            "10:40 ⏸ nothing to launch: capacity: every slot kind is full · next 10:50",
        );
    });

    it("names the step and the first reason of an iteration that is not evaluable", () => {
        const steps = [stopStep("select", "not-evaluable", ["cannot read tasks"])];
        expect(summary(report("not-evaluable", steps))).toBe(
            "10:40 ✖ not evaluable: select: cannot read tasks · next 10:50",
        );
    });

    it("names the reason of the run lock when no step ran (not evaluable)", () => {
        const locked = { ...report("not-evaluable"), lock: { error: "run lock held by pid 42" } };
        expect(summary(locked)).toBe("10:40 ✖ not evaluable: run lock held by pid 42 · next 10:50");
    });

    it("names only the step when it gave no reason, without a trailing colon", () => {
        const steps = [stopStep("quota", "wait", [])];
        expect(summary(report("wait", steps))).toBe(
            "10:40 ⏸ nothing to launch: quota · next 10:50",
        );
    });

    it("takes the first step that did not advance", () => {
        const steps = [
            stopStep("reconcile", "advance", []),
            stopStep("quota", "wait", ["quota spent"]),
            stopStep("select", "not-evaluable", ["late"]),
        ];
        expect(summary(report("wait", steps))).toContain("quota: quota spent");
    });

    it("uses the next time it is given (interval changed)", () => {
        const steps = [launched("proposal", "X-12")];
        const line = iterationNotices(report("advance", steps), [], {
            ended: "10:40",
            next: "10:45",
        })[0];
        expect(line).toMatch(/ · next 10:45$/);
    });

    it("names the launch step when it advanced without an attempt", () => {
        const { data, ...step } = launched("proposal", "X-12");
        const dry = { ...step, data: { ...(data as object), attempt: null } };
        expect(summary(report("advance", [reconciled([]), dry]))).toBe(
            "10:40 ⏸ nothing to launch: launch: launched · next 10:50",
        );
    });

    it("names every open blocker of a task loop's task that waits (scenario Open blocker)", () => {
        const blocked = launchWaited("linear:DOT-120 is excluded: blocked by DOT-119, DOT-118", {
            waited: "excluded",
        });
        expect(summary(report("wait", [reconciled([]), blocked]))).toBe(
            "10:40 ⏸ nothing to launch: launch: linear:DOT-120 is excluded: blocked by DOT-119, DOT-118 · next 10:50",
        );
    });

    it("says nothing was launched for a report whose steps all advanced and none launched", () => {
        expect(summary(report("advance", [reconciled([])]))).toBe(
            "10:40 ⏸ nothing to launch · next 10:50",
        );
    });
});

describe("iterationNotices stuck count in the summary line", () => {
    const stuckThree = [1, 2, 3].map((n) => stuckTask(`X-${n}`));

    it("counts every stuck task of the machine scope, told or not (three stuck tasks already told)", () => {
        const steps = [selected(stuckThree), launched("proposal", "X-12")];
        const iteration = report("advance", steps);
        expect(summary(iteration)).toBe(
            "10:40 ▶ launched 📝 proposal beads:X-12 · 3 need you · next 10:50",
        );
        expect(details(iteration)).toEqual([]);
    });

    it("carries the count before the next time on a waiting iteration", () => {
        const steps = [selected(stuckThree)];
        expect(summary(report("wait", steps))).toBe(
            "10:40 ⏸ nothing to launch: select · 3 need you · next 10:50",
        );
    });

    it("leaves out stuck tasks of another scope and tasks that are not stuck", () => {
        const tasks = [
            stuckTask("W-1", { scope: "work" }),
            stuckTask("B-1", { reason: "blocked", stuck: false }),
            stuckTask("N-1", { scope: null }),
            stuckTask("X-1"),
        ];
        expect(summary(report("wait", [selected(tasks)]))).toContain(" · 1 need you · ");
    });

    it("carries no count with none stuck", () => {
        const steps = [selected([stuckTask("B-1", { reason: "blocked", stuck: false })])];
        expect(summary(report("wait", steps))).not.toContain("need you");
    });

    it("carries no count when selection did not run (quota gate)", () => {
        const steps = [stopStep("quota", "wait", ["quota spent"])];
        expect(summary(report("wait", steps))).not.toContain("need you");
    });
});

describe("iterationNotices stuck count follows the accepted scopes", () => {
    it("Both scopes on a work machine: counts the stuck work and personal tasks", () => {
        const tasks = [
            stuckTask("W-1", { scope: "work" }),
            stuckTask("W-2", { scope: "work" }),
            stuckTask("P-1", { scope: "personal" }),
        ];
        expect(summary(report("wait", [selected(tasks, "work")]))).toContain(" · 3 need you · ");
    });

    it("Other scope: a personal machine leaves out a stuck work task", () => {
        const tasks = [stuckTask("W-1", { scope: "work" }), stuckTask("P-1")];
        expect(summary(report("wait", [selected(tasks, "personal")]))).toContain(
            " · 1 need you · ",
        );
    });
});

describe("iterationNotices scope counts in the summary line", () => {
    const setAside = (ids: string[]): SelectData["setAside"] =>
        ids.map((id) => ({
            source: "beads",
            id,
            title: `Task ${id}`,
            scope: "personal",
            stage: "implement",
            reason: "lower-scope-tier",
        }));

    function withSetAside(
        step: ReturnType<typeof selected>,
        entries: SelectData["setAside"],
    ): ReturnType<typeof selected> {
        return { ...step, outcome: "advance", data: { ...step.data, setAside: entries } };
    }

    const notAccepted = (count: number) =>
        Array.from({ length: count }, (_, n) =>
            stuckTask(`W-${n}`, {
                reason: "scope-not-accepted",
                detail: null,
                stuck: false,
                scope: "work",
            }),
        );

    it("Work tasks on a personal machine: counts them, with no detail line and no notice", () => {
        const steps = [selected(notAccepted(12), "personal"), launched("proposal", "X-12")];
        const iteration = report("advance", steps);
        expect(summary(iteration)).toBe(
            "10:40 ▶ launched 📝 proposal beads:X-12 · 12 scope not accepted · next 10:50",
        );
        expect(details(iteration)).toEqual([]);
        expect(stuckNotices(iteration, [])).toEqual({ notices: [], entries: [] });
    });

    it("Personal task behind a work task: counts the candidates set aside as lower scope tier", () => {
        const step = withSetAside(selected([], "work"), [
            ...setAside(["P-1", "P-2"]),
            { ...setAside(["W-9"])[0]!, scope: "work", reason: "less-advanced-stage" },
        ]);
        const iteration = report("advance", [step, launched("proposal", "X-12")]);
        expect(summary(iteration)).toBe(
            "10:40 ▶ launched 📝 proposal beads:X-12 · 2 lower scope tier · next 10:50",
        );
        expect(details(iteration)).toEqual([]);
    });

    it("carries both counts in order, before need you", () => {
        const stuck = [stuckTask("X-1")];
        const step = withSetAside(
            selected([...notAccepted(3), ...stuck], "personal"),
            setAside(["P-1"]),
        );
        expect(summary(report("advance", [step, launched("proposal", "X-12")]))).toBe(
            "10:40 ▶ launched 📝 proposal beads:X-12 · 3 scope not accepted · 1 lower scope tier · 1 need you · next 10:50",
        );
    });

    it("Nothing excluded for scope: carries neither count", () => {
        const line = summary(report("advance", [selected([]), launched("proposal", "X-12")]));
        expect(line).not.toContain("scope not accepted");
        expect(line).not.toContain("lower scope tier");
    });

    it("does not count a task excluded for its scope among those that need you", () => {
        expect(summary(report("wait", [selected(notAccepted(2), "personal")]))).not.toContain(
            "need you",
        );
    });
});

describe("iterationNotices forge failures in the summary line", () => {
    const failure = forgeFailure();

    it("counts the tasks set aside beside a launch (scenario Failure that lasts)", () => {
        const step = selectedWithFailures([failure], setAsideBy(failure, 22));
        expect(summary(report("advance", [step, launched("proposal", "X-12")]))).toBe(
            "10:40 ▶ launched 📝 proposal beads:X-12 · 22 forge failure · next 10:50",
        );
    });

    it("comes after the scope counts and before need you (scenario With stuck tasks)", () => {
        const step = selectedWithFailures(
            [failure],
            [
                ...setAsideBy(failure, 2),
                ...["X-1", "X-2", "X-3"].map((id) => stuckTask(id)),
                stuckTask("W-1", { reason: "scope-not-accepted", stuck: false, scope: "work" }),
            ],
        );
        expect(summary(report("wait", [step]))).toBe(
            "10:40 ⏸ nothing to launch: select · 1 scope not accepted · 2 forge failure · 3 need you · next 10:50",
        );
    });

    it("counts only the tasks of an accepted scope, and leaves out a count of 0", () => {
        const work = setAsideBy(failure, 3, "work");
        const mixed = selectedWithFailures([failure], [...setAsideBy(failure, 1), ...work]);
        expect(summary(report("wait", [mixed]))).toContain(" · 1 forge failure · ");
        expect(summary(report("wait", [selectedWithFailures([failure], work)]))).toBe(
            "10:40 ⏸ nothing to launch: select · next 10:50",
        );
    });

    it("gives the reason of a task loop's launch (scenario Forge that cannot be used)", () => {
        const reason = "gh pr list: error connecting to api.github.com";
        const waited = launchWaited(reason, { waited: "forge-failure" });
        expect(summary(report("wait", [reconciled([]), waited]))).toBe(
            `10:40 ⏸ nothing to launch: launch: ${reason} · next 10:50`,
        );
    });
});

describe("iterationNotices slots full in the summary line", () => {
    function kind(occupied: number, limit: number) {
        return { occupied, limit, full: occupied >= limit };
    }

    // grill 1/1, work 2/2, merge 0/2: the incident's counts.
    const capacity: StepResult = {
        step: "capacity",
        tier: "code",
        outcome: "advance",
        reasons: ["grill slots 1/1, work slots 2/2, merge slots 0/2"],
        data: { grill: kind(1, 1), work: kind(2, 2), merge: kind(0, 2) },
    };
    const manyExcluded = (stuck: Excluded[] = []) => [
        ...Array.from({ length: 242 }, (_, n) =>
            stuckTask(`S-${n}`, { reason: "no-free-slot", detail: null, stuck: false }),
        ),
        ...Array.from({ length: 368 }, (_, n) =>
            stuckTask(`C-${n}`, { reason: "classification", detail: null, stuck: false }),
        ),
        ...stuck,
    ];

    it("names the full kinds in order and counts the tasks that wait (scenario Work and grill slots full)", () => {
        const steps = [reconciled([]), capacity, selected(manyExcluded())];
        expect(summary(report("wait", steps))).toBe(
            "10:40 ⏸ nothing to launch: slots full: grill 1/1, work 2/2 · 242 wait for a slot · next 10:50",
        );
    });

    it("carries the scope count after the slots and before need you", () => {
        const stuck = [
            stuckTask("W-1", {
                reason: "scope-not-accepted",
                detail: null,
                stuck: false,
                scope: "work",
            }),
            stuckTask("X-1"),
        ];
        const steps = [reconciled([]), capacity, selected(manyExcluded(stuck))];
        expect(summary(report("wait", steps))).toBe(
            "10:40 ⏸ nothing to launch: slots full: grill 1/1, work 2/2 · 242 wait for a slot · 1 scope not accepted · 1 need you · next 10:50",
        );
    });

    it("carries the stuck count after the slots (scenario Stuck tasks as well)", () => {
        const stuck = [1, 2, 3].map((n) => stuckTask(`X-${n}`));
        const steps = [reconciled([]), capacity, selected(manyExcluded(stuck))];
        expect(summary(report("wait", steps))).toBe(
            "10:40 ⏸ nothing to launch: slots full: grill 1/1, work 2/2 · 242 wait for a slot · 3 need you · next 10:50",
        );
    });

    it("keeps the step's line when no task waits for a slot (scenario No task held back by a slot)", () => {
        const classified = Array.from({ length: 368 }, (_, n) =>
            stuckTask(`C-${n}`, { reason: "classification", detail: null, stuck: false }),
        );
        const waited = selected(classified);
        const steps = [reconciled([]), capacity, { ...waited, reasons: ["368 classification"] }];
        expect(summary(report("wait", steps))).toBe(
            "10:40 ⏸ nothing to launch: select: 368 classification · next 10:50",
        );
    });

    const waitingForSlot = () => ({
        ...selected([stuckTask("S-1", { reason: "no-free-slot", detail: null, stuck: false })]),
        reasons: ["1 no free slot"],
    });

    it("keeps the step's line when the capacity data is missing (design A9)", () => {
        const steps = [reconciled([]), waitingForSlot()];
        expect(summary(report("wait", steps))).toBe(
            "10:40 ⏸ nothing to launch: select: 1 no free slot · next 10:50",
        );
    });

    it("keeps the step's line when the capacity data shows no full kind (design A9)", () => {
        const none = {
            ...capacity,
            data: { grill: kind(0, 1), work: kind(1, 2), merge: kind(0, 2) },
        };
        const steps = [reconciled([]), none, waitingForSlot()];
        expect(summary(report("wait", steps))).toBe(
            "10:40 ⏸ nothing to launch: select: 1 no free slot · next 10:50",
        );
    });

    it("lists the merge kind last when it is full as well", () => {
        const all = {
            ...capacity,
            data: { grill: kind(1, 1), work: kind(0, 2), merge: kind(2, 2) },
        };
        const steps = [all, selected(manyExcluded())];
        expect(summary(report("wait", steps))).toContain("slots full: grill 1/1, merge 2/2 · ");
    });

    it("keeps the capacity line when every kind is full (scenario Slots full)", () => {
        const steps = [
            reconciled([]),
            stopStep("capacity", "wait", ["every kind of slot is full: grill 1/1, work 2/2"]),
        ];
        expect(summary(report("wait", steps))).toBe(
            "10:40 ⏸ nothing to launch: capacity: every kind of slot is full: grill 1/1, work 2/2 · next 10:50",
        );
    });
});

describe("notice symbols", () => {
    it("starts both lines with the warning symbol for a retained attempt and a stuck task (one symbol per kind)", () => {
        const retained = attempt({ state: "retained", action: "retained", detail: "gone" });
        const told = stuckNotices(report("wait", [selected([stuckTask("X-12")])]), []);
        const lines = details(report("advance", [reconciled([retained])]), told.notices);
        expect(lines).toHaveLength(2);
        expect(lines.every((line) => line.startsWith("  ⚠ "))).toBe(true);
    });

    it("holds no escape character in any line (no control sequences)", () => {
        const retained = attempt({
            id: "linear:DOT-77:grill-me:1",
            state: "retained",
            action: "retained",
            detail: "gone",
        });
        const tasks = Array.from({ length: 7 }, (_, n) => stuckTask(`X-${n}`));
        const steps = [
            reconciled([finalised, retained]),
            triage(["a", "b"].map((id) => mark("beads", id))),
            selected(tasks),
            launched("proposal", "X-12"),
        ];
        const iteration = report("advance", steps);
        const lines = [
            ...iterationNotices(iteration, stuckNotices(iteration, []).notices, TIMES),
            stopNotice("11:02", "received SIGINT"),
        ];
        expect(lines.length).toBeGreaterThan(8);
        expect(lines.some((line) => [...line].some((c) => c.codePointAt(0) === 27))).toBe(false);
    });
});

describe("iterationNotices of newly marked tasks", () => {
    it("names the count and the tasks newly marked (tasks newly marked)", () => {
        const marked = [mark("linear", "DOT-130"), mark("beads", "X-12")];
        expect(details(report("advance", [triage(marked)]))).toEqual([
            "  ⚠ triage-me +2: linear:DOT-130, beads:X-12",
        ]);
    });

    it("names them when the triage follows a launch or a select that waits", () => {
        const marked = triage([mark("beads", "X-13")]);
        const line = ["  ⚠ triage-me +1: beads:X-13"];
        expect(details(report("advance", [launched("proposal", "X-12"), marked]))).toEqual(line);
        expect(details(report("wait", [selected([]), marked]))).toEqual(line);
    });

    it("names five tasks and ends with an ellipsis when more were marked (many tasks newly marked)", () => {
        const marked = ["a", "b", "c", "d", "e", "f", "g", "h"].map((id) => mark("beads", id));
        expect(details(report("advance", [triage(marked)]))).toEqual([
            "  ⚠ triage-me +8: beads:a, beads:b, beads:c, beads:d, beads:e, …",
        ]);
    });

    it("names all five tasks without an ellipsis when exactly five were marked", () => {
        const marked = ["a", "b", "c", "d", "e"].map((id) => mark("beads", id));
        expect(details(report("advance", [triage(marked)]))).toEqual([
            "  ⚠ triage-me +5: beads:a, beads:b, beads:c, beads:d, beads:e",
        ]);
    });

    it("tells nothing for tasks marked in an earlier iteration (marked in an earlier iteration)", () => {
        expect(details(report("advance", [triage([], 2)]))).toEqual([]);
    });

    it("counts only the marks that were applied", () => {
        const marked = [
            mark("linear", "DOT-130"),
            mark("linear", "DOT-131", "proposed"),
            mark("beads", "X-12", "failed"),
        ];
        expect(details(report("advance", [triage(marked)]))).toEqual([
            "  ⚠ triage-me +1: linear:DOT-130",
        ]);
    });

    it("tells nothing when every mark was only proposed or failed", () => {
        const marked = [mark("linear", "DOT-131", "proposed"), mark("beads", "X-12", "failed")];
        expect(details(report("advance", [triage(marked)]))).toEqual([]);
    });

    it("records no detail line for an iteration that launches and tells nothing (nothing beyond the summary)", () => {
        const steps = [reconciled([]), launched("proposal", "X-12"), triage([])];
        expect(iterationNotices(report("advance", steps), [], TIMES)).toHaveLength(1);
    });

    it("follows the attempts' notices, and the stuck lines come last", () => {
        const steps = [reconciled([finalised]), triage([mark("linear", "DOT-130")])];
        expect(details(report("advance", steps), ["  ⚠ stuck beads:X-12: why"])).toEqual([
            "  ✔ linear:DOT-98 grill-me → proposal",
            "  ⚠ triage-me +1: linear:DOT-130",
            "  ⚠ stuck beads:X-12: why",
        ]);
    });
});

const REPOSITORY = "no repository label names a directory of the workspace";

function entry(
    task: string,
    exclusion = "repository",
    detail = REPOSITORY,
    scope: StuckEntry["scope"] = "personal",
): StuckEntry {
    return { task, exclusion, detail, scope };
}

describe("stuckNotices", () => {
    it("names a stuck task of the machine scope the first time, with its reason", () => {
        const told = stuckNotices(report("wait", [selected([stuckTask("X-12")])]), []);
        expect(told.notices).toEqual([`  ⚠ stuck beads:X-12: ${REPOSITORY}`]);
        expect(told.entries).toEqual([entry("beads:X-12")]);
    });

    it("tells nothing for the same task and reason as an earlier iteration", () => {
        const told = stuckNotices(report("wait", [selected([stuckTask("X-12")])]), [
            entry("beads:X-12"),
        ]);
        expect(told).toEqual({ notices: [], entries: [] });
    });

    it("tells a task again when its reason changed", () => {
        const now = stuckTask("X-12", {
            reason: "repository-prerequisites",
            detail: "no OpenSpec root in /w/x",
        });
        const told = stuckNotices(report("wait", [selected([now])]), [entry("beads:X-12")]);
        expect(told.notices).toEqual(["  ⚠ stuck beads:X-12: no OpenSpec root in /w/x"]);
        expect(told.entries).toEqual([
            entry("beads:X-12", "repository-prerequisites", "no OpenSpec root in /w/x"),
        ]);
    });

    it("tells a changed detail of the same exclusion again", () => {
        const now = stuckTask("X-12", { detail: "2 repository labels: a, b" });
        const told = stuckNotices(report("wait", [selected([now])]), [entry("beads:X-12")]);
        expect(told.notices).toEqual(["  ⚠ stuck beads:X-12: 2 repository labels: a, b"]);
    });

    it("names five tasks and counts the rest and the log when more are new", () => {
        const tasks = Array.from({ length: 56 }, (_, n) => stuckTask(`X-${n}`));
        const told = stuckNotices(report("wait", [selected(tasks)]), []);
        expect(told.notices).toEqual([
            ...[0, 1, 2, 3, 4].map((n) => `  ⚠ stuck beads:X-${n}: ${REPOSITORY}`),
            "  ⚠ stuck +51 more: see loop.log",
        ]);
        expect(told.entries).toHaveLength(56);
    });

    it("adds no count line when exactly five are new", () => {
        const tasks = [0, 1, 2, 3, 4].map((n) => stuckTask(`X-${n}`));
        expect(stuckNotices(report("wait", [selected(tasks)]), []).notices).toHaveLength(5);
    });

    it("records a task of another scope without telling it", () => {
        const work = stuckTask("X-12", { scope: "work" });
        const told = stuckNotices(report("wait", [selected([work], "personal")]), []);
        expect(told.notices).toEqual([]);
        expect(told.entries).toEqual([entry("beads:X-12", "repository", REPOSITORY, "work")]);
    });

    it("tells a task of another scope once the machine scope takes it, and then no more", () => {
        const work = stuckTask("X-12", { scope: "work" });
        const first = stuckNotices(report("wait", [selected([work], "personal")]), []);
        expect(first.notices).toEqual([]);

        const now = stuckTask("X-12");
        const second = stuckNotices(report("wait", [selected([now])]), first.entries);
        expect(second.notices).toEqual([`  ⚠ stuck beads:X-12: ${REPOSITORY}`]);
        expect(second.entries).toEqual([entry("beads:X-12")]);

        const third = stuckNotices(report("wait", [selected([now])]), [
            ...first.entries,
            ...second.entries,
        ]);
        expect(third).toEqual({ notices: [], entries: [] });
    });

    it("Personal task on a work machine: tells it", () => {
        const told = stuckNotices(report("wait", [selected([stuckTask("X-12")], "work")]), []);
        expect(told.notices).toEqual([`  ⚠ stuck beads:X-12: ${REPOSITORY}`]);
    });

    it("tells a work task on a work machine", () => {
        const work = stuckTask("X-12", { scope: "work" });
        const told = stuckNotices(report("wait", [selected([work], "work")]), []);
        expect(told.notices).toEqual([`  ⚠ stuck beads:X-12: ${REPOSITORY}`]);
    });

    it("does not let a task of another scope take one of the five", () => {
        const tasks = [stuckTask("W-1", { scope: "work" }), stuckTask("X-1")];
        expect(stuckNotices(report("wait", [selected(tasks)]), []).notices).toEqual([
            `  ⚠ stuck beads:X-1: ${REPOSITORY}`,
        ]);
    });

    it("uses the exclusion when the reason has no detail", () => {
        const told = stuckNotices(
            report("wait", [selected([stuckTask("X-12", { detail: null })])]),
            [],
        );
        expect(told.notices).toEqual(["  ⚠ stuck beads:X-12: repository"]);
    });

    it("ignores an excluded task that is not stuck", () => {
        const blocked = stuckTask("X-12", { reason: "blocked", stuck: false });
        expect(stuckNotices(report("wait", [selected([blocked])]), [])).toEqual({
            notices: [],
            entries: [],
        });
    });

    it("names retained attempts and failed prerequisites first, then repository prerequisites, then no repository", () => {
        const tasks = [
            ...[0, 1, 2].map((n) => stuckTask(`R-${n}`)),
            stuckTask("O-1", { reason: "repository-prerequisites", detail: "no OpenSpec root" }),
            stuckTask("A-1", { reason: "open-attempt", detail: "attempt a is retained" }),
            stuckTask("P-1", { reason: "prerequisites", detail: "lacks a skill" }),
            stuckTask("U-1", { reason: "unreadable-prerequisites", detail: "cannot read" }),
        ];
        const told = stuckNotices(report("wait", [selected(tasks)]), []);
        expect(told.notices).toEqual([
            "  ⚠ stuck beads:A-1: attempt a is retained",
            "  ⚠ stuck beads:P-1: lacks a skill",
            "  ⚠ stuck beads:U-1: cannot read",
            "  ⚠ stuck beads:O-1: no OpenSpec root",
            `  ⚠ stuck beads:R-0: ${REPOSITORY}`,
            "  ⚠ stuck +2 more: see loop.log",
        ]);
        expect(told.entries.map(({ task }) => task)).toEqual(tasks.map(({ id }) => `beads:${id}`));
    });

    it("remembers the task whose prerequisites could not be read, without telling it", () => {
        const unreadable = { source: "linear" as const, id: "DOT-1", reason: "cannot read" };
        const iteration = report("not-evaluable", [selected([], "personal", unreadable)]);
        const memory = { task: "linear:DOT-1", exclusion: UNREAD_ONCE, detail: "cannot read" };
        expect(stuckNotices(iteration, [])).toEqual({ notices: [], entries: [memory] });
        expect(stuckNotices(iteration, [memory])).toEqual({ notices: [], entries: [] });
    });

    it("tells a task excluded as unreadable prerequisites although it was remembered", () => {
        const memory = { task: "beads:X-12", exclusion: UNREAD_ONCE, detail: "cannot read" };
        const now = stuckTask("X-12", {
            reason: "unreadable-prerequisites",
            detail: "cannot read",
        });
        expect(stuckNotices(report("wait", [selected([now])]), [memory]).notices).toEqual([
            "  ⚠ stuck beads:X-12: cannot read",
        ]);
    });

    it("tells nothing when the iteration has no select data", () => {
        expect(stuckNotices(report("not-evaluable"), [])).toEqual({ notices: [], entries: [] });
    });
});

describe("forgeFailureNotices", () => {
    type Failure = ReturnType<typeof forgeFailure>;
    const iterationWith = (failure: Failure, tasks = setAsideBy(failure, 22)): RunReport =>
        report("wait", [selectedWithFailures([failure], tasks)]);
    const server = (request: number): ReturnType<typeof forgeFailure> =>
        forgeFailure({ cause: "server", reason: `HTTP 502 (request ${request})` });

    it("tells a failure of the whole forge in one line (scenario First time)", () => {
        const told = forgeFailureNotices(iterationWith(forgeFailure()), []);
        expect(told).toEqual({
            notices: [`  ⚠ forge failure bitbucket: ${NO_TWG} · 22 tasks set aside`],
            entries: [{ task: "bitbucket", exclusion: TOLD_FORGE, detail: "cli-missing" }],
        });
    });

    it("names the repository of a failure that reaches only one (scenario One repository)", () => {
        const failure = forgeFailure({
            forge: "github",
            repository: "acme/widgets",
            cause: "repository",
            reason: "acme/widgets is not visible",
        });
        expect(forgeFailureNotices(iterationWith(failure, setAsideBy(failure, 2)), [])).toEqual({
            notices: [
                "  ⚠ forge failure github acme/widgets: acme/widgets is not visible · 2 tasks set aside",
            ],
            entries: [{ task: "github acme/widgets", exclusion: TOLD_FORGE, detail: "repository" }],
        });
    });

    it("does not tell the same cause again, whatever its text (scenarios Next iteration, Text that varies)", () => {
        const { entries } = forgeFailureNotices(iterationWith(server(1)), []);
        expect(entries).toHaveLength(1);
        for (const request of [1, 2]) {
            expect(forgeFailureNotices(iterationWith(server(request)), entries)).toEqual({
                notices: [],
                entries: [],
            });
        }
    });

    it("tells another cause of the same forge (scenario Another cause)", () => {
        const { entries } = forgeFailureNotices(iterationWith(forgeFailure()), []);
        const login = forgeFailure({ cause: "login", reason: "run `twg login`" });
        expect(forgeFailureNotices(iterationWith(login), entries).notices).toEqual([
            "  ⚠ forge failure bitbucket: run `twg login` · 22 tasks set aside",
        ]);
    });

    it("tells each repository apart, without regard to case", () => {
        const of = (repository: string): ReturnType<typeof forgeFailure> =>
            forgeFailure({ repository, cause: "repository" });
        const { entries } = forgeFailureNotices(iterationWith(of("acme/widgets")), []);
        expect(forgeFailureNotices(iterationWith(of("Acme/Widgets")), entries).notices).toEqual([]);
        expect(forgeFailureNotices(iterationWith(of("acme/gadgets")), entries).notices).toEqual([
            `  ⚠ forge failure bitbucket acme/gadgets: ${NO_TWG} · 22 tasks set aside`,
        ]);
    });

    it("tells every failure of the iteration, each with its own count, in the order they were met", () => {
        const github = forgeFailure({ forge: "github", cause: "network", reason: "offline" });
        const step = selectedWithFailures(
            [github, forgeFailure()],
            [...setAsideBy(forgeFailure(), 3), ...setAsideBy(github, 2)],
        );
        expect(forgeFailureNotices(report("wait", [step]), []).notices).toEqual([
            "  ⚠ forge failure github: offline · 2 tasks set aside",
            `  ⚠ forge failure bitbucket: ${NO_TWG} · 3 tasks set aside`,
        ]);
    });

    it("counts one task in the singular", () => {
        const failure = forgeFailure();
        expect(
            forgeFailureNotices(iterationWith(failure, setAsideBy(failure, 1)), []).notices,
        ).toEqual([`  ⚠ forge failure bitbucket: ${NO_TWG} · 1 task set aside`]);
    });

    it("tells a failure only once it reaches a task of an accepted scope (scenario Tasks of a scope not accepted)", () => {
        const failure = forgeFailure();
        const work = setAsideBy(failure, 4, "work");
        const nothing = { notices: [], entries: [] };
        expect(forgeFailureNotices(iterationWith(failure, work), [])).toEqual(nothing);
        expect(forgeFailureNotices(iterationWith(failure, []), [])).toEqual(nothing);

        const mixed = iterationWith(failure, [...work, ...setAsideBy(failure, 2)]);
        expect(forgeFailureNotices(mixed, []).notices).toEqual([
            `  ⚠ forge failure bitbucket: ${NO_TWG} · 2 tasks set aside`,
        ]);
    });

    it("does not take the memory of the task that met the failure as told", () => {
        const iteration = iterationWith(forgeFailure());
        const { entries, notices } = stuckNotices(iteration, []);
        expect(notices).toEqual([]);
        expect(entries).toMatchObject([{ exclusion: "forge-unread" }]);
        expect(forgeFailureNotices(iteration, entries).notices).toHaveLength(1);
    });

    it("tells nothing when the iteration has no select data", () => {
        expect(forgeFailureNotices(report("not-evaluable"), [])).toEqual({
            notices: [],
            entries: [],
        });
    });
});

describe("stopNotice", () => {
    it("names the time, the symbol and the reason", () => {
        expect(stopNotice("11:02", "received SIGINT")).toBe(
            "11:02 ■ loop stopped: received SIGINT",
        );
    });
});

describe("a notice is one line", () => {
    const TIMES = { ended: "10:40", next: "10:50" };

    it("flattens the line breaks of a step's reason in the summary line", () => {
        const failed = stopStep("launch", "not-evaluable", [
            "aoe add failed:\n  exit 1\r\ntimeout",
        ]);
        expect(iterationNotices(report("not-evaluable", [failed]), [], TIMES)).toEqual([
            "10:40 ✖ not evaluable: launch: aoe add failed: exit 1 timeout · next 10:50",
        ]);
    });

    it("flattens the line breaks of a detail line and keeps its indent", () => {
        const kept = attempt({ state: "retained", detail: "session exited\nwith code 1" });
        const [, detail] = iterationNotices(report("advance", [reconciled([kept])]), [], TIMES);
        expect(detail).toBe("  ⚠ retained linear:DOT-98:grill-me:1: session exited with code 1");
    });

    it("drops the control characters of a reason, so no escape sequence reaches the relay", () => {
        const reason = "cannot read \u{1B}[31m/repo\u{1B}[0m\tprerequisites\u{7}";
        const unread = stopStep("select", "not-evaluable", [reason]);
        const [summary] = iterationNotices(report("not-evaluable", [unread]), [], TIMES);
        expect(summary).toBe(
            "10:40 ✖ not evaluable: select: cannot read [31m/repo[0m prerequisites · next 10:50",
        );
        expect(summary).not.toMatch(/\p{Cc}/u);
    });

    it("flattens a task loop's long stop reason into one line (design D11 of add-task-loop)", () => {
        const why = `needs you: linear:DOT-120:implement:1 retained: ${"session exited ".repeat(20)}\nwith code 1`;
        const line = stopNotice("11:02", `linear:DOT-120 ${why}`);
        expect(line.startsWith("11:02 ■ loop stopped: linear:DOT-120 needs you:")).toBe(true);
        expect(line).not.toMatch(/[\r\n]/);
        expect(line.endsWith("session exited with code 1")).toBe(true);
    });

    it("flattens the line breaks of the stop reason", () => {
        expect(stopNotice("11:02", "runner error: boom\n    at run\n")).toBe(
            "11:02 ■ loop stopped: runner error: boom at run",
        );
    });
});

describe("update notices", () => {
    it("starts the restart line with ↻ after its time, and a failure's detail line with ⚠ (update lines)", () => {
        const restart = restartNotice("11:00", "2.7.0", "2.8.0");
        const failure = updateFailedDetail(updateResult("failed").line);
        expect(restart).toBe(
            "11:00 ↻ update 2.7.0 → 2.8.0: restarting the loop · /reload-plugins to load it here",
        );
        expect(restart.startsWith("11:00 ↻ ")).toBe(true);
        expect(failure).toBe("  ⚠ update check failed: cannot refresh the marketplace datf");
    });

    it("starts the held line with ⚠ and points to the restart command", () => {
        expect(heldNotice("11:00", updateResult("held").line)).toBe(
            "11:00 ⚠ update 2.7.0 → 2.8.0 waits for you: the QA stage needs a person to set it up · /autonomous:loop-restart when ready",
        );
    });

    it("makes the skipped check a ↻ detail line", () => {
        expect(updateSkippedDetail(updateResult("skipped").line)).toBe(
            "  ↻ update check skipped: not an installed copy (/repo/plugins/autonomous)",
        );
    });

    it("keeps an update line on one plain line", () => {
        const lines = [
            updateFailedDetail("update check failed: exit 1\n\u{1B}[31mfatal\u{1B}[0m"),
            heldNotice("11:00", "update 2.7.0 → 2.8.0 waits for you: a\r\nb"),
        ];
        expect(lines).toEqual([
            "  ⚠ update check failed: exit 1 [31mfatal[0m",
            "11:00 ⚠ update 2.7.0 → 2.8.0 waits for you: a b · /autonomous:loop-restart when ready",
        ]);
    });

    it("names the version that was replaced, or autonomous alone when it is not known", () => {
        expect(stopNotice("09:00", replacedReason("2.7.0", true))).toBe(
            "09:00 ■ loop stopped: autonomous 2.7.0 was replaced 13 days ago and its files are removed tomorrow; run /autonomous:loop --apply",
        );
        expect(replacedReason(null, true)).toBe(
            "autonomous was replaced 13 days ago and its files are removed tomorrow; run /autonomous:loop --apply",
        );
    });

    it("hedges the date and the removal when no mark gave the replacement time", () => {
        expect(replacedReason("2.7.0", false)).toBe(
            "autonomous 2.7.0 may have been replaced 13 days ago, so its files may be removed soon; run /autonomous:loop --apply",
        );
    });
});

describe("step notices and log lines", () => {
    const at = new Date("2026-12-12T09:05:07.891Z");
    const madrid = timeFormatter("es-ES", "Europe/Madrid")(at);
    const fact = { text: "4 open attempts", separator: " · " } as const;
    const launch = { text: "🔥 grill-me linear:DOT-227", separator: " " } as const;

    it("tells the start with the time in the user's locale and zone", () => {
        expect(startNotice(madrid)).toBe("10:05 ▷ loop started · first iteration running");
    });

    it("tells a step with and without its fact", () => {
        expect(stepNotice(madrid, "reconcile")).toBe("10:05 ⋯ reconcile");
        expect(stepNotice(madrid, "reconcile", fact)).toBe("10:05 ⋯ reconcile · 4 open attempts");
        expect(stepNotice(madrid, "launch", launch)).toBe(
            "10:05 ⋯ launch 🔥 grill-me linear:DOT-227",
        );
    });

    it("logs the text forms in UTC to the second", () => {
        expect(startLogLine(at, false)).toBe("2026-12-12T09:05:07Z ▷ loop started");
        expect(stepStartedLogLine(at, "launch", launch, false)).toBe(
            "2026-12-12T09:05:07Z ⋯ launch started 🔥 grill-me linear:DOT-227",
        );
        expect(stepStartedLogLine(at, "select", undefined, false)).toBe(
            "2026-12-12T09:05:07Z ⋯ select started",
        );
        expect(stepEndedLogLine(at, "select", "advance", 1234, false)).toBe(
            "2026-12-12T09:05:07Z ⋯ select ended: advance in 1.2s",
        );
        expect(stepEndedLogLine(at, "select", "error", 40, false)).toBe(
            "2026-12-12T09:05:07Z ⋯ select ended: error in 0.0s",
        );
    });

    it("logs the JSON forms, one object per line", () => {
        expect(startLogLine(at, true)).toBe('{"at":"2026-12-12T09:05:07Z","event":"loop-started"}');
        expect(stepStartedLogLine(at, "reconcile", fact, true)).toBe(
            '{"at":"2026-12-12T09:05:07Z","event":"step-started","step":"reconcile","fact":"4 open attempts"}',
        );
        expect(stepStartedLogLine(at, "select", undefined, true)).toBe(
            '{"at":"2026-12-12T09:05:07Z","event":"step-started","step":"select"}',
        );
        expect(stepEndedLogLine(at, "select", "wait", 1234, true)).toBe(
            '{"at":"2026-12-12T09:05:07Z","event":"step-ended","step":"select","outcome":"wait","ms":1234}',
        );
    });

    it("holds no escape character or line break in a step line", () => {
        const dirty = { text: "a\u{1B}[31mb\nc", separator: " · " } as const;
        const lines = [
            startNotice("10:05\u{1B}"),
            stepNotice("10:05", "st\u{1B}ep\n", dirty),
            stepStartedLogLine(at, "st\u{1B}ep", dirty, false),
            stepEndedLogLine(at, "st\u{1B}ep\n", "advance", 5, false),
        ];
        for (const line of lines) {
            expect(line).not.toMatch(/\p{Cc}/u);
        }
    });
});

describe("inventory notices", () => {
    const EMAIL = "person@example.com";
    const UNREACHABLE = "laptop: connecting to Rex server failed";
    const studio: HostState = {
        label: "studio",
        state: "in",
        version: "3.9.0",
        scope: "work",
        email: EMAIL,
    };
    const laptop: HostState = {
        label: "laptop",
        state: "out",
        reason: "unreachable",
        detail: UNREACHABLE,
    };

    it("records the count line, then each host in order, in or out with its reason (one host in, one out)", () => {
        expect(inventoryNotices("10:38", [studio, laptop], null)).toEqual([
            "10:38 ⌂ hosts: 1 of 2 in",
            `  ⌂ studio in · autonomous 3.9.0 · work · ${EMAIL}`,
            `  ⚠ laptop out: unreachable: ${UNREACHABLE}`,
        ]);
    });

    it("starts the line and the in host's line with ⌂, and the out host's line with ⚠ (inventory lines)", () => {
        const [line, inHost, outHost] = inventoryNotices("10:38", [studio, laptop], null);
        expect(line).toMatch(/^10:38 ⌂ /);
        expect(inHost).toMatch(/^ {2}⌂ /);
        expect(outHost).toMatch(/^ {2}⚠ /);
    });

    it("shortens a long detail to 160 characters ending with an ellipsis", () => {
        const usage = `--host-status failed: unrecognised argument: ${"x".repeat(400)}`;
        const [, outHost] = inventoryNotices("10:38", [{ ...laptop, detail: usage }], null);
        const detail = outHost!.slice("  ⚠ laptop out: unreachable: ".length);
        expect(detail).toHaveLength(160);
        expect(detail.endsWith("…")).toBe(true);
        expect(usage.startsWith(detail.slice(0, -1))).toBe(true);
    });

    it("says on the line that the hosts run from AUTONOMOUS_HOST_RUNNER, with its path", () => {
        const runner = "~/src/autonomous/plugins/autonomous/src/run.ts";
        expect(inventoryNotices("10:38", [studio], runner)[0]).toBe(
            `10:38 ⌂ hosts: 1 of 1 in · running from ${runner}`,
        );
    });

    it("follows the start line with the inventory's lines at the time it ended (inventory at the start)", () => {
        const lines = [startNotice("10:37", true), ...inventoryNotices("10:38", [studio], null)];
        expect(lines).toEqual([
            "10:37 ▷ loop started · host inventory running",
            "10:38 ⌂ hosts: 1 of 1 in",
            `  ⌂ studio in · autonomous 3.9.0 · work · ${EMAIL}`,
        ]);
    });

    it("logs the same lines in UTC, or one JSON object with every host's state", () => {
        const at = new Date("2026-12-12T09:38:07.891Z");
        expect(inventoryLogEntry(at, [studio, laptop], null, false).split("\n")).toEqual([
            "2026-12-12T09:38:07Z ⌂ hosts: 1 of 2 in",
            `  ⌂ studio in · autonomous 3.9.0 · work · ${EMAIL}`,
            `  ⚠ laptop out: unreachable: ${UNREACHABLE}`,
        ]);
        expect(JSON.parse(inventoryLogEntry(at, [studio, laptop], null, true))).toEqual({
            at: "2026-12-12T09:38:07Z",
            event: "host-inventory",
            runner: null,
            hosts: [studio, laptop],
        });
    });

    it("holds no escape character or line break in any inventory line (no control sequences)", () => {
        const dirty: HostState = {
            label: "lap\u{1B}top",
            state: "out",
            reason: "version unreadable",
            detail: "--host-status failed: \u{1B}[31mno such file\nat line 2",
        };
        const lines = [
            startNotice("10:37", true),
            ...inventoryNotices("10:38", [{ ...studio, email: "a\u{1B}@b" }, dirty], "~/a\u{1B}b"),
            ...inventoryLogEntry(new Date(0), [dirty], null, false).split("\n"),
        ];
        expect(lines).toHaveLength(6);
        for (const line of lines) {
            expect(line).not.toMatch(/\p{Cc}/u);
        }
    });
});

type FollowedHost = NonNullable<ReconcileData["hosts"]>[number];
type OpenThere = FollowedHost["open"][number];

const openThere = (id: string, state: OpenThere["state"] = "started"): OpenThere => ({
    launch: `launch-${id}`,
    task: `linear:${id}`,
    stage: "implement",
    attempt: `linear:${id}:implement:1`,
    state,
    needsHuman: false,
});

const followedHost = (changes: Partial<FollowedHost> = {}): FollowedHost => ({
    host: "studio",
    unanswered: null,
    errors: [],
    notes: [],
    open: [openThere("DOT-9"), openThere("DOT-10")],
    ...changes,
});

const ASLEEP: FollowedHost["unanswered"] = {
    kind: "unreachable",
    reason: "studio: no answer within 120 s",
};
const STUDIO_ASLEEP =
    "  ⌂ studio unreachable: no answer within 120 s · its 2 attempts keep their slots";

const there = (overrides: Partial<ReconcileData["attempts"][number]>) => ({
    ...attempt({ id: ATTEMPT, state: "completed", action: "finalised", stageNow: "verify" }),
    host: "studio",
    ...overrides,
});

const selectedWith = (acceptedScopes: Scope[], excluded: Excluded[]) => {
    const step = selected(excluded, "personal");
    return { ...step, data: { ...step.data, acceptedScopes } };
};

describe("the host in the lines of an attempt", () => {
    const told = (each: ReconcileData["attempts"][number]) =>
        details(report("advance", [reconciled([each])]));

    it("Launch on another host: the summary line names it", () => {
        const step = launched("implement", "X-9");
        const task = { source: "linear", id: "DOT-9", title: "Dispatch" };
        const data = { ...(step.data as object), task, host: "studio" };
        expect(summary(report("advance", [{ ...step, data }]))).toBe(
            "10:40 ▶ launched 🛠️ implement linear:DOT-9 on studio · next 10:50",
        );
    });

    it("Stage completed on another host, Finalised on the host", () => {
        expect(told(there({}))).toEqual(["  ✔ linear:DOT-9 implement → verify on studio"]);
    });

    it("Retained on the host: names it with the reason", () => {
        const retained = there({
            state: "retained",
            action: "retained",
            detail: "session exited",
            stageNow: null,
        });
        expect(told(retained)).toEqual([
            "  ⚠ retained linear:DOT-9:implement:1 on studio: session exited",
        ]);
    });

    it("Finalised by a person's run on the host: tells it as completed, with no stage", () => {
        expect(told(there({ action: "none", stageNow: null }))).toEqual([
            "  ✔ linear:DOT-9 implement completed on studio",
        ]);
    });

    it("says so when the host read that the task carries no single stage label", () => {
        expect(told(there({ stageNow: null }))).toEqual([
            "  ✔ linear:DOT-9 implement → no single stage label on studio",
        ]);
    });

    it("ends a QA attempt's line with what it left out, after the host", () => {
        expect(told(there({ qa: "QA skipped" }))).toEqual([
            "  ✔ linear:DOT-9 implement → verify on studio · QA skipped",
        ]);
    });

    it("tells two attempts with one id, here and on another host, each on its line", () => {
        const { host: _, ...here } = there({});
        expect(details(report("advance", [reconciled([here, there({})])]))).toEqual([
            "  ✔ linear:DOT-9 implement → verify",
            "  ✔ linear:DOT-9 implement → verify on studio",
        ]);
    });
});

describe("a host that stops answering", () => {
    const seen = (hosts: FollowedHost[], before: string[] = []) => {
        const told = silentHostNotices(report("advance", [reconciled([], hosts)]), new Set(before));
        return { notices: told.notices, silent: [...told.silent] };
    };

    it("Host that stops answering: says why and that its attempts keep their slots", () => {
        expect(seen([followedHost({ unanswered: ASLEEP })])).toEqual({
            notices: [STUDIO_ASLEEP],
            silent: ["studio"],
        });
    });

    it("says of one attempt that it keeps its slot", () => {
        const one = followedHost({ unanswered: ASLEEP, open: [openThere("DOT-9")] });
        expect(seen([one]).notices).toEqual([
            "  ⌂ studio unreachable: no answer within 120 s · its 1 attempt keeps its slot",
        ]);
    });

    it("says that a host whose answer the loop cannot use cannot be read", () => {
        const unanswered = { kind: "failed", reason: "studio: its answer cannot be read" } as const;
        expect(seen([followedHost({ unanswered })]).notices).toEqual([
            "  ⌂ studio cannot be read: its answer cannot be read · its 2 attempts keep their slots",
        ]);
    });

    it("tells nothing while it goes on, whatever the reason and the case of its label", () => {
        const unanswered = { kind: "failed", reason: "Studio: exit code 1" } as const;
        expect(seen([followedHost({ host: "Studio", unanswered })], ["studio"])).toEqual({
            notices: [],
            silent: ["studio"],
        });
    });

    it("tells nothing of a host this run did not ask", () => {
        const unanswered = { kind: "not-asked", reason: "only with --apply" } as const;
        expect(seen([followedHost({ unanswered })])).toEqual({ notices: [], silent: [] });
    });

    it("forgets a host that holds no attempt any more", () => {
        expect(seen([], ["studio"])).toEqual({ notices: [], silent: [] });
    });

    it("keeps it when no step ran or reconcile could not tell", () => {
        const silent = new Set(["studio"]);
        const failed = { ...reconciled([]), outcome: "not-evaluable" as const };
        for (const steps of [[], [failed]]) {
            const told = silentHostNotices(report("not-evaluable", steps), silent);
            expect(told).toEqual({ notices: [], silent });
        }
    });
});

describe("stuck tasks with hosts listed", () => {
    const work = stuckTask("X-12", { scope: "work" });
    const line = `  ⚠ stuck beads:X-12: ${REPOSITORY}`;

    it("Stuck work task: one notice names it on a personal machine, and need you counts it", () => {
        const iteration = report("wait", [selectedWith(["personal", "work"], [work])]);
        const first = stuckNotices(iteration, []);
        expect(first.notices).toEqual([line]);
        expect(summary(iteration)).toContain(" · 1 need you · ");
        expect(stuckNotices(iteration, first.entries, first.withheld).notices).toEqual([]);
    });

    it("tells a work task once a work host is in, although it was recorded while none was", () => {
        const out = report("wait", [selectedWith(["personal"], [work])]);
        const back = report("wait", [selectedWith(["personal", "work"], [work])]);
        const first = stuckNotices(out, []);
        expect(first.notices).toEqual([]);
        expect(summary(out)).not.toContain("need you");
        const second = stuckNotices(back, first.entries, first.withheld);
        expect(second).toEqual({ notices: [line], entries: [], withheld: [] });
    });

    const retained = stuckTask("DOT-9", {
        source: "linear",
        reason: "open-attempt",
        detail: `attempt ${ATTEMPT} is retained on studio`,
        scope: "work",
    });

    it("Retained on the host: need you counts its task, also while its host does not answer", () => {
        for (const unanswered of [null, ASLEEP]) {
            const open = [openThere("DOT-9", "retained")];
            const hosts = [followedHost({ unanswered, open })];
            const steps = [reconciled([], hosts), selectedWith(["personal"], [retained])];
            expect(summary(report("wait", steps))).toContain(" · 1 need you · ");
        }
    });
});

// Two work tasks set aside by a forge failure, and a stuck one.
const forgeFailed = (acceptedScopes: Scope[]): RunReport => {
    const failure = forgeFailure();
    const excluded = [...setAsideBy(failure, 2, "work"), stuckTask("X-12", { scope: "work" })];
    const { data } = selectedWithFailures([failure], excluded);
    const accepting = selectedWith(acceptedScopes, excluded);
    return report("wait", [{ ...accepting, data: { ...data, ...accepting.data } }]);
};

describe("forge failures with hosts listed", () => {
    it("counts and tells those of a work task on a personal machine only while a work host is in", () => {
        const both = forgeFailed(["personal", "work"]);
        expect(summary(both)).toContain(" · 2 forge failure · 1 need you · ");
        expect(forgeFailureNotices(both, []).notices).toEqual([
            `  ⚠ forge failure bitbucket: ${NO_TWG} · 2 tasks set aside`,
        ]);

        const alone = forgeFailed(["personal"]);
        expect(summary(alone)).not.toMatch(/forge failure|need you/);
        expect(forgeFailureNotices(alone, [])).toEqual({ notices: [], entries: [] });
    });
});

describe("the notices of a loop with hosts listed", () => {
    let state: string;

    beforeEach(() => {
        state = temporaryState();
    });

    afterEach(() => {
        rmSync(state, { recursive: true, force: true });
    });

    // Every line after the start line, but the stop line, of a loop that runs `iterations`.
    async function noticesOf(iterate: LoopIo["iterate"], iterations: number): Promise<string[]> {
        const controller = new AbortController();
        let waits = 0;
        await runLoop({
            state,
            json: true,
            now: () => new Date("2026-11-14T10:43:00.000Z"),
            wait: async () => {
                waits += 1;
                if (waits === iterations) {
                    controller.abort("received SIGTERM");
                }
                return Promise.resolve();
            },
            stopSignal: () => controller.signal,
            iterate,
            render: () => "",
            intervalMs: () => 600_000,
            formatTime: (date) => date.toISOString().slice(11, 16),
            stdout: () => undefined,
            stderr: () => undefined,
            args: [],
            version: null,
            updateMinutes: () => 0,
            updateCheck: async () => Promise.reject(new Error("unused")),
            orphanedAt: async () => Promise.resolve(null),
        });
        return (await readNotices(state)).slice(1, -1);
    }

    it("Host asleep for three iterations: one line for the first and one for the fourth", async () => {
        let iteration = 0;
        const lines = await noticesOf(async () => {
            iteration += 1;
            const host = followedHost(iteration < 4 ? { unanswered: ASLEEP } : { open: [] });
            return Promise.resolve(report("advance", [reconciled([], [host])]));
        }, 4);
        const quiet = "10:43 ⏸ nothing to launch · next 10:53";
        expect(lines).toEqual([
            quiet,
            STUDIO_ASLEEP,
            quiet,
            quiet,
            quiet,
            "  ⌂ studio answers again",
        ]);
    });

    it("tells the stuck tasks, then the forge failures, then the hosts that stop answering", async () => {
        const both = forgeFailed(["personal", "work"]);
        const hosts = [followedHost({ unanswered: ASLEEP })];
        const iteration = { ...both, steps: [reconciled([], hosts), ...both.steps] };
        const lines = await noticesOf(async () => Promise.resolve(iteration), 1);
        expect(lines.slice(1)).toEqual([
            `  ⚠ stuck beads:X-12: ${REPOSITORY}`,
            `  ⚠ forge failure bitbucket: ${NO_TWG} · 2 tasks set aside`,
            STUDIO_ASLEEP,
        ]);
    });

    it("Stuck work task: told in the iteration that a work host is in again, and once", async () => {
        const work = stuckTask("X-12", { scope: "work" });
        const accepted: Scope[][] = [["personal"], ["personal", "work"], ["personal", "work"]];
        const lines = await noticesOf(
            async () =>
                Promise.resolve(report("wait", [selectedWith(accepted.shift() ?? [], [work])])),
            3,
        );
        expect(lines.map((line) => line.includes("⚠ stuck beads:X-12"))).toEqual([
            false,
            false,
            true,
            false,
        ]);
    });

    it("First iteration with hosts listed, Launch on another host: the step lines", async () => {
        const unit = { source: "linear", id: "DOT-227", stage: "grill-me" };
        const dispatch: DispatchData = {
            task: "linear:DOT-227",
            host: { kind: "host", label: "studio" },
            why: null,
            others: [],
        };
        const step = (id: string, data: unknown = null): Step => ({
            id,
            run: async () => Promise.resolve({ ...stopStep(id, "advance", []), data }),
            render: () => "",
        });
        const steps = [
            step("select", { selected: unit }),
            step("dispatch", dispatch),
            step("launch"),
        ];
        const base = triageContext({ trackers: trackers([], {}) });
        const lines = await noticesOf(async (observer) => {
            const observed = observeSteps(steps, observer, () => new Date(0));
            const ran = await runSteps(observed, { ...base, io: { ...base.io, state } });
            return report(ran.outcome, ran.results);
        }, 1);
        expect(lines.slice(0, 3)).toEqual([
            "10:43 ⋯ select",
            "10:43 ⋯ dispatch",
            "10:43 ⋯ launch 🔥 grill-me linear:DOT-227 on studio",
        ]);
    });
});

describe("waiting line", () => {
    const formatTime = timeFormatter("es-ES", "Europe/Madrid");
    const at = new Date("2026-12-12T15:07:00.412Z");
    const wait = {
        holder: "the loop",
        since: new Date("2026-12-12T15:05:00.900Z"),
        until: new Date("2026-12-12T15:11:00.000Z"),
    };
    const unnamed = { ...wait, holder: "another run (pid 1234)" };
    const unowned = { ...wait, holder: "another run", since: null };

    it("tells the holder, since when it holds the lock and when the wait runs out", () => {
        expect(waitingNotice(formatTime(at), wait, formatTime)).toBe(
            "16:07 ⋯ busy: run lock held by the loop since 16:05 · waiting until 16:11",
        );
    });

    it("names a holder without a name by its process id", () => {
        expect(waitingNotice("16:07", unnamed, formatTime)).toBe(
            "16:07 ⋯ busy: run lock held by another run (pid 1234) since 16:05 · waiting until 16:11",
        );
    });

    it("leaves out the time the lock was taken when it has no owner", () => {
        expect(waitingNotice("16:07", unowned, formatTime)).toBe(
            "16:07 ⋯ busy: run lock held by another run · waiting until 16:11",
        );
        expect(waitingLogLine(at, unowned, false)).toBe(
            "2026-12-12T15:07:00Z ⋯ busy: run lock held by another run · waiting until 2026-12-12T15:11:00Z",
        );
        expect(JSON.parse(waitingLogLine(at, unowned, true))).toMatchObject({ since: null });
    });

    it("logs the same facts with the times in UTC, as text or JSON", () => {
        expect(waitingLogLine(at, wait, false)).toBe(
            "2026-12-12T15:07:00Z ⋯ busy: run lock held by the loop since 2026-12-12T15:05:00Z · waiting until 2026-12-12T15:11:00Z",
        );
        expect(waitingLogLine(at, wait, true)).toBe(
            '{"at":"2026-12-12T15:07:00Z","event":"lock-wait","holder":"the loop","since":"2026-12-12T15:05:00Z","until":"2026-12-12T15:11:00Z"}',
        );
    });

    it("holds no escape character or line break from the holder", () => {
        const dirty = { ...wait, holder: "the\u{1B} loop\nof\u{9B} one" };
        const lines = [
            waitingNotice("16:07", dirty, formatTime),
            waitingLogLine(at, dirty, false),
            waitingLogLine(at, dirty, true),
        ];
        for (const line of lines) {
            expect(line).not.toMatch(/\p{Cc}/u);
        }
        expect(JSON.parse(waitingLogLine(at, dirty, true))).toMatchObject({
            holder: "the loop of one",
        });
    });
});
