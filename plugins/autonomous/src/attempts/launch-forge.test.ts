// The forge in launch: spec stage-sessions, "Repository prerequisites of a stage" and "Prerequisites
// that cannot be read", and spec task-loop, "A task loop keeps waiting".

import { rmSync } from "node:fs";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { RunArgs } from "../args.ts";
import { config } from "../label-triage/test-fixtures.ts";
import { taskLoopEnd } from "../loop/task-loop-end.ts";
import { reconciled, report } from "../loop/test-fixtures.ts";
import { refusedByTwg } from "../pull-request/test-fixtures.ts";
import type { StepResult } from "../runner.ts";
import {
    forgeWorkspace,
    lostOnceReady,
    NOT_FOUND,
    OFFLINE,
    onForges,
    ORIGINS,
    readsForge,
    taskIn,
    type ForgeAnswers,
    type ForgeWorkspace,
} from "../select/forge-fixtures.ts";
import { fakeReader, holdPrerequisites, selectContext } from "../select/test-fixtures.ts";
import type { SelectData, WorkTask } from "../select/types.ts";
import { grillMeStage } from "../stages/grill-me/stage.ts";
import { testStage } from "../stages/test.ts";
import { launchStep, type LaunchData } from "./launch.ts";
import type { AttemptRecord, TaskRef } from "./record.ts";
import { listRecords, writeRecord } from "./state.ts";
import { record, tempState as temporaryState } from "./test-fixtures.ts";
import type { ExecResult } from "../exec.ts";

const REF: TaskRef = { source: "beads", id: "X-1" };
const MANUAL: Partial<RunArgs> = { apply: true, task: REF };
const TASK_LOOP: Partial<RunArgs> = { ...MANUAL, loop: true };
const LATER_STAGES = ["code-review", "qa", "external-review", "wrap-up", "ready-to-merge"];
const WAITING_STAGES = ["external-review", "wrap-up", "ready-to-merge"];
const ELSEWHERE =
    "the `origin` remote of the repository elsewhere is git.example.com/acme/elsewhere, and only github.com and bitbucket.org are supported";

let workspace: ForgeWorkspace;
let state: string;

beforeEach(() => {
    workspace = forgeWorkspace({ ...ORIGINS, unreadable: null });
    state = temporaryState();
    holdPrerequisites();
    vi.spyOn(grillMeStage, "prerequisites").mockImplementation(readsForge);
});

afterEach(async () => {
    vi.restoreAllMocks();
    rmSync(state, { recursive: true, force: true });
    await workspace.remove();
});

// The task's last attempt, whose workspace the waits of a task loop read.
const attempted = async (repository: string): Promise<AttemptRecord> => {
    const done = record({
        id: "beads:X-1:verify:1",
        task: { ...REF, title: "Task X-1" },
        stage: "verify",
        state: "completed",
        workspace: {
            manager: "worktrunk",
            repository: workspace.path(repository),
            inferredFrom: repository,
            branch: "feature/x",
            path: workspace.path(repository),
        },
    });
    await writeRecord(state, done);
    return done;
};

const chosen = (): StepResult<Partial<SelectData>> => {
    const selected = {
        ...REF,
        title: "Task X-1",
        stage: "grill-me" as const,
        autonomy: null,
        scope: "personal" as const,
        explanation: "",
    };
    const data = { machineScope: "personal" as const, selected };
    return { step: "select", tier: "code", outcome: "advance", reasons: [], data };
};

interface Launched {
    outcome: string;
    reason: string | undefined;
    data: LaunchData;
    end: string | null; // what a task loop makes of it
    commands: string[]; // of the forges
    writes: string[]; // of the trackers
}

const launch = async (
    task: WorkTask,
    args: Partial<RunArgs>,
    answers: ForgeAnswers = {},
    results: StepResult[] = [],
): Promise<Launched> => {
    const { forges, gh, twg } = workspace.forges(answers);
    const calls: string[] = [];
    const before = await listRecords(state);
    const base = selectContext({
        calls,
        readers: [fakeReader("beads", [task], calls)],
        config: { ...config(), workspace: { root: workspace.root } },
        state,
        args,
        results,
        git: async () => Promise.resolve({ ok: true, stdout: "" }),
    });
    const launched = await launchStep.run(onForges(base, forges));
    expect(await listRecords(state)).toEqual(before);
    return {
        outcome: launched.outcome,
        reason: launched.reasons[0],
        data: launched.data,
        end: taskLoopEnd(report("wait", [reconciled([]), launched]), REF, { unreadable: true }),
        commands: [...gh, ...twg],
        writes: calls.filter((call) => /^beads:(?:add|remove|close)/.test(call)),
    };
};

const labels = (stage: string): string[] => ["personal", "AFK", stage];

describe("launch: a repository whose forge does not do", () => {
    it.each(LATER_STAGES)(
        "Stage not supported on the forge: %s waits on Bitbucket with --task, and nothing is read or written",
        async (stage) => {
            const done = await launch(taskIn("scratch", "X-1", labels(stage)), MANUAL);

            expect(done).toMatchObject({
                outcome: "wait",
                reason: `${stage} is not supported on Bitbucket yet`,
                data: { waited: "prerequisites", stage, excluded: null, attempt: null },
                commands: [],
                writes: [],
            });
        },
    );

    it.each(WAITING_STAGES)(
        "Stage with waits in a task loop: %s on Bitbucket waits with that reason, reads nothing, and the task loop ends",
        async (stage) => {
            await attempted("scratch");
            const done = await launch(taskIn("scratch", "X-1", labels(stage)), TASK_LOOP);

            const reason = `${stage} is not supported on Bitbucket yet`;
            expect(done).toMatchObject({
                reason,
                data: { waited: "prerequisites" },
                end: `beads:X-1 needs you: ${reason}`,
                commands: [],
            });
        },
    );

    it.each(["grill-me", ...WAITING_STAGES])(
        "Forge not known: a task loop in %s waits with the reason and ends",
        async (stage) => {
            await attempted("elsewhere");
            const done = await launch(taskIn("elsewhere", "X-1", labels(stage)), TASK_LOOP);

            expect(done).toMatchObject({
                outcome: "wait",
                reason: ELSEWHERE,
                data: { waited: "prerequisites" },
                end: `beads:X-1 needs you: ${ELSEWHERE}`,
                commands: [],
            });
        },
    );

    it("Remotes that Git cannot read: waits with unreadable prerequisites and the error", async () => {
        const done = await launch(taskIn("unreadable", "X-1"), MANUAL);

        expect(done).toMatchObject({
            outcome: "wait",
            reason: "git failed: fatal: not a git repository",
            data: { waited: "unreadable-prerequisites", stage: "grill-me" },
        });
    });

    it("The stage given is the one checked, and the test stage needs no forge", async () => {
        const refused = await launch(taskIn("scratch", "X-1"), { ...MANUAL, stage: "qa" });
        const holds = vi.spyOn(testStage, "prerequisites");
        holds.mockResolvedValue({ ok: false, reason: "asked" });
        const asked = await launch(taskIn("elsewhere", "X-1"), { ...MANUAL, stage: "test" });

        expect(refused.reason).toBe("qa is not supported on Bitbucket yet");
        expect(asked.reason).toBe("asked");
    });

    it("An exclusion that comes first keeps its reason", async () => {
        const task = taskIn("elsewhere", "X-1", ["personal", "grill-me", "taken"]);

        expect(await launch(task, MANUAL)).toMatchObject({
            data: { waited: "excluded", excluded: { reason: "taken" } },
        });
    });
});

describe("launch: a forge failure", () => {
    it("Of the whole forge, with --task: waits as forge failure with a reason that names the command", async () => {
        const done = await launch(taskIn("widgets", "X-1"), MANUAL, { gh: () => OFFLINE });

        expect(done).toMatchObject({
            outcome: "wait",
            data: { waited: "forge-failure", stage: "grill-me", excluded: null, attempt: null },
            commands: ["widgets: pr list"],
            writes: [],
        });
        expect(done.reason).toMatch(/^gh pr list --head .*error connecting to api\.github\.com$/);
    });

    it("Of one repository, with --task: waits the same way", async () => {
        const done = await launch(taskIn("widgets", "X-1"), MANUAL, { gh: () => NOT_FOUND });

        expect(done.data.waited).toBe("forge-failure");
        expect(done.reason).toMatch(/^gh pr list --head .*HTTP 404: Not Found$/);
    });

    it("Met by the task that selection chose: waits the same way", async () => {
        const twg = (): ExecResult => refusedByTwg("No credentials.", "AUTH_REQUIRED", 77);
        const done = await launch(taskIn("scratch", "X-1"), { apply: true }, { twg }, [chosen()]);

        expect(done.data).toMatchObject({ input: "selected", waited: "forge-failure" });
        expect(done.reason).toContain("run `twg setup bitbucket`");
    });

    it.each(WAITING_STAGES)(
        "Forge that cannot be used: a task loop in %s waits with the reason and goes on",
        async (stage) => {
            await attempted("widgets");
            const task = taskIn("widgets", "X-1", labels(stage));
            const done = await launch(task, TASK_LOOP, { gh: () => OFFLINE });

            expect(done).toMatchObject({
                outcome: "wait",
                data: { waited: "forge-failure", stage, excluded: null },
                end: null,
                commands: ["widgets: pr list"],
            });
            expect(done.reason).toMatch(/^gh pr list --head feature\/x.*error connecting/);
        },
    );

    it("Draft marked ready before the forge fails: a task loop waits as forge failure and says it was marked", async () => {
        await attempted("widgets");
        const task = taskIn("widgets", "X-1", labels("external-review"));
        const done = await launch(task, TASK_LOOP, lostOnceReady());

        expect(done.commands.filter((call) => call.endsWith("pr ready"))).toHaveLength(1);
        expect(done).toMatchObject({ data: { waited: "forge-failure" }, end: null });
        expect(JSON.stringify([done.reason, done.data])).toMatch(/marked[ -]ready/);
    });

    it("Merge of a closed task that cannot be looked up: the task loop goes on, as the task is not finished", async () => {
        await attempted("widgets");
        const closed = {
            ...taskIn("widgets", "X-1", labels("ready-to-merge")),
            closed: true,
        };
        const failed = await launch(closed, TASK_LOOP, { gh: () => OFFLINE });
        const read = await launch(closed, TASK_LOOP);

        expect(failed).toMatchObject({ data: { waited: "forge-failure" }, end: null, writes: [] });
        expect(read).toMatchObject({
            data: { waited: "not-open" },
            end: "beads:X-1 is not an open task",
        });
    });

    it("Closed task on Bitbucket: no merge is looked up, and the task loop ends with the reason", async () => {
        await attempted("scratch");
        const closed = {
            ...taskIn("scratch", "X-1", labels("ready-to-merge")),
            closed: true,
        };
        const reason = "ready-to-merge is not supported on Bitbucket yet";

        expect(await launch(closed, TASK_LOOP)).toMatchObject({
            reason,
            data: { waited: "prerequisites" },
            end: `beads:X-1 needs you: ${reason}`,
            commands: [],
            writes: [],
        });
    });

    it("A local read that fails stays unreadable prerequisites", async () => {
        vi.spyOn(grillMeStage, "prerequisites").mockResolvedValue({
            ok: false,
            reason: "cannot read the plugin registry",
            unreadable: true,
        });
        const done = await launch(taskIn("widgets", "X-1"), MANUAL);

        expect(done).toMatchObject({
            reason: "cannot read the plugin registry",
            data: { waited: "unreadable-prerequisites" },
        });
    });
});
