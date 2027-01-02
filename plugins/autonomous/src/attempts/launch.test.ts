import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";

import type { RunArgs } from "../args.ts";
import type { CapacityData } from "../capacity/step.ts";
import type { Exec } from "../exec.ts";
import {
    shippedAdvice,
    type AdviceConfig,
    type AutonomousConfig,
    type ConfigLoad,
    type Source,
} from "../config.ts";
import { config, trackers } from "../label-triage/test-fixtures.ts";
import { NOW } from "../quota-gate/test-fixtures.ts";
import type { RunContext, StepResult } from "../runner.ts";
import { taskLoopDir } from "../loop/task-loops.ts";
import { writeLoopArgs } from "../loop/files.ts";
import { renderJson, renderText, type RunReport } from "../report.ts";
import {
    closingTrackers,
    fakeChezmoi,
    fakePullRequests,
    fakeReader,
    readyToMergeState,
    selectContext,
    workTask,
    type PullRequestFacts,
} from "../select/test-fixtures.ts";
import type { SelectData, SelectedUnit, StageName, WorkTask } from "../select/types.ts";
import type { SessionManager, SessionSpec } from "../sessions/manager.ts";
import type { SessionManagerName } from "../sessions/names.ts";
import type { PullRequests } from "../pull-request/port.ts";
import type { StageEnv, StageId, StagePrerequisites } from "../stages/stage.ts";
import { externalReviewStage } from "../stages/external-review/stage.ts";
import { grillMeStage } from "../stages/grill-me/stage.ts";
import { implementStage } from "../stages/implement/stage.ts";
import { proposalStage } from "../stages/proposal/stage.ts";
import { readyToMergeStage } from "../stages/ready-to-merge/stage.ts";
import { withoutImplementation } from "../stages/test-fixtures.ts";
import { testStage } from "../stages/test.ts";
import { verifyStage } from "../stages/verify/stage.ts";
import { fakeTextTrust } from "../trust-fixtures.ts";
import type { WorkspaceManager } from "../workspace/manager.ts";
import { stateWithWorkspace } from "../transition/test-fixtures.ts";
import { renderMarker } from "../publish/markers.ts";
import { ALL_PASSED, comment, review, thread } from "../review-bots/test-fixtures.ts";
import { launchStep, launchStepFor, type LaunchData } from "./launch.ts";
import { acquireLoopLock } from "./lock.ts";
import { renderLaunch } from "./launch-render.ts";
import type { AttemptId, AttemptRecord } from "./record.ts";
import {
    advicePath,
    attemptDir,
    launchPath,
    promptPath,
    readRecord,
    receiptPath,
    receivedRecommendationPath,
    recommendationPath,
    recordPath,
    resultPath,
    writeRecord,
} from "./state.ts";
import { writeTransitioned } from "../transition/transitioned.ts";
import {
    fakeLabelPort,
    fakeSessions,
    fakeWorkspace,
    record,
    resolverOf,
    tempState as temporaryState,
} from "./test-fixtures.ts";

// Every declared stage is supported, so a test of a stage this build does not support names it
// here, for that test alone.
const unsupported = vi.hoisted(() => new Set<string>());

vi.mock("../select/stage.ts", async (importOriginal) => {
    const actual = await importOriginal<typeof import("../select/stage.ts")>();
    return {
        ...actual,
        isSupported: (stage: StageName) => !unsupported.has(stage) && actual.isSupported(stage),
    };
});

// The lookup catches every fault of a file, so a test of one that throws names the error here.
const lookup = vi.hoisted((): { error: Error | null; calls: number } => ({
    error: null,
    calls: 0,
}));

vi.mock("./received.ts", async (importOriginal) => {
    const actual = await importOriginal<typeof import("./received.ts")>();
    return {
        ...actual,
        findRecommendation: async (...args: Parameters<typeof actual.findRecommendation>) => {
            lookup.calls += 1;
            return lookup.error === null
                ? actual.findRecommendation(...args)
                : Promise.reject(lookup.error);
        },
    };
});

function unimplemented(stage: StageId): void {
    unsupported.add(stage);
    onTestFinished(() => {
        unsupported.delete(stage);
    });
    withoutImplementation(stage);
}

const SESSION = "336c83018fca4d13";

const ATTEMPT = "linear:DOT-109:test:1";

// Listed without its project, as the Linear reader lists; detail fills it.
const TASK = workTask("linear", "DOT-109", ["personal", "grill-me"], {
    title: "Stage session manager",
});

const DETAILS = { "DOT-109": { project: "Dotfiles" } };

let state: string;
let root: string;
let worktree: string;

beforeEach(() => {
    state = temporaryState();
    root = mkdtempSync(join(tmpdir(), "launch-root-"));
    mkdirSync(join(root, "dotfiles", ".git"), { recursive: true });
    worktree = mkdtempSync(join(tmpdir(), "launch-worktree-"));
});

afterEach(async () => {
    await Promise.all(
        [state, root, worktree].map(async (dir) => rm(dir, { recursive: true, force: true })),
    );
});

const ok =
    <T>(value: T) =>
    async () =>
        Promise.resolve({ ok: true as const, value });

const fail = (error: string) => async () => Promise.resolve({ ok: false as const, error });

// `claude -p` answering the naming schema with `title`.
function answering(title: string): Exec {
    return async () =>
        Promise.resolve({
            ok: true,
            stdout: JSON.stringify({
                type: "result",
                subtype: "success",
                is_error: false,
                structured_output: { title },
            }),
        });
}

const timingOut: Exec = async () =>
    Promise.resolve({ ok: false, error: "claude: timed out after 10000 ms" });

function selectResult(overrides: Partial<SelectedUnit> = {}): StepResult<SelectData> {
    const selected: SelectedUnit = {
        source: "linear",
        id: "DOT-109",
        title: "Stage session manager",
        stage: "grill-me",
        autonomy: null,
        scope: "personal",
        explanation: "The only candidate.",
        ...overrides,
    };
    return {
        step: "select",
        tier: "code",
        outcome: "advance",
        reasons: [],
        data: {
            machineScope: "personal",
            selected,
            candidates: [],
            setAside: [],
            excluded: [],
            comparison: null,
            unreadable: null,
            readyToClose: [],
            noLoop: [],
            skipped: [],
        },
    };
}

function capacityResult(full: { grill: boolean; work: boolean }): StepResult<CapacityData> {
    const kind = (isFull: boolean) => ({
        occupied: isFull ? 1 : 0,
        limit: 1,
        source: "default" as const,
        attempts: [],
        named: [],
        full: isFull,
    });
    return {
        step: "capacity",
        tier: "code",
        outcome: "advance",
        reasons: [],
        data: { grill: kind(full.grill), work: kind(full.work), merge: kind(false) },
    };
}

interface Setup {
    source?: Source;
    tasks?: WorkTask[] | string;
    details?: Record<string, Partial<WorkTask>>;
    args?: Partial<RunArgs>;
    results?: StepResult[];
    sessions?: Partial<SessionManager>; // Agent of Empires, the configured manager
    rex?: Partial<SessionManager>;
    prepare?: WorkspaceManager["prepare"];
    naming?: Exec;
    advice?: Exec;
    tracker?: Parameters<typeof trackers>[2];
    config?: ConfigLoad;
    pullRequests?: Partial<PullRequests>; // of the worktree; by default its branch has no pull request
}

const trackedTasks = (tasks: WorkTask[] | string) => (typeof tasks === "string" ? [] : tasks);

// `--apply --task linear:DOT-109 --stage test` by default, over a workspace
// root holding `dotfiles`. Reader, tracker and Agent of Empires calls share `calls`;
// Rex logs its own, and `resolved` the managers the launch asked for.
function setup(options: Setup = {}) {
    const calls: string[] = [];
    const source = options.source ?? "linear";
    const tasks = options.tasks ?? [TASK];
    const sessions = fakeSessions({
        calls,
        placement: ok("Dotfiles"),
        create: ok({ id: SESSION, group: "Dotfiles" }),
        start: ok(undefined),
        ...options.sessions,
    });
    const rex = fakeSessions({ ...options.rex });
    const resolve = resolverOf({ aoe: sessions, rex });
    const resolved: SessionManagerName[] = [];
    const workspace = fakeWorkspace({
        prepare: options.prepare ?? ok({ path: worktree, created: true }),
    });
    const tracked = trackers(calls, { [source]: trackedTasks(tasks) }, options.tracker);
    const base = selectContext({
        calls,
        readers: [fakeReader(source, tasks, calls, { details: options.details ?? DETAILS })],
        config: options.config ?? { ...config(), workspace: { root } },
        results: options.results ?? [],
        args: {
            apply: true,
            task: { source: "linear", id: "DOT-109" },
            stage: "test",
            ...options.args,
        },
    });
    const readers = {
        context: {
            source: "linear",
            read: async () => Promise.resolve({ ok: false, error: "unused" }),
        },
        textTrust: fakeTextTrust().linear,
        // The advice reads the default branch from `verify` on; unread, the diff is unknown.
        pullRequests: {
            defaultBranch: fail("no default branch here"),
        } as Partial<PullRequests> as PullRequests,
        openspec: (async () => Promise.resolve({ ok: true, stdout: "" })) as Exec,
        git: (async () => Promise.resolve({ ok: true, stdout: "" })) as Exec,
    } satisfies StageEnv["readers"];
    const bound: string[] = [];
    const ctx: RunContext = {
        ...base,
        io: {
            ...base.io,
            trackers: () => tracked,
            sessions: () => (name) => {
                resolved.push(name);
                return resolve(name);
            },
            workspace: () => workspace,
            naming: options.naming ?? answering("Stage manager"),
            advice: options.advice ?? timingOut,
            context: () => ({
                beads: readers.context,
                github: readers.context,
                linear: readers.context,
            }),
            textTrust: () => ({
                beads: readers.textTrust,
                github: readers.textTrust,
                linear: readers.textTrust,
            }),
            pullRequests: (directory) => {
                bound.push(directory);
                return directory === worktree
                    ? ({
                          find: ok(null),
                          ...(options.pullRequests ?? readers.pullRequests),
                      } as PullRequests)
                    : readers.pullRequests;
            },
            openspec: readers.openspec,
            git: readers.git,
            state,
        },
    };
    return { ctx, calls, sessions, rex, resolved, workspace, trackers: tracked, readers, bound };
}

const SELECTED_PATH = { args: { task: undefined, stage: undefined } };

// Session manager calls only: readers and trackers log to the same list.
const sessionCalls = (calls: readonly string[]) =>
    calls.filter((call) => /^(?:placement|create|start)\b/.test(call));

const markWrites = (calls: readonly string[]) =>
    calls.filter((call) => call.includes(":addLabel:") && call.endsWith(":by-autonomous"));

const reportOf = (result: StepResult): RunReport => ({
    schema: "autonomous.run.v2",
    startedAt: NOW.toISOString(),
    steps: [result],
    outcome: result.outcome,
});

const readAttempt = async (id: AttemptId = ATTEMPT): Promise<AttemptRecord> =>
    readRecord(recordPath(attemptDir(state, id)));

describe("launch: the unit", () => {
    it("is not evaluable when the configuration failed to load", async () => {
        const { ctx, calls } = setup({
            config: { ok: false, path: "/c.json", error: "$.sources is missing" },
        });

        expect(await launchStep.run(ctx)).toMatchObject({
            outcome: "not-evaluable",
            reasons: ["$.sources is missing"],
        });
        expect(calls).toEqual([]);
    });

    it("waits when nothing was selected and no task was supplied", async () => {
        const { ctx, calls } = setup(SELECTED_PATH);

        expect(await launchStep.run(ctx)).toMatchObject({
            outcome: "wait",
            reasons: ["nothing selected"],
            data: { task: null, input: null },
        });
        expect(calls).toEqual([]);
    });

    it("reads the selected unit from the select step's data", async () => {
        const other = workTask("linear", "DOT-120", ["personal", "grill-me"]);
        const { ctx, calls } = setup({
            ...SELECTED_PATH,
            tasks: [TASK, other],
            results: [selectResult({ id: "DOT-120" })],
        });

        const result = await launchStep.run(ctx);

        expect(result.data).toMatchObject({
            input: "selected",
            task: { source: "linear", id: "DOT-120" },
            stage: "grill-me",
        });
        expect(calls).toContain("linear:detail:DOT-120");
    });

    it("waits when the task is not an open task of its source", async () => {
        const { ctx } = setup({ tasks: [] });

        expect(await launchStep.run(ctx)).toMatchObject({
            outcome: "wait",
            reasons: ["linear:DOT-109 is not an open task"],
        });
    });

    it("waits when the task is listed closed, with a finish after its merge left to do", async () => {
        const { ctx } = setup({ tasks: [{ ...TASK, closed: true }] });

        expect(await launchStep.run(ctx)).toMatchObject({
            outcome: "wait",
            reasons: ["linear:DOT-109 is not an open task"],
        });
    });

    it("is not evaluable when the source cannot be listed", async () => {
        const { ctx } = setup({ tasks: "linear issue list: unavailable" });

        expect(await launchStep.run(ctx)).toMatchObject({
            outcome: "not-evaluable",
            reasons: ["linear: linear issue list: unavailable"],
        });
    });

    it("waits with select's exclusion when a supplied task has no scope label", async () => {
        const { ctx, workspace } = setup({
            tasks: [workTask("linear", "DOT-109", ["grill-me"])],
        });

        const result = await launchStep.run(ctx);

        expect(result).toMatchObject({
            outcome: "wait",
            reasons: ["linear:DOT-109 is excluded: classification"],
            data: { input: "supplied", excluded: { id: "DOT-109", reason: "classification" } },
        });
        expect(workspace.calls).toEqual([]);
    });

    it("waits as excluded when a supplied task carries a stage with no implementation", async () => {
        unimplemented("wrap-up");
        const wrapUp = { ...TASK, labels: ["personal", "AFK", "wrap-up"] };
        const { ctx, workspace, sessions } = setup({ tasks: [wrapUp], args: { stage: undefined } });

        expect(await launchStep.run(ctx)).toMatchObject({
            outcome: "wait",
            reasons: ["linear:DOT-109 is excluded: unsupported stage"],
            data: {
                input: "supplied",
                waited: "excluded",
                stage: null,
                excluded: { id: "DOT-109", reason: "unsupported-stage", detail: "wrap-up" },
            },
        });
        expect(workspace.calls).toEqual([]);
        expect(sessionCalls(sessions.calls)).toEqual([]);
    });

    it("launches --stage test on a task whose next stage is proposal", async () => {
        const afk = { ...TASK, labels: ["personal", "AFK", "proposal"] };
        const { ctx } = setup({ tasks: [afk] });

        const result = await launchStep.run(ctx);

        expect(result).toMatchObject({ outcome: "advance", data: { stage: "test" } });
        expect((await readAttempt()).state).toBe("started");
    });
});

describe("launch: the slots of the loop", () => {
    // The task was selected in `grill-me` with a free grill slot, and carries `proposal` now.
    const MOVED = { ...TASK, labels: ["personal", "AFK", "proposal"] };
    const WORK_FULL = capacityResult({ grill: false, work: true });

    it("waits in an iteration when the task moved to a kind that is full", async () => {
        const { ctx, workspace } = setup({
            tasks: [MOVED],
            args: { task: undefined, stage: undefined, loop: true },
            results: [WORK_FULL, selectResult()],
        });

        const result = await launchStep.run(ctx);

        expect(result).toMatchObject({
            outcome: "wait",
            data: { input: "selected", excluded: { id: "DOT-109", reason: "no-free-slot" } },
        });
        expect(workspace.calls).toEqual([]);
    });

    it("does not refuse a launch outside the loop for a full kind", async () => {
        const { ctx } = setup({ tasks: [MOVED], results: [WORK_FULL] });

        const result = await launchStep.run(ctx);

        expect(result).toMatchObject({ outcome: "advance", data: { stage: "test" } });
    });
});

describe("launch: preconditions", () => {
    // Selection excludes a task in a stage without an implementation, so none reaches this
    // guard; the args force a declared stage here.
    it.each(["wrap-up"] as const)(
        "Declared stage without implementation reaches launch: %s waits naming a stage without implementation, before any workspace",
        async (stage) => {
            unimplemented(stage);
            const { ctx, workspace, sessions } = setup({ args: { stage } });

            expect(await launchStep.run(ctx)).toMatchObject({
                step: "launch",
                tier: "code",
                outcome: "wait",
                reasons: [`stage ${stage} has no implementation`],
                data: { stage, repository: null },
            });
            expect(workspace.calls).toEqual([]);
            expect(sessionCalls(sessions.calls)).toEqual([]);
        },
    );

    it("waits when the task read again carries taken, and launches nothing", async () => {
        const taken = { ...TASK, labels: [...TASK.labels, "taken"] };
        const { ctx, workspace, sessions } = setup({
            ...SELECTED_PATH,
            tasks: [taken],
            results: [selectResult()],
        });

        expect(await launchStep.run(ctx)).toMatchObject({
            outcome: "wait",
            reasons: ["linear:DOT-109 is excluded: taken"],
            data: { excluded: { reason: "taken" } },
        });
        expect(workspace.calls).toEqual([]);
        expect(sessionCalls(sessions.calls)).toEqual([]);
        expect(await readdir(state)).toEqual([]);
    });

    it.each([
        [record({ stage: "grill-me", id: "linear:DOT-109:grill-me:1" }), "started"],
        [record({ state: "pending", session: null }), "pending"],
        [record({ state: "retained" }), "retained"],
        [
            record({ state: "completed", cleanup: { pending: true, error: "aoe remove: busy" } }),
            "completed with a pending cleanup",
        ],
    ])("waits while an attempt of the task is open: %#", async (open, described) => {
        await writeRecord(state, open);
        const { ctx, workspace } = setup();

        expect(await launchStep.run(ctx)).toMatchObject({
            outcome: "wait",
            reasons: [`attempt ${open.id} is ${described}`],
        });
        expect(workspace.calls).toEqual([]);
    });

    it("waits with the inference's reason when no repository matches", async () => {
        const { ctx, workspace } = setup({ details: {} });

        expect(await launchStep.run(ctx)).toMatchObject({
            outcome: "wait",
            reasons: ["no repository under the workspace root matches linear signals [none]"],
        });
        expect(workspace.calls).toEqual([]);
    });

    it("is not evaluable naming the command when the manager cannot place the session", async () => {
        const { ctx, workspace } = setup({
            sessions: { placement: fail("aoe group list --json: exit 1") },
        });

        expect(await launchStep.run(ctx)).toMatchObject({
            outcome: "not-evaluable",
            reasons: ["aoe group list --json: exit 1"],
        });
        expect(workspace.calls).toEqual([]);
    });
});

describe("launch: select's exclusions leave launch's own checks alone", () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it("a supplied task with no repository waits with the inference's reason, not as excluded", async () => {
        const { ctx } = setup({ details: {} });

        expect(await launchStep.run(ctx)).toMatchObject({
            outcome: "wait",
            reasons: ["no repository under the workspace root matches linear signals [none]"],
            data: { excluded: null },
        });
    });

    it("a supplied task with a retained attempt waits with the attempt's reason, not as excluded", async () => {
        await writeRecord(state, record({ state: "retained" }));
        const { ctx } = setup();

        expect(await launchStep.run(ctx)).toMatchObject({
            outcome: "wait",
            reasons: [`attempt ${ATTEMPT} is retained`],
            data: { excluded: null },
        });
    });

    it("a supplied task whose retained attempt keeps taken waits with the attempt's reason, not as taken", async () => {
        await writeRecord(state, record({ state: "retained" }));
        const taken = { ...TASK, labels: [...TASK.labels, "taken"] };
        const { ctx, workspace, sessions } = setup({ tasks: [taken] });

        expect(await launchStep.run(ctx)).toMatchObject({
            outcome: "wait",
            reasons: [`attempt ${ATTEMPT} is retained`],
            data: { waited: "open-attempt", excluded: null },
        });
        expect(workspace.calls).toEqual([]);
        expect(sessionCalls(sessions.calls)).toEqual([]);
    });

    it("a supplied task whose attempt is still running keeps taken as the exclusion", async () => {
        await writeRecord(state, record());
        const taken = { ...TASK, labels: [...TASK.labels, "taken"] };
        const { ctx } = setup({ tasks: [taken] });

        expect(await launchStep.run(ctx)).toMatchObject({
            outcome: "wait",
            reasons: ["linear:DOT-109 is excluded: taken"],
            data: { waited: "excluded", excluded: { reason: "taken" } },
        });
    });

    it("Attempt opened between select and launch: waits with the attempt's reason and tries no other task", async () => {
        vi.spyOn(grillMeStage, "prerequisites").mockResolvedValue({ ok: true, context: {} });
        await writeRecord(state, record());
        const other = workTask("linear", "DOT-110", ["personal", "grill-me"]);
        const { ctx, calls, workspace, sessions } = setup({
            ...SELECTED_PATH,
            tasks: [TASK, other],
            details: { ...DETAILS, "DOT-110": { project: "Dotfiles" } },
            results: [selectResult()],
        });

        expect(await launchStep.run(ctx)).toMatchObject({
            outcome: "wait",
            reasons: [`attempt ${ATTEMPT} is started`],
            data: { task: { id: "DOT-109" }, workspace: null, attempt: null },
        });
        expect(calls.filter((call) => call.includes("DOT-110"))).toEqual([]);
        expect(calls.filter((call) => call.includes("addLabel"))).toEqual([]);
        expect(sessionCalls(sessions.calls)).toEqual([]);
        expect(workspace.calls).toEqual([]);
        expect(await readdir(join(state, "attempts", "linear", "DOT-109"))).toEqual(["test"]);
    });
});

describe("launch: a supplied ready-to-merge task", () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it("is not excluded as asked later: a manual launch runs no merge check", async () => {
        const recent = new Date(NOW.getTime() - 30 * 60_000);
        const id = "linear:DOT-109:ready-to-merge:1";
        await writeRecord(
            state,
            record({ id, stage: "ready-to-merge", attempt: 1, state: "completed" }),
        );
        await writeTransitioned(attemptDir(state, id), ["later"], recent, "human");
        vi.spyOn(readyToMergeStage, "prerequisites").mockResolvedValue({ ok: true, context: {} });
        const merging = workTask("linear", "DOT-109", ["personal", "AFK", "ready-to-merge"]);
        const { ctx } = setup({ tasks: [merging], args: { stage: "ready-to-merge" } });

        vi.spyOn(readyToMergeStage, "prompt").mockReturnValue("merge");
        const result = await launchStep.run(ctx);

        expect(result).toMatchObject({
            outcome: "advance",
            data: { stage: "ready-to-merge", excluded: null },
        });
    });
});

describe("launch: stage prerequisites", () => {
    const REASON = "skill grill-with-docs is not installed";

    afterEach(() => {
        vi.restoreAllMocks();
    });

    const prerequisites = (result: StagePrerequisites) =>
        vi.spyOn(testStage, "prerequisites").mockResolvedValue(result);

    const unmet = () => prerequisites({ ok: false, reason: REASON });

    it("waits with the prerequisite's reason and writes nothing", async () => {
        unmet();
        const { ctx, calls, workspace, sessions } = setup();

        expect(await launchStep.run(ctx)).toMatchObject({
            step: "launch",
            outcome: "wait",
            reasons: [REASON],
            data: { stage: "test", repository: null, workspace: null, attempt: null },
        });
        expect(await readdir(state)).toEqual([]);
        expect(existsSync(promptPath(attemptDir(state, ATTEMPT)))).toBe(false);
        expect(calls.filter((call) => call.includes("addLabel"))).toEqual([]);
        expect(sessionCalls(sessions.calls)).toEqual([]);
        expect(workspace.calls).toEqual([]);
    });

    it("Prerequisites cannot be read: waits with the same reason, and writes nothing", async () => {
        prerequisites({ ok: false, reason: REASON, unreadable: true });
        const { ctx, workspace, sessions } = setup();

        expect(await launchStep.run(ctx)).toMatchObject({
            outcome: "wait",
            reasons: [REASON],
            data: { workspace: null, attempt: null },
        });
        expect(await readdir(state)).toEqual([]);
        expect(sessionCalls(sessions.calls)).toEqual([]);
        expect(workspace.calls).toEqual([]);
    });

    it("is checked before the open-attempt check", async () => {
        unmet();
        await writeRecord(state, record());
        const { ctx } = setup();

        expect((await launchStep.run(ctx)).reasons).toEqual([REASON]);
    });

    it("is checked in a dry run too", async () => {
        unmet();
        const { ctx } = setup({ args: { apply: false } });

        expect(await launchStep.run(ctx)).toMatchObject({ outcome: "wait", reasons: [REASON] });
    });

    it("lets a dry run advance when the prerequisites hold", async () => {
        const spy = prerequisites({ ok: true, context: { skill: "BODY" } });
        const { ctx, workspace } = setup({ args: { apply: false } });

        const result = await launchStep.run(ctx);

        expect(result.outcome).toBe("advance");
        expect(spy).toHaveBeenCalledOnce();
        expect(await readdir(state)).toEqual([]);
        expect(workspace.calls).toEqual([]);
    });

    it("is given the configured tool and the home directory", async () => {
        const spy = prerequisites({ ok: true, context: {} });
        const { ctx } = setup({
            config: {
                ok: true,
                path: "/c.json",
                defaulted: [],
                config: {
                    ...config(),
                    workspace: { root },
                    sessions: { tool: "codex", manager: "aoe", profile: null, binary: null },
                },
            },
        });

        await launchStep.run(ctx);

        expect(spy).toHaveBeenCalledWith(
            expect.objectContaining({ tool: "codex", home: "/unused/home" }),
        );
    });

    it("is given the task, the repository's absolute path, the branch and the readers", async () => {
        const spy = prerequisites({ ok: true, context: {} });
        const { ctx, readers, bound } = setup({ args: { apply: false } });

        const result = await launchStep.run(ctx);

        expect(spy).toHaveBeenCalledOnce();
        expect(spy.mock.calls[0]![0]).toEqual({
            tool: "claude",
            home: "/unused/home",
            task: expect.objectContaining({
                source: "linear",
                id: "DOT-109",
                project: "Dotfiles",
            }) as WorkTask,
            repository: join(root, "dotfiles"),
            branch: result.data.branch,
            readers,
            externalReview: { config: config().review.external, now: NOW },
            obsolescence: { config: config().obsolescence, now: NOW },
        });
        expect(bound).toEqual([join(root, "dotfiles")]);
    });

    it("is given the branch of an earlier attempt, the one the workspace will use", async () => {
        const spy = prerequisites({ ok: true, context: {} });
        await writeRecord(
            state,
            record({
                state: "discarded",
                workspace: { ...record().workspace, branch: "feature/DOT-109-an-earlier-title" },
            }),
        );
        const { ctx } = setup({ args: { apply: false } });

        await launchStep.run(ctx);

        expect(spy.mock.calls[0]![0].branch).toBe("feature/DOT-109-an-earlier-title");
    });

    describe("about the repository", () => {
        const lacking = (env: { repository: string }): StagePrerequisites => ({
            ok: false,
            reason: `${env.repository} has no openspec directory`,
        });

        it("Prerequisite about the repository: waits naming the repository and what it lacks, and writes nothing", async () => {
            vi.spyOn(testStage, "prerequisites").mockImplementation(async (env) =>
                Promise.resolve(lacking(env)),
            );
            const { ctx, calls, workspace, sessions } = setup();

            expect(await launchStep.run(ctx)).toMatchObject({
                outcome: "wait",
                reasons: [`${join(root, "dotfiles")} has no openspec directory`],
                data: { workspace: null, attempt: null },
            });
            expect(await readdir(state)).toEqual([]);
            expect(calls.filter((call) => call.includes("addLabel"))).toEqual([]);
            expect(sessionCalls(sessions.calls)).toEqual([]);
            expect(workspace.calls).toEqual([]);
        });

        it("No repository inferred: waits with the inference's reason and does not check the prerequisites", async () => {
            const spy = prerequisites({ ok: true, context: {} });
            const { ctx, workspace } = setup({ details: {} });

            expect(await launchStep.run(ctx)).toMatchObject({
                outcome: "wait",
                reasons: ["no repository under the workspace root matches linear signals [none]"],
            });
            expect(spy).not.toHaveBeenCalled();
            expect(workspace.calls).toEqual([]);
        });

        it("No repository inferred: the unchanged reason wins over an unmet prerequisite", async () => {
            unmet();
            const { ctx } = setup({ details: {} });

            expect((await launchStep.run(ctx)).reasons).toEqual([
                "no repository under the workspace root matches linear signals [none]",
            ]);
        });
    });

    it("hands the context to the prompt, which the prompt file then follows", async () => {
        prerequisites({ ok: true, context: { skill: "BODY" } });
        const prompt = vi.spyOn(testStage, "prompt").mockReturnValue("THE PROMPT");
        const { ctx } = setup();

        await launchStep.run(ctx);

        expect(prompt).toHaveBeenCalledWith(
            expect.objectContaining({ context: { skill: "BODY" } }),
        );
        expect(readFileSync(promptPath(attemptDir(state, ATTEMPT)), "utf8")).toBe("THE PROMPT");
    });
});

describe("launch: dry run", () => {
    it("reports the repository, branch and title, writes nothing and advances", async () => {
        const { ctx, calls, workspace } = setup({ args: { apply: false } });

        const result = await launchStep.run(ctx);

        expect(result).toEqual({
            step: "launch",
            tier: "llm",
            outcome: "advance",
            reasons: [
                `would launch test for linear:DOT-109 in ${join(root, "dotfiles")} on feature/DOT-109-stage-session-manager as "🦾|❔🧪 Stage manager (DOT-109)"`,
                "name inferred by the LLM",
            ],
            data: {
                task: { source: "linear", id: "DOT-109", title: "Stage session manager" },
                stage: "test",
                autonomy: null,
                input: "supplied",
                excluded: null,
                repository: { path: join(root, "dotfiles"), inferredFrom: "Dotfiles" },
                branch: "feature/DOT-109-stage-session-manager",
                manager: "aoe",
                group: "Dotfiles",
                title: { value: "🦾|❔🧪 Stage manager (DOT-109)", source: "llm", error: null },
                advice: null,
                recommendation: null,
                agentArgs: ["--model", "haiku", "--effort", "low"],
                workspace: null,
                attempt: null,
            },
        });
        expect(await readdir(state)).toEqual([]);
        expect(workspace.calls).toEqual([]);
        expect(calls.filter((call) => /addLabel|create|start/.test(call))).toEqual([]);
    });
});

describe("launch: the sequence", () => {
    it("launches: taken and by-autonomous on the task, the record started with the session id", async () => {
        const { ctx, calls, workspace, trackers: tracked } = setup();

        const result = await launchStep.run(ctx);

        expect(result).toMatchObject({
            outcome: "advance",
            reasons: [`launched ${ATTEMPT} as "🦾|❔🧪 Stage manager (DOT-109)" in ${worktree}`],
            data: {
                workspace: { path: worktree, created: true },
                attempt: { id: ATTEMPT, state: "started", session: SESSION },
            },
        });
        const read = await tracked.linear.readTask("DOT-109");
        expect(read.ok && read.value.labels).toContain("taken");
        expect(read.ok && read.value.labels).toContain("by-autonomous");
        const launched = await readAttempt();
        expect(launched).toMatchObject({
            state: "started",
            history: [
                { state: "pending", at: NOW.toISOString() },
                { state: "created", at: NOW.toISOString() },
                { state: "started", at: NOW.toISOString() },
            ],
            taken: { added: NOW.toISOString(), removed: null },
            workspace: {
                manager: "worktrunk",
                repository: join(root, "dotfiles"),
                inferredFrom: "Dotfiles",
                branch: "feature/DOT-109-stage-session-manager",
                path: worktree,
            },
            session: { manager: "aoe", profile: null, id: SESSION, tool: "claude" },
        });
        expect(workspace.calls).toEqual([
            `prepare ${join(root, "dotfiles")} feature/DOT-109-stage-session-manager`,
        ]);
        const order = calls.filter((call) => /addLabel|^create|^start/.test(call));
        expect(order.map((call) => call.split(" ", 1)[0])).toEqual([
            "linear:addLabel:DOT-109:taken",
            "create",
            "start",
            "linear:addLabel:DOT-109:by-autonomous",
        ]);
    });

    it("writes no file of the attempt under the worktree", async () => {
        const { ctx } = setup();

        await launchStep.run(ctx);

        expect(await readdir(worktree)).toEqual([]);
    });

    it("is not evaluable naming the workspace command, before any record or taken", async () => {
        const { ctx, calls } = setup({
            prepare: fail("wt switch: timed out after 120000 ms"),
        });

        expect(await launchStep.run(ctx)).toMatchObject({
            outcome: "not-evaluable",
            reasons: ["wt switch: timed out after 120000 ms"],
            data: { workspace: null, attempt: null },
        });
        expect(await readdir(state)).toEqual([]);
        expect(calls.some((call) => call.includes("addLabel"))).toBe(false);
    });

    it("creates no session and stays pending when taken cannot be written", async () => {
        const { ctx, calls, sessions } = setup({
            tracker: { linear: { addLabelError: "linear issue update DOT-109: 503" } },
        });

        expect(await launchStep.run(ctx)).toMatchObject({
            outcome: "not-evaluable",
            reasons: ["taken: linear issue update DOT-109: 503"],
            data: { attempt: { id: ATTEMPT, state: "pending", session: null } },
        });
        expect(sessions.calls.some((call) => call.startsWith("create"))).toBe(false);
        expect(await readAttempt()).toMatchObject({
            state: "pending",
            taken: { added: null },
            session: { id: null },
        });
        expect(markWrites(calls)).toEqual([]);
    });

    it("stays pending when creating the session fails after taken was added", async () => {
        const { ctx, calls, sessions } = setup({ sessions: { create: fail("aoe add: exit 1") } });

        expect(await launchStep.run(ctx)).toMatchObject({
            outcome: "not-evaluable",
            reasons: ["aoe add: exit 1"],
            data: { attempt: { state: "pending", session: null } },
        });
        expect(await readAttempt()).toMatchObject({
            state: "pending",
            taken: { added: NOW.toISOString() },
        });
        expect(sessions.calls.some((call) => call.startsWith("start"))).toBe(false);
        expect(markWrites(calls)).toEqual([]);
    });

    it("stays created with the session id when starting fails", async () => {
        const { ctx, calls } = setup({
            sessions: { start: fail(`aoe session start ${SESSION}: exit 1`) },
        });

        expect(await launchStep.run(ctx)).toMatchObject({
            outcome: "not-evaluable",
            reasons: [`aoe session start ${SESSION}: exit 1`],
            data: { attempt: { state: "created", session: SESSION } },
        });
        expect(await readAttempt()).toMatchObject({ state: "created", session: { id: SESSION } });
        expect(markWrites(calls)).toEqual([]);
    });

    it("numbers the attempt after a discarded attempt 1", async () => {
        await writeRecord(state, record({ state: "discarded" }));
        const { ctx } = setup();

        expect(await launchStep.run(ctx)).toMatchObject({
            outcome: "advance",
            data: { attempt: { id: "linear:DOT-109:test:2", state: "started" } },
        });
        expect((await readAttempt("linear:DOT-109:test:2")).attempt).toBe(2);
    });

    it.each(["discarded", "aborted"] as const)(
        "is not blocked by a %s attempt still carrying a legacy cleanup",
        async (stale) => {
            const cleanup = { pending: true as const, error: "aoe remove: busy" };
            await writeRecord(state, record({ state: stale, cleanup }));
            const { ctx } = setup();

            expect(await launchStep.run(ctx)).toMatchObject({
                outcome: "advance",
                data: { attempt: { id: "linear:DOT-109:test:2", state: "started" } },
            });
        },
    );
});

describe("launch: marks the task as worked on", () => {
    const MARK = "linear:addLabel:DOT-109:by-autonomous";
    const MARKED = { ...TASK, labels: [...TASK.labels, "by-autonomous"] };

    afterEach(() => {
        vi.restoreAllMocks();
    });

    function grilling(): void {
        vi.spyOn(grillMeStage, "prerequisites").mockResolvedValue({ ok: true, context: {} });
        vi.spyOn(grillMeStage, "prompt").mockReturnValue("THE PROMPT");
    }

    it("First launch by selection: the task carries by-autonomous", async () => {
        grilling();
        const {
            ctx,
            calls,
            trackers: tracked,
        } = setup({ ...SELECTED_PATH, results: [selectResult()] });

        const result = await launchStep.run(ctx);

        expect(result).toMatchObject({ outcome: "advance", data: { input: "selected" } });
        expect(result.reasons).toHaveLength(1);
        expect(markWrites(calls)).toEqual([MARK]);
        const read = await tracked.linear.readTask("DOT-109");
        expect(read.ok && read.value.labels).toContain("by-autonomous");
    });

    it("Named launch: the task carries by-autonomous", async () => {
        grilling();
        const {
            ctx,
            calls,
            trackers: tracked,
        } = setup({
            tasks: [workTask("linear", "DOT-142", ["personal", "grill-me"])],
            details: { "DOT-142": { project: "Dotfiles" } },
            args: { task: { source: "linear", id: "DOT-142" }, stage: "grill-me" },
            tracker: { linear: { createsLabels: true } },
        });

        const result = await launchStep.run(ctx);

        expect(result).toMatchObject({ outcome: "advance", data: { input: "supplied" } });
        expect(result.reasons).toHaveLength(1);
        const read = await tracked.linear.readTask("DOT-142");
        expect(read.ok && read.value.labels).toContain("by-autonomous");
        expect(calls).not.toContain("linear:listLabels");
    });

    it("Later launch: makes no tracker call for the label and gives no warning", async () => {
        const { ctx, calls } = setup({
            tasks: [MARKED],
            tracker: {
                linear: {
                    createsLabels: true,
                    addLabelErrors: { "by-autonomous": "not expected" },
                },
            },
        });

        const result = await launchStep.run(ctx);

        expect(result.outcome).toBe("advance");
        expect(result.reasons).toHaveLength(1);
        const run = reportOf(result);
        expect(renderText(run, [launchStep])).not.toContain("warning");
        expect(renderJson(run)).not.toContain("warning");
        expect(calls.filter((call) => /:(?:addLabel|readTask|listLabels)/.test(call))).toEqual([
            "linear:addLabel:DOT-109:taken",
            "linear:readTask:DOT-109",
        ]);
    });

    it("Removed by a person: the next launch adds the label back", async () => {
        await writeRecord(state, record({ state: "completed" }));
        const { ctx, calls } = setup();

        expect(await launchStep.run(ctx)).toMatchObject({
            outcome: "advance",
            data: { attempt: { id: "linear:DOT-109:test:2", state: "started" } },
        });
        expect(markWrites(calls)).toEqual([MARK]);
    });

    it("adds the label to a task that carries it in another letter case", async () => {
        const { ctx, calls } = setup({
            tasks: [{ ...TASK, labels: [...TASK.labels, "By-Autonomous"] }],
        });

        expect((await launchStep.run(ctx)).reasons).toHaveLength(1);
        expect(markWrites(calls)).toEqual([MARK]);
    });

    it("does not add the label in a dry run", async () => {
        const { ctx, calls } = setup({ args: { apply: false } });

        expect((await launchStep.run(ctx)).outcome).toBe("advance");
        expect(markWrites(calls)).toEqual([]);
    });
});

describe("launch: a failure to mark the task is a warning", () => {
    const LAUNCHED = () =>
        `launched ${ATTEMPT} as "🦾|❔🧪 Stage manager (DOT-109)" in ${worktree}`;
    const FAILED = "linear issue update DOT-109: 503";
    const HINT = "; run /autonomous:run --bootstrap-labels to create it";
    const LABEL = { scope: "workspace", name: "by-autonomous", colour: null };

    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    function expectWarned(result: StepResult<LaunchData>, launched: string, warning: string): void {
        expect(result).toMatchObject({
            outcome: "advance",
            data: { attempt: { state: "started", session: SESSION } },
        });
        const run = reportOf(result);
        const text = renderText(run, [launchStep]);
        expect(text.endsWith(`\n  reasons:\n    - ${launched}\n    - ${warning}`)).toBe(true);
        const [json] = (JSON.parse(renderJson(run)) as RunReport).steps;
        expect(json?.reasons).toEqual([launched, warning]);
    }

    type LinearOptions = NonNullable<Setup["tracker"]>["linear"];

    const refusing = (options: LinearOptions = {}) =>
        setup({
            tracker: {
                linear: {
                    createsLabels: true,
                    addLabelErrors: { "by-autonomous": FAILED },
                    ...options,
                },
            },
        });

    function marking(
        { calls, trackers: tracked }: ReturnType<typeof setup>,
        write: () => ReturnType<typeof tracked.linear.addLabel>,
    ): void {
        const addLabel = tracked.linear.addLabel.bind(tracked.linear);
        vi.spyOn(tracked.linear, "addLabel").mockImplementation(async (id, label) => {
            if (label !== "by-autonomous") {
                return addLabel(id, label);
            }
            calls.push(`linear:addLabel:${id}:${label}`);
            return write();
        });
    }

    it("Label missing on the tracker: warns naming the failed write and --bootstrap-labels", async () => {
        const error = "gh issue edit 12 --add-label by-autonomous: 'by-autonomous' not found";
        const { ctx } = setup({
            source: "github",
            tasks: [
                workTask("github", "owner/dotfiles#12", ["personal", "grill-me"], {
                    title: "Stage session manager",
                    repository: "owner/dotfiles",
                }),
            ],
            args: { task: { source: "github", id: "owner/dotfiles#12" } },
            tracker: {
                github: {
                    createsLabels: true,
                    addLabelErrors: { "by-autonomous": error },
                    labels: [{ ...LABEL, scope: "owner/other" }],
                },
            },
        });

        const result = await launchStep.run(ctx);

        expect(result.reasons[0]).toMatch(/^launched github:owner\/dotfiles#12:test:1 as /);
        expectWarned(result, result.reasons[0]!, `warning: by-autonomous: ${error}${HINT}`);
    });

    it("warns with the command's error alone when the task's GitHub repository has the label", async () => {
        const error = "gh issue edit 12 --add-label by-autonomous: HTTP 503";
        const { ctx } = setup({
            source: "github",
            tasks: [
                workTask("github", "owner/dotfiles#12", ["personal", "grill-me"], {
                    title: "Stage session manager",
                    repository: "owner/dotfiles",
                }),
            ],
            args: { task: { source: "github", id: "owner/dotfiles#12" } },
            tracker: {
                github: {
                    createsLabels: true,
                    addLabelErrors: { "by-autonomous": error },
                    labels: [{ ...LABEL, scope: "owner/dotfiles" }],
                },
            },
        });

        const result = await launchStep.run(ctx);

        expect(result.reasons[0]).toMatch(/^launched github:owner\/dotfiles#12:test:1 as /);
        expectWarned(result, result.reasons[0]!, `warning: by-autonomous: ${error}`);
    });

    it("names --bootstrap-labels when neither the Linear workspace nor a team has the label", async () => {
        const { ctx } = refusing({ labels: [] });

        const result = await launchStep.run(ctx);

        expectWarned(result, LAUNCHED(), `warning: by-autonomous: ${FAILED}${HINT}`);
    });

    it("Write fails for another reason: warns with the command's error alone", async () => {
        const { ctx } = refusing({ labels: [LABEL] });

        const result = await launchStep.run(ctx);

        expectWarned(result, LAUNCHED(), `warning: by-autonomous: ${FAILED}`);
        expect((await readAttempt()).state).toBe("started");
    });

    it("The tracker's labels cannot be read: warns with the error of the write alone", async () => {
        const { ctx, calls } = refusing({ labels: "linear label list: 503" });

        const result = await launchStep.run(ctx);

        expectWarned(result, LAUNCHED(), `warning: by-autonomous: ${FAILED}`);
        expect(calls).toContain("linear:listLabels");
    });

    it("warns with the error of the write alone when reading the labels throws", async () => {
        const { ctx, trackers: tracked } = refusing();
        const listing = vi
            .spyOn(tracked.linear, "listLabels")
            .mockRejectedValue(new Error("spawn linear EMFILE"));

        const result = await launchStep.run(ctx);

        expectWarned(result, LAUNCHED(), `warning: by-autonomous: ${FAILED}`);
        expect(listing).toHaveBeenCalledOnce();
    });

    it("Next launch: tries again to add the label", async () => {
        const first = await launchStep.run(refusing({ labels: [LABEL] }).ctx);
        expect(first.reasons).toHaveLength(2);
        await writeRecord(state, { ...(await readAttempt()), state: "completed" });
        const { ctx, trackers: tracked } = setup();

        const next = await launchStep.run(ctx);

        expect(next).toMatchObject({
            outcome: "advance",
            data: { attempt: { id: "linear:DOT-109:test:2" } },
        });
        expect(next.reasons).toHaveLength(1);
        const read = await tracked.linear.readTask("DOT-109");
        expect(read.ok && read.value.labels).toContain("by-autonomous");
    });

    it("warns with the message when the write throws, and the launch still succeeds", async () => {
        const run = setup({ tracker: { linear: { createsLabels: true, labels: [LABEL] } } });
        marking(run, async () => Promise.reject(new Error("spawn linear EMFILE")));

        const result = await launchStep.run(run.ctx);

        expectWarned(result, LAUNCHED(), "warning: by-autonomous: spawn linear EMFILE");
        expect((await readAttempt()).state).toBe("started");
    });

    it("warns with the labels found when no read shows the label", async () => {
        const run = setup({ tracker: { linear: { createsLabels: true, labels: [LABEL] } } });
        marking(run, async () => Promise.resolve({ ok: true, value: undefined }));
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

        const running = launchStep.run(run.ctx);
        await vi.waitFor(
            () => {
                expect(markWrites(run.calls)).toHaveLength(1);
            },
            { timeout: 4000 },
        );
        await vi.advanceTimersByTimeAsync(30_000);

        expectWarned(
            await running,
            LAUNCHED(),
            "warning: by-autonomous: by-autonomous missing from linear:DOT-109 after add: [personal, grill-me, taken] (read 6 times over 30 s)",
        );
    });

    it("gives no bootstrap hint on Beads, which has no labels to create", async () => {
        const error = "bd label add X-12 by-autonomous: exit 1";
        const { ctx, calls } = setup({
            source: "beads",
            tasks: [workTask("beads", "X-12", ["personal", "grill-me", "dotfiles"])],
            args: { task: { source: "beads", id: "X-12" } },
            tracker: { beads: { addLabelErrors: { "by-autonomous": error } } },
        });

        const result = await launchStep.run(ctx);

        expect(result.reasons[0]).toMatch(/^launched beads:X-12:test:1 as /);
        expectWarned(result, result.reasons[0]!, `warning: by-autonomous: ${error}`);
        expect(calls).not.toContain("beads:listLabels");
    });
});

const BRANCH = "feature/DOT-109-stage-session-manager";

const pullTask = (...labels: string[]): WorkTask =>
    workTask("linear", "DOT-109", labels, { title: "Stage session manager" });

const launchable = (): void => {
    vi.spyOn(grillMeStage, "prerequisites").mockResolvedValue({ ok: true, context: {} });
    vi.spyOn(grillMeStage, "prompt").mockReturnValue("THE PROMPT");
};

interface WithPull extends Omit<Setup, "pullRequests"> {
    pull?: Parameters<typeof fakeLabelPort>[1];
}

type Launching = ReturnType<typeof setup> & {
    fake: ReturnType<typeof fakeLabelPort>;
    asked: string[]; // the calls of the worktree's port
};

const withPull = ({ pull, ...options }: WithPull = {}): Launching => {
    const asked: string[] = [];
    const fake = fakeLabelPort(asked, pull);
    return { ...setup({ ...options, pullRequests: fake.port }), fake, asked };
};

describe("launch: A launch corrects the pull request labels", () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it("Stage changed by hand on the task: the pull request carries implement and not verify", async () => {
        const { ctx, fake } = withPull({
            pull: { carries: ["AFK", "verify", "by-autonomous", "dependencies"] },
            tasks: [pullTask("personal", "AFK", "implement")],
        });

        const result = await launchStep.run(ctx);

        expect(result.outcome).toBe("advance");
        expect(result.reasons).toHaveLength(1);
        expect(fake.carries()).toEqual(["AFK", "by-autonomous", "dependencies", "implement"]);
    });

    it("Pull request from before the labels: a selected task's pull request gets them", async () => {
        launchable();
        const { ctx, fake, asked } = withPull({ ...SELECTED_PATH, results: [selectResult()] });

        const { data } = await launchStep.run(ctx);

        expect(data).toMatchObject({ input: "selected" });
        expect(fake.carries()).toEqual(["by-autonomous", "grill-me"]);
        expect(asked[0]).toBe(`pr find ${BRANCH}`);
    });

    it("asks by the branch of the attempt record, not one derived from the title", async () => {
        const branch = "feature/DOT-109-an-earlier-title";
        await writeRecord(
            state,
            record({ state: "discarded", workspace: { ...record().workspace, branch } }),
        );
        const { ctx, asked } = withPull();

        await launchStep.run(ctx);

        expect(asked[0]).toBe(`pr find ${branch}`);
    });

    it("Earlier failure: the next launch brings the pull request in line", async () => {
        const run = withPull({
            pull: { carries: ["verify"], failing: { changeLabels: "gh pr edit 7: HTTP 503" } },
            tasks: [pullTask("personal", "AFK", "implement")],
        });
        const failed = await launchStep.run(run.ctx);
        expect(failed.reasons).toHaveLength(2);
        expect(run.fake.carries()).toEqual(["verify"]);
        await writeRecord(state, { ...(await readAttempt()), state: "completed" });
        delete run.fake.failing.changeLabels;

        const next = await launchStep.run(run.ctx);
        expect(next.reasons).toHaveLength(1);
        expect(run.fake.carries()).toEqual(["AFK", "by-autonomous", "implement"]);
    });

    it("shows an alias of the task's source as its autonomy label", async () => {
        const base = config();
        const linear = { ...base.sources.linear, aliases: { HITL: ["human"] } };
        const { ctx, fake } = withPull({
            tasks: [pullTask("personal", "human", "grill-me")],
            config: {
                ok: true,
                path: "/c",
                config: { ...base, sources: { ...base.sources, linear }, workspace: { root } },
                defaulted: [],
            },
        });

        await launchStep.run(ctx);

        expect(fake.carries()).toEqual(["HITL", "by-autonomous", "grill-me"]);
    });

    it.each(["selected", "supplied"])(
        "shows bug for a %s task that only its detailed read knows as a bug",
        async (input) => {
            launchable();
            const id = "owner/dotfiles#12";
            const task = workTask("github", id, ["personal", "grill-me"], {
                repository: "owner/dotfiles",
                bug: false,
            });
            const { ctx, fake } = withPull({
                source: "github",
                tasks: [task],
                details: { [id]: { bug: true } },
                ...(input === "selected"
                    ? { ...SELECTED_PATH, results: [selectResult({ source: "github", id })] }
                    : { args: { task: { source: "github", id }, stage: "grill-me" } }),
            });

            const { data } = await launchStep.run(ctx);

            expect(data).toMatchObject({ input });
            expect(fake.carries()).toEqual(["bug", "by-autonomous", "grill-me"]);
        },
    );

    it.each([
        ["brought in line", {}],
        ["left as it was", { changeLabels: "gh pr edit 7: HTTP 503" }],
    ])(
        "the task's stage leads, not a ready-to-merge on its pull request, %s",
        async (_, failing) => {
            const { ctx, calls } = withPull({
                pull: { carries: ["AFK", "ready-to-merge"], failing },
                tasks: [pullTask("personal", "AFK", "implement")],
            });

            const result = await launchStep.run(ctx);

            expect(result.outcome).toBe("advance");
            expect(calls.filter((call) => call.includes(":addLabel:"))).toEqual([
                "linear:addLabel:DOT-109:taken",
                "linear:addLabel:DOT-109:by-autonomous",
            ]);
        },
    );

    it("Dry run: the pull request is neither read nor changed for its labels", async () => {
        const { ctx, asked, bound } = withPull({ args: { apply: false } });

        const result = await launchStep.run(ctx);

        expect(result.outcome).toBe("advance");
        expect(asked).toEqual([]);
        expect(bound).not.toContain(worktree);
        expect(result.reasons.join("\n")).not.toContain("pull request labels");
    });
});

describe("launch: Task without an open pull request", () => {
    // The label update asks only for the open pull request; the closed row fails if it ever falls
    // back to findAny.
    it.each([
        ["First launch", undefined],
        ["Closed pull request", "CLOSED" as const],
    ])("%s: writes no label and gives no warning", async (_, closed) => {
        const calls: string[] = [];
        const fake = fakeLabelPort(calls, { open: false, carries: ["verify"] });
        const pull = { number: 7, url: "u", title: "t" };
        const { ctx } = setup({
            pullRequests: {
                ...fake.port,
                findAny: ok(closed === undefined ? null : { ...pull, state: closed }),
            },
        });

        const result = await launchStep.run(ctx);

        expect(result.outcome).toBe("advance");
        expect(result.reasons).toHaveLength(1);
        expect(calls).toEqual([`pr find ${BRANCH}`]);
        expect(fake.carries()).toEqual(["verify"]);
    });
});

describe("launch: A label failure is only a warning", () => {
    const FOUND = "gh pr list: HTTP 503";
    const WARNING = `warning: pull request labels: finding the pull request of ${BRANCH}: ${FOUND}`;

    it("Launch: advances, with the launch first and the warning after it", async () => {
        const { ctx } = withPull({ pull: { failing: { find: FOUND } } });

        const result = await launchStep.run(ctx);

        expect(result).toMatchObject({
            outcome: "advance",
            data: { attempt: { state: "started" } },
        });
        expect(result.reasons).toEqual([expect.stringMatching(/^launched /), WARNING]);
    });

    it("keeps the launch first when the mark fails too, and gives its warning next", async () => {
        const { ctx } = withPull({
            pull: { failing: { find: FOUND } },
            tracker: {
                linear: {
                    createsLabels: true,
                    addLabelErrors: { "by-autonomous": "503" },
                    labels: [{ scope: "workspace", name: "by-autonomous", colour: null }],
                },
            },
        });

        const { reasons } = await launchStep.run(ctx);

        expect(reasons).toEqual([
            expect.stringMatching(/^launched /),
            "warning: by-autonomous: 503",
            WARNING,
        ]);
    });

    it("warns when the port of the pull requests cannot be made", async () => {
        const run = setup();
        const ctx = {
            ...run.ctx,
            io: {
                ...run.ctx.io,
                pullRequests: (directory: string): PullRequests => {
                    if (directory === worktree) {
                        throw new Error("spawn gh ENOENT");
                    }
                    return run.ctx.io.pullRequests(directory);
                },
            },
        };

        const result = await launchStep.run(ctx);

        expect(result.outcome).toBe("advance");
        expect(result.reasons).toEqual([
            expect.stringMatching(/^launched /),
            `warning: pull request labels: reaching the pull requests of ${BRANCH}: spawn gh ENOENT`,
        ]);
    });
});

describe("launch: the branch of a task", () => {
    const EARLIER = "feature/DOT-109-an-earlier-title";
    const earlier = () =>
        record({
            state: "discarded",
            workspace: { ...record().workspace, branch: EARLIER },
        });

    it("reuses the branch of an earlier attempt in the dry run", async () => {
        await writeRecord(state, earlier());
        const { ctx } = setup({ args: { apply: false } });

        const result = await launchStep.run(ctx);

        expect(result.reasons[0]).toContain(`on ${EARLIER} as`);
        expect(result.data.branch).toBe(EARLIER);
    });

    it("prepares the branch of an earlier attempt, not one derived from the new title", async () => {
        await writeRecord(state, earlier());
        const { ctx, workspace } = setup();

        await launchStep.run(ctx);

        expect(workspace.calls).toEqual([`prepare ${join(root, "dotfiles")} ${EARLIER}`]);
        expect((await readAttempt("linear:DOT-109:test:2")).workspace.branch).toBe(EARLIER);
    });

    it("takes the branch from the highest attempt number of the task, at any stage", async () => {
        await writeRecord(state, earlier());
        await writeRecord(
            state,
            record({
                id: "linear:DOT-109:proposal:2",
                stage: "proposal",
                attempt: 2,
                state: "discarded",
                workspace: { ...record().workspace, branch: "feature/DOT-109-latest" },
            }),
        );
        const { ctx, workspace } = setup();

        await launchStep.run(ctx);

        expect(workspace.calls).toEqual([
            `prepare ${join(root, "dotfiles")} feature/DOT-109-latest`,
        ]);
    });
});

describe("launch: session identity", () => {
    it("records the id the session manager reported and starts that session", async () => {
        const { ctx, sessions } = setup();

        await launchStep.run(ctx);

        expect((await readAttempt()).session?.id).toBe(SESSION);
        expect(sessions.calls).toContain(`start ${SESSION}`);
    });

    it("stays pending when the creation output carries no id", async () => {
        const { ctx } = setup({ sessions: { create: fail("aoe add: no ID line in output") } });

        expect(await launchStep.run(ctx)).toMatchObject({
            outcome: "not-evaluable",
            reasons: ["aoe add: no ID line in output"],
        });
        expect(await readAttempt()).toMatchObject({ state: "pending", session: { id: null } });
    });
});

describe("launch: session title and group", () => {
    it("carries the autonomy of the task it read into the launch data", async () => {
        const labelled = { ...TASK, labels: [...TASK.labels, "AFK"] };
        const { ctx } = setup({ tasks: [labelled] });

        const result = await launchStep.run(ctx);

        expect(result).toMatchObject({
            data: { autonomy: "AFK", title: { value: "🦾|🌴🧪 Stage manager (DOT-109)" } },
        });
    });

    it("titles the session with the inferred name and runs at the llm tier", async () => {
        const { ctx } = setup();

        const result = await launchStep.run(ctx);

        expect(result).toMatchObject({
            tier: "llm",
            data: { title: { value: "🦾|❔🧪 Stage manager (DOT-109)", source: "llm" } },
        });
        expect((await readAttempt()).session).toMatchObject({
            title: "🦾|❔🧪 Stage manager (DOT-109)",
            titleSource: "llm",
        });
        expect(renderLaunch(result)).toContain("title       🦾|❔🧪 Stage manager (DOT-109) (llm)");
    });

    it("titles with llm-retry when the second answer is the valid one, at the llm tier", async () => {
        const answers = ["One two three four five", "Stage manager"];
        const naming: Exec = async (args, input) => answering(answers.shift()!)(args, input);
        const { ctx } = setup({ naming });

        const result = await launchStep.run(ctx);

        expect(result).toMatchObject({
            tier: "llm",
            data: {
                title: {
                    value: "🦾|❔🧪 Stage manager (DOT-109)",
                    source: "llm-retry",
                    error: null,
                },
            },
        });
        expect((await readAttempt()).session?.titleSource).toBe("llm-retry");
        expect(renderLaunch(result)).toContain("(llm-retry)");
    });

    it("says in a dry run that the name came on the second try", async () => {
        const answers = ["One two three four five", "Stage manager"];
        const naming: Exec = async (args, input) => answering(answers.shift()!)(args, input);
        const { ctx } = setup({ naming, args: { apply: false } });

        expect((await launchStep.run(ctx)).reasons[1]).toBe(
            "name inferred by the LLM on the second try",
        );
    });

    it("falls back to the title's words when the inference times out, at the code tier", async () => {
        const { ctx } = setup({ naming: timingOut });

        const result = await launchStep.run(ctx);

        expect(result).toMatchObject({
            tier: "code",
            outcome: "advance",
            data: {
                title: {
                    value: "🦾|❔🧪 Stage session manager (DOT-109)",
                    source: "fallback",
                    error: "claude: timed out after 10000 ms",
                },
            },
        });
        expect((await readAttempt()).session?.titleSource).toBe("fallback");
        expect(renderLaunch(result)).toContain("(fallback: claude: timed out after 10000 ms)");
    });

    it("reports the fallback in a dry run's reasons", async () => {
        const { ctx } = setup({ naming: timingOut, args: { apply: false } });

        expect((await launchStep.run(ctx)).reasons[1]).toBe(
            "name from the fallback: claude: timed out after 10000 ms",
        );
    });

    it("takes the group the manager places the repository directory's name in", async () => {
        const { ctx, sessions } = setup({
            sessions: {
                placement: ok("Personal/Dotfiles"),
                create: ok({ id: SESSION, group: "Personal/Dotfiles" }),
            },
        });

        expect((await launchStep.run(ctx)).data.group).toBe("Personal/Dotfiles");
        expect(sessions.calls).toContain("placement dotfiles");
        expect((await readAttempt()).session?.group).toBe("Personal/Dotfiles");
    });
});

describe("launch: the session manager", () => {
    const BLOCK = "block:0001";

    const rexLaunching = (overrides: Partial<SessionManager> = {}): Partial<SessionManager> => ({
        placement: ok("Dotfiles"),
        create: ok({ id: BLOCK, group: "Dotfiles" }),
        start: ok(undefined),
        ...overrides,
    });

    const configured = (manager: SessionManagerName): ConfigLoad => ({
        ok: true,
        path: "/c.json",
        defaulted: [],
        config: { ...config(), workspace: { root }, sessions: { ...config().sessions, manager } },
    });

    it.each([
        ["aoe", "rex", "aoe"],
        ["rex", "aoe", "rex"],
        [undefined, "rex", "rex"],
        [undefined, "aoe", "aoe"],
    ] as const)(
        "with --session-manager %s and the file's %s, launches in %s alone",
        async (flag, file, expected) => {
            const { ctx, sessions, rex, resolved } = setup({
                config: configured(file),
                args: flag === undefined ? {} : { sessionManager: flag },
                rex: rexLaunching(),
            });

            expect(await launchStep.run(ctx)).toMatchObject({
                outcome: "advance",
                data: { manager: expected, attempt: { state: "started" } },
            });
            expect(resolved).toEqual([expected]);
            expect((await readAttempt()).session?.manager).toBe(expected);
            const other = expected === "rex" ? sessions : rex;
            expect(sessionCalls(other.calls)).toEqual([]);
        },
    );

    it("dry run: names Rex and the session it would create, and creates nothing", async () => {
        const { ctx, rex, resolved, workspace } = setup({
            args: { apply: false, sessionManager: "rex" },
            rex: rexLaunching(),
        });

        const result = await launchStep.run(ctx);

        expect(result).toMatchObject({
            outcome: "advance",
            data: { manager: "rex", group: "Dotfiles", workspace: null, attempt: null },
        });
        expect(rex.calls).toEqual(["placement dotfiles"]);
        expect(resolved).toEqual(["rex"]);
        expect(workspace.calls).toEqual([]);
        expect(await readdir(state)).toEqual([]);
        expect(renderLaunch(result)).toContain("  manager     rex\n  group       Dotfiles");
    });

    it("is not evaluable naming the rex command when Rex is not installed, and writes nothing", async () => {
        const { ctx, calls, rex, resolved, workspace } = setup({
            args: { sessionManager: "rex" },
            rex: { placement: fail("rex CLI not found on PATH") },
        });

        expect(await launchStep.run(ctx)).toMatchObject({
            outcome: "not-evaluable",
            reasons: ["rex CLI not found on PATH"],
            data: { manager: "rex", group: null, workspace: null, attempt: null },
        });
        expect(resolved).toEqual(["rex"]);
        expect(rex.calls).toEqual(["placement dotfiles"]);
        expect(sessionCalls(calls)).toEqual([]);
        expect(calls.some((call) => call.includes("addLabel"))).toBe(false);
        expect(workspace.calls).toEqual([]);
        expect(await readdir(state)).toEqual([]);
    });

    it("writes the manager in the pending record and keeps the group create returned", async () => {
        const pending: AttemptRecord["session"][] = [];
        const specs: SessionSpec[] = [];
        const { ctx } = setup({
            args: { sessionManager: "rex" },
            rex: rexLaunching({
                create: async (spec) => {
                    specs.push(spec);
                    pending.push((await readAttempt()).session);
                    return { ok: true, value: { id: BLOCK, group: "dotfiles" } };
                },
            }),
        });

        const result = await launchStep.run(ctx);

        expect(pending).toMatchObject([{ manager: "rex", group: "Dotfiles", id: null }]);
        expect(specs).toMatchObject([{ project: "dotfiles", attempt: ATTEMPT }]);
        expect(await readAttempt()).toMatchObject({
            state: "started",
            session: { manager: "rex", group: "dotfiles", id: BLOCK },
        });
        expect(result.data).toMatchObject({
            manager: "rex",
            group: "dotfiles",
            attempt: { state: "started", session: BLOCK },
        });
    });
});

describe("launch: The attempt keeps its agent arguments", () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it("Grill-me attempt launched: with the advice switched off, the record holds --model opus --effort high from the first write", async () => {
        vi.spyOn(grillMeStage, "prerequisites").mockResolvedValue({ ok: true, context: {} });
        vi.spyOn(grillMeStage, "prompt").mockReturnValue("THE PROMPT");
        const grill = "linear:DOT-109:grill-me:1";
        const written: (string[] | null)[] = [];
        const { ctx } = setup({
            args: { stage: "grill-me" },
            config: withAdvice({ enabled: false }),
            sessions: {
                // the pending and taken writes are on disk before the session is created
                create: async () => {
                    written.push((await readAttempt(grill)).agentArgs);
                    return { ok: true, value: { id: SESSION, group: "Dotfiles" } };
                },
            },
        });

        await launchStep.run(ctx);

        expect(written).toEqual([["--model", "opus", "--effort", "high"]]);
        expect((await readAttempt(grill)).agentArgs).toEqual([
            "--model",
            "opus",
            "--effort",
            "high",
        ]);
    });

    it("holds what the stage declares for the configured tool", async () => {
        const { ctx } = setup();

        await launchStep.run(ctx);

        expect((await readAttempt()).agentArgs).toEqual(["--model", "haiku", "--effort", "low"]);
    });
});

// `claude -p` answering the advice schema, recording each call.
function advising(
    answer: object = { model: "fable", effort: "xhigh", reason: "A wide change." },
): Exec & { calls: { args: string[]; input: string | undefined }[] } {
    const calls: { args: string[]; input: string | undefined }[] = [];
    const exec: Exec = async (args, input) => {
        calls.push({ args, input });
        return Promise.resolve({
            ok: true,
            stdout: JSON.stringify({
                type: "result",
                subtype: "success",
                is_error: false,
                structured_output: answer,
            }),
        });
    };
    return Object.assign(exec, { calls });
}

function withAdvice(
    advice: Partial<AdviceConfig>,
    overrides: Partial<AutonomousConfig> = {},
): ConfigLoad {
    return {
        ok: true,
        path: "/c.json",
        defaulted: [],
        config: {
            ...config(),
            workspace: { root },
            advice: { ...shippedAdvice(), ...advice },
            ...overrides,
        },
    };
}

const GRILL = "linear:DOT-109:grill-me:1";

describe("launch: session advice", () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    function grilling(options: Setup = {}) {
        vi.spyOn(grillMeStage, "prerequisites").mockResolvedValue({ ok: true, context: {} });
        vi.spyOn(grillMeStage, "prompt").mockReturnValue("THE PROMPT");
        const specs: SessionSpec[] = [];
        const set = setup({
            args: { stage: "grill-me" },
            sessions: {
                create: async (spec) => {
                    specs.push(spec);
                    return Promise.resolve({ ok: true, value: { id: SESSION, group: "Dotfiles" } });
                },
            },
            ...options,
        });
        return { ...set, specs };
    }

    it("One call per launch: one claude -p call with the judge's pair, beside one naming call", async () => {
        const advice = advising();
        const naming = vi.fn(answering("Stage manager"));
        const { ctx } = grilling({ advice, naming });

        expect(await launchStep.run(ctx)).toMatchObject({ outcome: "advance" });

        expect(advice.calls).toHaveLength(1);
        expect(advice.calls[0]?.args.join(" ")).toContain("--model sonnet --effort medium");
        expect(advice.calls[0]?.input).toContain('"stage": "grill-me"');
        expect(naming).toHaveBeenCalledTimes(1);
    });

    it("Same pair: the record and the session get the advised pair", async () => {
        const advice = advising();
        const { ctx, specs } = grilling({ advice });

        await launchStep.run(ctx);

        const pair = ["--model", "fable", "--effort", "xhigh"];
        expect(specs.map((spec) => spec.args)).toEqual([pair]);
        expect((await readAttempt(GRILL)).agentArgs).toEqual(pair);
    });

    it("Advised attempt: the record keeps the advice, its origin, reason and inputs", async () => {
        const { ctx } = grilling({ advice: advising() });

        await launchStep.run(ctx);

        expect((await readAttempt(GRILL)).advice).toEqual({
            model: "fable",
            effort: "xhigh",
            origin: "advised",
            reason: "A wide change.",
            error: null,
            inputs: { tasks: null, diff: null, errors: [] },
        });
    });

    it("a test attempt keeps no advice and writes no advice file", async () => {
        const { ctx } = setup({ advice: advising() });

        await launchStep.run(ctx);

        expect((await readAttempt()).advice).toBeNull();
        expect(existsSync(advicePath(attemptDir(state, ATTEMPT)))).toBe(false);
    });

    it("Pinned stage: no call, and the stage's configured pair", async () => {
        const advice = advising();
        const stages = shippedAdvice().stages;
        const { ctx, specs } = grilling({
            advice,
            config: withAdvice({
                stages: { ...stages, "grill-me": { model: "sonnet", effort: "max", pin: true } },
            }),
        });

        await launchStep.run(ctx);

        expect(advice.calls).toEqual([]);
        expect(specs[0]?.args).toEqual(["--model", "sonnet", "--effort", "max"]);
        expect((await readAttempt(GRILL)).agentArgs).toEqual(specs[0]?.args);
    });

    it("Advice switched off: no call, and the stage's default pair", async () => {
        const advice = advising();
        const { ctx, specs } = grilling({ advice, config: withAdvice({ enabled: false }) });

        await launchStep.run(ctx);

        expect(advice.calls).toEqual([]);
        expect(specs[0]?.args).toEqual(["--model", "opus", "--effort", "high"]);
    });

    it("Test stage: no call, and --model haiku --effort low", async () => {
        const advice = advising();
        const { ctx } = setup({ advice });

        await launchStep.run(ctx);

        expect(advice.calls).toEqual([]);
        expect((await readAttempt()).agentArgs).toEqual(["--model", "haiku", "--effort", "low"]);
    });

    it("Codex session: no call, and no flags for an advised stage", async () => {
        const advice = advising();
        const { ctx, specs } = grilling({
            advice,
            config: withAdvice(
                {},
                { sessions: { tool: "codex", manager: "aoe", profile: null, binary: null } },
            ),
        });

        await launchStep.run(ctx);

        expect(advice.calls).toEqual([]);
        expect(specs[0]?.args).toEqual([]);
        expect((await readAttempt(GRILL)).agentArgs).toEqual([]);
    });

    it("Precondition fails: the step waits and makes no call", async () => {
        const advice = advising();
        const { ctx } = grilling({ advice });
        vi.spyOn(grillMeStage, "prerequisites").mockResolvedValue({
            ok: false,
            reason: "no definition",
        });

        expect(await launchStep.run(ctx)).toMatchObject({ outcome: "wait" });
        expect(advice.calls).toEqual([]);
    });

    it("a fallback still launches, with the stage's default pair", async () => {
        const advice = Object.assign(vi.fn(timingOut), {});
        const { ctx, specs } = grilling({ advice });

        expect(await launchStep.run(ctx)).toMatchObject({
            outcome: "advance",
            data: { attempt: { state: "started" } },
        });
        expect(advice).toHaveBeenCalledTimes(1);
        expect(specs[0]?.args).toEqual(["--model", "opus", "--effort", "high"]);
    });

    it("a judgement that throws falls back to the stage's default pair, and the launch goes on", async () => {
        const advice: Exec = async () => Promise.reject(new Error("claude: spawn EACCES"));
        const { ctx, specs } = grilling({ advice });

        expect(await launchStep.run(ctx)).toMatchObject({
            outcome: "advance",
            data: { attempt: { state: "started" } },
        });
        expect(specs[0]?.args).toEqual(["--model", "opus", "--effort", "high"]);
        expect((await readAttempt(GRILL)).agentArgs).toEqual(specs[0]?.args);
        expect((await readAttempt(GRILL)).advice).toMatchObject({
            model: "opus",
            effort: "high",
            origin: "fallback",
            reason: null,
            error: "claude: spawn EACCES",
        });
    });

    it("an inputs read that throws falls back without asking the judgement, and the launch goes on", async () => {
        vi.spyOn(implementStage, "prerequisites").mockResolvedValue({
            ok: true,
            context: { change: "add-advice" },
        });
        vi.spyOn(implementStage, "prompt").mockReturnValue("THE PROMPT");
        const advice = advising();
        const specs: SessionSpec[] = [];
        const { ctx } = setup({
            args: { stage: "implement" },
            advice,
            sessions: {
                create: async (spec) => {
                    specs.push(spec);
                    return Promise.resolve({ ok: true, value: { id: SESSION, group: "Dotfiles" } });
                },
            },
        });
        ctx.io.git = async () => Promise.reject(new Error("git: not found"));

        expect(await launchStep.run(ctx)).toMatchObject({ outcome: "advance" });
        expect(advice.calls).toEqual([]);
        expect(specs[0]?.args).toEqual(["--model", "opus", "--effort", "high"]);
        expect((await readAttempt("linear:DOT-109:implement:1")).advice).toMatchObject({
            origin: "fallback",
            reason: null,
            error: "git: not found",
        });
    });

    it("Implement inputs: the judgement is given the change's task counts, read on the branch", async () => {
        vi.spyOn(implementStage, "prerequisites").mockResolvedValue({
            ok: true,
            context: { change: "add-advice" },
        });
        vi.spyOn(implementStage, "prompt").mockReturnValue("THE PROMPT");
        const advice = advising();
        const { ctx, readers } = setup({ args: { stage: "implement" }, advice });
        const git: string[][] = [];
        readers.git = async (args) => {
            git.push(args);
            const isShowCall = args.includes("show");
            return Promise.resolve({
                ok: true,
                stdout: isShowCall
                    ? "- [x] 1.1 One\n- [ ] 1.2 Two\n- [ ] 1.3 Three\n"
                    : "tasks.md\n",
            });
        };
        ctx.io.git = readers.git;

        await launchStep.run(ctx);

        expect(git.map((args) => args.at(-1))).toContain(
            "feature/DOT-109-stage-session-manager:openspec/changes/add-advice/tasks.md",
        );
        expect(advice.calls[0]?.input).toContain('"total": 3');
        expect(advice.calls[0]?.input).toContain('"unchecked": 2');
    });

    it("Verify inputs: the diff measured against the default branch's merge base reaches the judgement and the record", async () => {
        vi.spyOn(readyToMergeStage, "prerequisites").mockResolvedValue({ ok: true, context: {} });
        vi.spyOn(readyToMergeStage, "prompt").mockReturnValue("THE PROMPT");
        const advice = advising();
        const merging = workTask("linear", "DOT-109", ["personal", "AFK", "ready-to-merge"]);
        const { ctx, readers } = setup({
            tasks: [merging],
            args: { stage: "ready-to-merge" },
            advice,
        });
        readers.pullRequests = {
            defaultBranch: ok("trunk"),
        } as Partial<PullRequests> as PullRequests;
        const git: string[][] = [];
        readers.git = async (args) => {
            git.push(args);
            return Promise.resolve({
                ok: true,
                stdout: args.includes("merge-base") ? "abc123\n" : "5\t2\tsrc/a.ts\0",
            });
        };
        ctx.io.git = readers.git;

        await launchStep.run(ctx);

        const repository = join(root, "dotfiles");
        const branch = "feature/DOT-109-task-dot-109";
        expect(git).toEqual([
            ["-C", repository, "merge-base", "origin/trunk", branch],
            ["-C", repository, "diff", "--numstat", "-z", "-M", "abc123", branch, "--"],
        ]);
        expect(advice.calls[0]?.input).toContain('"lines": 7');
        expect(advice.calls[0]?.input).toContain('"files": 1');
        expect((await readAttempt("linear:DOT-109:ready-to-merge:1")).advice?.inputs).toEqual({
            tasks: null,
            diff: { lines: 7, files: 1 },
            errors: [],
        });
    });
});

describe("launch: session creation arguments", () => {
    it("writes the prompt file before creating the session and names it in the instruction", async () => {
        const dir = attemptDir(state, ATTEMPT);
        const specs: SessionSpec[] = [];
        let promptBeforeCreate = "";
        const { ctx } = setup({
            sessions: {
                create: async (spec) => {
                    specs.push(spec);
                    promptBeforeCreate = existsSync(promptPath(dir))
                        ? readFileSync(promptPath(dir), "utf8")
                        : "";
                    return Promise.resolve({ ok: true, value: { id: SESSION, group: "Dotfiles" } });
                },
            },
        });

        await launchStep.run(ctx);

        expect(promptBeforeCreate).toContain(ATTEMPT);
        expect(promptBeforeCreate).toContain(resultPath(dir));
        expect(specs).toEqual([
            {
                path: worktree,
                title: "🦾|❔🧪 Stage manager (DOT-109)",
                project: "dotfiles",
                attempt: ATTEMPT,
                tool: "claude",
                binary: null,
                args: ["--model", "haiku", "--effort", "low"],
                instruction: `Read ${promptPath(dir)} and follow it.`,
            },
        ]);
    });

    it("passes the configured tool and binary", async () => {
        const specs: SessionSpec[] = [];
        const { ctx } = setup({
            config: {
                ok: true,
                path: "/c.json",
                defaulted: [],
                config: {
                    ...config(),
                    workspace: { root },
                    sessions: {
                        tool: "codex",
                        manager: "aoe",
                        profile: "work",
                        binary: "/usr/local/bin/cx",
                    },
                },
            },
            sessions: {
                create: async (spec) => {
                    specs.push(spec);
                    return Promise.resolve({ ok: true, value: { id: SESSION, group: "Dotfiles" } });
                },
            },
        });

        await launchStep.run(ctx);

        expect(specs[0]).toMatchObject({
            tool: "codex",
            binary: "/usr/local/bin/cx",
            args: ["-c", "model_reasoning_effort=low"],
        });
        expect((await readAttempt()).session).toMatchObject({ tool: "codex", profile: "work" });
    });
});

describe("launch: the report shows the advice", () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    const TIMEOUT = "claude: timed out after 60000 ms";
    const stages = shippedAdvice().stages;

    interface Case {
        origin: string;
        options: () => Setup;
        advice: LaunchData["advice"];
        args: string[];
        session: string;
        tier: "llm" | "code";
    }

    const CASES: Case[] = [
        {
            origin: "advised",
            options: () => ({ advice: advising() }),
            advice: {
                model: "fable",
                effort: "xhigh",
                origin: "advised",
                reason: "A wide change.",
                error: null,
            },
            args: ["--model", "fable", "--effort", "xhigh"],
            session: "--model fable --effort xhigh (advised: A wide change.)",
            tier: "llm",
        },
        {
            origin: "pinned",
            options: () => ({
                config: withAdvice({
                    stages: {
                        ...stages,
                        "grill-me": { model: "sonnet", effort: "max", pin: true },
                    },
                }),
            }),
            advice: { model: "sonnet", effort: "max", origin: "pinned", reason: null, error: null },
            args: ["--model", "sonnet", "--effort", "max"],
            session: "--model sonnet --effort max (pinned)",
            tier: "code",
        },
        {
            origin: "disabled",
            options: () => ({ config: withAdvice({ enabled: false }) }),
            advice: {
                model: "opus",
                effort: "high",
                origin: "disabled",
                reason: null,
                error: null,
            },
            args: ["--model", "opus", "--effort", "high"],
            session: "--model opus --effort high (disabled)",
            tier: "code",
        },
        {
            origin: "fallback",
            options: () => ({ advice: async () => Promise.resolve({ ok: false, error: TIMEOUT }) }),
            advice: {
                model: "opus",
                effort: "high",
                origin: "fallback",
                reason: null,
                error: TIMEOUT,
            },
            args: ["--model", "opus", "--effort", "high"],
            session: `--model opus --effort high (fallback: ${TIMEOUT})`,
            tier: "code",
        },
    ];

    // The title falls back, so the tier tells whether the advice came from the LLM.
    function grillReport(options: Setup, shouldApply: boolean) {
        vi.spyOn(grillMeStage, "prerequisites").mockResolvedValue({ ok: true, context: {} });
        vi.spyOn(grillMeStage, "prompt").mockReturnValue("THE PROMPT");
        return setup({
            naming: timingOut,
            ...options,
            args: { stage: "grill-me", apply: shouldApply },
        });
    }

    describe.each([
        ["Dry run", false],
        ["--apply", true],
    ])("%s", (_, apply) => {
        it.each(CASES)("shows the $origin advice in the text and the JSON", async (c) => {
            const { ctx } = grillReport(c.options(), apply);

            const result = await launchStep.run(ctx);

            expect(result.outcome).toBe("advance");
            expect(result.tier).toBe(c.tier);
            const json = JSON.parse(JSON.stringify(result)) as { data: LaunchData };
            expect(json.data.advice).toEqual(c.advice);
            expect(json.data.agentArgs).toEqual(c.args);
            expect(renderLaunch(result)).toContain(`\n  session     ${c.session}\n`);
            if (apply) {
                expect(result.data.attempt).toMatchObject({ state: "started" });
            } else {
                expect(result.reasons[2]).toBe(
                    `session ${c.args.join(" ")} from the advice (${c.origin})`,
                );
                expect(await readdir(state)).toEqual([]);
            }
        });

        it("shows the stage's fixed arguments alone when no advice is made", async () => {
            const { ctx } = setup({ naming: timingOut, args: { apply } });

            const result = await launchStep.run(ctx);

            expect(result.tier).toBe("code");
            const json = JSON.parse(JSON.stringify(result)) as { data: LaunchData };
            expect(json.data.advice).toBeNull();
            expect(json.data.agentArgs).toEqual(["--model", "haiku", "--effort", "low"]);
            expect(renderLaunch(result)).toContain("\n  session     --model haiku --effort low\n");
            expect(result.reasons.some((reason) => reason.startsWith("session "))).toBe(false);
        });
    });

    it("shows a codex session of an advised stage with no flags", async () => {
        const { ctx } = grillReport(
            {
                config: withAdvice(
                    {},
                    { sessions: { tool: "codex", manager: "aoe", profile: null, binary: null } },
                ),
            },
            false,
        );

        const result = await launchStep.run(ctx);

        expect(result.data).toMatchObject({ advice: null, agentArgs: [] });
        expect(renderLaunch(result)).toContain("\n  session     no flags\n");
    });
});

describe("launch: the session recommendation", () => {
    const VERIFY: AttemptId = "linear:DOT-109:verify:1";
    const LEFT_BY: AttemptId = "linear:DOT-109:implement:1";
    const REASON = "The next session only checks.";
    const RECOMMENDED = { from: LEFT_BY, model: "haiku", effort: "low", reason: REASON };
    const ADVISED = { model: "sonnet", effort: "medium", reason: "A lock's recovery." };
    const TIMEOUT = "claude: timed out after 60000 ms";

    beforeEach(() => {
        lookup.calls = 0;
        vi.spyOn(verifyStage, "prerequisites").mockResolvedValue({ ok: true, context: {} });
        vi.spyOn(verifyStage, "prompt").mockReturnValue("THE PROMPT");
    });

    afterEach(() => {
        lookup.error = null;
        vi.restoreAllMocks();
    });

    async function left(stage: StageId, text: string, at = "2026-10-17T12:00:00.000Z") {
        const id: AttemptId = `linear:DOT-109:${stage}:1`;
        await writeRecord(
            state,
            record({ id, stage, state: "completed", history: [{ state: "pending", at }] }),
        );
        const dir = attemptDir(state, id);
        writeFileSync(recommendationPath(dir), text);
        writeFileSync(receiptPath(dir), "{}");
    }

    const recommending = (stage: StageId): string =>
        JSON.stringify({
            schema: "autonomous.recommendation.v1",
            stage,
            model: "haiku",
            effort: "low",
            reason: REASON,
        });

    const launching = (options: Setup = {}) =>
        setup({
            advice: advising(ADVISED),
            ...options,
            args: { stage: "verify", ...options.args },
        });

    const received = (id: AttemptId = VERIFY): unknown => {
        const file = receivedRecommendationPath(attemptDir(state, id));
        return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null;
    };

    const keysOf = (file: string): string[] =>
        Object.keys(JSON.parse(readFileSync(file, "utf8")) as object).sort();

    it("One call: the judgement is given the recommendation, and decides", async () => {
        await left("implement", recommending("verify"));
        const advice = advising(ADVISED);

        const result = await launchStep.run(launching({ advice }).ctx);

        expect(advice.calls).toHaveLength(1);
        expect(advice.calls[0]?.input).toContain('"leftBy": "implement"');
        expect(advice.calls[0]?.input).toContain(`"reason": "${REASON}"`);
        expect(advice.calls[0]?.input).not.toContain(LEFT_BY);
        expect(result.data.agentArgs).toEqual(["--model", "sonnet", "--effort", "medium"]);
    });

    it("Made for another stage: the judgement's prompt says nothing of a recommendation", async () => {
        await left("implement", recommending("implement"));
        const advice = advising(ADVISED);

        const result = await launchStep.run(launching({ advice }).ctx);

        expect(advice.calls[0]?.input).not.toContain("recommendation");
        expect(result.data.recommendation).toBeNull();
        expect(received()).toBeNull();
    });

    it("Both kept: the advice holds the chosen pair, received-recommendation.json the recommended one", async () => {
        await left("implement", recommending("verify"));

        await launchStep.run(launching().ctx);

        expect((await readAttempt(VERIFY)).advice).toMatchObject({
            model: "sonnet",
            effort: "medium",
            origin: "advised",
        });
        expect(received()).toEqual({
            schema: "autonomous.received-recommendation.v1",
            ...RECOMMENDED,
        });
    });

    it.each([
        ["with", "verify"],
        ["without", "implement"],
    ] as const)(
        "Earlier version, %s a recommendation: the attempt's files hold the keys it accepts",
        async (_, stage) => {
            await left("implement", recommending(stage));

            await launchStep.run(launching().ctx);

            const dir = attemptDir(state, VERIFY);
            expect(received() === null).toBe(stage === "implement");
            expect(keysOf(recordPath(dir))).toEqual([
                "agentArgs",
                "attempt",
                "cleanup",
                "history",
                "id",
                "observed",
                "retained",
                "schema",
                "session",
                "stage",
                "state",
                "taken",
                "task",
                "workspace",
            ]);
            expect(keysOf(launchPath(dir))).toEqual(["named", "pendingAt", "schema"]);
            expect(keysOf(advicePath(dir))).toEqual([
                "effort",
                "error",
                "inputs",
                "model",
                "origin",
                "pendingAt",
                "reason",
                "schema",
            ]);
            expect(Object.keys((await readAttempt(VERIFY)).advice!.inputs).sort()).toEqual([
                "diff",
                "errors",
                "tasks",
            ]);
        },
    );

    // A damaged one would leave its fault in the inputs' errors, had it been read.
    describe.each([
        ["valid", recommending],
        ["damaged", () => "{ not json"],
    ] as const)("No judgement asked, with a %s recommendation", (_, text) => {
        const verify = shippedAdvice().stages.verify;
        const codex = { tool: "codex", manager: "aoe", profile: null, binary: null } as const;

        it.each([
            [
                "pinned",
                "verify",
                () =>
                    withAdvice({
                        stages: { ...shippedAdvice().stages, verify: { ...verify, pin: true } },
                    }),
            ],
            ["switched off", "verify", () => withAdvice({ enabled: false })],
            ["codex", "verify", () => withAdvice({}, { sessions: codex })],
            ["test", "test", () => withAdvice({})],
        ] as const)("%s: none is read, reported or kept", async (_name, stage, configured) => {
            await left(stage === "test" ? "test" : "implement", text(stage));
            const advice = advising(ADVISED);
            const { ctx } = launching({ advice, config: configured(), args: { stage } });

            const result = await launchStep.run(ctx);

            const id: AttemptId = `linear:DOT-109:${stage}:${stage === "test" ? 2 : 1}`;
            expect(result.data).toMatchObject({
                recommendation: null,
                attempt: { id, state: "started" },
            });
            expect(advice.calls).toEqual([]);
            expect((await readAttempt(id)).advice?.inputs.errors ?? []).toEqual([]);
            expect(received(id)).toBeNull();
            expect(lookup.calls).toBe(0);
        });
    });

    it("Damaged file: launches, judges as without one, and the advice's input errors name it", async () => {
        await left("proposal", recommending("implement"), "2026-10-17T10:00:00.000Z");
        await left("implement", "{ not json", "2026-10-17T11:00:00.000Z");
        vi.spyOn(implementStage, "prerequisites").mockResolvedValue({ ok: true, context: {} });
        vi.spyOn(implementStage, "prompt").mockReturnValue("THE PROMPT");
        const advice = advising(ADVISED);

        const result = await launchStep.run(
            launching({ advice, args: { stage: "implement" } }).ctx,
        );

        expect(result).toMatchObject({
            outcome: "advance",
            data: { recommendation: null, advice: { origin: "advised" } },
        });
        expect(advice.calls[0]?.input).not.toContain("recommendation");
        const id: AttemptId = "linear:DOT-109:implement:2";
        const errors = (await readAttempt(id)).advice?.inputs.errors ?? [];
        expect(errors.at(-1)).toContain(
            `the recommendation of ${LEFT_BY} is not used: recommendation.json is invalid`,
        );
        expect(errors.join(",")).not.toContain(state);
        expect(received(id)).toBeNull();
    });

    it("a lookup that throws still launches, judged without a recommendation", async () => {
        lookup.error = new Error("boom");

        const result = await launchStep.run(launching().ctx);

        expect(result).toMatchObject({
            outcome: "advance",
            data: { recommendation: null, advice: { origin: "advised" } },
        });
        expect((await readAttempt(VERIFY)).advice?.inputs.errors).toContain(
            "the lookup of the session recommendation failed (Error)",
        );
    });

    it.each([
        [
            "its code",
            Object.assign(new Error("EIO: i/o error, read '/Users/x/state'"), { code: "EIO" }),
            "EIO",
        ],
        ["its name without one", new TypeError("cannot read /Users/x/state"), "TypeError"],
    ])("a lookup that throws leaves %s, never its message", async (_, error, cause) => {
        lookup.error = error;

        await launchStep.run(launching().ctx);

        const errors = (await readAttempt(VERIFY)).advice?.inputs.errors ?? [];
        expect(errors).toContain(`the lookup of the session recommendation failed (${cause})`);
        expect(errors.join(",")).not.toContain("/Users/x");
    });

    it("an inputs read that throws falls back, and does not lose the recommendation", async () => {
        await left("implement", recommending("verify"));
        const { ctx, readers } = launching();
        readers.pullRequests = {
            defaultBranch: async () => Promise.reject(new Error("gh: not found")),
        } as Partial<PullRequests> as PullRequests;

        const result = await launchStep.run(ctx);

        expect(result.data).toMatchObject({
            recommendation: RECOMMENDED,
            advice: { origin: "fallback", error: "gh: not found" },
            attempt: { state: "started" },
        });
        expect(received()).toMatchObject(RECOMMENDED);
    });

    it("the file is written by the prompt's action, whose failure creates no session", async () => {
        await left("implement", recommending("verify"));
        mkdirSync(receivedRecommendationPath(attemptDir(state, VERIFY)), { recursive: true });
        const { ctx, calls } = launching();

        const result = await launchStep.run(ctx);

        expect(result.outcome).toBe("not-evaluable");
        expect(result.reasons[0]).toContain("write the prompt: ");
        expect(result.data.attempt).toMatchObject({ state: "pending", session: null });
        expect(sessionCalls(calls)).toEqual(["placement dotfiles"]);
    });

    describe.each([
        ["Dry run", false],
        ["--apply", true],
    ])("%s", (_, apply) => {
        const report = async (options: Setup) => {
            const result = await launchStep.run(launching({ ...options, args: { apply } }).ctx);
            const json = JSON.parse(JSON.stringify(result)) as { data: LaunchData };
            return { text: renderLaunch(result), data: json.data };
        };
        const LINE = `\n  recommended --model haiku --effort low (${LEFT_BY}: ${REASON})\n`;

        it("Recommended and chosen: shows both pairs, the recommended one above", async () => {
            await left("implement", recommending("verify"));

            const { text, data } = await report({});

            expect(text).toContain(
                `${LINE}  session     --model sonnet --effort medium (advised: ${ADVISED.reason})\n`,
            );
            expect(data.recommendation).toEqual(RECOMMENDED);
            expect(data.advice).toMatchObject(ADVISED);
        });

        it("Fallback: shows the recommendation beside the default pair and the error", async () => {
            await left("implement", recommending("verify"));
            const { model, effort } = shippedAdvice().stages.verify;

            const { text, data } = await report({
                advice: async () => Promise.resolve({ ok: false, error: TIMEOUT }),
            });

            expect(text).toContain(
                `${LINE}  session     --model ${model} --effort ${effort} (fallback: ${TIMEOUT})\n`,
            );
            expect(data.recommendation).toEqual(RECOMMENDED);
            expect(data.advice).toMatchObject({ model, effort, origin: "fallback" });
        });

        it("None: no line in the text, and null in the JSON", async () => {
            const { text, data } = await report({});

            expect(text).not.toContain("recommended");
            expect(data.recommendation).toBeNull();
        });
    });
});

describe("renderLaunch", () => {
    it("renders a launched attempt", async () => {
        const { ctx } = setup();

        expect(renderLaunch(await launchStep.run(ctx))).toBe(
            [
                "[launch] advance (llm)",
                "  task        linear → DOT-109 → Stage session manager",
                "  stage       test",
                "  input       supplied",
                `  repository  ${join(root, "dotfiles")} (from Dotfiles)`,
                "  branch      feature/DOT-109-stage-session-manager",
                "  manager     aoe",
                "  group       Dotfiles",
                "  title       🦾|❔🧪 Stage manager (DOT-109) (llm)",
                "  session     --model haiku --effort low",
                `  workspace   ${worktree} (created)`,
                `  attempt     ${ATTEMPT} started, session ${SESSION}`,
                "  reasons:",
                `    - launched ${ATTEMPT} as "🦾|❔🧪 Stage manager (DOT-109)" in ${worktree}`,
            ].join("\n"),
        );
    });

    it("names an exclusion as select does", async () => {
        const { ctx } = setup({ tasks: [{ ...TASK, labels: ["personal", "grill-me", "taken"] }] });

        expect(renderLaunch(await launchStep.run(ctx))).toContain("  excluded    taken");
    });
});

describe("launch: which check waited", () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it("not-open: the task is not an open task of its source", async () => {
        const { ctx } = setup({ tasks: [] });

        expect((await launchStep.run(ctx)).data.waited).toBe("not-open");
    });

    it("not-open: the task's source has no reader", async () => {
        const { ctx } = setup({ args: { task: { source: "beads", id: "B-1" } } });

        expect(await launchStep.run(ctx)).toMatchObject({
            outcome: "wait",
            reasons: ["beads:B-1 is not an open task"],
            data: { waited: "not-open" },
        });
    });

    it("excluded: select's exclusion, which the data names", async () => {
        const { ctx } = setup({ tasks: [workTask("linear", "DOT-109", ["grill-me"])] });

        expect(await launchStep.run(ctx)).toMatchObject({
            outcome: "wait",
            reasons: ["linear:DOT-109 is excluded: classification"],
            data: { waited: "excluded", excluded: { reason: "classification" } },
        });
    });

    it("Supplied task of a scope the machine does not accept: excluded as scope not accepted on this machine", async () => {
        const { ctx } = setup({ tasks: [workTask("linear", "DOT-109", ["work", "grill-me"])] });

        expect(await launchStep.run(ctx)).toMatchObject({
            outcome: "wait",
            reasons: ["linear:DOT-109 is excluded: scope not accepted on this machine"],
            data: {
                waited: "excluded",
                excluded: { reason: "scope-not-accepted", stuck: false, scope: "work" },
            },
        });
    });

    it("Supplied task of the personal scope on a work machine: launched, as a work machine accepts both", async () => {
        const { ctx } = setup();
        const work = {
            ...ctx,
            io: { ...ctx.io, chezmoi: fakeChezmoi({ machineType: "work" }, []) },
        };

        const result = await launchStep.run(work);
        expect(result.data).toMatchObject({ input: "supplied", excluded: null });
    });

    it("is not evaluable when a supplied task's machine scope cannot be read", async () => {
        const { ctx, calls } = setup();
        const unread = {
            ...ctx,
            io: { ...ctx.io, chezmoi: fakeChezmoi("chezmoi: not found", calls) },
        };

        expect(await launchStep.run(unread)).toMatchObject({
            outcome: "not-evaluable",
            reasons: ["chezmoi data: chezmoi: not found"],
        });
    });

    it("reads no machine scope for a selected task: select's is reused", async () => {
        const { ctx, calls } = setup({ ...SELECTED_PATH, results: [selectResult()] });

        const result = await launchStep.run(ctx);
        expect(result.data).toMatchObject({ input: "selected", excluded: null });
        expect(calls.filter((call) => call.startsWith("chezmoi"))).toEqual([]);
    });

    it("reuses select's machine scope for a selected task: a work task is launched where chezmoi says personal", async () => {
        const selected = selectResult({ scope: "work" });
        const { ctx, calls } = setup({
            ...SELECTED_PATH,
            tasks: [workTask("linear", "DOT-109", ["work", "grill-me"])],
            results: [{ ...selected, data: { ...selected.data, machineScope: "work" } }],
        });

        const result = await launchStep.run(ctx);
        expect(result.data).toMatchObject({ input: "selected", excluded: null });
        expect(calls.filter((call) => call.startsWith("chezmoi"))).toEqual([]);
    });

    it("no-implementation: the stage, which the data names, has none", async () => {
        unimplemented("wrap-up");
        const { ctx } = setup({ args: { stage: "wrap-up" } });

        expect(await launchStep.run(ctx)).toMatchObject({
            outcome: "wait",
            data: { waited: "no-implementation", stage: "wrap-up" },
        });
    });

    it("repository: no repository is inferred, with the inference's reason", async () => {
        const { ctx } = setup({ details: { "DOT-109": { project: "Elsewhere" } } });

        const result = await launchStep.run(ctx);

        expect(result).toMatchObject({ outcome: "wait", data: { waited: "repository" } });
        expect(result.reasons[0]).toContain("Elsewhere");
    });

    it("prerequisites: the stage's prerequisites failed, with their reason", async () => {
        vi.spyOn(testStage, "prerequisites").mockResolvedValue({ ok: false, reason: "no skill" });
        const { ctx } = setup();

        expect(await launchStep.run(ctx)).toMatchObject({
            outcome: "wait",
            reasons: ["no skill"],
            data: { waited: "prerequisites" },
        });
    });

    it("unreadable-prerequisites: the stage's prerequisites could not be read", async () => {
        vi.spyOn(testStage, "prerequisites").mockResolvedValue({
            ok: false,
            reason: "gh: offline",
            unreadable: true,
        });
        const { ctx } = setup();

        expect(await launchStep.run(ctx)).toMatchObject({
            outcome: "wait",
            reasons: ["gh: offline"],
            data: { waited: "unreadable-prerequisites" },
        });
    });

    it("taken: the task read in detail carries taken", async () => {
        const { ctx } = setup({
            details: { "DOT-109": { project: "Dotfiles", labels: [...TASK.labels, "taken"] } },
        });

        expect(await launchStep.run(ctx)).toMatchObject({
            outcome: "wait",
            reasons: ["linear:DOT-109 carries taken"],
            data: { waited: "taken", excluded: null },
        });
    });

    it("open-attempt: an attempt of the task holds it", async () => {
        await writeRecord(state, record());
        const { ctx } = setup();

        expect(await launchStep.run(ctx)).toMatchObject({
            outcome: "wait",
            reasons: [`attempt ${ATTEMPT} is started`],
            data: { waited: "open-attempt" },
        });
    });

    it("is absent when nothing was selected, when the step is not evaluable and when it launches", async () => {
        const nothing = await launchStep.run(setup(SELECTED_PATH).ctx);
        const broken = await launchStep.run(setup({ tasks: "linear: offline" }).ctx);
        const launched = await launchStep.run(setup().ctx);

        expect(nothing.data).not.toHaveProperty("waited");
        expect(broken).toMatchObject({ outcome: "not-evaluable" });
        expect(broken.data).not.toHaveProperty("waited");
        expect(launched).toMatchObject({ outcome: "advance" });
        expect(launched.data).not.toHaveProperty("waited");
    });
});

// Spec stage-sessions, "No launch without enough time".
describe("launch: the time left of a run that waited for the run lock", () => {
    const TWO_MINUTES = 120_000;

    // The clock starts with ten minutes left and has `leftMs` left once the plan has named the
    // session, so only a check after the plan sees it.
    function waitedRun(leftMs: number, options: { apply?: boolean; waitedMs?: number } = {}) {
        const deadline = new Date(NOW.getTime() + 10 * 60_000);
        let now = NOW;
        const name = answering("Stage manager");
        const made = setup({
            args: { apply: options.apply ?? true },
            naming: async (...args) => {
                now = new Date(deadline.getTime() - leftMs);
                return name(...args);
            },
        });
        const waitedMs = options.waitedMs ?? 290_000;
        return { ...made, ctx: { ...made.ctx, limit: { deadline, waitedMs, now: () => now } } };
    }

    it("Too little time left: waits with the reason, and leaves no workspace, attempt or taken", async () => {
        const { ctx, calls, workspace } = waitedRun(TWO_MINUTES - 1);

        const result = await launchStep.run(ctx);

        expect(result).toMatchObject({
            outcome: "wait",
            reasons: [
                "too little time left to launch: the run waited 4 min 50 s for the run lock; run it again",
            ],
            data: { waited: "no-time-left", workspace: null, attempt: null },
        });
        expect(await readdir(state)).toEqual([]);
        expect(workspace.calls).toEqual([]);
        expect(calls.filter((call) => /addLabel|^create|^start/.test(call))).toEqual([]);
    });

    it("Too little time left: also once the deadline has passed", async () => {
        const { ctx } = waitedRun(-1);

        expect((await launchStep.run(ctx)).data.waited).toBe("no-time-left");
    });

    it.each([
        [300_000, "5 min"],
        [40_000, "40 s"],
    ])("says a wait of %i ms as %s", async (waitedMs, text) => {
        const { ctx } = waitedRun(0, { waitedMs });

        expect((await launchStep.run(ctx)).reasons[0]).toContain(`the run waited ${text} for`);
    });

    it("Enough time left: launches with exactly 2 minutes left", async () => {
        const { ctx } = waitedRun(TWO_MINUTES);

        expect(await launchStep.run(ctx)).toMatchObject({
            outcome: "advance",
            data: { attempt: { id: ATTEMPT, state: "started" } },
        });
    });

    it("A started sequence is not cut: launches although the deadline passes while it runs", async () => {
        const deadline = new Date(NOW.getTime() + 10 * 60_000);
        let now = NOW;
        const { ctx, calls } = setup({
            prepare: async () => {
                now = new Date(deadline.getTime() + 1);
                return Promise.resolve({ ok: true, value: { path: worktree, created: true } });
            },
        });
        const limit = { deadline, waitedMs: 290_000, now: () => now };

        expect(await launchStep.run({ ...ctx, limit })).toMatchObject({
            outcome: "advance",
            data: { attempt: { id: ATTEMPT, state: "started" } },
        });
        expect(sessionCalls(calls)).toHaveLength(3);
    });

    it("Dry run: reports what it would launch", async () => {
        const { ctx } = waitedRun(0, { apply: false });

        const result = await launchStep.run(ctx);

        expect(result.outcome).toBe("advance");
        expect(result.reasons[0]).toContain("would launch test for linear:DOT-109");
        expect(result.data).not.toHaveProperty("waited");
    });
});

describe("launch: a blocked task", () => {
    it("waits naming its open blockers", async () => {
        const blocked = workTask("linear", "DOT-109", ["personal", "grill-me"], {
            blockedBy: ["DOT-119", "DOT-118"],
        });
        const { ctx, workspace } = setup({ tasks: [blocked] });

        const result = await launchStep.run(ctx);

        expect(result).toMatchObject({
            outcome: "wait",
            reasons: ["linear:DOT-109 is excluded: blocked by DOT-119, DOT-118"],
            data: {
                waited: "excluded",
                excluded: { reason: "blocked", detail: "DOT-119, DOT-118" },
            },
        });
        expect(renderLaunch(result)).toContain("  excluded    blocked\n");
        expect(workspace.calls).toEqual([]);
    });
});

// An iteration of the task loop of DOT-109 (design D6, D7 of add-task-loop): `--loop --task`, its
// stage read from its labels.
const TASK_LOOP = { loop: true, stage: undefined } as const;

const MANUAL = { stage: undefined } as const;

describe("launch: the slots in a task loop", () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it("Task loop over the limit: launches although every kind is full", async () => {
        const moved = { ...TASK, labels: ["personal", "AFK", "grill-me"] };
        vi.spyOn(grillMeStage, "prerequisites").mockResolvedValue({ ok: true, context: {} });
        vi.spyOn(grillMeStage, "prompt").mockReturnValue("THE PROMPT");
        const { ctx } = setup({
            tasks: [moved],
            args: TASK_LOOP,
            results: [capacityResult({ grill: true, work: true })],
        });

        const result = await launchStep.run(ctx);

        expect(result).toMatchObject({ outcome: "advance", data: { excluded: null } });
        expect((await readAttempt("linear:DOT-109:grill-me:1")).state).toBe("started");
    });
});

describe("launch: the launch kind in the record", () => {
    const GRILL: AttemptId = "linear:DOT-109:grill-me:1";
    const moved = { ...TASK, labels: ["personal", "AFK", "grill-me"] };

    beforeEach(() => {
        vi.spyOn(grillMeStage, "prerequisites").mockResolvedValue({ ok: true, context: {} });
        vi.spyOn(grillMeStage, "prompt").mockReturnValue("THE PROMPT");
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it("Run with --task: writes named true from the first write, and keeps it once started", async () => {
        const written: (boolean | null)[] = [];
        const { ctx } = setup({
            sessions: {
                create: async () => {
                    written.push((await readAttempt()).named);
                    return { ok: true, value: { id: SESSION, group: "Dotfiles" } };
                },
            },
        });

        await launchStep.run(ctx);

        expect(written).toEqual([true]);
        const final = await readAttempt();
        expect(final.state).toBe("started");
        expect(final.named).toBe(true);
        expect(final).not.toHaveProperty("outsideLoop");
    });

    it("Iteration of a task loop: writes named true", async () => {
        const { ctx } = setup({ tasks: [moved], args: TASK_LOOP });

        await launchStep.run(ctx);

        const written = await readAttempt(GRILL);
        expect(written.named).toBe(true);
        expect(written).not.toHaveProperty("outsideLoop");
    });

    it("Run without --task: writes named false, and keeps it once started", async () => {
        const { ctx } = setup({
            tasks: [moved],
            args: { task: undefined, stage: undefined },
            results: [selectResult()],
        });

        await launchStep.run(ctx);

        const final = await readAttempt(GRILL);
        expect(final.state).toBe("started");
        expect(final.named).toBe(false);
        expect(final.outsideLoop).toBe(true);
    });

    it("Iteration of the loop: writes named false", async () => {
        const { ctx } = setup({
            tasks: [moved],
            args: { task: undefined, stage: undefined, loop: true },
            results: [capacityResult({ grill: false, work: false }), selectResult()],
        });

        await launchStep.run(ctx);

        const written = await readAttempt(GRILL);
        expect(written.named).toBe(false);
        expect(written).not.toHaveProperty("outsideLoop");
    });

    it("Asked by another machine's loop: is not a run outside the loop", async () => {
        const { ctx } = setup({ tasks: [moved], args: { task: undefined, stage: undefined } });
        const dispatch = { launch: "launch-1", loopMachine: "laptop" };
        const unit = { task: { source: "linear", id: "DOT-109" }, stage: "grill-me" } as const;

        await launchStepFor(dispatch, unit).run(ctx);

        const written = await readAttempt(GRILL);
        expect(written.dispatch).toEqual(dispatch);
        expect(written).not.toHaveProperty("outsideLoop");
    });
});

describe("launch: asked by the loop of another machine", () => {
    const DISPATCH = { launch: "6f1c2f0e-3a52-4a55-9a0c-0f6f4f0b7a11", loopMachine: "laptop" };

    it("keeps the launch and the loop's machine from before the session exists", async () => {
        const written: AttemptRecord["dispatch"][] = [];
        const { ctx } = setup({
            sessions: {
                create: async () => {
                    written.push((await readAttempt()).dispatch);
                    return { ok: true, value: { id: SESSION, group: "Dotfiles" } };
                },
            },
        });

        const result = await launchStepFor(DISPATCH).run(ctx);

        expect(result.outcome).toBe("advance");
        expect(written).toEqual([DISPATCH]);
        expect(await readAttempt()).toMatchObject({ state: "started", dispatch: DISPATCH });
    });

    it("keeps nothing of the kind for a launch of this machine", async () => {
        const { ctx } = setup();

        await launchStep.run(ctx);

        expect(await readAttempt()).not.toHaveProperty("dispatch");
    });
});

describe("launch: a supplied task a task loop follows", () => {
    it("Supplied task: is not excluded as task loop, and launches", async () => {
        const dir = taskLoopDir(state, { source: "linear", id: "DOT-109" });
        expect((await acquireLoopLock(dir, process.pid)).ok).toBe(true);
        await writeLoopArgs(dir, ["--apply", "--task", "linear:DOT-109"]);
        const { ctx } = setup();

        expect(await launchStep.run(ctx)).toMatchObject({
            outcome: "advance",
            data: { excluded: null },
        });
    });
});

describe("launch: the waits of a task loop", () => {
    const kept: string[] = [];
    const ago = (minutes: number) => new Date(NOW.getTime() - minutes * 60_000);
    const MERGING = ["personal", "AFK", "ready-to-merge"];
    const MERGED = {
        number: 12,
        url: "https://example.test/pull/12",
        title: "Build",
        state: "MERGED",
    } as const;

    afterEach(async () => {
        vi.restoreAllMocks();
        await Promise.all(
            kept.splice(0).map(async (dir) => rm(dir, { recursive: true, force: true })),
        );
    });

    interface Waiting extends Setup {
        state: string;
        facts?: PullRequestFacts;
        closing?: boolean; // trackers whose DOT-109 closes and loses its labels
    }

    // `setup` over `state`, with pull requests over `facts`.
    function waiting(options: Waiting) {
        kept.push(options.state);
        const made = setup(options);
        const labels = (options.tasks as WorkTask[] | undefined)?.[0]?.labels ?? TASK.labels;
        const closing = closingTrackers(made.calls, "DOT-109", labels);
        const read = fakePullRequests(made.calls, options.facts ?? {});
        const labelling = fakeLabelPort([]).port;
        const ctx: RunContext = {
            ...made.ctx,
            io: {
                ...made.ctx.io,
                state: options.state,
                pullRequests: (directory: string): PullRequests => ({
                    ...labelling,
                    ...read(directory),
                }),
                ...(options.closing === true && { trackers: () => closing }),
            },
        };
        return { ...made, ctx };
    }

    const prCalls = (calls: readonly string[]) => calls.filter((call) => call.startsWith("pr "));

    describe("Review bots still reviewing", () => {
        const reviewing = workTask("linear", "DOT-109", ["personal", "AFK", "external-review"]);

        async function reviewState(): Promise<string> {
            const made = await stateWithWorkspace({ source: "linear", id: "DOT-109" });
            kept.push(made.workspace);
            return made.state;
        }

        it("Task loop in external-review: waits with the task waiting for review bots, and launches nothing", async () => {
            const { ctx, workspace, sessions } = waiting({
                state: await reviewState(),
                tasks: [reviewing],
                args: TASK_LOOP,
            });

            const result = await launchStep.run(ctx);

            expect(result).toMatchObject({
                outcome: "wait",
                reasons: ["linear:DOT-109 is excluded: waiting for review bots"],
                data: { waited: "excluded", excluded: { reason: "waiting-for-review-bots" } },
            });
            expect(workspace.calls).toEqual([]);
            expect(sessionCalls(sessions.calls)).toEqual([]);
        });

        it("Manual run: launches at once, and no wait reads the pull request", async () => {
            vi.spyOn(externalReviewStage, "prerequisites").mockResolvedValue({
                ok: true,
                context: {},
            });
            vi.spyOn(externalReviewStage, "prompt").mockReturnValue("review");
            const { ctx, calls } = waiting({
                state: await reviewState(),
                tasks: [reviewing],
                args: MANUAL,
            });

            const last = await launchStep.run(ctx);
            expect(last).toMatchObject({
                outcome: "advance",
                data: { stage: "external-review" },
            });
            expect(last.reasons).toHaveLength(1);
            // The advice measures the diff against the default branch; the labels then look it up.
            expect(prCalls(calls)).toEqual([
                "pr defaultBranch",
                expect.stringMatching(/^pr find /),
            ]);
        });
    });

    describe("A task in wrap-up waits on a person", () => {
        const wrapping = workTask("linear", "DOT-109", ["personal", "AFK", "wrap-up"]);
        const OWNER = { association: "OWNER" };

        async function wrapUpState(): Promise<string> {
            const made = await stateWithWorkspace({ source: "linear", id: "DOT-109" });
            kept.push(made.workspace);
            return made.state;
        }

        const asking = (finding: string) =>
            thread([
                {
                    ...comment("octocat", `Fix or defer?\n${asked(finding)}`),
                    ...OWNER,
                },
            ]);

        const asked = (finding: string) =>
            renderMarker({ kind: "decision", attempt: "linear:DOT-109:wrap-up:1", finding });

        it("Task loop waiting for replies: waits with the task waiting for your replies, and launches nothing", async () => {
            const { ctx, workspace, sessions } = waiting({
                state: await wrapUpState(),
                tasks: [wrapping],
                args: TASK_LOOP,
                facts: { threads: [asking("f1"), asking("f2")] },
            });

            const result = await launchStep.run(ctx);

            expect(result).toMatchObject({
                outcome: "wait",
                reasons: [
                    "linear:DOT-109 is excluded: waiting for your replies in 2 decision threads",
                ],
                data: { waited: "excluded", excluded: { reason: "waiting-for-replies" } },
            });
            expect(workspace.calls).toEqual([]);
            expect(sessionCalls(sessions.calls)).toEqual([]);
        });

        it("Task loop waiting for a review: waits with the task waiting for a new review, and launches nothing", async () => {
            const answered = thread([
                { ...comment("octocat", "Rename this."), ...OWNER },
                {
                    ...comment(
                        "octocat",
                        `Status: fixed in def5678\n${renderMarker({
                            kind: "resolution",
                            attempt: "linear:DOT-109:wrap-up:1",
                            finding: "f1",
                            state: "fixed",
                        })}`,
                    ),
                    ...OWNER,
                },
            ]);
            const { ctx, workspace, sessions } = waiting({
                state: await wrapUpState(),
                tasks: [wrapping],
                args: TASK_LOOP,
                facts: {
                    threads: [answered],
                    reviews: [
                        review("octocat", "Needs work.", { state: "CHANGES_REQUESTED", ...OWNER }),
                    ],
                    checkRuns: ALL_PASSED,
                },
            });

            const result = await launchStep.run(ctx);

            expect(result).toMatchObject({
                outcome: "wait",
                reasons: ["linear:DOT-109 is excluded: waiting for a new review from octocat"],
                data: { waited: "excluded", excluded: { reason: "waiting-for-review" } },
            });
            expect(workspace.calls).toEqual([]);
            expect(sessionCalls(sessions.calls)).toEqual([]);
        });

        it("Manual run: reads no pull request, as no wait is given", async () => {
            const { ctx, calls } = waiting({
                state: await wrapUpState(),
                tasks: [wrapping],
                args: MANUAL,
                facts: { threads: [asking("f1")] },
            });

            const result = await launchStep.run(ctx);

            expect(result.data.excluded).toBeNull();
            expect(result.data.waited).not.toBe("excluded");
            expect(prCalls(calls)).toEqual([]);
        });
    });

    describe("A task asked later waits", () => {
        const merging = workTask("linear", "DOT-109", MERGING);

        const laterState = async () =>
            readyToMergeState({ source: "linear", id: "DOT-109" }, { laterAt: ago(30) });

        it("Task loop within the wait: waits with the task asked later, until the wait ends", async () => {
            const { ctx, workspace } = waiting({
                state: await laterState(),
                tasks: [merging],
                args: { ...TASK_LOOP, interval: 10 },
                facts: { any: null },
            });

            expect(await launchStep.run(ctx)).toMatchObject({
                outcome: "wait",
                reasons: ["linear:DOT-109 is excluded: asked later"],
                data: {
                    waited: "excluded",
                    excluded: {
                        reason: "asked-later",
                        until: new Date(NOW.getTime() + 70 * 60_000).toISOString(),
                    },
                },
            });
            expect(workspace.calls).toEqual([]);
        });

        it("Supplied task: a manual run within the wait launches at once", async () => {
            vi.spyOn(readyToMergeStage, "prerequisites").mockResolvedValue({
                ok: true,
                context: {},
            });
            vi.spyOn(readyToMergeStage, "prompt").mockReturnValue("merge");
            const { ctx, calls } = waiting({
                state: await laterState(),
                tasks: [merging],
                args: MANUAL,
                facts: { any: null },
            });

            const last = await launchStep.run(ctx);
            expect(last).toMatchObject({
                outcome: "advance",
                data: { stage: "ready-to-merge" },
            });
            expect(last.reasons).toHaveLength(1);
            // The advice measures the diff against the default branch; no merge check reads more
            // before the labels look the pull request up.
            expect(prCalls(calls)).toEqual([
                "pr defaultBranch",
                expect.stringMatching(/^pr find /),
            ]);
        });
    });

    describe("A pull request merged by hand finishes the task", () => {
        const mergeState = async () => readyToMergeState({ source: "linear", id: "DOT-109" });

        it("Merged by hand while a task loop follows it: the task is closed and loses ready-to-merge, and no session is launched", async () => {
            const { ctx, calls, workspace, sessions } = waiting({
                state: await mergeState(),
                tasks: [workTask("linear", "DOT-109", MERGING)],
                args: TASK_LOOP,
                facts: { any: MERGED },
                closing: true,
            });

            const result = await launchStep.run(ctx);

            expect(result).toMatchObject({
                outcome: "wait",
                reasons: ["linear:DOT-109 is excluded: merged"],
                data: {
                    waited: "excluded",
                    excluded: {
                        reason: "merged",
                        detail: "pull request #12 is merged; the task is closed and no longer carries ready-to-merge",
                    },
                },
            });
            expect(calls).toContain("linear:closeTask:DOT-109");
            expect(calls).toContain("linear:removeLabel:DOT-109:ready-to-merge");
            expect(workspace.calls).toEqual([]);
            expect(sessionCalls(sessions.calls)).toEqual([]);
        });

        it("Dry run: the task loop reports it merged and writes nothing", async () => {
            const { ctx, calls } = waiting({
                state: await mergeState(),
                tasks: [workTask("linear", "DOT-109", MERGING)],
                args: { ...TASK_LOOP, apply: false },
                facts: { any: MERGED },
                closing: true,
            });

            expect(await launchStep.run(ctx)).toMatchObject({
                outcome: "wait",
                data: { excluded: { reason: "merged" } },
            });
            expect(calls.filter((call) => /^linear:(?:close|remove)/.test(call))).toEqual([]);
        });

        it("Finish left to do: a closed task that still carries ready-to-merge is finished", async () => {
            const { ctx, calls, sessions } = waiting({
                state: await mergeState(),
                tasks: [{ ...workTask("linear", "DOT-109", MERGING), closed: true }],
                args: TASK_LOOP,
                facts: { any: MERGED },
                closing: true,
            });

            expect(await launchStep.run(ctx)).toMatchObject({
                outcome: "wait",
                reasons: ["linear:DOT-109 is excluded: merged"],
                data: { waited: "excluded", excluded: { reason: "merged" } },
            });
            expect(calls).toContain("linear:removeLabel:DOT-109:ready-to-merge");
            expect(sessionCalls(sessions.calls)).toEqual([]);
        });

        it("A closed task not merged by hand is not an open task", async () => {
            const { ctx } = waiting({
                state: await mergeState(),
                tasks: [{ ...workTask("linear", "DOT-109", MERGING), closed: true }],
                args: TASK_LOOP,
                facts: { any: null },
            });

            expect(await launchStep.run(ctx)).toMatchObject({
                outcome: "wait",
                reasons: ["linear:DOT-109 is not an open task"],
                data: { waited: "not-open", excluded: null },
            });
        });

        it("A closed task an attempt still holds is not an open task, and its pull request is not read", async () => {
            const held = await mergeState();
            await writeRecord(held, record());
            const { ctx, calls } = waiting({
                state: held,
                tasks: [{ ...workTask("linear", "DOT-109", MERGING), closed: true }],
                args: TASK_LOOP,
                facts: { any: MERGED },
                closing: true,
            });

            expect(await launchStep.run(ctx)).toMatchObject({
                outcome: "wait",
                data: { waited: "not-open" },
            });
            expect(prCalls(calls)).toEqual([]);
            expect(calls.filter((call) => /^linear:(?:close|remove)/.test(call))).toEqual([]);
        });

        it("A closed task without ready-to-merge is not an open task, and its pull request is not read", async () => {
            const { ctx, calls } = waiting({
                state: await mergeState(),
                tasks: [
                    {
                        ...workTask("linear", "DOT-109", ["personal", "AFK", "implement"]),
                        closed: true,
                    },
                ],
                args: TASK_LOOP,
                facts: { any: MERGED },
            });

            expect(await launchStep.run(ctx)).toMatchObject({
                outcome: "wait",
                reasons: ["linear:DOT-109 is not an open task"],
                data: { waited: "not-open" },
            });
            expect(prCalls(calls)).toEqual([]);
        });

        it("Manual run: a task merged by hand is launched at once, and nothing is finished", async () => {
            vi.spyOn(readyToMergeStage, "prerequisites").mockResolvedValue({
                ok: true,
                context: {},
            });
            vi.spyOn(readyToMergeStage, "prompt").mockReturnValue("merge");
            const { ctx, calls } = waiting({
                state: await mergeState(),
                tasks: [workTask("linear", "DOT-109", MERGING)],
                args: MANUAL,
                facts: { any: MERGED },
            });

            expect(await launchStep.run(ctx)).toMatchObject({
                outcome: "advance",
                data: { stage: "ready-to-merge" },
            });
            expect(calls.filter((call) => /^linear:(?:close|remove)/.test(call))).toEqual([]);
        });

        it("Manual run: a closed task is not an open task, as before", async () => {
            const { ctx, calls } = waiting({
                state: await mergeState(),
                tasks: [{ ...workTask("linear", "DOT-109", MERGING), closed: true }],
                args: MANUAL,
                facts: { any: MERGED },
                closing: true,
            });

            expect(await launchStep.run(ctx)).toMatchObject({
                outcome: "wait",
                reasons: ["linear:DOT-109 is not an open task"],
            });
            expect(prCalls(calls)).toEqual([]);
        });
    });

    it("is not evaluable in a task loop when the attempt records cannot be read", async () => {
        const broken = temporaryState();
        const brokenDir = join(broken, "attempts", "beads", "broken", "implement", "1");
        mkdirSync(brokenDir, { recursive: true });
        writeFileSync(join(brokenDir, "record.json"), "{");
        const { ctx, calls } = waiting({
            state: broken,
            tasks: [workTask("linear", "DOT-109", MERGING)],
            args: TASK_LOOP,
        });

        const result = await launchStep.run(ctx);

        expect(result.outcome).toBe("not-evaluable");
        expect(result.reasons[0]).toContain("record.json");
        expect(result.data).not.toHaveProperty("waited");
        expect(prCalls(calls)).toEqual([]);
    });
});

// Spec work-selection, "A named launch ignores no-loop", and label-contract, "Who sets the no-loop
// label".
describe("launch: a task that carries no-loop", () => {
    const labelled = (...labels: string[]) => ({ ...TASK, labels: [...labels, "no-loop"] });
    const PROPOSAL = ["personal", "HITL", "proposal"];

    beforeEach(() => {
        vi.spyOn(proposalStage, "prerequisites").mockResolvedValue({ ok: true, context: {} });
        vi.spyOn(proposalStage, "prompt").mockReturnValue("THE PROMPT");
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it("Supplied task that carries no-loop: launches its proposal stage, and never adds or removes the label", async () => {
        const {
            ctx,
            calls,
            trackers: tracked,
        } = setup({
            tasks: [labelled(...PROPOSAL)],
            args: MANUAL,
        });

        expect(await launchStep.run(ctx)).toMatchObject({
            outcome: "advance",
            data: { input: "supplied", stage: "proposal", excluded: null },
        });
        expect((await readAttempt("linear:DOT-109:proposal:1")).state).toBe("started");
        const read = await tracked.linear.readTask("DOT-109");
        expect(read.ok && read.value.labels).toContain("no-loop");
        expect(
            calls.filter((call) => /^linear:(?:add|remove)Label:DOT-109:no-loop/.test(call)),
        ).toEqual([]);
    });

    it("Supplied task that carries no-loop and taken: waits, naming the exclusion taken", async () => {
        const { ctx, sessions } = setup({ tasks: [labelled(...PROPOSAL, "taken")], args: MANUAL });

        expect(await launchStep.run(ctx)).toMatchObject({
            outcome: "wait",
            reasons: ["linear:DOT-109 is excluded: taken"],
            data: { waited: "excluded", excluded: { reason: "taken" } },
        });
        expect(sessionCalls(sessions.calls)).toEqual([]);
    });

    it("Supplied task that carries no-loop and triage-me: waits, naming the exclusion triage-me", async () => {
        const { ctx, sessions } = setup({
            tasks: [labelled("personal", "grill-me", "triage-me")],
            args: MANUAL,
        });

        expect(await launchStep.run(ctx)).toMatchObject({
            outcome: "wait",
            reasons: ["linear:DOT-109 is excluded: triage-me"],
            data: { waited: "excluded", excluded: { reason: "triage-me" } },
        });
        expect(sessionCalls(sessions.calls)).toEqual([]);
    });

    it("Label added after selection: waits, naming the exclusion no-loop, and launches nothing", async () => {
        const { ctx, workspace, sessions } = setup({
            ...SELECTED_PATH,
            tasks: [labelled(...PROPOSAL)],
            results: [selectResult({ stage: "proposal" })],
        });

        expect(await launchStep.run(ctx)).toMatchObject({
            outcome: "wait",
            reasons: ["linear:DOT-109 is excluded: no-loop"],
            data: { input: "selected", waited: "excluded", excluded: { reason: "no-loop" } },
        });
        expect(workspace.calls).toEqual([]);
        expect(sessionCalls(sessions.calls)).toEqual([]);
        expect(await readdir(state)).toEqual([]);
    });

    it("A task loop's pass is a named launch: launches although the task carries no-loop", async () => {
        const { ctx } = setup({ tasks: [labelled(...PROPOSAL)], args: TASK_LOOP });

        expect(await launchStep.run(ctx)).toMatchObject({
            outcome: "advance",
            data: { input: "supplied", excluded: null },
        });
    });
});
