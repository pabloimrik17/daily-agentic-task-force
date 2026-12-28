import { rmSync, writeFileSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { writeLoopArgs } from "../loop/files.ts";
import { taskLoopDir } from "../loop/task-loops.ts";
import { task, trackers, triageContext } from "../label-triage/test-fixtures.ts";
import type { RunArgs } from "../args.ts";
import type { RunContext } from "../runner.ts";
import type { Observed } from "../sessions/manager.ts";
import { acquireLoopLock } from "./lock.ts";
import type { AttemptId, AttemptRecord } from "./record.ts";
import { capacityStep } from "../capacity/step.ts";
import { capacityContext } from "../capacity/test-fixtures.ts";
import { reconcileStep } from "./reconcile.ts";
import { attemptDir, readRecord, recordPath, writeRecord } from "./state.ts";
import { fakeSessions, record, resolverOf, tempState as temporaryState } from "./test-fixtures.ts";

const FOLLOWED = "linear:DOT-120:test:1";
const FINISHED = "linear:DOT-120:test:2";
const OTHER = "linear:DOT-109:test:1";
const BEADS = "beads:X-12:test:1";
const DEAD = 2_147_483_000; // no process has this id

let state: string;

beforeEach(() => {
    state = temporaryState();
});

afterEach(() => {
    rmSync(state, { recursive: true, force: true });
});

const attemptOf = (id: AttemptId, overrides: Partial<AttemptRecord> = {}) => {
    const [source, taskId] = id.split(":") as ["linear" | "beads", string];
    return record({ id, task: { source, id: taskId, title: taskId }, ...overrides });
};

// A task loop's directory holding a lock owned by `pid` and the arguments it was started with.
async function taskLoop(
    ref: string,
    { pid = process.pid, args = true }: { pid?: number; args?: boolean } = {},
): Promise<void> {
    const [source, id] = ref.split(":") as ["linear", string];
    const dir = taskLoopDir(state, { source, id });
    await mkdir(dir, { recursive: true });
    await acquireLoopLock(dir, pid);
    if (args) {
        await writeLoopArgs(dir, ["--loop", "--apply", "--task", ref]);
    }
}

const open: Observed = {
    state: "open",
    status: "running",
    busy: true,
    needsHuman: false,
    agentSessionId: null,
};

function run(args: Partial<RunArgs> = {}) {
    const sessions = fakeSessions({
        observe: async () => Promise.resolve({ ok: true, value: open }),
    });
    const base = triageContext({
        trackers: trackers([], { linear: [task("linear", "DOT-109", ["taken"])] }),
        args: { apply: true, ...args },
    });
    const ctx: RunContext = {
        ...base,
        io: { ...base.io, sessions: () => resolverOf(sessions), state },
    };
    return { sessions, result: reconcileStep.run(ctx) };
}

const given = async (...records: AttemptRecord[]) => {
    for (const each of records) {
        await writeRecord(state, each);
    }
};

describe("reconcile: which attempts it takes", () => {
    it("Attempt of a followed task: leaves it alone and keeps its id as left open", async () => {
        await taskLoop("linear:DOT-120");
        await given(attemptOf(FOLLOWED), attemptOf(OTHER));
        const { sessions, result } = run();
        const { data, reasons } = await result;
        expect(data.attempts.map(({ id }) => id)).toEqual([OTHER]);
        expect(data.leftOpen).toEqual([FOLLOWED]);
        expect(sessions.calls.filter((call) => call.includes("observe"))).toHaveLength(1);
        expect(reasons.join(",")).not.toContain("DOT-120");
    });

    it("leaves a followed attempt's record unchanged and unrendered", async () => {
        await taskLoop("linear:DOT-120");
        await given(attemptOf(FOLLOWED, { state: "created" }));
        const { sessions, result } = run();
        const done = await result;
        expect(sessions.calls).toEqual([]);
        expect((await readRecord(recordPath(attemptDir(state, FOLLOWED)))).state).toBe("created");
        expect(reconcileStep.render(done)).not.toContain(FOLLOWED);
    });

    it("Task loop that died: takes the attempt again", async () => {
        await taskLoop("linear:DOT-120", { pid: DEAD });
        await given(attemptOf(FOLLOWED));
        const { data } = await run().result;
        expect(data.attempts.map(({ id }) => id)).toEqual([FOLLOWED]);
        expect(data).not.toHaveProperty("leftOpen");
    });

    it("excludes nothing for a task loop whose arguments are unreadable", async () => {
        await taskLoop("linear:DOT-120", { args: false });
        writeFileSync(
            join(taskLoopDir(state, { source: "linear", id: "DOT-120" }), "loop.args.json"),
            "{",
        );
        await given(attemptOf(FOLLOWED));
        const { data } = await run().result;
        expect(data.attempts.map(({ id }) => id)).toEqual([FOLLOWED]);
    });

    it("takes every attempt with no task loop, as before", async () => {
        await given(attemptOf(FOLLOWED), attemptOf(OTHER));
        const { data } = await run().result;
        expect(data.attempts.map(({ id }) => id)).toEqual([OTHER, FOLLOWED].sort());
        expect(data).not.toHaveProperty("leftOpen");
    });

    it("Another task's attempt completed: an iteration of a task loop takes only its task's", async () => {
        await taskLoop("linear:DOT-120");
        await given(
            attemptOf(FOLLOWED),
            attemptOf(OTHER),
            attemptOf(BEADS, { state: "completed" }),
        );
        const task = { source: "linear" as const, id: "DOT-120" };
        const { sessions, result } = run({ loop: true, task });
        const { data } = await result;
        expect(data.attempts.map(({ id }) => id)).toEqual([FOLLOWED]);
        expect(data.leftOpen).toEqual([OTHER]);
        expect(sessions.calls.filter((call) => call.includes("observe"))).toHaveLength(1);
    });

    it("says there is nothing to reconcile when every record is left alone", async () => {
        await taskLoop("linear:DOT-120");
        await given(attemptOf(FOLLOWED), attemptOf(FINISHED, { state: "completed", attempt: 2 }));
        const { sessions, result } = run();
        const done = await result;
        expect(done).toMatchObject({
            outcome: "advance",
            reasons: ["nothing to reconcile"],
            data: { attempts: [], leftOpen: [FOLLOWED] },
        });
        expect(sessions.calls).toEqual([]);
    });

    it("Named attempt left open: its id is in leftOpen and in named", async () => {
        await taskLoop("linear:DOT-120");
        await given(attemptOf(FOLLOWED, { named: true }), attemptOf(OTHER));
        const { data } = await run().result;
        expect(data.leftOpen).toEqual([FOLLOWED]);
        expect(data.named).toEqual([FOLLOWED]);
    });

    it("Loop-launched attempt left open: in leftOpen, not in named", async () => {
        await taskLoop("linear:DOT-120");
        await given(attemptOf(FOLLOWED, { named: false }), attemptOf(OTHER));
        const { data } = await run().result;
        expect(data.leftOpen).toEqual([FOLLOWED]);
        expect(data).not.toHaveProperty("named");
    });

    it("Legacy record left open: in leftOpen, in neither named", async () => {
        await taskLoop("linear:DOT-120");
        await given(attemptOf(FOLLOWED, { named: null }));
        const done = await run().result;
        expect(done.data).toMatchObject({ attempts: [], leftOpen: [FOLLOWED] });
        expect(done.data).not.toHaveProperty("named");
    });

    it("Named attempt left open and not holding its task: not in named", async () => {
        await taskLoop("linear:DOT-120");
        await given(attemptOf(FOLLOWED, { named: true, state: "completed" }));
        const { data } = await run().result;
        expect(data).not.toHaveProperty("named");
    });

    it("Named attempt with a pending cleanup left open: in named", async () => {
        await taskLoop("linear:DOT-120");
        await given(
            attemptOf(FOLLOWED, {
                named: true,
                state: "completed",
                cleanup: { pending: true, error: "busy" },
            }),
        );
        const { data } = await run().result;
        expect(data.named).toEqual([FOLLOWED]);
    });

    it("Named attempt taken by an iteration of its task loop: in named, in record order", async () => {
        await taskLoop("linear:DOT-120");
        await given(
            attemptOf(FOLLOWED, { named: true }),
            attemptOf("linear:DOT-120:implement:1", { named: true, stage: "implement" }),
        );
        const task = { source: "linear" as const, id: "DOT-120" };
        const { data } = await run({ loop: true, task }).result;
        expect(data.attempts.map(({ id }) => id)).toHaveLength(2);
        expect(data.named).toEqual(["linear:DOT-120:implement:1", FOLLOWED]);
    });

    it("hands named and legacy attempts left open to capacity, which counts only the legacy one", async () => {
        await taskLoop("linear:DOT-120");
        await taskLoop("linear:DOT-109");
        await given(attemptOf(FOLLOWED, { named: true }), attemptOf(OTHER, { named: null }));
        const reconciled = await run().result;
        const capacity = await capacityStep.run({ ...capacityContext(), results: [reconciled] });
        expect(capacity.data?.work).toMatchObject({
            occupied: 1,
            attempts: [OTHER],
            named: [FOLLOWED],
        });
    });

    it("Dispatched attempt on its host: reaches capacity from its record, and occupies no slot", async () => {
        const dispatch = { launch: "6f1c2f0e-3a52-4a55-9a0c-0f6f4f0b7a11", loopMachine: "laptop" };
        await given(attemptOf(FOLLOWED, { dispatch }), attemptOf(OTHER));
        const reconciled = await run().result;
        const named = [{ attempt: FOLLOWED, loopMachine: "laptop" }];
        expect(reconciled.data.dispatchedHere).toEqual(named);
        const capacity = await capacityStep.run({ ...capacityContext(), results: [reconciled] });
        expect(capacity.data?.work).toMatchObject({
            occupied: 1,
            attempts: [OTHER],
            dispatchedHere: named,
        });
    });

    it("Dispatched attempt on its host: the text and the data name the machine whose loop launched it", async () => {
        const dispatch = { launch: "6f1c2f0e-3a52-4a55-9a0c-0f6f4f0b7a11", loopMachine: "laptop" };
        await given(attemptOf(FOLLOWED, { dispatch }));
        const reconciled = await run().result;
        const capacity = await capacityStep.run({ ...capacityContext(), results: [reconciled] });
        const named = [{ attempt: FOLLOWED, loopMachine: "laptop" }];
        expect(capacityStep.render(capacity)).toContain(
            `    ${FOLLOWED}  dispatched by another machine (laptop), not counted`,
        );
        expect(reconciled.data.dispatchedHere).toEqual(named);
        expect(capacity.data?.work.dispatchedHere).toEqual(named);
    });

    it("Dispatched attempt that does not hold its task: dispatchedHere is absent", async () => {
        const dispatch = { launch: "6f1c2f0e-3a52-4a55-9a0c-0f6f4f0b7a11", loopMachine: "laptop" };
        await given(attemptOf(FOLLOWED, { dispatch, state: "completed" }), attemptOf(OTHER));
        const { data } = await run().result;
        expect(data).not.toHaveProperty("dispatchedHere");
    });

    it("Attempt of a run outside the loop: its id reaches capacity, which still counts it", async () => {
        await given(attemptOf(FOLLOWED, { outsideLoop: true }), attemptOf(OTHER));
        const reconciled = await run().result;
        expect(reconciled.data.outsideLoop).toEqual([FOLLOWED]);
        const capacity = await capacityStep.run({ ...capacityContext(), results: [reconciled] });
        expect(capacity.data?.work).toMatchObject({ occupied: 2, outsideLoop: [FOLLOWED] });
    });

    it("Attempt of a run outside the loop that does not hold its task: outsideLoop is absent", async () => {
        await given(attemptOf(FOLLOWED, { outsideLoop: true, state: "completed" }));
        const { data } = await run().result;
        expect(data).not.toHaveProperty("outsideLoop");
    });

    it("counts a followed attempt with a pending cleanup as left open", async () => {
        await taskLoop("linear:DOT-120");
        await given(
            attemptOf(FOLLOWED, { state: "completed", cleanup: { pending: true, error: "busy" } }),
        );
        const { data } = await run().result;
        expect(data.leftOpen).toEqual([FOLLOWED]);
    });
});
