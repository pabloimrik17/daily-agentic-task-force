import { mkdirSync, mkdtempSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { vi } from "vitest";

import type { RunArgs } from "../args.ts";
import type { AutonomousConfig, ConfigLoad, Source } from "../config.ts";
import { type AttemptRecord, type TaskRef } from "../attempts/record.ts";
import { attemptDir, listRecords, writeRecord } from "../attempts/state.ts";
import { record as attemptRecord, tempState } from "../attempts/test-fixtures.ts";
import type { Exec } from "../exec.ts";
import { config, task, trackers, triageContext } from "../label-triage/test-fixtures.ts";
import type { Trackers } from "../label-triage/trackers/tracker.ts";
import { writeTransitioned } from "../transition/transitioned.ts";
import type {
    CheckRun,
    PullRequest,
    PullRequestLifecycle,
    PullRequests,
    PullRequestsFactory,
    Review,
    ReviewThread,
} from "../pull-request/port.ts";
import { NOW } from "../quota-gate/test-fixtures.ts";
import type { Result } from "../result.ts";
import { HEAD, prState } from "../review-bots/test-fixtures.ts";
import type { RunContext, StepResult } from "../runner.ts";
import { STAGES } from "../stages/registry.ts";
import { branchesOf, gitWithBranches } from "../workspace/branch-fixtures.ts";
import { type LocateTask, taskLocator } from "./task-branch.ts";
import type { Candidate, SelectionExec, SelectionRequest, WorkReader, WorkTask } from "./types.ts";

export function workTask(
    source: Source = "linear",
    id = "TEST-1",
    labels: string[] = ["personal", "grill-me"],
    overrides: Partial<WorkTask> = {},
): WorkTask {
    return {
        ...task(source, id, labels),
        priority: "High",
        blocks: [],
        blockedBy: [],
        children: [],
        childCount: 0,
        project: null,
        repository: null,
        bug: false,
        ...overrides,
    };
}

export const REPOSITORY = "repo";

// Gives the task the signal its source infers the repository from.
function located(listed: WorkTask): WorkTask {
    if (listed.source === "linear") {
        return { ...listed, project: REPOSITORY };
    }
    if (listed.source === "github") {
        return { ...listed, repository: `owner/${REPOSITORY}` };
    }
    return { ...listed, labels: [...listed.labels, REPOSITORY] };
}

export interface SelectWorkspace {
    root: string;
    state: string;
    remove(): Promise<void>;
}

export function selectWorkspace(): SelectWorkspace {
    const root = mkdtempSync(join(tmpdir(), "select-root-"));
    const state = mkdtempSync(join(tmpdir(), "select-state-"));
    mkdirSync(join(root, REPOSITORY, ".git"), { recursive: true });
    mkdirSync(join(root, REPOSITORY, "openspec"));
    return {
        root,
        state,
        remove: async () => {
            await Promise.all(
                [root, state].map((dir) => rm(dir, { recursive: true, force: true })),
            );
        },
    };
}

// The caller restores the mocks.
export function holdPrerequisites(): void {
    for (const stage of STAGES.values()) {
        vi.spyOn(stage, "prerequisites").mockResolvedValue({ ok: true, context: {} });
    }
}

export function candidate(overrides: Partial<Candidate> = {}): Candidate {
    return {
        task: workTask(),
        scope: "personal",
        autonomy: null,
        stage: "grill-me",
        ...overrides,
    };
}

interface ReaderOptions {
    details?: Record<string, Partial<WorkTask>>; // what details fills in, by task id
    detailErrors?: Record<string, string>;
}

// Its tasks can be told without a logged call.
interface FakeReader extends WorkReader {
    tasks: readonly WorkTask[];
}

// A reader over an in-memory listing, logging each call to `calls`. `tasks` as a
// string makes list fail with it.
export function fakeReader(
    source: Source,
    tasks: WorkTask[] | string,
    calls: string[],
    options: ReaderOptions = {},
): FakeReader {
    return {
        source,
        tasks: typeof tasks === "string" ? [] : tasks,
        list: () => {
            calls.push(`${source}:list`);
            return Promise.resolve(
                typeof tasks === "string"
                    ? { ok: false, error: tasks }
                    : { ok: true, value: tasks },
            );
        },
        details: (listed) => {
            calls.push(`${source}:detail:${listed.map((task) => task.id).join(",")}`);
            const error = listed
                .map((task) => options.detailErrors?.[task.id])
                .find((found) => found !== undefined);
            return Promise.resolve(
                error === undefined
                    ? {
                          ok: true,
                          value: listed.map((task) => ({ ...task, ...options.details?.[task.id] })),
                      }
                    : { ok: false, error },
            );
        },
    };
}

export function locatedReader(
    source: Source,
    tasks: WorkTask[] | string,
    calls: string[],
    options: ReaderOptions = {},
): FakeReader {
    return fakeReader(
        source,
        typeof tasks === "string" ? tasks : tasks.map(located),
        calls,
        options,
    );
}

// `chezmoi data` printing `data` as JSON, or failing with `data` when it is a string.
export function fakeChezmoi(data: Record<string, unknown> | string, calls: string[]): Exec {
    return (args) => {
        calls.push(`chezmoi ${args.join(" ")}`);
        return Promise.resolve(
            typeof data === "string"
                ? { ok: false, error: data }
                : { ok: true, stdout: JSON.stringify(data) },
        );
    };
}

export function fakeSelection(
    answer: (request: SelectionRequest) => Awaited<ReturnType<SelectionExec>>,
): SelectionExec & { requests: SelectionRequest[] } {
    const requests: SelectionRequest[] = [];
    const exec = (request: SelectionRequest) => {
        requests.push(request);
        return Promise.resolve(answer(request));
    };
    return Object.assign(exec, { requests });
}

const PULL_REQUEST: PullRequest = {
    number: 12,
    url: "https://example.test/pull/12",
    title: "Build the feature",
};

// Eight minutes before the run: a review bot with no check run has 2 of its 10 minutes left.
const COMMITTED = new Date(NOW.getTime() - 8 * 60_000).toISOString();

export interface PullRequestFacts {
    found?: PullRequest | null | string; // what find answers; a string makes it fail with it
    any?: (PullRequest & { state: PullRequestLifecycle }) | null | string; // what findAny answers; absent, the open one of `found`
    draft?: boolean;
    readyError?: string;
    checkRuns?: CheckRun[];
    threads?: ReviewThread[];
    reviews?: Review[];
    mergeState?: string; // the merge state GitHub reports; CLEAN when absent
    failing?: Partial<Record<"threads" | "reviews" | "state" | "checkRuns", string>>; // reads that fail with it
}

function anyOf(
    any: PullRequestFacts["any"],
    found: PullRequest | null | string,
): Result<(PullRequest & { state: PullRequestLifecycle }) | null> {
    const chosen = any === undefined ? found : any;
    if (typeof chosen === "string") {
        return { ok: false, error: chosen };
    }
    if (chosen === null) {
        return { ok: true, value: null };
    }
    const state = (chosen as { state?: PullRequestLifecycle }).state ?? "OPEN";
    return { ok: true, value: { ...chosen, state } };
}

// Pull requests over `facts`, logging each call to `calls` as "pr <method> <argument>". Marking a
// draft ready takes effect at the run's time, as GitHub's ReadyForReviewEvent would.
export function fakePullRequests(
    calls: string[],
    facts: PullRequestFacts = {},
): PullRequestsFactory {
    let draft = facts.draft ?? false;
    let readyAt: string | null = null;
    const answer = <T>(call: string, value: Result<T>): Promise<Result<T>> => {
        calls.push(call);
        return Promise.resolve(value);
    };
    const failed = <T>(
        read: keyof NonNullable<PullRequestFacts["failing"]>,
        value: T,
    ): Result<T> => {
        const error = facts.failing?.[read];
        return error === undefined ? { ok: true, value } : { ok: false, error };
    };
    const found = facts.found === undefined ? PULL_REQUEST : facts.found;
    const port: Partial<PullRequests> = {
        find: (branch) =>
            answer(
                `pr find ${branch}`,
                typeof found === "string"
                    ? { ok: false, error: found }
                    : { ok: true, value: found },
            ),
        findAny: (branch) => answer(`pr findAny ${branch}`, anyOf(facts.any, found)),
        state: (number) =>
            answer(
                `pr state ${number}`,
                failed(
                    "state",
                    prState({
                        draft,
                        readyAt,
                        head: { sha: HEAD, committedAt: COMMITTED },
                        ...(facts.mergeState === undefined
                            ? {}
                            : { mergeStateStatus: facts.mergeState }),
                    }),
                ),
            ),
        ready: (number) => {
            if (facts.readyError !== undefined) {
                return answer(`pr ready ${number}`, { ok: false, error: facts.readyError });
            }
            draft = false;
            readyAt = NOW.toISOString();
            return answer(`pr ready ${number}`, { ok: true, value: undefined });
        },
        checkRuns: (sha) =>
            answer(`pr checkRuns ${sha}`, failed("checkRuns", facts.checkRuns ?? [])),
        checkSuites: (sha) => answer(`pr checkSuites ${sha}`, { ok: true, value: [] }),
        threads: (number) => answer(`pr threads ${number}`, failed("threads", facts.threads ?? [])),
        reviews: (number) => answer(`pr reviews ${number}`, failed("reviews", facts.reviews ?? [])),
        defaultBranch: () => answer("pr defaultBranch", { ok: true, value: "main" }),
    };
    return () => port as PullRequests;
}

// Where the attempt records in `state` say a task is. One with no record there fails the test.
export async function recordedLocator(state: string): Promise<LocateTask> {
    const unexpected = () => Promise.reject(new Error("the task has an attempt record"));
    const records = await listRecords(state);
    return taskLocator({ git: unexpected, records, repositories: unexpected, fetch: unexpected });
}

const tasksOf = (reader: WorkReader) => (reader as Partial<FakeReader>).tasks ?? [];

// A run context for the select step. Every reader, chezmoi and tracker call goes
// to `calls`; the trackers are there only to show that the step never uses them. Every task has its
// branch, on this machine and on GitHub.
export function selectContext(options: {
    calls: string[];
    readers: WorkReader[];
    chezmoi?: Exec;
    selection?: SelectionExec;
    config?: ConfigLoad | AutonomousConfig;
    results?: StepResult[];
    args?: Partial<RunArgs>;
    workspace?: SelectWorkspace;
    pullRequests?: PullRequestsFactory;
    state?: string; // wins over the workspace's
    git?: Exec;
    trackers?: Trackers;
}): RunContext {
    const base = triageContext({
        trackers: options.trackers ?? trackers(options.calls, {}),
        ...configOf(options.config, options.workspace),
        ...(options.args === undefined ? {} : { args: options.args }),
    });
    const state = options.state ?? options.workspace?.state;
    const branches = () => branchesOf(options.readers.flatMap(tasksOf), state);
    return {
        ...base,
        results: options.results ?? [],
        io: {
            ...base.io,
            ...(options.workspace === undefined ? {} : inertStageReaders(options.workspace)),
            chezmoi: options.chezmoi ?? fakeChezmoi({ machineType: "personal" }, options.calls),
            work: () => {
                options.calls.push("work");
                return options.readers;
            },
            selection:
                options.selection ??
                fakeSelection(() => ({ ok: false, error: "selection was not expected" })),
            ...(options.pullRequests === undefined ? {} : { pullRequests: options.pullRequests }),
            ...(options.state === undefined ? {} : { state: options.state }),
            git: gitWithBranches(branches, options.git ?? base.io.git),
        },
    };
}

// A state directory holding one completed ready-to-merge attempt of the task, whose workspace is
// `path`. With `laterAt` the attempt's directory holds the answer `later`, given then.
export async function readyToMergeState(
    ref: TaskRef,
    options: { laterAt?: Date; path?: string; stage?: AttemptRecord["stage"] } = {},
): Promise<string> {
    const state = tempState();
    const stage = options.stage ?? "ready-to-merge";
    const id = `${ref.source}:${ref.id}:${stage}:1` as const;
    const base = attemptRecord();
    await writeRecord(
        state,
        attemptRecord({
            id,
            task: { ...ref, title: "Task" },
            stage,
            attempt: 1,
            state: "completed",
            workspace: { ...base.workspace, path: options.path ?? base.workspace.path },
        }),
    );
    if (options.laterAt !== undefined) {
        await writeTransitioned(attemptDir(state, id), ["later"], options.laterAt, "human");
    }
    return state;
}

// Trackers whose linear task really closes and loses its label, as a tracker does, logging each
// write as `linear:<method>:<id>`.
export function closingTrackers(calls: string[], id: string, labels: string[]): Trackers {
    const state = { closed: false, labels: [...labels] };
    const base = trackers(calls, { linear: [task("linear", id, labels)] });
    return {
        ...base,
        linear: {
            ...base.linear,
            readTask: () =>
                Promise.resolve({
                    ok: true,
                    value: task("linear", id, state.labels, { closed: state.closed }),
                }),
            closeTask: () => {
                calls.push(`linear:closeTask:${id}`);
                state.closed = true;
                return Promise.resolve({ ok: true, value: undefined });
            },
            removeLabel: (_id, label) => {
                calls.push(`linear:removeLabel:${id}:${label}`);
                state.labels = state.labels.filter((name) => name !== label);
                return Promise.resolve({ ok: true, value: undefined });
            },
        },
    };
}

function configOf(
    given: ConfigLoad | AutonomousConfig | undefined,
    workspace: SelectWorkspace | undefined,
): { config?: ConfigLoad | AutonomousConfig } {
    if (workspace === undefined) {
        return given === undefined ? {} : { config: given };
    }
    const settings = given ?? config();
    return "schema" in settings
        ? { config: { ...settings, workspace: { root: workspace.root } } }
        : { config: settings };
}

// A stage environment needs these readers; with the prerequisites mocked, none is read.
function inertStageReaders({ state }: SelectWorkspace): Partial<RunContext["io"]> {
    const unread = () => Promise.reject(new Error("select's mocked prerequisites read nothing"));
    const reader = (source: Source) => ({ source, read: unread });
    return {
        state,
        context: () => ({
            beads: reader("beads"),
            github: reader("github"),
            linear: reader("linear"),
        }),
        pullRequests: () =>
            new Proxy({} as ReturnType<RunContext["io"]["pullRequests"]>, { get: () => unread }),
    };
}
