import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { COLOURS } from "../label-contract/contract.ts";
import type { PullRequests } from "../pull-request/port.ts";
import type { Result } from "../result.ts";
import type { SessionManager, SessionManagerResolver } from "../sessions/manager.ts";
import type { SessionManagerName } from "../sessions/names.ts";
import type { WorkspaceManager } from "../workspace/manager.ts";
import { ATTEMPT_SCHEMA, type AttemptRecord } from "./record.ts";

// A fresh state directory; the caller removes it.
export function tempState(): string {
    return mkdtempSync(join(tmpdir(), "autonomous-state-"));
}

// A `started` attempt of `linear:DOT-109` at stage `test`.
export function record(overrides: Partial<AttemptRecord> = {}): AttemptRecord {
    return {
        schema: ATTEMPT_SCHEMA,
        id: "linear:DOT-109:test:1",
        task: { source: "linear", id: "DOT-109", title: "Stage session manager" },
        stage: "test",
        attempt: 1,
        state: "started",
        history: [
            { state: "pending", at: "2026-10-17T12:00:00.000Z" },
            { state: "created", at: "2026-10-17T12:00:05.000Z" },
            { state: "started", at: "2026-10-17T12:00:06.000Z" },
        ],
        taken: { added: "2026-10-17T12:00:00.000Z", removed: null },
        workspace: {
            manager: "worktrunk",
            repository: "/w/dotfiles",
            inferredFrom: "project Dotfiles",
            branch: "feature/DOT-109-stage-session-manager",
            path: "/w/dotfiles-worktrees/feature-DOT-109-stage-session-manager",
        },
        session: {
            manager: "aoe",
            profile: null,
            id: "ef3fde3ca69c4b8b",
            group: "Dotfiles",
            title: "🦾|❔🧪 Stage session manager (DOT-109)",
            titleSource: "fallback",
            tool: "claude",
            agentSessionId: null,
        },
        observed: null,
        cleanup: null,
        retained: null,
        agentArgs: null,
        named: false,
        advice: null,
        ...overrides,
    };
}

function show(argument: unknown): string {
    return typeof argument === "string" ? argument : JSON.stringify(argument);
}

// Logs "<method> <args joined by space>" (objects as JSON), then delegates to
// the scripted method or fails with "<method> was not expected".
async function invoke<A extends unknown[], T>(
    calls: string[],
    method: string,
    args: A,
    scripted: ((...args: A) => Promise<Result<T>>) | undefined,
): Promise<Result<T>> {
    calls.push([method, ...args.map(show)].join(" "));
    return scripted === undefined
        ? Promise.resolve({ ok: false, error: `${method} was not expected` })
        : scripted(...args);
}

export function fakeSessions(
    script: Partial<SessionManager> & { calls?: string[] },
): SessionManager & { calls: string[] } {
    const calls = script.calls ?? [];
    return {
        calls,
        create: async (spec) => invoke(calls, "create", [spec], script.create),
        start: async (id) => invoke(calls, "start", [id], script.start),
        observe: async (id) => invoke(calls, "observe", [id], script.observe),
        placement: async (project) => invoke(calls, "placement", [project], script.placement),
        find: async (query) => invoke(calls, "find", [query], script.find),
        capture: async (id, lines) => invoke(calls, "capture", [id, lines], script.capture),
        remove: async (id) => invoke(calls, "remove", [id], script.remove),
    };
}

// One fake for every name, or one fake per name; a name with no fake throws.
export function resolverOf(
    managers: SessionManager | Partial<Record<SessionManagerName, SessionManager>>,
): SessionManagerResolver {
    return (name) => {
        const manager = "create" in managers ? managers : managers[name];
        if (manager === undefined) {
            throw new Error(`no fake session manager for ${name}`);
        }
        return manager;
    };
}

export function fakeWorkspace(
    script: Partial<WorkspaceManager>,
): WorkspaceManager & { calls: string[] } {
    const calls: string[] = [];
    return {
        calls,
        prepare: async (repository, branch) =>
            invoke(calls, "prepare", [repository, branch], script.prepare),
        release: async (repository, branch) =>
            invoke(calls, "release", [repository, branch], script.release),
    };
}

interface LabelledPull {
    carries?: string[]; // the pull request's labels
    open?: boolean; // false: the branch has no open pull request
    failing?: Partial<Record<"find" | "changeLabels", string>>; // taken away to let it succeed
}

interface FakeLabelPort {
    port: PullRequests;
    failing: NonNullable<LabelledPull["failing"]>;
    carries: () => string[];
}

// The label operations over pull request #7, which keeps what is written to it, in a repository that
// has every label. Each call is logged to `calls` as "pr <method> <argument>".
export const fakeLabelPort = (calls: string[], options: LabelledPull = {}): FakeLabelPort => {
    const { open = true, failing = {} } = options;
    let carries = options.carries ?? [];
    const answer = async <T>(call: string, value: () => T, error?: string): Promise<Result<T>> => {
        calls.push(`pr ${call}`);
        return Promise.resolve(
            error === undefined ? { ok: true, value: value() } : { ok: false, error },
        );
    };
    const port: Partial<PullRequests> = {
        find: async (branch) =>
            answer(
                `find ${branch}`,
                () => (open ? { number: 7, url: "u", title: "t" } : null),
                failing.find,
            ),
        pullRequestLabels: async (number) =>
            answer(`pullRequestLabels ${number}`, () => [...carries]),
        repositoryLabels: async () => answer("repositoryLabels", () => Object.keys(COLOURS)),
        createLabel: async (name) => answer(`createLabel ${name}`, () => undefined),
        changeLabels: async (number, { add, remove }) => {
            const changed = await answer(
                `changeLabels ${number}`,
                () => undefined,
                failing.changeLabels,
            );
            if (changed.ok) {
                carries = [...carries.filter((label) => !remove.includes(label)), ...add];
            }
            return changed;
        },
    };
    return { port: port as PullRequests, failing, carries: () => carries.toSorted() };
};

export const LOCK_POLL_MS = 250;

// The clock of a test that waits for the run lock, moved only by its waits and by `passTo`. Each
// poll of the lock counts as 5 s, so a wait of 5 minutes is 60 real tries of the lock and not
// 1,200; `onPoll` hears the time passed so far, always a multiple of 5 s.
const POLL_STEP_MS = 5000;

export function lockClock(start: Date, onPoll: (elapsedMs: number) => void = () => {}) {
    let elapsed = 0;
    return {
        elapsed: () => elapsed,
        now: () => new Date(start.getTime() + elapsed),
        passTo: (elapsedMs: number) => {
            elapsed = Math.max(elapsed, elapsedMs);
        },
        wait: async (ms: number) => {
            if (ms !== LOCK_POLL_MS) {
                return Promise.reject(new Error(`not a poll of the run lock: ${ms} ms`));
            }
            elapsed += POLL_STEP_MS;
            onPoll(elapsed);
            return Promise.resolve();
        },
    };
}
