// A task whose scope this machine does not accept is never acted on (spec work-selection, "Scope not
// accepted on this machine"): with no attempt record here, a run finds its draft pull request by its
// branch, and must leave it a draft.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { launchStep } from "../attempts/launch.ts";
import type { Scope } from "../config.ts";
import { answered, iterationHost } from "../dispatch/test-fixtures.ts";
import type { RunContext, StepResult } from "../runner.ts";
import { selectStep } from "./step.ts";
import {
    fakeChezmoi,
    fakePullRequests,
    fakeReader,
    holdPrerequisites,
    REPOSITORY,
    selectContext,
    selectWorkspace,
    type SelectWorkspace,
    workTask,
} from "./test-fixtures.ts";

let workspace: SelectWorkspace;

beforeEach(() => {
    workspace = selectWorkspace();
    holdPrerequisites();
});

afterEach(async () => {
    vi.restoreAllMocks();
    await workspace.remove();
});

const REF = { source: "linear", id: "DOT-9" } as const;

// A run with --apply on a machine that has the repository, no record of the task, and the task's
// branch on GitHub with a draft pull request.
function run(machine: Scope, scope: Scope, given: Parameters<typeof selectContext>[0]["args"]) {
    const calls: string[] = [];
    const labels = [scope, "AFK", "external-review"];
    const task = workTask(REF.source, REF.id, labels, { project: REPOSITORY });
    const quota: StepResult = {
        step: "quota-gate",
        tier: "code",
        outcome: "advance",
        reasons: [],
        data: { local: "advance" },
    };
    const ctx = selectContext({
        workspace,
        calls,
        chezmoi: fakeChezmoi({ machineType: machine }, calls),
        readers: [fakeReader("linear", [task], calls)],
        results: [quota],
        args: { apply: true, ...given },
        pullRequests: fakePullRequests(calls, { draft: true }),
    });
    return { ctx, marked: () => calls.filter((call) => call.startsWith("pr ready")) };
}

const selecting = (ctx: RunContext) => selectStep.run(ctx);
const taskLoop = (ctx: RunContext) => launchStep.run(ctx);
const IN_TASK_LOOP = { loop: true, task: REF, stage: undefined };

describe("A draft of a task whose scope this machine does not accept", () => {
    it("select: the draft is left as it is, and the task is not selected", async () => {
        const { ctx, marked } = run("personal", "work", {});

        const { data } = await selecting(ctx);

        expect(data.selected).toBeNull();
        expect(data.excluded).toMatchObject([{ id: "DOT-9" }]);
        expect(marked()).toEqual([]);
    });

    it("the launch of a task loop: the draft is left as it is, and nothing is launched", async () => {
        const { ctx, marked } = run("personal", "work", IN_TASK_LOOP);

        const { outcome } = await taskLoop(ctx);

        expect(outcome).toBe("wait");
        expect(marked()).toEqual([]);
    });
});

describe("A draft of a task whose scope this machine accepts is marked ready", () => {
    it.each([
        ["personal", "personal"],
        ["work", "work"],
        ["work", "personal"],
    ] as const)("%s machine, %s task", async (machine, scope) => {
        const selected = run(machine, scope, {});
        await selecting(selected.ctx);
        expect(selected.marked()).toEqual(["pr ready 12"]);

        const looped = run(machine, scope, IN_TASK_LOOP);
        await taskLoop(looped.ctx);
        expect(looped.marked()).toEqual(["pr ready 12"]);
    });

    it("personal machine, work task that a listed host accepts", async () => {
        const { ctx, marked } = run("personal", "work", { loop: true });
        const says = answered({ launches: [], scope: { ok: true, scope: "work" } });

        await selecting({ ...ctx, hosts: [iterationHost("studio", [], says)] });

        expect(marked()).toEqual(["pr ready 12"]);
    });
});
