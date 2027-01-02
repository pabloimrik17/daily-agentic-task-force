import { mkdirSync, mkdtempSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { vi } from "vitest";

import type { RunArgs } from "../args.ts";
import type { AutonomousConfig, ConfigLoad, Source } from "../config.ts";
import type { AttemptRecord, TaskRef } from "../attempts/record.ts";
import { attemptDir, writeRecord } from "../attempts/state.ts";
import { record as attemptRecord, tempState as temporaryState } from "../attempts/test-fixtures.ts";
import type { BeadsPullFailure } from "../beads-pull/result.ts";
import { beadsPull } from "../beads-pull/test-fixtures.ts";
import type { TextTrustReaderFactory } from "../context/types.ts";
import type { Exec } from "../exec.ts";
import { config, task, trackers, triageContext } from "../label-triage/test-fixtures.ts";
import type { Trackers } from "../label-triage/trackers/tracker.ts";
import { fakeLabels, labelOperations, type FakeLabels } from "../transition/test-fixtures.ts";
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
    remove: () => Promise<void>;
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
                [root, state].map(async (dir) => rm(dir, { recursive: true, force: true })),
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

// A reader over an in-memory listing, logging each call to `calls`. `tasks` as a
// string makes list fail with it.
export function fakeReader(
    source: Source,
    tasks: WorkTask[] | string,
    calls: string[],
    options: ReaderOptions = {},
): WorkReader {
    return {
        source,
        list: async () => {
            calls.push(`${source}:list`);
            return Promise.resolve(
                typeof tasks === "string"
                    ? { ok: false, error: tasks }
                    : { ok: true, value: tasks },
            );
        },
        details: async (listed) => {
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
): WorkReader {
    return fakeReader(
        source,
        typeof tasks === "string" ? tasks : tasks.map(located),
        calls,
        options,
    );
}

// `chezmoi data` printing `data` as JSON, or failing with `data` when it is a string.
export function fakeChezmoi(data: Record<string, unknown> | string, calls: string[]): Exec {
    return async (args) => {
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
    const exec = async (request: SelectionRequest) => {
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
    labels?: FakeLabels; // the pull request's labels, and its repository's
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
    const answer = async <T>(call: string, value: Result<T>): Promise<Result<T>> => {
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
        find: async (branch) =>
            answer(
                `pr find ${branch}`,
                typeof found === "string"
                    ? { ok: false, error: found }
                    : { ok: true, value: found },
            ),
        findAny: async (branch) => answer(`pr findAny ${branch}`, anyOf(facts.any, found)),
        state: async (number) =>
            answer(
                `pr state ${number}`,
                failed(
                    "state",
                    prState({
                        draft,
                        readyAt,
                        head: { sha: HEAD, committedAt: COMMITTED },
                        ...(facts.mergeState !== undefined && {
                            mergeStateStatus: facts.mergeState,
                        }),
                    }),
                ),
            ),
        ready: async (number) => {
            if (facts.readyError !== undefined) {
                return answer(`pr ready ${number}`, { ok: false, error: facts.readyError });
            }
            draft = false;
            readyAt = NOW.toISOString();
            return answer(`pr ready ${number}`, { ok: true, value: undefined });
        },
        checkRuns: async (sha) =>
            answer(`pr checkRuns ${sha}`, failed("checkRuns", facts.checkRuns ?? [])),
        checkSuites: async (sha) => answer(`pr checkSuites ${sha}`, { ok: true, value: [] }),
        threads: async (number) =>
            answer(`pr threads ${number}`, failed("threads", facts.threads ?? [])),
        reviews: async (number) =>
            answer(`pr reviews ${number}`, failed("reviews", facts.reviews ?? [])),
        defaultBranch: async () => answer("pr defaultBranch", { ok: true, value: "main" }),
        ...labelOperations(facts.labels ?? fakeLabels()),
    };
    return () => port as PullRequests;
}

// A run context for the select step. Every reader, chezmoi and tracker call goes
// to `calls`; the trackers are there only to show that the step never uses them.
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
    textTrust?: TextTrustReaderFactory;
}): RunContext {
    const base = triageContext({
        trackers: options.trackers ?? trackers(options.calls, {}),
        ...configOf(options.config, options.workspace),
        ...(options.args !== undefined && { args: options.args }),
        ...(options.textTrust !== undefined && { textTrust: options.textTrust }),
    });
    return {
        ...base,
        results: options.results ?? [],
        io: {
            ...base.io,
            ...(options.workspace !== undefined && inertStageReaders(options.workspace)),
            chezmoi: options.chezmoi ?? fakeChezmoi({ machineType: "personal" }, options.calls),
            work: () => {
                options.calls.push("work");
                return options.readers;
            },
            selection:
                options.selection ??
                fakeSelection(() => ({ ok: false, error: "selection was not expected" })),
            ...(options.pullRequests !== undefined && { pullRequests: options.pullRequests }),
            ...(options.state !== undefined && { state: options.state }),
            ...(options.git !== undefined && { git: options.git }),
        },
    };
}

// A state directory holding one completed ready-to-merge attempt of the task, whose workspace is
// `path`. With `laterAt` the attempt's directory holds the answer `later`, given then.
export async function readyToMergeState(
    ref: TaskRef,
    options: { laterAt?: Date; path?: string; stage?: AttemptRecord["stage"] } = {},
): Promise<string> {
    const state = temporaryState();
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

export const failedPull = (kind: BeadsPullFailure["kind"] = "pull"): StepResult =>
    beadsPull({ result: "failed", kind, error: "bd dolt pull: timed out" });

// Its task really closes and loses its label; each write is logged as `<source>:<method>:<id>`.
export function closingTrackers(
    calls: string[],
    id: string,
    labels: string[],
    source: Source = "linear",
): Trackers {
    const state = { closed: false, labels: [...labels] };
    const base = trackers(calls, { [source]: [task(source, id, labels)] });
    return {
        ...base,
        [source]: {
            ...base[source],
            readTask: async () =>
                Promise.resolve({
                    ok: true,
                    value: task(source, id, state.labels, { closed: state.closed }),
                }),
            closeTask: async () => {
                calls.push(`${source}:closeTask:${id}`);
                state.closed = true;
                return Promise.resolve({ ok: true, value: undefined });
            },
            removeLabel: async (_id: string, label: string) => {
                calls.push(`${source}:removeLabel:${id}:${label}`);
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
    const unread = async () =>
        Promise.reject(new Error("select's mocked prerequisites read nothing"));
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
