import { parseArgs, type RunArgs } from "../args.ts";
import {
    CONFIG_SCHEMA,
    shippedAdvice,
    shippedReview,
    type AutonomousConfig,
    type ConfigLoad,
    type Source,
} from "../config.ts";
import type { TextTrustReaderFactory } from "../context/types.ts";
import { NOW } from "../quota-gate/test-fixtures.ts";
import type { RunContext } from "../runner.ts";
import { fakeTextTrust } from "../trust-fixtures.ts";
import type { JudgementExec, JudgementRequest } from "./judgement.ts";
import type {
    ReadTask,
    Tracker,
    TrackerLabel,
    TrackerResult,
    Trackers,
    TrackerTask,
} from "./trackers/tracker.ts";

export function config(): AutonomousConfig {
    return {
        schema: CONFIG_SCHEMA,
        hosts: [],
        sources: {
            linear: { enabled: true, scope: "personal" },
            beads: { enabled: true, directory: "/repo", aliases: { work: ["nazaries"] } },
            github: { enabled: true, repos: ["owner/repo"] },
        },
        judgement: {
            model: "claude-sonnet-5",
            effort: "medium",
            threshold: 0.95,
            cap: 25,
            batch: 20,
        },
        selection: { model: "sonnet", effort: "high" },
        obsolescence: { fullJudgementAfterDays: 30 },
        sessions: { tool: "claude", manager: "aoe", profile: null, binary: null },
        workspace: { root: "/home/me/WebstormProjects" },
        naming: { model: "haiku", effort: "low" },
        runner: { grills: 1, parallel: 2, merges: 2, intervalMinutes: 10, updateCheckMinutes: 60 },
        review: shippedReview(),
        advice: shippedAdvice(),
        teammates: { codex: { mode: "auto", minWeeklyRemainingPercent: 20 } },
        merge: { method: "squash", askAgainIterations: 10 },
    };
}

export function task(
    source: Source,
    id: string,
    labels: string[],
    overrides: Partial<ReadTask> = {},
): ReadTask {
    return {
        source,
        id,
        title: `Task ${id}`,
        description: source === "linear" ? null : `About ${id}`,
        labels,
        status: "open",
        updatedAt: "2026-09-20T10:00:00Z",
        closed: false,
        bug: false,
        ...overrides,
    };
}

export const inertDocumentMethods: Pick<
    Tracker,
    "updateDescription" | "addComment" | "readComments" | "closeTask" | "cancelTask"
> = {
    closeTask: async () => Promise.resolve({ ok: true, value: undefined }),
    cancelTask: async () => Promise.resolve({ ok: true, value: undefined }),
    updateDescription: async () => Promise.resolve({ ok: true, value: undefined }),
    addComment: async () => Promise.resolve({ ok: true, value: undefined }),
    readComments: async () => Promise.resolve({ ok: true, value: [] }),
};

export const inertStateMethods: Pick<
    Tracker,
    "listStateScopes" | "readStates" | "writeState" | "readGitAutomation"
> = {
    listStateScopes: async () => Promise.resolve({ ok: true, value: [] }),
    readStates: async () => Promise.resolve({ ok: true, value: [] }),
    writeState: async () => Promise.resolve({ ok: true, value: undefined }),
    readGitAutomation: async () => Promise.resolve({ ok: true, value: [] }),
};

interface FakeOptions {
    descriptions?: Record<string, string>; // what readTask fills in for a task listed without one
    readErrors?: Record<string, string>;
    addLabelError?: string;
    addLabelErrors?: Record<string, string>; // per label, for a write cut short after its first label
    dropsOnAdd?: string; // a label every addLabel loses, as a tracker replacing labels would
    createsLabels?: boolean; // true makes the triage check its labels before writing (default false)
    labels?: TrackerLabel[] | string; // what listLabels returns; a string makes it fail with it
}

// A tracker over an in-memory listing: addLabel really adds, so readTask reads
// the write back. `tasks` as a string makes listTasks fail with it.
function fakeTracker(
    source: Source,
    tasks: TrackerTask[] | string,
    calls: string[],
    options: FakeOptions = {},
): Tracker {
    const labels = new Map(
        typeof tasks === "string" ? [] : tasks.map((t) => [t.id, [...t.labels]]),
    );
    const find = (id: string) =>
        typeof tasks === "string" ? undefined : tasks.find((t) => t.id === id);
    return {
        source,
        labelScopes: [],
        createsLabels: options.createsLabels ?? false,
        listTasks: async () => {
            calls.push(`${source}:listTasks`);
            return Promise.resolve(
                typeof tasks === "string"
                    ? { ok: false, error: tasks }
                    : { ok: true, value: tasks },
            );
        },
        readTask: async (id) => {
            calls.push(`${source}:readTask:${id}`);
            const listed = find(id);
            const error = options.readErrors?.[id];
            if (error !== undefined || listed === undefined) {
                return Promise.resolve({ ok: false, error: error ?? `${id} not found` });
            }
            const description = options.descriptions?.[id] ?? listed.description;
            return Promise.resolve({
                ok: true,
                value: { bug: false, ...listed, description, labels: labels.get(id) ?? [] },
            });
        },
        addLabel: async (id, label) => {
            calls.push(`${source}:addLabel:${id}:${label}`);
            const error = options.addLabelErrors?.[label] ?? options.addLabelError;
            if (error !== undefined) {
                return Promise.resolve({ ok: false, error });
            }
            const kept = (labels.get(id) ?? []).filter((name) => name !== options.dropsOnAdd);
            labels.set(id, [...kept, label]);
            return Promise.resolve({ ok: true, value: undefined });
        },
        removeLabel: async (id, label) => {
            calls.push(`${source}:removeLabel:${id}:${label}`);
            labels.set(
                id,
                (labels.get(id) ?? []).filter((name) => name !== label),
            );
            return Promise.resolve({ ok: true, value: undefined });
        },
        listLabels: async () => {
            calls.push(`${source}:listLabels`);
            const listed = options.labels ?? [];
            return Promise.resolve(
                typeof listed === "string"
                    ? { ok: false, error: listed }
                    : { ok: true, value: listed },
            );
        },
        createLabel: async (): Promise<TrackerResult<void>> =>
            Promise.reject(new Error("the triage never creates labels")),
        recolourLabel: async () =>
            Promise.resolve({ ok: false, error: "Beads has no label colours" }),
        ...inertDocumentMethods,
        ...inertStateMethods,
        writeState: async (id, state) => {
            calls.push(`${source}:writeState:${id}:${state}`);
            return Promise.resolve({ ok: true, value: undefined });
        },
    };
}

export function trackers(
    calls: string[],
    listings: Partial<Record<Source, TrackerTask[] | string>>,
    options: Partial<Record<Source, FakeOptions>> = {},
): Trackers {
    const of = (source: Source) =>
        fakeTracker(source, listings[source] ?? [], calls, options[source]);
    return { beads: of("beads"), github: of("github"), linear: of("linear") };
}

export function fakeJudgement(
    answer: (request: JudgementRequest) => Awaited<ReturnType<JudgementExec>>,
): JudgementExec & { requests: JudgementRequest[] } {
    const requests: JudgementRequest[] = [];
    const exec = async (request: JudgementRequest) => {
        requests.push(request);
        return Promise.resolve(answer(request));
    };
    return Object.assign(exec, { requests });
}

const noJudgement = () => fakeJudgement(() => ({ ok: false, error: "judgement was not expected" }));

// The arguments of a run given no flag, as the parser builds them.
function defaultArgs(): RunArgs {
    const parsed = parseArgs([]);
    if (!parsed.ok) {
        throw new Error(parsed.error);
    }
    return parsed.args;
}

export function triageContext(options: {
    config?: ConfigLoad | AutonomousConfig;
    trackers: Trackers;
    judgement?: JudgementExec;
    args?: Partial<RunArgs>;
    textTrust?: TextTrustReaderFactory;
}): RunContext {
    const given = options.config ?? config();
    const load: ConfigLoad =
        "schema" in given
            ? {
                  ok: true,
                  path: "/home/me/.config/autonomous/config.json",
                  config: given,
                  defaulted: [],
              }
            : given;
    return {
        args: { ...defaultArgs(), ...options.args },
        now: NOW,
        config: load,
        results: [],
        io: {
            quota: {
                read: async () => Promise.reject(new Error("the triage never reads the quota")),
            },
            login: async () => Promise.reject(new Error("the triage never reads the login")),
            trackers: () => options.trackers,
            judgement: options.judgement ?? noJudgement(),
            chezmoi: async () => Promise.reject(new Error("the triage never reads chezmoi")),
            work: () => {
                throw new Error("the triage never reads work");
            },
            selection: async () => Promise.reject(new Error("the triage never selects")),
            sessions: () => {
                throw new Error("the triage never opens sessions");
            },
            workspace: () => {
                throw new Error("the triage never prepares workspaces");
            },
            naming: async () => Promise.reject(new Error("the triage never names sessions")),
            advice: async () => Promise.reject(new Error("the triage never advises sessions")),
            context: () => {
                throw new Error("the triage never reads context");
            },
            textTrust: options.textTrust ?? fakeTextTrust,
            pullRequests: () => {
                throw new Error("the triage never opens pull requests");
            },
            openspec: async () => Promise.reject(new Error("the triage never runs openspec")),
            git: async () => Promise.reject(new Error("the triage never runs git")),
            state: "/unused/state",
            home: "/unused/home",
        },
    };
}
