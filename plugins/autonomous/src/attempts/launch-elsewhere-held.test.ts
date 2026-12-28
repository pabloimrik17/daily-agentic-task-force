import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { RunArgs } from "../args.ts";
import { dispatched, pointersOf } from "../dispatch/test-fixtures.ts";
import { updatePointer } from "../dispatch/pointers.ts";
import { trackers } from "../label-triage/test-fixtures.ts";
import {
    fakeChezmoi,
    holdPrerequisites,
    locatedReader,
    selectContext,
    selectWorkspace,
    workTask,
    type SelectWorkspace,
} from "../select/test-fixtures.ts";
import { launchStep, launchStepFor } from "./launch.ts";
import { reconcileStep } from "./reconcile.ts";
import { listRecords, writeRecord } from "./state.ts";
import { fakeSessions, fakeWorkspace, record, resolverOf } from "./test-fixtures.ts";

const TASK = { source: "linear", id: "DOT-9" } as const;

let machine: SelectWorkspace;

beforeEach(() => {
    machine = selectWorkspace();
    holdPrerequisites();
});

afterEach(async () => {
    vi.restoreAllMocks();
    await machine.remove();
});

const refused = async () => Promise.resolve({ ok: false as const, error: "refused" });

// `prepare` fails, so a launch that passed every check ends there.
function setUp(args: Partial<RunArgs>, labels = ["personal", "AFK", "verify"]) {
    const tasks = [workTask("linear", "DOT-9", labels)];
    const workspace = fakeWorkspace({ prepare: refused });
    const base = selectContext({
        calls: [],
        readers: [locatedReader("linear", tasks, [])],
        workspace: machine,
        trackers: trackers([], { linear: tasks }),
        chezmoi: fakeChezmoi({ machineType: "personal" }, []),
        args: { apply: true, ...args },
    });
    const sessions = fakeSessions({
        placement: async () => Promise.resolve({ ok: true, value: "Repo" }),
    });
    const ctx = {
        ...base,
        io: {
            ...base.io,
            sessions: () => resolverOf(sessions),
            workspace: () => workspace,
            naming: refused,
            advice: refused,
        },
    };
    return { ctx, workspace };
}

const RUNS: [string, Partial<RunArgs>][] = [
    ["Named launch of a task on another host", { task: TASK }],
    ["a task loop's iteration", { task: TASK, loop: true }],
];

describe("Runs that do not dispatch", () => {
    it.each(RUNS)("%s: waits, naming the host, and launches nothing", async (_, args) => {
        await dispatched(machine.state);
        await updatePointer(machine.state, "launch-1", { state: "completed", open: false });
        const { ctx, workspace } = setUp(args);

        const { outcome, reasons, data } = await launchStep.run(ctx);

        expect(outcome).toBe("wait");
        expect(reasons).toEqual([
            "linear:DOT-9 is excluded: the task's attempts are on studio, and only the loop with --apply launches there",
        ]);
        expect(data).toMatchObject({ waited: "excluded", excluded: { reason: "host-out" } });
        expect(workspace.calls).toEqual([]);
        expect(await listRecords(machine.state)).toEqual([]);
        expect(await pointersOf(machine.state)).toHaveLength(1);
    });

    it.each(RUNS)("%s, while its attempt is open there: waits, naming both", async (_, args) => {
        await dispatched(machine.state);
        const { ctx, workspace } = setUp(args, ["personal", "AFK", "implement", "taken"]);

        const { outcome, reasons, data } = await launchStep.run(ctx);

        expect(outcome).toBe("wait");
        expect(reasons[0]).toMatch(/linear:DOT-9:implement:1 .* on studio$/);
        expect(data.excluded?.reason).toBe("open-attempt");
        expect(workspace.calls).toEqual([]);
    });

    it("a pointer that cannot be read stops the launch", async () => {
        await mkdir(join(machine.state, "dispatched"));
        await writeFile(join(machine.state, "dispatched", "launch-1.json"), "{ not json");
        const { ctx, workspace } = setUp({ task: TASK });
        const { outcome, reasons } = await launchStep.run(ctx);
        expect(outcome).toBe("not-evaluable");
        expect(reasons[0]).toContain("launch-1.json");
        expect(workspace.calls).toEqual([]);
    });

    it("a launch another machine's loop asks for passes the pointers of this machine's own loop", async () => {
        await dispatched(machine.state);
        const { ctx, workspace } = setUp({});
        const asked = { task: TASK, stage: "verify" } as const;
        await launchStepFor({ launch: "launch-2", loopMachine: "laptop" }, asked).run(ctx);
        expect(workspace.calls).toHaveLength(1);
    });
});

describe("reconcile in a run given a task", () => {
    const endedThere = async () => {
        await dispatched(machine.state);
        await updatePointer(machine.state, "launch-1", { state: "completed", open: false });
    };

    it.each(RUNS)("%s: names the host in the words of launch", async (_, args) => {
        await endedThere();
        const { ctx } = setUp(args);
        const { outcome, reasons, data } = await reconcileStep.run(ctx);
        const detail = (await launchStep.run(ctx)).data.excluded?.detail;
        expect(outcome).toBe("advance");
        expect(reasons).toEqual(["nothing to reconcile", detail]);
        expect(data.taskHost).toEqual({ host: "studio", detail });
    });

    it("names it beside a launch there that is not settled", async () => {
        await endedThere();
        await dispatched(machine.state, { launch: "launch-2", stage: "verify", attempt: null });
        const { data } = await reconcileStep.run(setUp({ task: TASK }).ctx);
        expect(data.taskHost?.host).toBe("studio");
        expect(data.hosts).toMatchObject([{ host: "studio", open: [{ attempt: null }] }]);
    });

    it.each<[string, Partial<RunArgs>, string[]]>([
        ["without a task", {}, []],
        ["given a task with no host", { task: { source: "linear", id: "DOT-8" } }, []],
        ["given a task whose host is this machine, listed", { task: TASK }, ["Studio"]],
    ])("reports no host in a run %s", async (_, args, ownHosts) => {
        await endedThere();
        const { ctx } = setUp(args);
        const { reasons, data } = await reconcileStep.run({ ...ctx, ownHosts });
        expect(reasons).toEqual(["nothing to reconcile"]);
        expect(data).not.toHaveProperty("taskHost");
    });

    it("reports no host once it adopts a later attempt here", async () => {
        await endedThere();
        const base = record();
        await writeRecord(
            machine.state,
            record({
                id: "linear:DOT-9:verify:1",
                task: { ...TASK, title: "Dispatch" },
                stage: "verify",
                state: "pending",
                session: { ...base.session!, id: null },
            }),
        );
        const sessions = fakeSessions({
            find: async () => Promise.resolve({ ok: true, value: [{ id: "session-here" }] }),
        });
        const { ctx } = setUp({ task: TASK });
        const io = { ...ctx.io, sessions: () => resolverOf(sessions) };
        const { data } = await reconcileStep.run({ ...ctx, io });
        expect(data.attempts).toMatchObject([{ action: "adopted" }]);
        expect(data).not.toHaveProperty("taskHost");
    });

    it("stays not-evaluable, with its own reason and no host, when an attempt here fails", async () => {
        await endedThere();
        const base = record();
        await writeRecord(
            machine.state,
            record({
                id: "linear:DOT-9:verify:1",
                task: { ...TASK, title: "Dispatch" },
                stage: "verify",
                state: "pending",
                session: { ...base.session!, id: null },
            }),
        );
        const sessions = fakeSessions({ find: refused });
        const { ctx } = setUp({ task: TASK });
        const io = { ...ctx.io, sessions: () => resolverOf(sessions) };
        const { outcome, reasons, data } = await reconcileStep.run({ ...ctx, io });
        expect(outcome).toBe("not-evaluable");
        expect(reasons).toEqual(["linear:DOT-9:verify:1: refused"]);
        expect(data).not.toHaveProperty("taskHost");
    });
});
