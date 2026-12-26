import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { writeRecord } from "../attempts/state.ts";
import { record } from "../attempts/test-fixtures.ts";
import type { CapacityData } from "../capacity/step.ts";
import type { Scope } from "../config.ts";
import type { IterationHost } from "../dispatch/iteration-hosts.ts";
import { updatePointer } from "../dispatch/pointers.ts";
import {
    answered,
    asleep,
    ATTEMPT,
    dispatched,
    hostIn,
    hostOut,
    iterationHost,
    pointersOf,
} from "../dispatch/test-fixtures.ts";
import type { HostReply } from "../hosts/ask.ts";
import { excluded, waiting } from "../hosts/request-fixtures.ts";
import type { HostTask } from "../hosts/request-host-task.ts";
import type { CompareRequest, HostRequest, StatusAnswer } from "../hosts/request.ts";
import type { RunContext, StepOutcome, StepResult } from "../runner.ts";
import { config } from "../label-triage/test-fixtures.ts";
import { implementStage } from "../stages/implement/stage.ts";
import { proposalStage } from "../stages/proposal/stage.ts";
import { selectCandidates } from "./candidates.ts";
import { hostChecks } from "./host-checks.ts";
import { selectStep } from "./step.ts";
import {
    fakeChezmoi,
    fakePullRequests,
    fakeReader,
    fakeSelection,
    holdPrerequisites,
    type PullRequestFacts,
    REPOSITORY,
    selectContext,
    selectWorkspace,
    type SelectWorkspace,
    workTask,
} from "./test-fixtures.ts";
import type { ReviewBotsWait, SelectionExec, WorkTask } from "./types.ts";

let workspace: SelectWorkspace;

beforeEach(() => {
    workspace = selectWorkspace();
    holdPrerequisites();
});

afterEach(async () => {
    vi.restoreAllMocks();
    await workspace.remove();
});

const linear = (id: string, labels: string[], overrides: Partial<WorkTask> = {}) =>
    workTask("linear", id, labels, { project: REPOSITORY, ...overrides });

const DOT9 = linear("DOT-9", ["work", "AFK", "implement"]);
const personalDot9 = linear("DOT-9", ["personal", "AFK", "implement"]);
const OTHER = linear("DOT-1", ["personal", "AFK", "proposal"]);

const says = (changes: Partial<StatusAnswer> = {}) => answered({ launches: [], ...changes });
const studio = (changes: Partial<StatusAnswer> = {}) => iterationHost("studio", [], says(changes));
const holding = (...tasks: HostTask[]) => studio({ tasks });
const clear = waiting({ kind: "clear" }, { stage: "implement" });

const PERSONAL = { ok: true, scope: "personal" } as const;
const NO_QUOTA = { outcome: "wait", reason: "weekly window exhausted" } as const;
const NO_REPOSITORY: StatusAnswer["repositories"] = { ok: true, names: [] };

// As `quota-gate` leaves an iteration with hosts: it advances for any of them.
const gate = (local: StepOutcome): StepResult => ({
    step: "quota-gate",
    tier: "code",
    outcome: "advance",
    reasons: [],
    data: { local },
});

// The attempts of the loop open here and on other hosts, all of them in a work slot.
function capacity(here: number, elsewhere: string[]): StepResult {
    const none = { occupied: 0, limit: 9, source: "file", attempts: [], named: [], full: false };
    const work = {
        ...none,
        attempts: Array.from({ length: here }, () => ATTEMPT),
        dispatched: elsewhere.map((host) => ({ host })),
    };
    const data = { grill: none, work, merge: none } as unknown as CapacityData;
    return { step: "capacity", tier: "code", outcome: "advance", reasons: [], data };
}

interface Run {
    hosts?: IterationHost[];
    machine?: Scope;
    quota?: StepOutcome;
    slots?: StepResult;
    selection?: SelectionExec;
    pullRequests?: PullRequestFacts; // absent, reading a pull request fails the test
    askHost?: RunContext["askHost"];
    args?: Partial<RunContext["args"]>;
    listed?: string[]; // the hosts of the configuration, which only their order needs
}

const ITERATION = { loop: true, apply: true };

function select(tasks: WorkTask[], run: Run = {}) {
    const { hosts, machine = "personal", quota = "advance", slots, askHost } = run;
    const calls: string[] = [];
    const ctx = selectContext({
        workspace,
        calls,
        chezmoi: fakeChezmoi({ machineType: machine }, calls),
        readers: [fakeReader("linear", tasks, calls)],
        results: [...(slots === undefined ? [] : [slots]), gate(quota)],
        args: run.args ?? ITERATION,
        config: { ...config(), hosts: (run.listed ?? []).map((label) => ({ label })) },
        ...(run.selection === undefined ? {} : { selection: run.selection }),
        ...(run.pullRequests === undefined
            ? {}
            : { pullRequests: fakePullRequests(calls, run.pullRequests) }),
    });
    return selectStep.run({
        ...ctx,
        ...(hosts === undefined ? {} : { hosts }),
        ...(askHost === undefined ? {} : { askHost }),
    });
}

type Result = Awaited<ReturnType<typeof select>>;

const selectedId = ({ data }: Result) => data.selected?.id ?? null;
const able = ({ data }: Result) =>
    data.hostEligibility?.able.map((host) => (host.kind === "local" ? "here" : host.label));

function exclusionOf({ data }: Result, id = "DOT-9") {
    const found = data.excluded.find((task) => task.id === id);
    return found && { reason: found.reason, detail: found.detail, stuck: found.stuck };
}

// An attempt of the task ended there, so the host is the task's.
async function heldBy(host: string): Promise<void> {
    const { launch } = await dispatched(workspace.state, { host });
    await updatePointer(workspace.state, launch, { state: "completed", open: false });
}

describe("A task whose host is out is excluded", () => {
    it("Host unreachable: excluded with the host and the reason, and another candidate is selected", async () => {
        await heldBy("studio");
        const hosts = [iterationHost("studio", [], asleep("studio"))];

        const result = await select([DOT9, OTHER], { hosts });

        expect(exclusionOf(result)).toEqual({
            reason: "host-out",
            detail: "studio is out: unreachable",
            stuck: false,
        });
        expect(selectedId(result)).toBe("DOT-1");
        expect(selectStep.render(result)).toContain(
            "its host is out: 1\n      linear → DOT-9 → Task DOT-9 → studio is out: unreachable",
        );
    });

    it("Host back: the task is a candidate that only its host can take", async () => {
        await heldBy("studio");
        const result = await select([DOT9], { hosts: [holding(clear)] });
        expect(selectedId(result)).toBe("DOT-9");
        expect(able(result)).toEqual(["studio"]);
    });

    it.each<[string, IterationHost, string]>([
        [
            "out of quota",
            studio({ quota: NO_QUOTA }),
            "studio is out: no quota: weekly window exhausted",
        ],
        [
            "out in the inventory",
            iterationHost("studio", [], null, {
                label: "studio",
                state: "out",
                reason: "not logged in",
                detail: "claude has no account",
            }),
            "studio is out: not logged in: claude has no account",
        ],
        [
            "of a schema the loop does not read",
            iterationHost("studio", [], {
                kind: "other-schema",
                schema: "v9",
                reason: "studio: it answers v9",
            }),
            "studio is out: version unreadable: it answers v9",
        ],
        [
            "no longer listed",
            iterationHost("laptop", [], says()),
            "studio is out: no longer listed",
        ],
    ])("a host %s is told with that reason", async (_name, host, detail) => {
        await heldBy("studio");
        const result = await select([DOT9], { hosts: [host] });
        expect(exclusionOf(result)).toMatchObject({ reason: "host-out", detail });
    });

    it("this machine out of quota keeps a task whose attempts are here", async () => {
        const task = { source: "linear", id: "DOT-9", title: "A task" } as const;
        await writeRecord(
            workspace.state,
            record({ id: ATTEMPT, task, stage: "implement", state: "completed" }),
        );
        const result = await select([personalDot9], { hosts: [studio()], quota: "wait" });
        expect(exclusionOf(result)).toMatchObject({
            reason: "host-out",
            detail: "this machine is out: no quota",
        });
    });

    it("comes after split and before the checks of the host's repository", async () => {
        await heldBy("studio");
        const hosts = [studio({ quota: NO_QUOTA, repositories: NO_REPOSITORY })];
        const split = { ...DOT9, children: ["DOT-10"] };
        expect(exclusionOf(await select([split], { hosts }))?.reason).toBe("split");
        expect(exclusionOf(await select([DOT9], { hosts }))?.reason).toBe("host-out");
    });
});

describe("A task no host can take is excluded", () => {
    it("No work host: excluded with each host's reason", async () => {
        const hosts = [iterationHost("studio", [], null, hostOut("studio", "not logged in"))];
        const result = await select([DOT9], { hosts });
        expect(exclusionOf(result)).toEqual({
            reason: "no-host",
            detail: "this machine is personal; studio is out: not logged in",
            stuck: false,
        });
        expect(result.reasons).toEqual(["1 no host"]);
    });

    it("The task's host no longer accepts its scope: excluded with each host's reason, not stuck", async () => {
        await heldBy("studio");
        const result = await select([DOT9], {
            hosts: [studio({ scope: PERSONAL, tasks: [clear] })],
        });
        expect(exclusionOf(result)).toEqual({
            reason: "no-host",
            detail: "this machine is personal; studio is personal",
            stuck: false,
        });
    });

    it("Another candidate goes on: the second is selected in the same iteration", async () => {
        const result = await select([DOT9, OTHER], { hosts: [studio({ scope: PERSONAL })] });
        expect(exclusionOf(result)?.reason).toBe("no-host");
        expect(selectedId(result)).toBe("DOT-1");
    });

    it("comes before no free slot", async () => {
        const full = capacity(0, []);
        (full.data as CapacityData).work.full = true;
        const result = await select([DOT9, personalDot9], {
            hosts: [studio({ scope: PERSONAL })],
            slots: full,
        });
        expect(result.data.excluded.map(({ reason }) => reason)).toEqual([
            "no-host",
            "no-free-slot",
        ]);
    });
});

it("no path of a host's runner reaches the step's data, reasons or report", async () => {
    await heldBy("laptop");
    const out = iterationHost("laptop", [], null, hostOut("laptop", "not logged in"));
    const lost = linear("DOT-3", ["work", "AFK", "implement"]);
    const hosts = [studio(), out];
    expect(hosts.map(({ inventory }) => inventory?.runner)).not.toContain(undefined);
    for (const tasks of [
        [DOT9, OTHER],
        [DOT9, lost],
    ]) {
        const result = await select(tasks, { hosts });
        expect(result.data.hostEligibility).toBeDefined();
        expect(JSON.stringify(result) + selectStep.render(result)).not.toContain("run.ts");
    }
});

describe("Scopes with hosts listed", () => {
    it("Personal loop machine with a work host: the work task is selected for studio", async () => {
        const result = await select([DOT9], { hosts: [studio()] });
        expect(selectedId(result)).toBe("DOT-9");
        expect(able(result)).toEqual(["studio"]);
        expect(result.data.hostEligibility?.refused).toEqual([
            { host: { kind: "local" }, out: false, reason: "scope", detail: "personal" },
        ]);
    });

    it("Both scopes: the personal grill is selected and the work task set aside", async () => {
        const grill = linear("DOT-2", ["personal", "grill-me"]);
        const result = await select([DOT9, grill], { hosts: [studio()] });
        expect(selectedId(result)).toBe("DOT-2");
        expect(result.data.setAside).toMatchObject([{ id: "DOT-9", reason: "lower-scope-tier" }]);
    });

    it("Stuck work task: a work task no host has the repository of is stuck", async () => {
        const lost = linear("DOT-9", ["work", "AFK", "implement"], { project: "lost" });
        const result = await select([lost], { hosts: [studio()] });
        expect(exclusionOf(result)).toEqual({
            reason: "repository",
            detail: "no repository under the workspace root matches linear signals [lost]",
            stuck: true,
        });
    });

    it("tells the scopes the iteration accepts, and none in a run that knows no host", async () => {
        const scopes = async (run: Run) => (await select([DOT9], run)).data.acceptedScopes;
        expect(await scopes({ hosts: [studio()] })).toEqual(["personal", "work"]);
        expect(await scopes({ hosts: [iterationHost("studio", [], asleep("studio"))] })).toEqual([
            "personal",
        ]);
        expect(await scopes({})).toBeUndefined();
    });

    it("Work task with a work host in: it is not excluded for its scope", async () => {
        const result = await select([DOT9], { hosts: [studio()] });
        expect(result.data.excluded).toEqual([]);
    });
});

describe("Checks of a task on its host", () => {
    it("Merge asked later on the host: excluded as asked later until the time it answered", async () => {
        await heldBy("studio");
        const until = "2026-09-23T13:10:00.000Z";
        const later = { ...excluded({ reason: "asked-later", until }), stage: "ready-to-merge" };
        const task = linear("DOT-9", ["work", "AFK", "ready-to-merge"]);
        const result = await select([task], { hosts: [holding(later as HostTask)] });
        expect(result.data.excluded).toMatchObject([{ reason: "asked-later", until }]);
    });

    it("a task its host says is clear needs no check here", async () => {
        await heldBy("studio");
        const checks = vi.spyOn(implementStage, "prerequisites");
        const result = await select([{ ...DOT9, project: "elsewhere" }], {
            hosts: [studio({ tasks: [clear], repositories: { ok: true, names: ["elsewhere"] } })],
        });
        expect(able(result)).toEqual(["studio"]);
        expect(checks).not.toHaveBeenCalled();
    });

    it.each<[string, HostTask, object]>([
        [
            "repository",
            excluded({ reason: "repository", detail: "none matches" }),
            { reason: "repository", detail: "studio: none matches", stuck: true },
        ],
        [
            "waiting for replies",
            excluded({ reason: "waiting-for-replies", detail: "waiting for your replies" }),
            { reason: "waiting-for-replies", detail: "waiting for your replies", stuck: false },
        ],
        [
            "unreadable",
            waiting({ kind: "unreadable", error: "gh failed" }, { stage: null }),
            { reason: "host-out", detail: "studio cannot check the task: gh failed", stuck: false },
        ],
        [
            "of another stage, left for the next iteration",
            waiting({ kind: "clear" }, { stage: "verify" }),
            {
                reason: "host-out",
                detail: "studio checked the task for verify, and it is now in external-review",
                stuck: false,
            },
        ],
    ])("takes the host's own check: %s", async (_name, told, expected) => {
        await heldBy("studio");
        const task = linear("DOT-9", ["work", "AFK", "external-review"]);
        const result = await select([task], { hosts: [holding(told)] });
        expect(exclusionOf(result)).toEqual(expected);
    });

    describe("a task that the configuration of its host leaves out", () => {
        const detail = "sources.github.repos does not list acme/shop";
        const told = waiting(
            { kind: "excluded", exclusion: { reason: "repository", detail } },
            { scope: null, stage: "verify" },
        );

        it.each(["verify", "external-review"])(
            "in %s: excluded as repository with the host and the setting, stuck",
            async (stage) => {
                await heldBy("studio");
                const task = linear("DOT-9", ["work", "AFK", stage]);
                const result = await select([task], { hosts: [holding(told)] });
                expect(exclusionOf(result)).toEqual({
                    reason: "repository",
                    detail: `studio: ${detail}`,
                    stuck: true,
                });
                expect(selectStep.render(result)).not.toContain("its host is out");
            },
        );

        it("keeps the loop's own exclusion of a taken task", async () => {
            await heldBy("studio");
            const task = linear("DOT-9", ["work", "AFK", "verify", "taken"]);
            const result = await select([task], { hosts: [holding(told)] });
            expect(exclusionOf(result)?.reason).toBe("taken");
        });

        it("is not told when the loop does not list the task", async () => {
            await heldBy("studio");
            const result = await select([OTHER], { hosts: [holding(told)] });
            expect(result.data.excluded).toEqual([]);
        });

        it("still says that its host is out when it has no quota", async () => {
            await heldBy("studio");
            const task = linear("DOT-9", ["work", "AFK", "verify"]);
            const result = await select([task], {
                hosts: [studio({ quota: NO_QUOTA, tasks: [told] })],
            });
            expect(exclusionOf(result)?.reason).toBe("host-out");
        });
    });

    it.each<[string, HostTask[] | null, string]>([
        ["a task the host did not list", [], "studio does not offer the task in this iteration"],
        [
            "a host whose run lock was held",
            null,
            "studio checked no task: another run there held its run lock",
        ],
    ])("%s is not clear", async (_name, tasks, detail) => {
        await heldBy("studio");
        const result = await select([DOT9], { hosts: [studio({ tasks })] });
        expect(exclusionOf(result)).toEqual({ reason: "host-out", detail, stuck: false });
    });

    it("tells the repository its host lacks, even when this machine has it", async () => {
        await heldBy("studio");
        const result = await select([personalDot9], {
            hosts: [studio({ repositories: NO_REPOSITORY })],
        });
        expect(exclusionOf(result)).toMatchObject({ reason: "repository", stuck: true });
        expect(exclusionOf(result)?.detail).toMatch(/^studio: no repository under/);
    });

    it("tells a task its host finished as merged once no tracker lists it", async () => {
        await heldBy("studio");
        const merged = excluded({ reason: "merged", detail: "pull request #12 is merged" });
        const result = await select([OTHER], { hosts: [holding(merged)] });
        expect(exclusionOf(result)).toEqual({
            reason: "merged",
            detail: "studio: pull request #12 is merged",
            stuck: false,
        });
        expect(selectedId(result)).toBe("DOT-1");
    });

    const draftWait = (draft: ReviewBotsWait["draft"]) =>
        excluded({
            reason: "waiting-for-review-bots",
            wait: {
                pullRequest: { number: 12, url: "https://example.test/pull/12" },
                draft,
                bots: [],
                running: [],
                reasons: ["coderabbit is waiting, 10 minutes left"],
            },
        });
    const inReview = linear("DOT-9", ["work", "AFK", "external-review"]);

    it.each([
        ["the loop does not list", [OTHER]],
        ["the loop lists", [inReview]],
    ])("tells the draft its host marked ready, of a task %s", async (_name, tasks) => {
        await heldBy("studio");
        const result = await select(tasks, { hosts: [holding(draftWait("marked-ready"))] });
        expect(result.data.excluded).toMatchObject([{ id: "DOT-9", host: "studio" }]);
        expect(selectStep.render(result)).toMatch(
            /linear → DOT-9 → .* → studio: pull request #12: marked ready for review; coderabbit is waiting, 10 minutes left$/m,
        );
    });

    it.each(["left-draft", null] as const)(
        "leaves out an unlisted task whose host marked no draft ready: %s",
        async (draft) => {
            await heldBy("studio");
            const result = await select([OTHER], { hosts: [holding(draftWait(draft))] });
            expect(result.data.excluded).toEqual([]);
        },
    );

    it("the task's host marked its draft ready and has no quota: told on the line that says it is out", async () => {
        await heldBy("studio");
        const tasks = [draftWait("marked-ready")];
        const result = await select([inReview], { hosts: [studio({ quota: NO_QUOTA, tasks })] });
        expect(result.data.excluded).toMatchObject([{ id: "DOT-9", reason: "host-out" }]);
        expect(selectStep.render(result)).toMatch(
            /→ studio is out: no quota: weekly window exhausted → studio: pull request #12: marked ready for review$/m,
        );
    });

    it("a host marked the draft of a task launched by hand there: told on the line of this machine's own check", async () => {
        const here = linear("DOT-9", ["personal", "AFK", "external-review"]);
        const result = await select([here], {
            hosts: [holding(draftWait("marked-ready"))],
            pullRequests: { found: null },
        });
        expect(result.data.excluded).toMatchObject([
            { id: "DOT-9", reason: "waiting-for-review-bots" },
        ]);
        expect(selectStep.render(result)).toMatch(
            /→ the branch feature\/DOT-9-task-dot-9 has no open pull request → studio: pull request #12: marked ready for review$/m,
        );
    });

    it("a host marked the draft of a task that is stuck here: told on its line", async () => {
        const lost = { ...inReview, project: "lost" };
        const result = await select([lost], { hosts: [holding(draftWait("marked-ready"))] });
        expect(result.data.excluded).toMatchObject([{ reason: "repository", stuck: true }]);
        expect(selectStep.render(result)).toMatch(
            /\(work, repository\) → studio: pull request #12: marked ready for review$/m,
        );
    });

    it("a host marked the draft of a task that is a candidate here: told on its line, with no exclusion", async () => {
        const result = await select([personalDot9], {
            hosts: [holding(draftWait("marked-ready"))],
        });
        expect(selectedId(result)).toBe("DOT-9");
        expect(result.data.excluded).toEqual([]);
        expect(selectStep.render(result)).toMatch(
            /\(personal, implement\) → studio: pull request #12: marked ready for review$/m,
        );
    });

    it("a host no longer listed marked a draft: told and counted", async () => {
        const says = answered({ launches: [], tasks: [draftWait("marked-ready")] });
        const result = await select([], { hosts: [iterationHost("studio", [], says, null)] });
        expect(result.data.excluded).toMatchObject([{ id: "DOT-9", host: "studio" }]);
        expect(result.reasons).toEqual(["1 waiting for review bots"]);
    });

    it("the step is not evaluable: the draft a host marked ready is told", async () => {
        mkdirSync(join(workspace.state, "dispatched"));
        writeFileSync(join(workspace.state, "dispatched", "launch-1.json"), "{");
        const result = await select([inReview], { hosts: [holding(draftWait("marked-ready"))] });
        expect(result.outcome).toBe("not-evaluable");
        expect(result.data.excluded).toMatchObject([{ id: "DOT-9", host: "studio" }]);
    });

    it("tells a closed task its host could not finish, and leaves out one it does not tell", async () => {
        await heldBy("studio");
        const closed = linear("DOT-9", ["work", "ready-to-merge"], { closed: true });
        const merged = { reason: "merged", detail: "not finished", retry: true } as const;
        const told = { ...excluded(merged), stage: "ready-to-merge" } as HostTask;
        const failed = await select([closed], { hosts: [holding(told)] });
        expect(failed.data.excluded).toMatchObject([{ reason: "merged", retry: true }]);
        const untold = await select([closed], { hosts: [holding()] });
        expect(untold.data.excluded).toEqual([]);
    });
});

describe("Dispatched attempts exclude their task", () => {
    it.each<[string, Run]>([
        ["an iteration", { hosts: [studio()] }],
        ["a run outside the loop", { args: {} }],
        ["a dry iteration", { args: { loop: true } }],
    ])("Running on a host: excluded as open attempt in %s", async (_name, run) => {
        await dispatched(workspace.state);
        const result = await select([personalDot9], run);
        expect(exclusionOf(result)).toEqual({
            reason: "open-attempt",
            detail: `attempt ${ATTEMPT} is started on studio`,
            stuck: false,
        });
    });

    it.each<[string, Run]>([
        ["an iteration", { hosts: [studio()] }],
        ["a dry run", { args: {} }],
    ])("the text report of %s names the attempt and its host", async (_name, run) => {
        await dispatched(workspace.state);
        const text = selectStep.render(await select([personalDot9], run));
        expect(text).toContain(
            `    open attempt: 1\n      linear → DOT-9 → Task DOT-9 → attempt ${ATTEMPT} is started on studio\n`,
        );
    });

    it("the text report leaves an attempt of this machine without detail", async () => {
        const task = { source: "linear", id: "DOT-9", title: "A task" } as const;
        await writeRecord(
            workspace.state,
            record({ id: ATTEMPT, task, stage: "implement", state: "started" }),
        );
        const result = await select([personalDot9], { hosts: [studio()] });
        expect(exclusionOf(result)?.detail).toContain(ATTEMPT);
        expect(selectStep.render(result)).toContain(
            "    open attempt: 1\n      linear → DOT-9 → Task DOT-9\n",
        );
    });

    it("the text report tells an attempt retained on another host once", async () => {
        await dispatched(workspace.state, { state: "retained" });
        const text = selectStep.render(await select([DOT9], { hosts: [studio()] }));
        expect(text.split(`attempt ${ATTEMPT} is retained on studio`)).toHaveLength(2);
    });

    it("is stuck when the host last answered that the attempt is retained", async () => {
        await dispatched(workspace.state, { state: "retained" });
        const result = await select([DOT9], { hosts: [studio()] });
        expect(exclusionOf(result)).toMatchObject({ reason: "open-attempt", stuck: true });
    });

    it("names the cleanup still pending on the host", async () => {
        await dispatched(workspace.state, { state: "completed" });
        const result = await select([DOT9], { hosts: [studio()] });
        expect(exclusionOf(result)).toEqual({
            reason: "open-attempt",
            detail: `attempt ${ATTEMPT} is completed with a pending cleanup on studio`,
            stuck: false,
        });
    });

    it("names the launch while its attempt is not known", async () => {
        await dispatched(workspace.state, { attempt: null });
        const result = await select([DOT9], { hosts: [studio()] });
        expect(exclusionOf(result)).toEqual({
            reason: "open-attempt",
            detail: "the launch of linear:DOT-9 implement on studio is not settled yet",
            stuck: false,
        });
    });

    it("selects nothing when a pointer cannot be read", async () => {
        mkdirSync(join(workspace.state, "dispatched"));
        writeFileSync(join(workspace.state, "dispatched", "launch-1.json"), "{");
        const result = await select([OTHER], { args: {} });
        expect(result.outcome).toBe("not-evaluable");
        expect(result.reasons).toEqual([expect.stringContaining("launch-1.json")]);
    });
});

describe("Runs that do not dispatch", () => {
    const LOOP_ONLY =
        "the task's attempts are on studio, and only the loop with --apply launches there";

    it.each([
        ["a run without a task", { apply: true }],
        ["a dry iteration", { loop: true }],
    ])("%s excludes a task of another host as its host is out", async (_name, args) => {
        await heldBy("studio");
        const result = await select([personalDot9, OTHER], { args });
        expect(exclusionOf(result)).toEqual({
            reason: "host-out",
            detail: LOOP_ONLY,
            stuck: false,
        });
        expect(selectedId(result)).toBe("DOT-1");
        expect(result.data).not.toHaveProperty("hostEligibility");
    });

    it("an iteration that knows no host any more says that the task's host is not listed", async () => {
        await heldBy("studio");
        const result = await select([personalDot9]);
        expect(exclusionOf(result)?.detail).toBe("studio is out: no longer listed");
    });

    it("the checks that launch shares with select exclude a named task of another host", async () => {
        await heldBy("studio");
        const pointers = await pointersOf(workspace.state);
        const found = await selectCandidates([personalDot9], {
            config: config(),
            details: (tasks) => Promise.resolve({ ok: true, value: [...tasks] }),
            named: true,
            hosts: hostChecks([], pointers, null),
        });
        expect(found).toMatchObject({
            ok: true,
            value: { candidates: [], excluded: [{ reason: "host-out", detail: LOOP_ONLY }] },
        });
    });
});

describe("A task without a single repository is excluded", () => {
    const away = { ...personalDot9, project: "away" };

    it("Repository only on a listed host: only studio can take the task", async () => {
        const result = await select([away], {
            hosts: [studio({ repositories: { ok: true, names: ["away"] } })],
        });
        expect(result.data.excluded).toEqual([]);
        expect(able(result)).toEqual(["studio"]);
    });

    const HERE = "no repository under the workspace root matches linear signals [away]";
    const spentHost = hostOut("studio", "no quota");
    const AWAY = { ok: true as const, names: ["away"] };

    it.each<[string, IterationHost[], string]>([
        [
            "out in the inventory",
            [
                iterationHost("studio", [], null, {
                    label: "studio",
                    state: "out",
                    reason: "launch failed",
                    detail: "wt switch: no space left",
                }),
            ],
            "studio is out: launch failed: wt switch: no space left",
        ],
        ["not in the inventory yet", [], "studio is out: not in the inventory yet"],
        [
            "without an answer",
            [iterationHost("studio", [], asleep("studio"))],
            "studio is out: unreachable",
        ],
        [
            "with an answer that failed",
            [iterationHost("studio", [], { kind: "failed", reason: "studio: exit code 1" })],
            "studio is out: cannot be read: exit code 1",
        ],
        [
            "with an answer of another schema",
            [
                iterationHost("studio", [], {
                    kind: "other-schema",
                    schema: "v9",
                    reason: "studio: it answers v9",
                }),
            ],
            "studio is out: version unreadable: it answers v9",
        ],
        [
            "whose configuration or workspace cannot be read",
            [studio({ repositories: { ok: false, reason: "config.json: not valid JSON" } })],
            "studio's repositories cannot be read: config.json: not valid JSON",
        ],
        [
            "without quota whose configuration cannot be read",
            [
                iterationHost(
                    "studio",
                    [],
                    says({
                        quota: NO_QUOTA,
                        repositories: { ok: false, reason: "config.json: not valid JSON" },
                    }),
                    spentHost,
                ),
            ],
            "studio's repositories cannot be read: config.json: not valid JSON",
        ],
        [
            "out for its quota whose list has the repository",
            [iterationHost("studio", [], says({ quota: NO_QUOTA, repositories: AWAY }), spentHost)],
            "studio is out: no quota",
        ],
        [
            "out after a failed launch whose list has the repository",
            [
                iterationHost(
                    "studio",
                    [],
                    says({ repositories: AWAY }),
                    hostOut("studio", "launch failed"),
                ),
            ],
            "studio is out: launch failed",
        ],
        [
            "whose scope cannot be read and whose list has the repository",
            [studio({ scope: { ok: false, reason: "no chezmoi" }, repositories: AWAY })],
            "studio is out: scope unreadable: no chezmoi",
        ],
    ])("names a host %s after this machine's reason, still stuck", async (_name, hosts, tail) => {
        const result = await select([away], { hosts, listed: ["studio"] });
        expect(exclusionOf(result)).toEqual({
            reason: "repository",
            detail: `${HERE}; ${tail}`,
            stuck: true,
        });
        expect(selectStep.render(result)).toContain(`      ${HERE}; ${tail}\n`);
    });

    it.each<[string, Run]>([
        ["every host gave its list", { hosts: [studio()], listed: ["studio"] }],
        [
            "a host out for its quota gave a list without the repository",
            {
                hosts: [iterationHost("studio", [], says({ quota: NO_QUOTA }), spentHost)],
                listed: ["studio"],
            },
        ],
        ["no host is listed", {}],
        ["a run asks no host", { args: { apply: true }, listed: ["studio"] }],
    ])("gives this machine's reason alone when %s", async (_name, run) => {
        expect(exclusionOf(await select([away], run))?.detail).toBe(HERE);
    });

    it("names only the hosts that may have it, in the configuration's order", async () => {
        const silent = (label: string) => iterationHost(label, [], asleep(label));
        const result = await select([away], {
            hosts: [silent("mini"), studio(), silent("laptop")],
            listed: ["Tower", "laptop", "studio", "mini"],
        });
        expect(exclusionOf(result)?.detail).toBe(
            [
                HERE,
                "Tower is out: not in the inventory yet",
                "laptop is out: unreachable",
                "mini is out: unreachable",
            ].join("; "),
        );
    });

    it("leaves out the hosts for a task whose attempts are on this machine", async () => {
        const task = { source: "linear", id: "DOT-9", title: "A task" } as const;
        await writeRecord(
            workspace.state,
            record({ id: ATTEMPT, task, stage: "implement", state: "completed" }),
        );
        const hosts = [iterationHost("studio", [], asleep("studio"))];
        expect(exclusionOf(await select([away], { hosts }))?.detail).toBe(HERE);
    });

    it("a host out of quota still has its repository, so the task is not stuck", async () => {
        const result = await select([away], {
            hosts: [studio({ quota: NO_QUOTA, repositories: { ok: true, names: ["away"] } })],
        });
        expect(exclusionOf(result)).toMatchObject({ reason: "no-host", stuck: false });
    });
});

describe("The chosen task's prerequisites are checked", () => {
    const unmet = () => ({ ok: false as const, reason: "no change folder" });

    it("Task that goes to another host: its prerequisites are not checked here", async () => {
        const checks = vi.spyOn(implementStage, "prerequisites").mockResolvedValue(unmet());
        const result = await select([personalDot9], {
            hosts: [studio()],
            slots: capacity(2, ["studio"]),
        });
        expect(selectedId(result)).toBe("DOT-9");
        expect(able(result)).toEqual(["here", "studio"]);
        expect(checks).not.toHaveBeenCalled();
    });

    it("a task that dispatch keeps here is checked here", async () => {
        vi.spyOn(implementStage, "prerequisites").mockResolvedValue(unmet());
        const result = await select([personalDot9], {
            hosts: [studio()],
            slots: capacity(1, ["studio"]),
        });
        expect(exclusionOf(result)).toMatchObject({
            reason: "prerequisites",
            detail: "no change folder",
        });
    });

    it("a task that dispatch keeps here, past a run outside the loop, is checked here", async () => {
        vi.spyOn(implementStage, "prerequisites").mockResolvedValue(unmet());
        const slots = capacity(2, ["studio"]);
        (slots.data as CapacityData).work.outsideLoop = [ATTEMPT];
        const result = await select([personalDot9], { hosts: [studio()], slots });
        expect(exclusionOf(result)).toMatchObject({ reason: "prerequisites" });
    });

    it("the repository of a task that goes to another host is not checked here", async () => {
        const checks = vi.spyOn(proposalStage, "repositoryPrerequisites");
        await select([OTHER], { hosts: [studio()], quota: "wait" });
        expect(checks).not.toHaveBeenCalled();
        await select([OTHER], { hosts: [studio()] });
        expect(checks).toHaveBeenCalledOnce();
    });
});

describe("A launch that waits on a host", () => {
    const waits: IterationHost["waits"] = [
        { task: { source: "linear", id: "DOT-9" }, stage: "implement", reason: "no change folder" },
    ];

    it("Prerequisite missing on one host: this machine can take the task", async () => {
        const result = await select([personalDot9], { hosts: [{ ...studio(), waits }] });
        expect(able(result)).toEqual(["here"]);
    });

    it("Prerequisite missing on the task's host: stuck with the host's reason, and another is selected", async () => {
        await heldBy("studio");
        const result = await select([DOT9, OTHER], { hosts: [{ ...holding(clear), waits }] });
        expect(exclusionOf(result)).toEqual({
            reason: "prerequisites",
            detail: "studio: no change folder",
            stuck: true,
        });
        expect(selectedId(result)).toBe("DOT-1");
    });
});

describe("Comparison without local quota", () => {
    const pick = (id: string) => ({ source: "linear" as const, id, explanation: "It unblocks." });
    const SECOND = linear("DOT-10", ["work", "AFK", "implement"]);

    // Answers every request with `reply`, keeping which host was asked what.
    function asking(reply: (label: string) => HostReply<CompareRequest>) {
        const asked: { label: string; request: HostRequest }[] = [];
        const askHost = ((label: string, request: HostRequest) => {
            asked.push({ label, request });
            return Promise.resolve(reply(label));
        }) as NonNullable<RunContext["askHost"]>;
        return { asked, askHost };
    }

    const chooses = (id: string) =>
        asking(() => ({
            kind: "answered",
            answer: {
                schema: "autonomous.host-answer.v1",
                op: "compare",
                ok: true,
                answer: pick(id),
            },
        }));

    it("Two candidates and no local quota: studio compares, and the choice can go to studio", async () => {
        const { asked, askHost } = chooses("DOT-10");
        const selection = fakeSelection(() => ({ ok: false, error: "not here" }));
        const result = await select([DOT9, SECOND], {
            hosts: [studio()],
            quota: "wait",
            askHost,
            selection,
        });
        expect(asked).toMatchObject([
            {
                label: "studio",
                request: {
                    op: "compare",
                    model: "sonnet",
                    effort: "high",
                    machineScope: "personal",
                    candidates: [{ task: { id: "DOT-9" } }, { task: { id: "DOT-10" } }],
                },
            },
        ]);
        expect(selection.requests).toEqual([]);
        expect(selectedId(result)).toBe("DOT-10");
        expect(able(result)).toEqual(["studio"]);
        expect(result.tier).toBe("llm");
        expect(result.data.comparison).toEqual({ model: "sonnet", effort: "high", host: "studio" });
        expect(selectStep.render(result)).toContain("comparison: sonnet (high) on studio");
    });

    it("validates the host's choice as a local one", async () => {
        const { askHost } = chooses("DOT-404");
        const result = await select([DOT9, SECOND], { hosts: [studio()], quota: "wait", askHost });
        expect(result.outcome).toBe("not-evaluable");
        expect(result.reasons).toEqual(["selection linear:DOT-404 is not a candidate"]);
    });

    it("Work candidates: laptop, which is personal, receives nothing about them", async () => {
        const { asked, askHost } = chooses("DOT-9");
        const laptop = iterationHost("laptop", [], says({ scope: PERSONAL }), hostIn("laptop"));
        await select([DOT9, SECOND], { hosts: [laptop, studio()], quota: "wait", askHost });
        expect(asked.map(({ label }) => label)).toEqual(["studio"]);
    });

    it("asks the host with the fewest open attempts of this loop", async () => {
        const { asked, askHost } = chooses("DOT-9");
        const hosts = [studio(), iterationHost("laptop", [], says())];
        const slots = capacity(0, ["studio"]);
        await select([DOT9, SECOND], { hosts, quota: "wait", askHost, slots });
        expect(asked.map(({ label }) => label)).toEqual(["laptop"]);
    });

    it("One candidate: selected without a compare call", async () => {
        const { asked, askHost } = chooses("DOT-9");
        const result = await select([DOT9], { hosts: [studio()], quota: "wait", askHost });
        expect(selectedId(result)).toBe("DOT-9");
        expect(result.tier).toBe("code");
        expect(result.data.comparison).toBeNull();
        expect(asked).toEqual([]);
    });

    it("is not evaluable with the host's reason when the call fails, and asks no other host", async () => {
        const { asked, askHost } = asking((label) => asleep(label));
        const hosts = [studio(), iterationHost("laptop", [], says())];
        const result = await select([DOT9, SECOND], { hosts, quota: "wait", askHost });
        expect(result.outcome).toBe("not-evaluable");
        expect(result.reasons).toEqual([expect.stringContaining("studio could not be reached")]);
        expect(result.data.selected).toBeNull();
        expect(asked).toHaveLength(1);
    });

    it("compares here while this machine has quota", async () => {
        const { asked, askHost } = chooses("DOT-9");
        const selection = fakeSelection(() => ({ ok: true, answer: pick("DOT-10") }));
        const result = await select([DOT9, SECOND], { hosts: [studio()], askHost, selection });
        expect(selectedId(result)).toBe("DOT-10");
        expect(result.data.comparison).toEqual({ model: "sonnet", effort: "high" });
        expect(asked).toEqual([]);
    });
});
