import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { acquireLoopLock } from "../attempts/lock.ts";
import type { AttemptId, AttemptRecord } from "../attempts/record.ts";
import {
    attemptDir,
    capturePath,
    readRecord,
    recordPath,
    resultPath,
    writeRecord,
} from "../attempts/state.ts";
import { fakeSessions, record, resolverOf } from "../attempts/test-fixtures.ts";
import type { AutonomousConfig, ConfigLoad } from "../config.ts";
import type { Exec } from "../exec.ts";
import { config, trackers } from "../label-triage/test-fixtures.ts";
import { writeLoopArgs } from "../loop/files.ts";
import { taskLoopDir } from "../loop/task-loops.ts";
import { openUsageSource } from "../quota-gate/openusage.ts";
import {
    ANA,
    fakeExec,
    fakeLogin,
    limits,
    NOW,
    provider,
    session,
    weekly,
} from "../quota-gate/test-fixtures.ts";
import type { RunContext } from "../runner.ts";
import {
    closingTrackers,
    fakeChezmoi,
    fakePullRequests,
    locatedReader,
    REPOSITORY,
    selectContext,
    selectWorkspace,
    workTask,
    type PullRequestFacts,
    type SelectWorkspace,
} from "../select/test-fixtures.ts";
import type { WorkReader, WorkTask } from "../select/types.ts";
import type { Observed, SessionManager } from "../sessions/manager.ts";
import { writeTransitioned } from "../transition/transitioned.ts";
import { writeCopy } from "../update/fixtures/fake-cache.ts";
import { answerHostRequest } from "./answer.ts";
import { ATTEMPT, STATUS, TASK } from "./request-fixtures.ts";
import {
    parseHostAnswer,
    type AnswerTo,
    type StatusAnswer,
    type StatusRequest,
} from "./request.ts";

const OTHER: AttemptId = "linear:DOT-7:implement:1";

let machine: SelectWorkspace;
let worktree: string;
let copyDir: string;

beforeEach(async () => {
    machine = selectWorkspace();
    worktree = join(machine.root, "worktree");
    mkdirSync(worktree);
    copyDir = await writeCopy(machine.state, "3.9.0");
});

afterEach(async () => {
    vi.restoreAllMocks();
    await machine.remove();
});

const succeed =
    <T>(value: T) =>
    async () =>
        Promise.resolve({ ok: true as const, value });
const fail = (error: string) => async () => Promise.resolve({ ok: false as const, error });

const seen = (changes: Partial<Observed> = {}): Observed => ({
    state: "open",
    status: "waiting",
    busy: false,
    needsHuman: true,
    agentSessionId: null,
    ...changes,
});

// The attempt of the launch the request names, `started`.
const dispatched = (changes: Partial<AttemptRecord> = {}): AttemptRecord => {
    const made = record();
    return record({
        id: ATTEMPT,
        task: { ...TASK, title: "A task" },
        stage: "implement",
        dispatch: { launch: "launch-1", loopMachine: "laptop" },
        workspace: { ...made.workspace, path: worktree },
        ...changes,
    });
};

const ended = (changes: Partial<AttemptRecord> = {}) =>
    dispatched({ state: "completed", ...changes });

// An ended attempt of another task, which the request does not name.
const endedElsewhere = () =>
    record({
        id: OTHER,
        task: { source: "linear", id: "DOT-7", title: "Other" },
        stage: "implement",
        state: "completed",
    });

const keep = async (...records: AttemptRecord[]) => {
    for (const each of records) {
        await writeRecord(machine.state, each);
    }
};

const recorded = async (id: AttemptId = ATTEMPT) =>
    readRecord(recordPath(attemptDir(machine.state, id)));

const task = (stage: string, changes: Partial<WorkTask> = {}) =>
    workTask("linear", TASK.id, ["personal", "AFK", stage], { title: "A task", ...changes });

const CAPACITY = limits({ claude: provider({ session: session(20), weekly: weekly(30) }) });

interface Machine {
    tasks?: WorkTask[] | string; // a string makes the listing fail with it
    readers?: WorkReader[];
    sessions?: Partial<SessionManager>;
    pullRequests?: PullRequestFacts;
    config?: (own: AutonomousConfig) => AutonomousConfig | ConfigLoad;
    trackers?: RunContext["io"]["trackers"];
    chezmoi?: string; // the error of `chezmoi data`
    git?: Exec;
}

function host(options: Machine = {}) {
    const calls: string[] = [];
    const tasks = options.tasks ?? [];
    const sessions = fakeSessions({
        calls,
        observe: succeed(seen()),
        capture: succeed("the capture"),
        remove: succeed(undefined),
        ...options.sessions,
    });
    const base = selectContext({
        calls,
        readers: options.readers ?? [locatedReader("linear", tasks, calls)],
        workspace: machine,
        trackers: trackers(calls, { linear: tasks }),
        chezmoi: fakeChezmoi(options.chezmoi ?? { machineType: "work" }, calls),
        config: options.config?.(config()) ?? config(),
        pullRequests: fakePullRequests(calls, options.pullRequests),
        git: options.git ?? (async () => Promise.resolve({ ok: true, stdout: "" })),
        args: { apply: true },
    });
    const ctx: RunContext = {
        ...base,
        io: {
            ...base.io,
            sessions: () => resolverOf(sessions),
            login: fakeLogin(ANA),
            quota: openUsageSource(fakeExec(CAPACITY)),
            ...(options.trackers !== undefined && { trackers: options.trackers }),
        },
    };
    const answer = async (request: StatusRequest = STATUS): Promise<AnswerTo<StatusRequest>> => {
        const given = await answerHostRequest(JSON.stringify(request), {
            ctx,
            now: () => ctx.now,
            copyDir,
            openspecIn: () => fail("unused"),
        });
        const text = JSON.stringify(given);
        expect(parseHostAnswer(text, request)).toEqual({ kind: "answer", answer: given });
        return JSON.parse(text) as AnswerTo<StatusRequest>;
    };
    const ask = async (request?: StatusRequest): Promise<StatusAnswer> => {
        const given = await answer(request);
        if (!given.ok) {
            throw new Error(given.reason);
        }
        return given;
    };
    return { answer, ask, calls };
}

const holdLock = () => {
    const owner = { pid: process.pid, startedAt: "2026-01-01T10:00:00Z" };
    writeFileSync(join(machine.state, "run.lock"), JSON.stringify(owner));
};

const mark = (id: AttemptId = ATTEMPT) => {
    writeFileSync(
        resultPath(attemptDir(machine.state, id)),
        JSON.stringify({
            schema: "autonomous.result.v1",
            attempt: id,
            outcome: "completed",
            summary: "done",
            artifacts: [],
            finishedAt: NOW.toISOString(),
        }),
    );
};

describe("The status answer", () => {
    it("holds the version, the scope, the quota and the repositories of the host", async () => {
        expect(await host().ask()).toMatchObject({
            version: "3.9.0",
            scope: { ok: true, scope: "work" },
            quota: { outcome: "advance" },
            repositories: { ok: true, names: [REPOSITORY] },
        });
    });

    it("Attempt still running: gives it as started, with its session and whether it needs a person", async () => {
        await keep(dispatched());

        expect((await host().ask()).launches).toMatchObject([
            {
                launch: "launch-1",
                kind: "attempt",
                attempt: {
                    id: ATTEMPT,
                    state: "started",
                    action: "observed",
                    session: { state: "open", needsHuman: true },
                },
                cleanupPending: false,
                error: null,
                session: true,
            },
        ]);
    });

    it("Silent agent that stopped without a marker: needs a person, with the reason", async () => {
        await keep(dispatched());
        const silent = seen({ status: "no status", needsHuman: false, silent: "not-working" });
        const { launches } = await host({ sessions: { observe: succeed(silent) } }).ask();

        expect(launches).toMatchObject([
            {
                attempt: {
                    state: "started",
                    action: "observed",
                    session: { status: "no status", needsHuman: true },
                    detail: "the agent reports no status, and its terminal title shows that it is not working",
                },
                error: null,
            },
        ]);
    });

    it("Launch the host never carried out: says it has none", async () => {
        expect((await host().ask()).launches).toEqual([{ launch: "launch-1", kind: "none" }]);
    });

    it("tells an attempt that never had a session", async () => {
        const made = record().session!;
        await keep(dispatched({ state: "aborted", session: { ...made, id: null } }));

        expect((await host().ask()).launches).toMatchObject([
            { attempt: { state: "aborted" }, session: false },
        ]);
    });

    it("Task waiting for review bots: gives the task, its stage and the wait", async () => {
        await keep(ended());
        const { ask } = host({ tasks: [task("external-review")] });

        expect((await ask()).tasks).toMatchObject([
            {
                task: { ...TASK, title: "A task" },
                scope: "personal",
                stage: "external-review",
                check: {
                    kind: "excluded",
                    exclusion: {
                        reason: "waiting-for-review-bots",
                        wait: { pullRequest: { number: 12 }, draft: null },
                    },
                },
            },
        ]);
    });

    it("gives a task that nothing stops as clear, and a closed one not at all", async () => {
        await keep(ended(), endedElsewhere());
        const { ask } = host({ tasks: [task("verify")] });

        expect((await ask()).tasks).toEqual([
            {
                task: { ...TASK, title: "A task" },
                scope: "personal",
                stage: "verify",
                check: { kind: "clear" },
            },
        ]);
    });

    it("gives a task whose repository is gone, with its signals", async () => {
        await keep(ended());
        rmSync(join(machine.root, REPOSITORY), { recursive: true });

        expect((await host({ tasks: [task("verify")] }).ask()).tasks).toMatchObject([
            { check: { kind: "excluded", exclusion: { reason: "repository" } } },
        ]);
    });

    it.each(["taken", "triage-me", "no-loop"])(
        "leaves out a task that the loop excludes itself (%s), having read nothing of it",
        async (label) => {
            await keep(ended());
            const waiting = task("external-review");
            const { ask, calls } = host({
                tasks: [{ ...waiting, labels: [...waiting.labels, label] }],
            });

            expect((await ask()).tasks).toEqual([]);
            expect(calls.filter((call) => /^pr |:detail:/.test(call))).toEqual([]);
        },
    );

    it("leaves a task to the task loop that follows it here", async () => {
        await keep(ended());
        const dir = taskLoopDir(machine.state, TASK);
        await acquireLoopLock(dir, process.pid);
        await writeLoopArgs(dir, ["--apply", "--task", "linear:DOT-9"]);

        const { ask, calls } = host({ tasks: [task("external-review")] });

        expect((await ask()).tasks).toEqual([]);
        expect(calls.filter((call) => call.startsWith("pr "))).toEqual([]);
    });

    it("judges at most 4 tasks at once, whatever their sources, and answers them all", async () => {
        const sources = ["linear", "github"] as const;
        const listed = sources.flatMap((source) =>
            [1, 2, 3, 4, 5].map((n) => {
                const id = source === "linear" ? `DOT-${n}` : `owner/${REPOSITORY}#${n}`;
                return workTask(source, id, ["personal", "AFK", "verify"]);
            }),
        );
        await keep(
            ...listed.map(({ source, id, title }) =>
                record({
                    id: `${source}:${id}:implement:1`,
                    task: { source, id, title },
                    stage: "implement",
                    state: "completed",
                }),
            ),
        );
        let running = 0;
        let most = 0;
        const readers = sources.map((source): WorkReader => {
            const own = listed.filter((each) => each.source === source);
            const reader = locatedReader(source, own, []);
            return {
                ...reader,
                details: async (given) => {
                    most = Math.max(most, ++running);
                    await new Promise((done) => setTimeout(done, 2));
                    running--;
                    return reader.details(given);
                },
            };
        });

        const { tasks } = await host({ readers }).ask();

        expect(most).toBe(4);
        expect(tasks?.map(({ task: { id } }) => id).sort()).toEqual(
            listed.map(({ id }) => id).sort(),
        );
        expect(tasks?.every(({ check }) => check.kind === "clear")).toBe(true);
    });

    it("reads no tracker when it holds no waiting task", async () => {
        await keep(dispatched());
        const { ask, calls } = host({ tasks: [task("implement")] });

        expect((await ask()).tasks).toEqual([]);
        expect(calls).not.toContain("linear:list");
    });
});

describe("The status call reconciles on the host", () => {
    it("Stage completed on the host: finalises it and says so, and judges the task for its next stage", async () => {
        await keep(dispatched());
        mark();
        const { ask, calls } = host({ tasks: [task("verify")] });

        const answer = await ask();

        expect(answer.launches).toMatchObject([
            { attempt: { state: "completed", action: "finalised", stageNow: "verify" } },
        ]);
        expect(answer.tasks).toMatchObject([{ stage: "verify", check: { kind: "clear" } }]);
        expect(calls.some((call) => call.startsWith("remove "))).toBe(true);
        expect(readFileSync(capturePath(attemptDir(machine.state, ATTEMPT)), "utf8")).toBe(
            "the capture",
        );
        const kept = await recorded();
        expect(kept.state).toBe("completed");
        expect(kept.taken.removed).toBe(NOW.toISOString());
    });

    it("Merged by hand: closes the task, removes ready-to-merge and its workspace", async () => {
        await keep(ended());
        const git: string[] = [];
        const calls: string[] = [];
        const tracked = closingTrackers(calls, TASK.id, task("ready-to-merge").labels);
        const { ask } = host({
            tasks: [task("ready-to-merge")],
            trackers: () => tracked,
            pullRequests: {
                any: { number: 12, url: "https://example.test/12", title: "x", state: "MERGED" },
            },
            git: async (args) => {
                git.push(args.join(" "));
                return Promise.resolve({ ok: true, stdout: "" });
            },
        });

        expect((await ask()).tasks).toMatchObject([
            { stage: "ready-to-merge", check: { exclusion: { reason: "merged" } } },
        ]);
        const read = await tracked.linear.readTask(TASK.id);
        expect(read).toMatchObject({ ok: true, value: { closed: true } });
        expect(read.ok && read.value.labels).not.toContain("ready-to-merge");
        expect(git.some((call) => call.endsWith(`worktree remove ${worktree}`))).toBe(true);
    });

    it("marks a draft in external-review ready", async () => {
        await keep(ended());
        const { ask, calls } = host({
            tasks: [task("external-review")],
            pullRequests: { draft: true },
        });

        expect((await ask()).tasks).toMatchObject([
            { check: { exclusion: { wait: { draft: "marked-ready" } } } },
        ]);
        expect(calls).toContain("pr ready 12");
    });

    it("Merge asked later on the host: waits as long as the loop says, not this host", async () => {
        await keep(ended({ id: "linear:DOT-9:ready-to-merge:1", stage: "ready-to-merge" }));
        const at = new Date(NOW.getTime() - 30 * 60_000);
        const dir = attemptDir(machine.state, "linear:DOT-9:ready-to-merge:1");
        await writeTransitioned(dir, ["later"], at, "human");
        const { ask } = host({
            tasks: [task("ready-to-merge")],
            config: (own) => ({ ...own, merge: { ...own.merge, askAgainIterations: 7 } }),
        });

        expect((await ask({ ...STATUS, askAgainMinutes: 100 })).tasks).toMatchObject([
            {
                check: {
                    exclusion: {
                        reason: "asked-later",
                        until: new Date(NOW.getTime() + 70 * 60_000).toISOString(),
                    },
                },
            },
        ]);
        expect((await ask({ ...STATUS, askAgainMinutes: 20 })).tasks).toMatchObject([
            { check: { kind: "clear" } },
        ]);
    });

    it("Status request on a host: leaves its own open attempt, and those of other launches, alone", async () => {
        const third: AttemptId = "linear:DOT-8:implement:1";
        const named = (id: string) => ({ source: "linear" as const, id, title: id });
        await keep(
            dispatched(),
            record({ id: OTHER, task: named("DOT-7"), stage: "implement", state: "created" }),
            dispatched({
                id: third,
                task: named("DOT-8"),
                state: "created",
                dispatch: { launch: "launch-2", loopMachine: "laptop" },
            }),
        );
        const { ask, calls } = host();

        expect((await ask()).launches).toHaveLength(1);
        expect(calls.filter((call) => /^(?:observe|start) /.test(call))).toHaveLength(1);
        expect((await recorded(OTHER)).state).toBe("created");
        expect((await recorded(third)).state).toBe("created");
    });
});

describe("one part that fails", () => {
    it("Error on one host: tells the session manager's error with the attempt, and keeps the rest", async () => {
        const second = "linear:DOT-7:implement:1";
        await keep(
            dispatched(),
            dispatched({
                id: second,
                task: { source: "linear", id: "DOT-7", title: "Other" },
                session: { ...record().session!, id: "session-7" },
                dispatch: { launch: "launch-2", loopMachine: "laptop" },
            }),
        );
        const { ask } = host({
            sessions: {
                observe: async (id) =>
                    id === "session-7"
                        ? Promise.resolve({ ok: true, value: seen() })
                        : Promise.resolve({ ok: false, error: "rex: no server" }),
            },
        });

        const answer = await ask({ ...STATUS, launches: ["launch-1", "launch-2"] });

        expect(answer.launches).toMatchObject([
            { attempt: { state: "started", action: "none" }, error: "rex: no server" },
            { attempt: { id: second, action: "observed" }, error: null },
        ]);
        expect(answer.repositories.ok).toBe(true);
    });

    it("tells what reconciling an attempt throws as that attempt's error", async () => {
        await keep(dispatched());
        const { ask } = host({
            sessions: { observe: async () => Promise.reject(new Error("no space left")) },
        });

        expect((await ask()).launches).toMatchObject([
            { attempt: { state: "started" }, error: "no space left" },
        ]);
    });

    it("keeps the attempt open with a pending cleanup when its session cannot be removed", async () => {
        await keep(dispatched());
        mark();
        const { ask } = host({
            tasks: [task("verify")],
            sessions: { remove: fail("rex: busy") },
        });

        const answer = await ask();

        expect(answer.launches).toMatchObject([
            { attempt: { state: "completed", action: "cleanup-pending" }, cleanupPending: true },
        ]);
        expect(answer.tasks).toEqual([]);
    });

    it("tells the scope's error and a workspace root that cannot be read, and still follows", async () => {
        await keep(dispatched(), endedElsewhere());
        const other = workTask("linear", "DOT-7", ["personal", "AFK", "verify"]);
        const { ask } = host({ chezmoi: "not found", tasks: [other] });
        rmSync(machine.root, { recursive: true });

        const answer = await ask();

        expect(answer).toMatchObject({
            scope: { ok: false, reason: "chezmoi data: not found" },
            repositories: { ok: false },
            launches: [{ attempt: { action: "observed" } }],
            tasks: [{ check: { kind: "unreadable" } }],
        });
        expect(JSON.stringify(answer.tasks)).toContain("cannot be read");
    });

    it("tells a task whose pull request cannot be read as unreadable, and judges the others", async () => {
        await keep(ended(), endedElsewhere());
        const other = workTask("linear", "DOT-7", ["personal", "AFK", "verify"]);
        const { ask } = host({
            tasks: [task("ready-to-merge"), other],
            pullRequests: { any: "gh: no access" },
        });

        expect((await ask()).tasks).toMatchObject([
            {
                stage: "ready-to-merge",
                check: {
                    kind: "unreadable",
                    error: expect.stringContaining("gh: no access") as string,
                },
            },
            { stage: "verify", check: { kind: "clear" } },
        ]);
    });

    it("tells a task whose detail cannot be read as unreadable, and judges the others", async () => {
        await keep(ended(), endedElsewhere());
        const other = workTask("linear", "DOT-7", ["personal", "AFK", "verify"]);
        const reader = locatedReader("linear", [task("verify"), other], []);
        const details: WorkReader["details"] = async (given) =>
            given.some(({ id }) => id === "DOT-9")
                ? Promise.resolve({ ok: false, error: "issue view: exit code 3" })
                : reader.details(given);

        const { tasks } = await host({ readers: [{ ...reader, details }] }).ask();

        expect(tasks).toHaveLength(2);
        expect(tasks).toEqual(
            expect.arrayContaining([
                expect.objectContaining({
                    task: expect.objectContaining(TASK) as object,
                    check: { kind: "unreadable", error: "linear: issue view: exit code 3" },
                }),
                expect.objectContaining({
                    task: expect.objectContaining({ id: "DOT-7" }) as object,
                    check: { kind: "clear" },
                }),
            ]),
        );
    });

    it.each<[string, Machine, string]>([
        ["its tracker cannot be listed", { tasks: "not logged in" }, "linear: not logged in"],
        ["its source is not enabled", { readers: [] }, "linear is not enabled"],
    ])("tells each waiting task, once, when %s", async (_, options, error) => {
        await keep(ended(), ended({ id: "linear:DOT-9:verify:1", stage: "verify" }));

        const answer = await host(options).ask();

        expect(answer.tasks).toEqual([
            {
                task: { ...TASK, title: "A task" },
                scope: null,
                stage: null,
                check: { kind: "unreadable", error },
            },
        ]);
        expect(answer.launches).toMatchObject([{ attempt: { state: "completed" } }]);
    });

    describe("a task that its configuration leaves out", () => {
        const HELD = { source: "github", id: "acme/shop#8", title: "Sell" } as const;
        const held = (stage: "verify" | "qa", at: string) =>
            ended({
                id: `github:acme/shop#8:${stage}:1`,
                task: HELD,
                stage,
                history: [{ state: "created", at }],
            });
        const github =
            (isEnabled: boolean, ...repos: string[]) =>
            (own: AutonomousConfig): AutonomousConfig => ({
                ...own,
                sources: { ...own.sources, github: { enabled: isEnabled, repos } },
            });
        const leftOut = (detail: string) => ({
            task: HELD,
            scope: null,
            stage: "qa",
            check: { kind: "excluded", exclusion: { reason: "repository", detail } },
        });
        const NOT_LISTED = leftOut("sources.github.repos does not list acme/shop");

        beforeEach(async () =>
            keep(held("verify", "2026-01-01T10:00:00Z"), held("qa", "2026-01-02T10:00:00Z")),
        );

        it("GitHub repository not listed: says so, once, with the stage of its latest attempt, and reads no tracker", async () => {
            const list = vi.fn(async () => Promise.resolve({ ok: true as const, value: [] }));
            const { ask } = host({
                config: github(true, "acme/other"),
                readers: [{ ...locatedReader("github", [], []), list }],
            });

            expect((await ask()).tasks).toEqual([NOT_LISTED]);
            expect(list).not.toHaveBeenCalled();
        });

        it.each<[string, WorkTask[] | string, object]>([
            [
                "judges those of the repositories it lists",
                [workTask("github", "acme/other#1", ["personal", "AFK", "verify"])],
                { stage: "verify" },
            ],
            [
                "keeps the reason when the others cannot be listed",
                "no access",
                { check: { kind: "unreadable", error: "github: no access" } },
            ],
        ])("%s", async (_name, tasks, other) => {
            const task = { source: "github", id: "acme/other#1", title: "Other" } as const;
            await keep(ended({ id: "github:acme/other#1:verify:1", task, stage: "verify" }));
            const { ask } = host({
                config: github(true, "acme/other"),
                readers: [locatedReader("github", tasks, [])],
            });

            const answered = (await ask()).tasks;

            expect(answered).toHaveLength(2);
            expect(answered).toContainEqual(NOT_LISTED);
            expect(answered?.find(({ task: { id } }) => id === task.id)).toMatchObject(other);
        });

        it("source not enabled: says so", async () => {
            const { ask } = host({ config: github(false, "acme/shop"), readers: [] });

            expect((await ask()).tasks).toEqual([leftOut("github is not enabled")]);
        });

        it("repository listed and the task not open: leaves it out", async () => {
            const { ask } = host({
                config: github(true, "acme/shop"),
                readers: [locatedReader("github", [], [])],
            });

            expect((await ask()).tasks).toEqual([]);
        });
    });

    it("tells the waiting tasks when judging them throws", async () => {
        await keep(ended());
        const list = async () => Promise.reject(new Error("no space left"));
        const { ask } = host({ readers: [{ ...locatedReader("linear", [], []), list }] });

        expect((await ask()).tasks).toMatchObject([
            { task: TASK, stage: null, check: { kind: "unreadable", error: "no space left" } },
        ]);
    });

    it("answers with the attempts as recorded when the configuration does not load", async () => {
        await keep(dispatched(), endedElsewhere());
        const { ask, calls } = host({
            config: () => ({ ok: false, path: "/c", error: "$.sources is missing" }),
        });

        expect(await ask()).toMatchObject({
            scope: { ok: true },
            repositories: { ok: false, reason: "$.sources is missing" },
            launches: [{ attempt: { state: "started" }, error: "$.sources is missing" }],
            tasks: [
                { task: { id: "DOT-7" }, stage: null, check: { error: "$.sources is missing" } },
            ],
        });
        expect(calls.filter((call) => call.startsWith("observe"))).toEqual([]);
    });

    it("fails as a whole when a record cannot be read, never saying that a launch has none", async () => {
        await keep(dispatched());
        writeFileSync(recordPath(attemptDir(machine.state, ATTEMPT)), "{");

        expect(await host().answer()).toMatchObject({ ok: false, op: "status" });
    });

    it("fails when its version cannot be read", async () => {
        copyDir = join(machine.root, "missing");

        expect(await host().answer()).toMatchObject({
            ok: false,
            reason: expect.stringContaining("the plugin version could not be read") as string,
        });
    });
});

describe("The host's run lock, held by another run", () => {
    it("Launch still running on the host: answers unknown, not none, and the rest", async () => {
        holdLock();

        expect(await host().ask()).toMatchObject({
            version: "3.9.0",
            scope: { ok: true, scope: "work" },
            quota: { outcome: "advance" },
            repositories: { ok: true, names: [REPOSITORY] },
            launches: [{ launch: "launch-1", kind: "unknown" }],
            tasks: null,
        });
    });

    it("answers an attempt as its record stands, changing and asking nothing", async () => {
        await keep(dispatched());
        mark();
        const before = await recorded();
        holdLock();
        const { ask, calls } = host({ tasks: [task("verify")] });

        expect((await ask()).launches).toMatchObject([
            { attempt: { state: "started", action: "none", session: null }, error: null },
        ]);
        expect(await recorded()).toEqual(before);
        expect(calls.filter((call) => !call.startsWith("chezmoi"))).toEqual([]);
        expect(existsSync(join(machine.state, "run.lock"))).toBe(true);
    });

    it("keeps the reason of a retained attempt and a cleanup still owed", async () => {
        const reason = "session exited; stage not completed";
        await keep(
            dispatched({ state: "retained", retained: { at: NOW.toISOString(), reason } }),
            ended({
                id: OTHER,
                task: { source: "linear", id: "DOT-7", title: "Other" },
                cleanup: { pending: true, error: "rex: busy" },
                dispatch: { launch: "launch-2", loopMachine: "laptop" },
            }),
        );
        holdLock();

        const { launches } = await host().ask({ ...STATUS, launches: ["launch-1", "launch-2"] });

        expect(launches).toMatchObject([
            { attempt: { state: "retained", detail: reason }, cleanupPending: false },
            { attempt: { state: "completed" }, cleanupPending: true },
        ]);
    });

    it("tells the cleanup still owed while the other run removes taken, which then fails", async () => {
        await keep(dispatched());
        mark();
        const tasks = [task("verify", { labels: ["personal", "AFK", "verify", "taken"] })];
        const tracked = trackers([], { linear: tasks });
        let during: StatusAnswer | undefined;
        tracked.linear.removeLabel = async () => {
            during = await host({ tasks }).ask();
            return { ok: false, error: "rate limited" };
        };

        await host({ tasks, trackers: () => tracked }).ask();

        expect(await recorded()).toMatchObject({
            state: "completed",
            cleanup: { pending: true, error: "rate limited" },
        });
        expect(during).toMatchObject({
            launches: [{ attempt: { state: "completed" }, cleanupPending: true }],
            tasks: null,
        });
    });
});
