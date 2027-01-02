import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AttemptRecord, AttemptState } from "../attempts/record.ts";
import {
    attemptDir,
    listRecords,
    promptPath,
    readRecord,
    receiptPath,
    receivedRecommendationPath,
    recommendationPath,
    recordPath,
    writeRecord,
} from "../attempts/state.ts";
import {
    fakeLabelPort,
    fakeSessions,
    fakeWorkspace,
    record,
    resolverOf,
} from "../attempts/test-fixtures.ts";
import type { AutonomousConfig, ConfigLoad } from "../config.ts";
import type { Exec } from "../exec.ts";
import { config, trackers } from "../label-triage/test-fixtures.ts";
import type { RunContext } from "../runner.ts";
import { githubWorkReader } from "../select/readers/github.ts";
import {
    fakeChezmoi,
    holdPrerequisites,
    locatedReader,
    REPOSITORY,
    selectContext,
    selectWorkspace,
    workTask,
    type SelectWorkspace,
} from "../select/test-fixtures.ts";
import type { WorkReader, WorkTask } from "../select/types.ts";
import type { SessionManager, SessionSpec } from "../sessions/manager.ts";
import { STAGES } from "../stages/registry.ts";
import type { WorkspaceManager } from "../workspace/manager.ts";
import { answerHostRequest } from "./answer.ts";
import { ATTEMPT, LAUNCH } from "./request-fixtures.ts";
import { parseHostAnswer, type AnswerTo, type LaunchRequest } from "./request.ts";

const SESSION = "session-1";
const LABELS = ["personal", "AFK", "implement"];

let machine: SelectWorkspace;

beforeEach(() => {
    machine = selectWorkspace();
    holdPrerequisites();
    vi.spyOn(STAGES.get("implement")!, "prompt").mockReturnValue("the prompt");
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

interface Machine {
    tasks?: WorkTask[] | string;
    chezmoi?: Record<string, unknown> | string; // `chezmoi data`, or its error
    sessions?: Partial<SessionManager>;
    prepare?: WorkspaceManager["prepare"];
    config?: (own: AutonomousConfig) => AutonomousConfig | ConfigLoad;
    readers?: WorkReader[];
    addLabelErrors?: Record<string, string>;
    advice?: Exec;
    pull?: Parameters<typeof fakeLabelPort>[1]; // by default the branch has no pull request
}

const labelPort = (
    calls: string[],
    { pull = { open: false } }: Machine,
): ReturnType<typeof fakeLabelPort> => fakeLabelPort(calls, pull);

// A host that can launch DOT-9, a personal task in `implement`, in its own repository.
function host(options: Machine = {}) {
    const calls: string[] = [];
    const tasks = options.tasks ?? [workTask("linear", "DOT-9", LABELS)];
    const tracked = trackers(
        calls,
        { linear: tasks },
        { linear: { createsLabels: true, addLabelErrors: options.addLabelErrors ?? {} } },
    );
    const sessions = fakeSessions({
        calls,
        placement: succeed("Repo"),
        create: succeed({ id: SESSION, group: "Repo" }),
        start: succeed(undefined),
        ...options.sessions,
    });
    const workspace = fakeWorkspace({
        prepare: options.prepare ?? succeed({ path: join(machine.root, "wt"), created: true }),
    });
    const own = { ...config(), workspace: { root: machine.root } };
    const base = selectContext({
        calls,
        readers: options.readers ?? [locatedReader("linear", tasks, calls)],
        workspace: machine,
        trackers: tracked,
        chezmoi: fakeChezmoi(options.chezmoi ?? { machineType: "personal" }, calls),
        config: options.config?.(own) ?? own,
        args: { apply: true },
    });
    const pull = labelPort(calls, options);
    const ctx: RunContext = {
        ...base,
        io: {
            ...base.io,
            pullRequests: () => pull.port,
            sessions: () => resolverOf(sessions),
            workspace: () => workspace,
            naming: fail("no model"),
            advice: options.advice ?? fail("no model"),
        },
    };
    const ask = async (request: LaunchRequest = LAUNCH): Promise<AnswerTo<LaunchRequest>> => {
        const answer = await answerHostRequest(JSON.stringify(request), {
            ctx,
            now: () => ctx.now,
            copyDir: "/unused/copy",
            openspecIn: () => fail("unused"),
        });
        const read = parseHostAnswer(JSON.stringify(answer), request);
        if (read.kind !== "answer") {
            throw new Error(JSON.stringify(read));
        }
        expect(read.answer).toEqual(answer);
        return read.answer;
    };
    const created = () => calls.filter((call) => call.startsWith("create "));
    return { ask, calls, created, workspace, tracked, pull };
}

const records = async () => listRecords(machine.state);
const own = async (): Promise<AttemptRecord> =>
    readRecord(recordPath(attemptDir(machine.state, ATTEMPT)));

const launched = (state: AttemptState, session: string | null) => ({
    ok: true,
    op: "launch",
    outcome: "launched",
    attempt: { id: ATTEMPT, state, session },
    warnings: [],
});

const dispatched = (state: AttemptState, session: AttemptRecord["session"]): AttemptRecord =>
    record({
        id: ATTEMPT,
        task: { ...LAUNCH.task, title: "A task" },
        stage: "implement",
        state,
        session,
        dispatch: { launch: LAUNCH.launch, loopMachine: LAUNCH.loopMachine },
    });

describe("Launch on another host, on that host", () => {
    it("Launched on a host: holds the attempt as started with its prompt and workspace, and taken", async () => {
        const { ask, tracked } = host();

        expect(await ask()).toMatchObject(launched("started", SESSION));

        expect(await own()).toMatchObject({
            state: "started",
            workspace: { repository: join(machine.root, REPOSITORY) },
            named: false,
            dispatch: { launch: LAUNCH.launch, loopMachine: "laptop" },
        });
        expect(readFileSync(promptPath(attemptDir(machine.state, ATTEMPT)), "utf8")).toBe(
            "the prompt",
        );
        const read = await tracked.linear.readTask("DOT-9");
        expect(read.ok && read.value.labels).toContain("taken");
        expect(read.ok && read.value.labels).toContain("by-autonomous");
    });

    it("gives the judgement the recommendation that the task's earlier session left here", async () => {
        const id = "linear:DOT-9:proposal:1";
        const earlier = { ...LAUNCH.task, title: "A task" };
        await writeRecord(
            machine.state,
            record({ id, task: earlier, stage: "proposal", state: "completed" }),
        );
        const left = { model: "haiku", effort: "low", reason: "A small change." };
        const dir = attemptDir(machine.state, id);
        writeFileSync(receiptPath(dir), "{}");
        writeFileSync(
            recommendationPath(dir),
            JSON.stringify({ schema: "autonomous.recommendation.v1", stage: "implement", ...left }),
        );
        const prompts: unknown[] = [];
        const advice: Exec = async (...call) => {
            prompts.push(call);
            return Promise.resolve({ ok: false, error: "no model" });
        };

        expect(await host({ advice }).ask()).toMatchObject(launched("started", SESSION));

        expect(JSON.stringify(prompts)).toContain(left.reason);
        const kept = receivedRecommendationPath(attemptDir(machine.state, ATTEMPT));
        expect(JSON.parse(readFileSync(kept, "utf8"))).toMatchObject({ from: id, ...left });
    });

    it("Label not added: answers launched with the warning", async () => {
        const { ask } = host({ addLabelErrors: { "by-autonomous": "linear issue update: 503" } });

        const answer = await ask();

        expect(answer).toMatchObject({
            ...launched("started", SESSION),
            warnings: [expect.stringMatching(/^warning: by-autonomous: linear issue update: 503/)],
        });
        expect((await own()).state).toBe("started");
        // Asked again, the attempt is the answer; the warning belonged to the launch.
        expect(await ask()).toMatchObject(launched("started", SESSION));
    });

    it.each([
        ["a grill-me stage", "grill-me", ["personal", "grill-me"]],
        ["an HITL task", "implement", ["personal", "HITL", "implement"]],
    ] as const)("Any stage and autonomy: launches %s", async (_, stage, labels) => {
        vi.spyOn(STAGES.get("grill-me")!, "prompt").mockReturnValue("the prompt");
        const { ask } = host({ tasks: [workTask("linear", "DOT-9", [...labels])] });

        expect(await ask({ ...LAUNCH, stage })).toMatchObject({
            outcome: "launched",
            attempt: { id: `linear:DOT-9:${stage}:1`, state: "started" },
        });
    });

    it("Session launched by a loop on another machine: marks the title, in the project's group", async () => {
        const { ask, created } = host();

        await ask();

        const spec = JSON.parse(created()[0]!.slice("create ".length)) as SessionSpec;
        expect(spec.title).toMatch(/^📡\|🌴\S+ .+ \(DOT-9\)$/);
        expect(spec.project).toBe(REPOSITORY);
        expect((await own()).session).toMatchObject({ title: spec.title, group: "Repo" });
    });
});

describe("Launch on another host: the pull request labels, on that host", () => {
    it("brings the pull request in line there", async () => {
        const { ask, pull } = host({ pull: { carries: ["proposal"] } });

        expect(await ask()).toMatchObject({ outcome: "launched", warnings: [] });

        expect(pull.carries()).toEqual(["AFK", "by-autonomous", "implement"]);
    });

    it("answers launched with the warning, after that of the by-autonomous label", async () => {
        const { ask } = host({
            pull: { failing: { find: "gh pr list: HTTP 503" } },
            addLabelErrors: { "by-autonomous": "linear issue update: 503" },
        });

        expect(await ask()).toMatchObject({
            outcome: "launched",
            warnings: [
                expect.stringMatching(/^warning: by-autonomous: /),
                expect.stringMatching(
                    /^warning: pull request labels: finding the pull request of .+: gh pr list: HTTP 503$/,
                ),
            ],
        });
    });
});

describe("What a host answers to a launch", () => {
    it("Prerequisite not met: waits with its reason, and writes nothing", async () => {
        vi.spyOn(STAGES.get("implement")!, "prerequisites").mockResolvedValue({
            ok: false,
            reason: "the repository has no openspec",
        });
        const { ask, calls, workspace } = host();

        expect(await ask()).toMatchObject({
            outcome: "waits",
            waited: "prerequisites",
            reason: "the repository has no openspec",
        });
        expect(await records()).toEqual([]);
        expect(workspace.calls).toEqual([]);
        expect(calls.filter((call) => /addLabel|^create/.test(call))).toEqual([]);
    });

    it("Repository gone since the status call: fails, naming the repository's signals", async () => {
        rmSync(join(machine.root, REPOSITORY), { recursive: true });
        const { ask } = host();

        const answer = await ask();

        expect(answer).toMatchObject({ ok: false, op: "launch" });
        expect(!answer.ok && answer.reason).toContain(`linear signals [${REPOSITORY}]`);
        expect(await records()).toEqual([]);
    });

    it.each<[string, string[], string, string]>([
        ["carries taken", [...LABELS, "taken"], "excluded", "taken"],
        ["carries no-loop, since it is not named", [...LABELS, "no-loop"], "excluded", "no-loop"],
        ["moved on", ["personal", "AFK", "verify"], "stage-moved", "it is in verify"],
        ["is between two stages", [...LABELS, "verify"], "stage-moved", "no single stage"],
    ])("waits when the task %s", async (_, labels, waited, reason) => {
        const { ask, created } = host({ tasks: [workTask("linear", "DOT-9", labels)] });

        expect(await ask()).toMatchObject({
            outcome: "waits",
            waited,
            reason: expect.stringContaining(reason) as string,
        });
        expect(created()).toEqual([]);
        expect(await records()).toEqual([]);
    });

    it("waits when the task is not open", async () => {
        expect(await host({ tasks: [] }).ask()).toMatchObject({
            outcome: "waits",
            waited: "not-open",
        });
    });

    it("waits when an attempt of the task that is not this launch's holds it", async () => {
        await writeRecord(
            machine.state,
            record({
                id: "linear:DOT-9:proposal:1",
                task: { ...LAUNCH.task, title: "A task" },
                stage: "proposal",
            }),
        );

        expect(await host().ask()).toMatchObject({ outcome: "waits", waited: "open-attempt" });
        expect(await records()).toHaveLength(1);
    });

    it.each<[string, Machine, string]>([
        [
            "its configuration does not load",
            { config: () => ({ ok: false, path: "/c", error: "$.sources is missing" }) },
            "$.sources is missing",
        ],
        [
            "the task's source is not enabled",
            {
                config: (c) => ({
                    ...c,
                    sources: { ...c.sources, linear: { ...c.sources.linear, enabled: false } },
                }),
            },
            "linear is not enabled",
        ],
        ["its tracker cannot be read", { tasks: "not logged in" }, "linear: not logged in"],
        ["its scope cannot be read", { chezmoi: "no chezmoi" }, "chezmoi data: no chezmoi"],
        [
            "its worktree cannot be created",
            { prepare: fail("wt: no space left") },
            "wt: no space left",
        ],
        [
            "its session manager does not answer",
            { sessions: { placement: fail("rex: no server") } },
            "rex: no server",
        ],
    ])("fails when %s, with the reason and no attempt", async (_, options, reason) => {
        const { ask, created } = host(options);

        expect(await ask()).toEqual({
            schema: "autonomous.host-answer.v1",
            op: "launch",
            ok: false,
            reason,
        });
        expect(created()).toEqual([]);
        expect(await records()).toEqual([]);
    });

    it("fails when its configuration does not list the task's GitHub repository", async () => {
        const issue = {
            number: 9,
            title: "A task",
            body: "",
            state: "OPEN",
            updatedAt: "2026-01-01T00:00:00Z",
            labels: LABELS.map((name) => ({ name })),
            blockedBy: { nodes: [], totalCount: 0 },
            blocking: { nodes: [], totalCount: 0 },
        };
        const gh: Exec = async (args) => {
            const isOpen = args.includes("owner/repo") && args.includes("open");
            return Promise.resolve({ ok: true, stdout: JSON.stringify(isOpen ? [issue] : []) });
        };
        const github = { enabled: true, repos: ["owner/other"] };
        const { ask } = host({
            config: (c) => ({ ...c, sources: { ...c.sources, github } }),
            readers: [githubWorkReader(gh, github)],
        });

        const answer = await ask({ ...LAUNCH, task: { source: "github", id: "owner/repo#9" } });

        expect(answer).toMatchObject({ ok: false, op: "launch" });
        expect(!answer.ok && answer.reason).toContain("owner/repo");
        expect(await records()).toEqual([]);
    });

    it("waits when a task of a GitHub repository it lists is not open", async () => {
        const gh: Exec = async () => Promise.resolve({ ok: true, stdout: "[]" });
        const github = { enabled: true, repos: ["owner/repo"] };
        const { ask } = host({
            config: (c) => ({ ...c, sources: { ...c.sources, github } }),
            readers: [githubWorkReader(gh, github)],
        });

        const answer = await ask({ ...LAUNCH, task: { source: "github", id: "owner/repo#9" } });

        expect(answer).toMatchObject({ ok: true, outcome: "waits", waited: "not-open" });
    });

    it("fails when the session cannot be created", async () => {
        const { ask } = host({ sessions: { create: fail("rex: no window") } });

        expect(await ask()).toMatchObject({ ok: false, reason: "rex: no window" });
    });

    it("fails when a record cannot be read", async () => {
        await mkdir(recordPath(attemptDir(machine.state, ATTEMPT)), { recursive: true });

        expect(await host().ask()).toMatchObject({ ok: false, op: "launch" });
    });
});

describe("Scope changed on the host", () => {
    const WORK = workTask("linear", "DOT-9", ["work", "AFK", "implement"]);

    it("launches nothing and answers that it does not accept the task's scope", async () => {
        const { ask, created } = host({ tasks: [WORK] });

        expect(await ask()).toMatchObject({
            outcome: "waits",
            waited: "excluded",
            reason: "linear:DOT-9 is excluded: scope not accepted on this machine",
        });
        expect(created()).toEqual([]);
        expect(await records()).toEqual([]);
    });

    it("says so even when the host lacks the repository", async () => {
        rmSync(join(machine.root, REPOSITORY), { recursive: true });

        expect(await host({ tasks: [WORK] }).ask()).toMatchObject({
            outcome: "waits",
            waited: "excluded",
        });
    });

    it("launches it when the host's scope is work", async () => {
        expect(await host({ tasks: [WORK], chezmoi: { machineType: "work" } }).ask()).toMatchObject(
            {
                outcome: "launched",
            },
        );
    });
});

describe("A launch request is carried out once", () => {
    it("Same request twice: creates no second attempt and answers the first", async () => {
        const { ask, created } = host();

        const first = await ask();

        expect(await ask()).toEqual(first);
        expect(created()).toHaveLength(1);
        expect(await records()).toHaveLength(1);
    });

    // A launch cut short, or one whose session is gone since.
    it.each<[AttemptState, string | null]>([
        ["pending", null],
        ["aborted", null],
        ["created", SESSION],
        ["completed", SESSION],
        ["discarded", SESSION],
    ])("answers an attempt that is %s as it stands, launching nothing", async (state, id) => {
        const session = { ...record().session!, id };
        await writeRecord(machine.state, dispatched(state, session));
        const { ask, calls } = host({ config: () => ({ ok: false, path: "/c", error: "broken" }) });

        expect(await ask()).toMatchObject(launched(state, id));
        expect(calls).toEqual([]);
        expect((await own()).state).toBe(state);
    });

    it("answers the attempt of a launch that failed after its record was written", async () => {
        const broken = host({ sessions: { create: fail("rex: no window") } });
        await broken.ask();

        expect(await host().ask()).toMatchObject(launched("pending", null));
    });
});

describe("the run lock of a launch", () => {
    it("is held while it launches and released after", async () => {
        const lock = join(machine.state, "run.lock");
        const seen: boolean[] = [];
        const { ask } = host({
            sessions: {
                start: async () => {
                    seen.push(existsSync(lock));
                    return Promise.resolve({ ok: true, value: undefined });
                },
            },
        });

        await ask();

        expect([...seen, existsSync(lock)]).toEqual([true, false]);
    });

    it("that cannot be taken at all is the host's failure, not a busy host", async () => {
        mkdirSync(join(machine.state, "run.lock"));

        const answer = await host().ask();

        expect(answer).toMatchObject({ ok: false, op: "launch" });
        expect(!answer.ok && answer.reason).toContain("cannot take");
    });
});
