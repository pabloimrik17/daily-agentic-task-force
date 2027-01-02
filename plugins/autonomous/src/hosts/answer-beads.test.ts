// What `status` and `launch` do on a host whose loop also dispatches Beads tasks to it.

import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";

import type { AttemptId, AttemptRecord } from "../attempts/record.ts";
import {
    attemptDir as attemptDirectory,
    listRecords,
    readRecord,
    recordPath,
    resultPath,
    writeRecord,
} from "../attempts/state.ts";
import { fakeSessions, fakeWorkspace, record, resolverOf } from "../attempts/test-fixtures.ts";
import { noteUnpushed } from "../beads-push/record.ts";
import type { AutonomousConfig, ConfigLoad } from "../config.ts";
import { config, trackers } from "../label-triage/test-fixtures.ts";
import type {
    BeadsSync,
    BeadsSyncFactory,
    PullResult,
} from "../label-triage/trackers/beads-sync.ts";
import type { TrackerResult, Trackers } from "../label-triage/trackers/tracker.ts";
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
    fakeChezmoi,
    holdPrerequisites,
    locatedReader,
    selectContext,
    selectWorkspace,
    workTask,
    type SelectWorkspace,
} from "../select/test-fixtures.ts";
import type { WorkReader, WorkTask } from "../select/types.ts";
import { STAGES } from "../stages/registry.ts";
import { writeCopy } from "../update/fixtures/fake-cache.ts";
import { answerHostRequest } from "./answer.ts";
import { LAUNCH, STATUS } from "./request-fixtures.ts";
import type { HostTask } from "./request-host-task.ts";
import { parseHostAnswer, type AnswerTo, type HostRequest, type LaunchRequest } from "./request.ts";

const BEAD = { source: "beads", id: "X-12" } as const;
const BEAD_ATTEMPT: AttemptId = "beads:X-12:implement:1";
const LINEAR = { source: "linear", id: "DOT-7" } as const;
const PULLED = ["remotes", "pull"];
const NO_ROUTE = { ok: false, error: "no route to the remote" } as const;

let machine: SelectWorkspace;
let copyDirectory: string;

beforeEach(async () => {
    machine = selectWorkspace();
    copyDirectory = await writeCopy(machine.state, "3.9.0");
});

afterEach(async () => {
    vi.restoreAllMocks();
    await machine.remove();
});

const succeed =
    <T>(value: T) =>
    async (): Promise<{ ok: true; value: T }> =>
        Promise.resolve({ ok: true, value });
const fail = (error: string) => async (): Promise<{ ok: false; error: string }> =>
    Promise.resolve({ ok: false, error });

const bead = (...labels: string[]): WorkTask =>
    workTask("beads", BEAD.id, ["personal", "AFK", ...labels], { title: "A bead" });
const issue = (...labels: string[]): WorkTask =>
    workTask("linear", LINEAR.id, ["personal", "AFK", ...labels], { title: "An issue" });

interface Machine {
    beads?: WorkTask[];
    linear?: WorkTask[];
    remotes?: TrackerResult<boolean>;
    pull?: PullResult | Error;
    onPull?: (tasks: WorkTask[]) => void; // what the pull brings to the Beads tasks
    takes?: number; // the milliseconds that each `bd` call takes
    config?: (own: AutonomousConfig) => AutonomousConfig | ConfigLoad;
    isUnwired?: boolean;
}

// Lists the tasks as they are when it is asked, so a pull made before it is seen.
const beadsReader = (tasks: WorkTask[], calls: string[]): WorkReader => {
    const now = (): WorkReader => locatedReader("beads", tasks, calls);
    return {
        ...now(),
        list: async () => now().list(),
        details: async (listed) => now().details(listed),
    };
};

interface SyncCall {
    call: string;
    limit: number | undefined;
}

// `calls` holds every call in its order; those of the Beads sync are also in `synced`, with the
// limit that each was given.
interface Host {
    ask: <R extends HostRequest>(request: R) => Promise<AnswerTo<R>>;
    calls: string[];
    synced: SyncCall[];
    beadsSync: Mock<BeadsSyncFactory>;
    tracked: Trackers;
    workspace: ReturnType<typeof fakeWorkspace>;
    readsOfBeads: () => string[];
}

const host = (options: Machine = {}): Host => {
    const calls: string[] = [];
    const synced: SyncCall[] = [];
    const beads = options.beads ?? [];
    const linear = options.linear ?? [];
    let elapsed = 0;
    const log = (call: string, limit: number | undefined): void => {
        calls.push(call);
        synced.push({ call, limit });
        elapsed += options.takes ?? 0;
    };
    const sync: BeadsSync = {
        remotes: async (limit) => {
            log("remotes", limit);
            return Promise.resolve(options.remotes ?? { ok: true, value: true });
        },
        pull: async (limit) => {
            log("pull", limit);
            if (Error.isError(options.pull)) {
                throw options.pull;
            }
            options.onPull?.(beads);
            return Promise.resolve(options.pull ?? { ok: true });
        },
        push: async (limit) => {
            log("push", limit);
            return Promise.reject(new Error("a status or a launch never pushes"));
        },
    };
    const beadsSync = vi.fn<BeadsSyncFactory>((): BeadsSync => sync);
    const tracked = trackers(
        calls,
        { beads, linear },
        { beads: { createsLabels: true }, linear: { createsLabels: true } },
    );
    // As the wrapper around every tracker does for a dispatched task.
    const { removeLabel } = tracked.beads;
    tracked.beads.removeLabel = async (id, label): Promise<TrackerResult<void>> => {
        await noteUnpushed(machine.state, NOW);
        return removeLabel(id, label);
    };
    const own = { ...config(), workspace: { root: machine.root } };
    const base = selectContext({
        calls,
        readers: [locatedReader("linear", linear, calls), beadsReader(beads, calls)],
        workspace: machine,
        trackers: tracked,
        chezmoi: fakeChezmoi({ machineType: "personal" }, calls),
        config: options.config?.(own) ?? own,
        git: async () => Promise.resolve({ ok: true, stdout: "" }),
        args: { apply: true },
    });
    const capacity = limits({ claude: provider({ session: session(20), weekly: weekly(30) }) });
    const sessions = fakeSessions({
        calls,
        placement: succeed("Repo"),
        create: succeed({ id: "session-1", group: "Repo" }),
        start: succeed(undefined),
        observe: succeed({
            state: "open" as const,
            status: "waiting",
            busy: false,
            needsHuman: false,
            agentSessionId: null,
        }),
        capture: succeed("the capture"),
        remove: succeed(undefined),
    });
    const workspace = fakeWorkspace({
        prepare: succeed({ path: path.join(machine.root, "wt"), created: true }),
    });
    const ctx: RunContext = {
        ...base,
        io: {
            ...base.io,
            sessions: () => resolverOf(sessions),
            workspace: () => workspace,
            naming: fail("no model"),
            advice: fail("no model"),
            login: fakeLogin(ANA),
            quota: openUsageSource(fakeExec(capacity)),
            ...(options.isUnwired !== true && { beadsSync }),
        },
    };
    const ask = async <R extends HostRequest>(request: R): Promise<AnswerTo<R>> => {
        const answer = await answerHostRequest(JSON.stringify(request), {
            ctx,
            now: () => new Date(NOW.getTime() + elapsed),
            copyDir: copyDirectory,
            openspecIn: () => fail("unused"),
        });
        expect(parseHostAnswer(JSON.stringify(answer), request)).toEqual({
            kind: "answer",
            answer,
        });
        return answer as AnswerTo<R>;
    };
    const readsOfBeads = (): string[] => calls.filter((call) => call.startsWith("beads:"));
    return { ask, calls, synced, beadsSync, tracked, workspace, readsOfBeads };
};

const disabled = (own: AutonomousConfig): AutonomousConfig => ({
    ...own,
    sources: { ...own.sources, beads: { ...own.sources.beads, enabled: false } },
});

const attempt = (changes: Partial<AttemptRecord> = {}): AttemptRecord => {
    const made = record();
    const worktree = path.join(machine.root, "worktree");
    mkdirSync(worktree, { recursive: true });
    return record({
        id: BEAD_ATTEMPT,
        task: { ...BEAD, title: "A bead" },
        stage: "implement",
        dispatch: { launch: "launch-1", loopMachine: "laptop" },
        workspace: { ...made.workspace, path: worktree },
        ...changes,
    });
};
const endedIssue = (): AttemptRecord =>
    record({
        id: "linear:DOT-7:implement:1",
        task: { ...LINEAR, title: "An issue" },
        stage: "implement",
        state: "completed",
    });
const keep = async (...records: AttemptRecord[]): Promise<void> => {
    for (const each of records) {
        await writeRecord(machine.state, each);
    }
};
const finish = (id: AttemptId = BEAD_ATTEMPT): void => {
    writeFileSync(
        resultPath(attemptDirectory(machine.state, id)),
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
const holdLock = (): void => {
    const owner = { pid: process.pid, startedAt: "2026-01-01T10:00:00Z" };
    writeFileSync(path.join(machine.state, "run.lock"), JSON.stringify(owner));
};
const unreadable = (error: string): HostTask => ({
    task: { ...BEAD, title: "A bead" },
    scope: null,
    stage: null,
    check: { kind: "unreadable", error },
});

describe("A host pulls in the status call", () => {
    it("Label changed on the loop's machine: judges the task with the label that the pull brings", async () => {
        await keep(attempt({ state: "completed" }));
        const { ask, calls, beadsSync } = host({
            beads: [bead("verify")],
            onPull: (tasks) => {
                tasks[0]?.labels.push("no-loop");
            },
        });

        const answer = await ask(STATUS);

        expect(answer).toMatchObject({ beads: { state: "in step", unpushed: false }, tasks: [] });
        expect(calls.filter((call) => PULLED.includes(call))).toEqual(PULLED);
        expect(calls.indexOf("pull")).toBeLessThan(calls.indexOf("beads:list"));
        expect(beadsSync).toHaveBeenCalledExactlyOnceWith(config().sources.beads, {
            failOnLateExit: true,
        });
    });

    it("judges a Beads task as any other once Beads is in step", async () => {
        await keep(attempt({ state: "completed" }));

        expect(await host({ beads: [bead("verify")] }).ask(STATUS)).toMatchObject({
            tasks: [{ task: BEAD, stage: "verify", check: { kind: "clear" } }],
        });
    });

    it.each<[string, Machine, string]>([
        [
            "the pull fails",
            { pull: { ...NO_ROUTE, kind: "pull" } },
            "the pull failed: no route to the remote",
        ],
        [
            "its remotes cannot be listed",
            { remotes: NO_ROUTE },
            `the pull failed: ${NO_ROUTE.error}`,
        ],
        [
            "a conflict is unresolved",
            { pull: { ok: false, kind: "conflict", error: "2 conflicts" } },
            "a conflict is unresolved: 2 conflicts",
        ],
        ["the pull throws", { pull: new Error("spawn EMFILE") }, "spawn EMFILE"],
    ])(
        "Remote unreachable from the host: when %s, says why, finalises its attempts and answers for the other sources",
        async (_, options, reason) => {
            const second = { ...BEAD, id: "X-13" };
            await keep(
                attempt(),
                attempt({
                    id: "beads:X-13:implement:1",
                    task: { ...second, title: "A bead" },
                    state: "completed",
                    dispatch: { launch: "launch-2", loopMachine: "laptop" },
                }),
                endedIssue(),
            );
            finish();
            const { ask, readsOfBeads } = host({
                beads: [bead("verify", "taken")],
                linear: [issue("verify")],
                ...options,
            });

            const answer = await ask(STATUS);

            expect(answer).toMatchObject({
                beads: { state: "failed", reason, unpushed: true },
                launches: [{ attempt: { state: "completed", action: "finalised" } }],
            });
            expect(answer.ok && answer.tasks).toHaveLength(3);
            expect(answer.ok && answer.tasks).toEqual(
                expect.arrayContaining([
                    unreadable(reason),
                    { ...unreadable(reason), task: { ...second, title: "A bead" } },
                    expect.objectContaining({ stage: "verify", check: { kind: "clear" } }),
                ]),
            );
            expect(readsOfBeads()).not.toContain("beads:list");
        },
    );

    it("says that the database has no remote, and judges no Beads task", async () => {
        await keep(attempt({ state: "completed" }));
        const { ask, calls } = host({
            beads: [bead("verify")],
            remotes: { ok: true, value: false },
        });

        expect(await ask(STATUS)).toMatchObject({
            beads: { state: "no remote", unpushed: false },
            tasks: [unreadable("the Beads database has no remote")],
        });
        expect(calls).not.toContain("pull");
    });

    it("Beads disabled: makes no bd call, and tells its tasks as left out by the configuration", async () => {
        await keep(attempt({ state: "completed" }));
        const { ask, calls, beadsSync } = host({ beads: [bead("verify")], config: disabled });

        expect(await ask(STATUS)).toMatchObject({
            beads: { state: "not enabled", unpushed: false },
            tasks: [
                { check: { exclusion: { reason: "repository", detail: "beads is not enabled" } } },
            ],
        });
        expect(beadsSync).not.toHaveBeenCalled();
        expect(calls.filter((call) => PULLED.includes(call))).toEqual([]);
    });

    it("counts Beads as not enabled when no sync is wired", async () => {
        await keep(attempt({ state: "completed" }));

        expect(await host({ beads: [bead("verify")], isUnwired: true }).ask(STATUS)).toMatchObject({
            beads: { state: "not enabled" },
            tasks: [unreadable("Beads cannot be pulled on this host")],
        });
    });

    it("tells the error of a configuration that does not load as the reason", async () => {
        const error = "$.sources is missing";
        const { ask, beadsSync } = host({ config: () => ({ ok: false, path: "/c", error }) });

        expect(await ask(STATUS)).toMatchObject({ beads: { state: "failed", reason: error } });
        expect(beadsSync).not.toHaveBeenCalled();
    });

    it("run lock held: does not pull, and says that Beads was not checked", async () => {
        holdLock();
        await noteUnpushed(machine.state, NOW);
        const { ask, beadsSync } = host();

        expect(await ask(STATUS)).toMatchObject({
            beads: { state: "not checked", unpushed: true },
            tasks: null,
        });
        expect(beadsSync).not.toHaveBeenCalled();
    });

    it("gives the pull what is left of 40 s, which leaves the grace of a stopped call within 45", async () => {
        const { ask, synced } = host({ takes: 15_000 });

        await ask(STATUS);

        expect(synced).toEqual([
            { call: "remotes", limit: 40_000 },
            { call: "pull", limit: 25_000 },
        ]);
    });

    it("starts no pull once the time ran out", async () => {
        const { ask, synced } = host({ takes: 40_000 });

        expect(await ask(STATUS)).toMatchObject({ beads: { state: "failed" } });
        expect(synced.map(({ call }) => call)).toEqual(["remotes"]);
    });
});

describe("The status answer", () => {
    it("Beads writes to push: says so when this call removed taken, with Beads in step", async () => {
        await keep(attempt());
        finish();
        const { ask, calls, tracked } = host({ beads: [bead("verify", "taken")] });

        expect(await ask(STATUS)).toMatchObject({
            beads: { state: "in step", unpushed: true },
            launches: [{ attempt: { action: "finalised" } }],
        });
        const reconciled = calls.findIndex((call) => call.startsWith("beads:"));
        expect(calls.indexOf("pull")).toBeLessThan(reconciled);
        const read = await tracked.beads.readTask(BEAD.id);
        expect(read.ok && read.value.labels).not.toContain("taken");
        expect(
            await readRecord(recordPath(attemptDirectory(machine.state, BEAD_ATTEMPT))),
        ).toMatchObject({
            state: "completed",
        });
    });

    it("Stage finalised on the host: says so once for two attempts, and leaves the push to the loop", async () => {
        const second: AttemptId = "beads:X-13:implement:1";
        await keep(
            attempt(),
            attempt({
                id: second,
                task: { ...BEAD, id: "X-13", title: "A bead" },
                dispatch: { launch: "launch-2", loopMachine: "laptop" },
            }),
        );
        finish();
        finish(second);
        const taken = bead("verify", "taken");
        const { ask, calls } = host({ beads: [taken, { ...taken, id: "X-13" }] });

        expect(await ask({ ...STATUS, launches: ["launch-1", "launch-2"] })).toMatchObject({
            beads: { state: "in step", unpushed: true },
            launches: [
                { attempt: { id: BEAD_ATTEMPT, action: "finalised" } },
                { attempt: { id: second, action: "finalised" } },
            ],
        });
        expect(calls).toEqual(
            expect.arrayContaining([
                "beads:removeLabel:X-12:taken",
                "beads:removeLabel:X-13:taken",
            ]),
        );
        expect(calls).not.toContain("push");
    });

    it("says that there is something to push when the record cannot be read", async () => {
        mkdirSync(path.join(machine.state, "beads-unpushed.json"));

        expect(await host().ask(STATUS)).toMatchObject({ beads: { unpushed: true } });
    });
});

describe("A host pulls before it launches a Beads task", () => {
    const LAUNCH_BEAD: LaunchRequest = { ...LAUNCH, task: BEAD };

    beforeEach(() => {
        holdPrerequisites();
        vi.spyOn(STAGES.get("implement")!, "prompt").mockReturnValue("the prompt");
    });

    it("Task created today: finds the task that the pull brings, and launches it", async () => {
        const { ask, calls } = host({
            onPull: (tasks) => {
                tasks.push(bead("implement"));
            },
        });

        expect(await ask(LAUNCH_BEAD)).toMatchObject({
            outcome: "launched",
            attempt: { id: BEAD_ATTEMPT, state: "started" },
        });
        expect(calls.indexOf("pull")).toBeLessThan(calls.indexOf("beads:list"));
    });

    it.each<[string, Machine, string]>([
        [
            "the pull fails",
            { pull: { ...NO_ROUTE, kind: "pull" } },
            "the pull failed: no route to the remote",
        ],
        [
            "a conflict is unresolved",
            { pull: { ok: false, kind: "conflict", error: "2 conflicts" } },
            "a conflict is unresolved: 2 conflicts",
        ],
        [
            "the database has no remote",
            { remotes: { ok: true, value: false } },
            "the Beads database has no remote",
        ],
        ["no sync is wired", { isUnwired: true }, "Beads cannot be pulled on this host"],
    ])(
        "Pull fails on the host: when %s, waits with that reason and writes nothing",
        async (_, options, reason) => {
            const { ask, readsOfBeads, workspace } = host({
                beads: [bead("implement")],
                ...options,
            });

            expect(await ask(LAUNCH_BEAD)).toEqual({
                schema: "autonomous.host-answer.v2",
                op: "launch",
                ok: true,
                outcome: "waits",
                waited: "beads-pull",
                reason,
                beads: { unpushed: false },
            });
            expect(await listRecords(machine.state)).toEqual([]);
            expect(readsOfBeads()).toEqual([]);
            expect(workspace.calls).toEqual([]);
        },
    );

    it("does not pull for a task of another source", async () => {
        const { ask, beadsSync } = host({
            linear: [issue("implement")],
            pull: { ...NO_ROUTE, kind: "pull" },
        });

        expect(await ask({ ...LAUNCH, task: LINEAR })).toMatchObject({ outcome: "launched" });
        expect(beadsSync).not.toHaveBeenCalled();
    });

    it("does not pull for a launch whose attempt it already has", async () => {
        await keep(attempt());
        const { ask, beadsSync } = host();

        expect(await ask(LAUNCH_BEAD)).toMatchObject({
            outcome: "launched",
            attempt: { id: BEAD_ATTEMPT },
        });
        expect(beadsSync).not.toHaveBeenCalled();
    });

    it("Beads disabled: fails with that reason, with no bd call", async () => {
        const { ask, beadsSync } = host({ config: disabled });

        expect(await ask(LAUNCH_BEAD)).toMatchObject({ ok: false, reason: "beads is not enabled" });
        expect(beadsSync).not.toHaveBeenCalled();
    });

    it("gives the pull what is left of 115 s, which leaves the grace of a stopped call within 120", async () => {
        const { ask, synced } = host({ takes: 15_000 });

        await ask(LAUNCH_BEAD);

        expect(synced.map(({ limit }) => limit)).toEqual([115_000, 100_000]);
    });
});
