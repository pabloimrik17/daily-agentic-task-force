import { describe, expect, it } from "vitest";

import { config } from "../label-triage/test-fixtures.ts";
import { capacityStep } from "./step.ts";
import { attempt, capacityContext } from "./test-fixtures.ts";

const GRILL = "linear:DOT-120:grill-me:1";
const GRILL_2 = "linear:DOT-121:grill-me:1";
const TEST = "linear:DOT-109:test:1";
const TEST_2 = "beads:B-7:test:1";
const TEST_3 = "beads:B-8:test:1";
const MERGE = "linear:DOT-121:ready-to-merge:1";
const MERGE_2 = "linear:DOT-122:ready-to-merge:1";

describe("capacity: what occupies a slot", () => {
    it("counts a retained attempt", async () => {
        const result = await capacityStep.run(
            capacityContext({ attempts: [attempt(GRILL, "retained")] }),
        );
        expect(result.data?.grill).toMatchObject({ occupied: 1, attempts: [GRILL] });
    });

    it("counts an attempt launched with a supplied task and still started", async () => {
        const result = await capacityStep.run(
            capacityContext({ attempts: [attempt(GRILL, "started")], args: { apply: true } }),
        );
        expect(result.data?.grill.occupied).toBe(1);
    });

    it("counts pending and created attempts", async () => {
        const result = await capacityStep.run(
            capacityContext({ attempts: [attempt(TEST, "pending"), attempt(TEST_2, "created")] }),
        );
        expect(result.data?.work.occupied).toBe(2);
    });

    it("counts a completed attempt with a pending cleanup", async () => {
        const result = await capacityStep.run(
            capacityContext({ attempts: [attempt(TEST, "completed")], cleanups: [TEST] }),
        );
        expect(result.data?.work).toMatchObject({ occupied: 1, attempts: [TEST] });
    });

    it("does not count completed, aborted or discarded attempts, and counts no session made by hand", async () => {
        const result = await capacityStep.run(
            capacityContext({
                attempts: [
                    attempt(GRILL, "completed"),
                    attempt(TEST, "aborted"),
                    attempt(TEST_2, "discarded"),
                ],
            }),
        );
        expect(result.data?.grill.occupied).toBe(0);
        expect(result.data?.work.occupied).toBe(0);
    });

    it("counts none after reconcile finalised the only open grill attempt", async () => {
        const finalised = attempt(GRILL, "completed", { before: "started", action: "finalised" });
        const result = await capacityStep.run(
            capacityContext({ attempts: [finalised], args: { apply: true } }),
        );
        expect(result.data?.grill).toMatchObject({ occupied: 0, attempts: [] });
    });

    it("counts none, without --apply, for attempts reconcile would finalise or abort", async () => {
        const result = await capacityStep.run(
            capacityContext({
                attempts: [
                    attempt(GRILL, "started", { action: "finalised" }),
                    attempt(TEST, "pending", { action: "aborted" }),
                    attempt(TEST_2, "started", { action: "observed" }),
                ],
                args: { loop: true },
            }),
        );
        expect(result.data?.grill).toMatchObject({ occupied: 0, attempts: [] });
        expect(result.data?.work).toMatchObject({ occupied: 1, attempts: [TEST_2] });
    });
});

describe("capacity: kinds of slot", () => {
    it("counts a grill-me attempt as a grill slot only", async () => {
        const result = await capacityStep.run(capacityContext({ attempts: [attempt(GRILL)] }));
        expect(result.data?.grill.occupied).toBe(1);
        expect(result.data?.work.occupied).toBe(0);
        expect(result.data?.merge.occupied).toBe(0);
    });

    it("counts a test attempt as a work slot", async () => {
        const result = await capacityStep.run(capacityContext({ attempts: [attempt(TEST)] }));
        expect(result.data?.grill.occupied).toBe(0);
        expect(result.data?.work).toMatchObject({ occupied: 1, attempts: [TEST] });
    });

    it("counts a proposal attempt as a work slot", async () => {
        const result = await capacityStep.run(
            capacityContext({ attempts: [attempt("linear:DOT-5:proposal:1")] }),
        );
        expect(result.data?.work.occupied).toBe(1);
    });

    it("Ready to merge attempt: counts it as a merge slot and no work slot", async () => {
        const result = await capacityStep.run(capacityContext({ attempts: [attempt(MERGE)] }));
        expect(result.data?.merge).toMatchObject({ occupied: 1, attempts: [MERGE] });
        expect(result.data?.work.occupied).toBe(0);
        expect(result.data?.grill.occupied).toBe(0);
    });
});

describe("capacity: limits", () => {
    it("takes the shipped limits", async () => {
        const result = await capacityStep.run(capacityContext());
        expect(result.data).toEqual({
            grill: { occupied: 0, limit: 1, source: "file", attempts: [], named: [], full: false },
            work: { occupied: 0, limit: 2, source: "file", attempts: [], named: [], full: false },
            merge: { occupied: 0, limit: 2, source: "file", attempts: [], named: [], full: false },
        });
    });

    it("lets a flag replace the file value for that kind", async () => {
        const result = await capacityStep.run(
            capacityContext({
                args: { loop: true, parallel: 1 },
                defaulted: ["runner.grills"],
            }),
        );
        expect(result.data?.work).toMatchObject({ limit: 1, source: "flag" });
        expect(result.data?.grill).toMatchObject({ limit: 1, source: "default" });
    });

    it("is full for a limit of zero with no open attempt", async () => {
        const result = await capacityStep.run(capacityContext({ args: { loop: true, grills: 0 } }));
        expect(result.data?.grill).toMatchObject({ occupied: 0, limit: 0, full: true });
        expect(result.data?.work.full).toBe(false);
        expect(result.outcome).toBe("advance");
    });

    it("takes the merge limit from the file or the default, and no flag replaces it", async () => {
        const result = await capacityStep.run(
            capacityContext({ args: { loop: true }, defaulted: ["runner.merges"] }),
        );
        expect(result.data?.merge).toMatchObject({ limit: 2, source: "default" });
    });

    it("is full at the limit and over it", async () => {
        const result = await capacityStep.run(
            capacityContext({ attempts: [attempt(TEST), attempt(TEST_2), attempt(TEST_3)] }),
        );
        expect(result.data?.work).toMatchObject({ occupied: 3, limit: 2, full: true });
    });
});

describe("capacity: only the loop is bound", () => {
    const FULL = [attempt(GRILL), attempt(TEST), attempt(TEST_2), attempt(MERGE), attempt(MERGE_2)];

    it("Iteration with every kind full: waits, naming the three kinds", async () => {
        const result = await capacityStep.run(
            capacityContext({ attempts: FULL, args: { loop: true } }),
        );
        expect(result.outcome).toBe("wait");
        expect(result.reasons).toEqual([
            "every kind of slot is full: grill slots 1/1, work slots 2/2, merge slots 2/2",
        ]);
    });

    it("waits when a kind with limit zero and the other kind are full", async () => {
        const result = await capacityStep.run(
            capacityContext({
                attempts: [attempt(TEST), attempt(TEST_2), attempt(MERGE), attempt(MERGE_2)],
                args: { loop: true, grills: 0 },
            }),
        );
        expect(result.outcome).toBe("wait");
    });

    it("Iteration with only merge slots free: advances", async () => {
        const result = await capacityStep.run(
            capacityContext({
                attempts: [attempt(GRILL), attempt(TEST), attempt(TEST_2), attempt(MERGE)],
                args: { loop: true },
            }),
        );
        expect(result.outcome).toBe("advance");
        expect(result.data?.merge).toMatchObject({ occupied: 1, limit: 2, full: false });
    });

    it("Iteration with one kind free: advances", async () => {
        const result = await capacityStep.run(
            capacityContext({ attempts: [attempt(GRILL), attempt(TEST)], args: { loop: true } }),
        );
        expect(result.outcome).toBe("advance");
        expect(result.data?.work.full).toBe(false);
    });

    it("advances outside an iteration whatever the counts", async () => {
        const result = await capacityStep.run(capacityContext({ attempts: FULL }));
        expect(result.outcome).toBe("advance");
        expect(result.data?.grill.full).toBe(true);
        expect(result.data?.work.full).toBe(true);
        expect(result.data?.merge.full).toBe(true);
    });

    it("advances a manual run over the limit and counts the launch", async () => {
        const result = await capacityStep.run(
            capacityContext({
                attempts: [attempt(GRILL), attempt(GRILL_2)],
                args: { apply: true, task: { source: "linear", id: "DOT-121" } },
            }),
        );
        expect(result.outcome).toBe("advance");
        expect(result.data?.grill).toMatchObject({ occupied: 2, limit: 1, full: true });
    });
});

describe("capacity: task loops", () => {
    const FULL = [attempt(GRILL), attempt(TEST), attempt(TEST_2), attempt(MERGE), attempt(MERGE_2)];

    it("Task loop over the limit: advances whatever the counts", async () => {
        const result = await capacityStep.run(
            capacityContext({
                attempts: [...FULL, attempt(TEST_3)],
                args: { loop: true, task: { source: "linear", id: "DOT-120" } },
            }),
        );
        expect(result.outcome).toBe("advance");
        expect(result.data?.work).toMatchObject({ occupied: 3, limit: 2, full: true });
    });

    it("still binds an iteration of the loop with every kind full", async () => {
        const result = await capacityStep.run(
            capacityContext({ attempts: FULL, args: { loop: true } }),
        );
        expect(result.outcome).toBe("wait");
    });

    it("counts the open attempts reconcile left to a task loop", async () => {
        const result = await capacityStep.run(
            capacityContext({
                attempts: [attempt(GRILL), attempt(TEST)],
                leftOpen: [TEST_2, MERGE, MERGE_2],
                args: { loop: true },
            }),
        );
        expect(result.outcome).toBe("wait");
        expect(result.data?.work).toMatchObject({ occupied: 2, attempts: [TEST_2, TEST] });
        expect(result.data?.merge).toMatchObject({ occupied: 2, attempts: [MERGE, MERGE_2] });
    });

    it("counts them without letting a manual run be held back", async () => {
        const result = await capacityStep.run(capacityContext({ leftOpen: [GRILL, GRILL_2] }));
        expect(result.outcome).toBe("advance");
        expect(result.data?.grill).toMatchObject({ occupied: 2, full: true });
    });
});

describe("capacity: named launches occupy no slot", () => {
    const QA = "linear:DOT-199:qa:1";
    const NAMED_TASK = { source: "linear", id: "DOT-120" } as const;

    it("Attempt launched with a supplied task: occupies no slot", async () => {
        const result = await capacityStep.run(
            capacityContext({
                attempts: [attempt(GRILL, "started")],
                named: [GRILL],
                args: { apply: true, task: NAMED_TASK },
            }),
        );
        expect(result.data?.grill).toMatchObject({
            occupied: 0,
            attempts: [],
            named: [GRILL],
            full: false,
        });
    });

    it("Attempt launched by a run without a task: occupies a slot", async () => {
        const result = await capacityStep.run(
            capacityContext({ attempts: [attempt(GRILL, "started")], args: { apply: true } }),
        );
        expect(result.data?.grill).toMatchObject({ occupied: 1, attempts: [GRILL], named: [] });
    });

    it("Attempt launched by a task loop: occupies no slot", async () => {
        const result = await capacityStep.run(
            capacityContext({
                attempts: [attempt(QA)],
                named: [QA],
                args: { loop: true, task: { source: "linear", id: "DOT-199" } },
            }),
        );
        expect(result.data?.work).toMatchObject({ occupied: 0, attempts: [], named: [QA] });
    });

    it("Task loop stopped while its attempt is open: still occupies no slot", async () => {
        const result = await capacityStep.run(
            capacityContext({ attempts: [attempt(QA)], named: [QA], args: { loop: true } }),
        );
        expect(result.data?.work).toMatchObject({ occupied: 0, attempts: [], named: [QA] });
    });

    it("Retained attempt of a named launch: occupies no slot", async () => {
        const result = await capacityStep.run(
            capacityContext({ attempts: [attempt(QA, "retained")], named: [QA] }),
        );
        expect(result.data?.work).toMatchObject({ occupied: 0, attempts: [], named: [QA] });
    });

    it("a named attempt whose cleanup is owed occupies no slot", async () => {
        const result = await capacityStep.run(
            capacityContext({ attempts: [attempt(QA, "completed")], cleanups: [QA], named: [QA] }),
        );
        expect(result.data?.work).toMatchObject({ occupied: 0, named: [QA] });
    });

    it("Loop's attempt of a task a task loop follows: occupies a work slot", async () => {
        const IMPLEMENT = "linear:DOT-120:implement:1";
        const result = await capacityStep.run(
            capacityContext({ leftOpen: [IMPLEMENT], args: { loop: true } }),
        );
        expect(result.data?.work).toMatchObject({
            occupied: 1,
            attempts: [IMPLEMENT],
            named: [],
        });
    });

    it("a named attempt left to a task loop is listed as named, not counted", async () => {
        const result = await capacityStep.run(
            capacityContext({ leftOpen: [QA], named: [QA], args: { loop: true } }),
        );
        expect(result.data?.work).toMatchObject({ occupied: 0, attempts: [], named: [QA] });
    });

    it("Record written before the launch was recorded: counts (in neither list)", async () => {
        const result = await capacityStep.run(
            capacityContext({ attempts: [attempt(TEST)], named: [] }),
        );
        expect(result.data?.work).toMatchObject({ occupied: 1, attempts: [TEST], named: [] });
    });

    it("lists no named id that is not open", async () => {
        const result = await capacityStep.run(
            capacityContext({
                attempts: [attempt(QA, "completed", { before: "started", action: "finalised" })],
                named: [QA],
            }),
        );
        expect(result.data?.work).toMatchObject({ occupied: 0, named: [] });
    });

    it("lists the named attempts of each kind in id order", async () => {
        const result = await capacityStep.run(
            capacityContext({
                attempts: [attempt(GRILL), attempt(TEST), attempt(QA), attempt(MERGE)],
                named: [GRILL, TEST, QA, MERGE],
            }),
        );
        expect(result.data?.grill.named).toEqual([GRILL]);
        expect(result.data?.work.named).toEqual([TEST, QA]);
        expect(result.data?.merge.named).toEqual([MERGE]);
    });

    it("The incident: work 1/2 is not full with a task loop's attempt open", async () => {
        const result = await capacityStep.run(
            capacityContext({
                attempts: [attempt("linear:DOT-121:implement:1"), attempt(QA)],
                named: [QA],
                args: { loop: true },
            }),
        );
        expect(result.data?.work).toMatchObject({
            occupied: 1,
            limit: 2,
            full: false,
            attempts: ["linear:DOT-121:implement:1"],
            named: [QA],
        });
        expect(result.reasons).toContain("work slots 1/2");
    });

    it("Manual run over the limit: advances and the named attempt takes no slot", async () => {
        const result = await capacityStep.run(
            capacityContext({
                attempts: [attempt(GRILL), attempt(GRILL_2)],
                named: [GRILL_2],
                args: { apply: true, task: { source: "linear", id: "DOT-121" } },
            }),
        );
        expect(result.outcome).toBe("advance");
        expect(result.data?.grill).toMatchObject({ occupied: 1, limit: 1, named: [GRILL_2] });
    });

    it("Loop iteration where every kind is full only with named attempts counted: advances", async () => {
        const result = await capacityStep.run(
            capacityContext({
                attempts: [
                    attempt(GRILL),
                    attempt(TEST),
                    attempt(TEST_2),
                    attempt(MERGE),
                    attempt(MERGE_2),
                ],
                named: [GRILL, TEST_2, MERGE_2],
                args: { loop: true },
            }),
        );
        expect(result.outcome).toBe("advance");
        expect(result.data?.grill).toMatchObject({ occupied: 0, full: false });
        expect(result.data?.work).toMatchObject({ occupied: 1, full: false });
        expect(result.data?.merge).toMatchObject({ occupied: 1, full: false });
    });

    it("Task loop over the limit: advances and the count stays at the limit", async () => {
        const result = await capacityStep.run(
            capacityContext({
                attempts: [
                    attempt(GRILL),
                    attempt(TEST),
                    attempt(TEST_2),
                    attempt(MERGE),
                    attempt(TEST_3),
                ],
                named: [TEST_3],
                args: { loop: true, task: NAMED_TASK },
            }),
        );
        expect(result.outcome).toBe("advance");
        expect(result.data?.work).toMatchObject({ occupied: 2, limit: 2, full: true });
    });
});

describe("capacity: attempts another machine's loop dispatched here", () => {
    const IMPLEMENT = "linear:DOT-9:implement:1";
    const FOR_LAPTOP = { attempt: IMPLEMENT, loopMachine: "laptop" } as const;

    it("Dispatched attempt on its host: occupies no slot", async () => {
        const result = await capacityStep.run(
            capacityContext({ attempts: [attempt(IMPLEMENT)], dispatchedHere: [FOR_LAPTOP] }),
        );
        expect(result.data?.work).toMatchObject({
            occupied: 0,
            attempts: [],
            named: [],
            dispatchedHere: [FOR_LAPTOP],
            full: false,
        });
        expect(result.reasons).toContain("work slots 0/2");
    });

    it("leaves the host's own attempts counted", async () => {
        const result = await capacityStep.run(
            capacityContext({
                attempts: [attempt(IMPLEMENT), attempt(TEST)],
                dispatchedHere: [FOR_LAPTOP],
            }),
        );
        expect(result.data?.work).toMatchObject({
            occupied: 1,
            attempts: [TEST],
            dispatchedHere: [FOR_LAPTOP],
        });
    });

    it("lists one that is also named only as dispatched", async () => {
        const result = await capacityStep.run(
            capacityContext({
                attempts: [attempt(IMPLEMENT)],
                named: [IMPLEMENT],
                dispatchedHere: [FOR_LAPTOP],
            }),
        );
        expect(result.data?.work).toMatchObject({
            occupied: 0,
            named: [],
            dispatchedHere: [FOR_LAPTOP],
        });
    });

    it("lists none that is no longer open", async () => {
        const result = await capacityStep.run(
            capacityContext({
                attempts: [attempt(IMPLEMENT, "started", { action: "finalised" })],
                dispatchedHere: [FOR_LAPTOP],
            }),
        );
        expect(result.data?.work).not.toHaveProperty("dispatchedHere");
    });
});

describe("capacity: not evaluable", () => {
    it("names the path when the configuration cannot be loaded", async () => {
        const path = "/home/me/.config/autonomous/config.json";
        const error = `configuration file not found at ${path}; create it from the example`;
        const ctx = { ...capacityContext(), config: { ok: false as const, path, error } };
        const result = await capacityStep.run(ctx);
        expect(result.outcome).toBe("not-evaluable");
        expect(result.reasons).toEqual([error]);
        expect(result.data).toBeNull();
    });

    it("is not evaluable when reconcile has not run", async () => {
        const result = await capacityStep.run({ ...capacityContext(), results: [] });
        expect(result.outcome).toBe("not-evaluable");
        expect(result.reasons).toEqual(["the reconcile step has not run"]);
    });

    it("reads the limits from the loaded configuration", async () => {
        const settings = {
            ...config(),
            runner: {
                grills: 3,
                parallel: 4,
                merges: 3,
                intervalMinutes: 5,
                updateCheckMinutes: 60,
            },
        };
        const result = await capacityStep.run(capacityContext({ config: settings }));
        expect(result.data?.grill.limit).toBe(3);
        expect(result.data?.work.limit).toBe(4);
        expect(result.data?.merge.limit).toBe(3);
    });
});
