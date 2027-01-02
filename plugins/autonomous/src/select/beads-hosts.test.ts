// Where a Beads task can go, as `select` tells it.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { beadsPull } from "../beads-pull/test-fixtures.ts";
import type { BeadsPullData } from "../beads-pull/result.ts";
import type { HostEntry } from "../dispatch/eligible.ts";
import { dispatchStep } from "../dispatch/step.ts";
import type { IterationHost } from "../dispatch/iteration-hosts.ts";
import { updatePointer } from "../dispatch/pointers.ts";
import { answered, dispatched, iterationHost } from "../dispatch/test-fixtures.ts";
import { capacityOf } from "../dispatch/launch-fixtures.ts";
import type { BeadsState } from "../hosts/request-beads.ts";
import { excluded, waiting } from "../hosts/request-fixtures.ts";
import type { HostTask } from "../hosts/request-host-task.ts";
import type { StatusAnswer } from "../hosts/request.ts";
import { config } from "../label-triage/test-fixtures.ts";
import type { StepResult } from "../runner.ts";
import { selectStep } from "./step.ts";
import {
    fakeReader,
    holdPrerequisites,
    REPOSITORY,
    selectContext,
    selectWorkspace,
    workTask,
    type SelectWorkspace,
} from "./test-fixtures.ts";

let workspace: SelectWorkspace;

beforeEach(() => {
    workspace = selectWorkspace();
    holdPrerequisites();
});

afterEach(async () => {
    vi.restoreAllMocks();
    await workspace.remove();
});

const PULL_FAILED = {
    state: "failed",
    reason: "the pull failed: cannot reach the remote",
} as const;
const NOT_IN_STEP = `studio: Beads is not in step there: ${PULL_FAILED.reason}`;
const ELSEWHERE = "this machine: the task's attempts are on studio";
const REF = { source: "beads", id: "X-12", title: "A task" } as const;

const beadsTask = (id = "X-12"): ReturnType<typeof workTask> =>
    workTask("beads", id, ["personal", "AFK", "implement", REPOSITORY]);

interface Run {
    beads?: BeadsState;
    answer?: Partial<StatusAnswer>;
    waits?: HostEntry["waits"];
    pull?: BeadsPullData;
    pushFailure?: string;
    quota?: "advance" | "wait"; // of this machine
    tasks?: ReturnType<typeof workTask>[];
    others?: IterationHost[]; // after `studio`
}

// `select` and, when it chose a task, `dispatch`, with `studio` in and asked.
const choose = async ({
    beads = { state: "in step" },
    answer = {},
    waits,
    pull = { result: "pulled" },
    pushFailure,
    quota = "advance",
    tasks = [beadsTask()],
    others = [],
}: Run): Promise<{
    exclusion: object | undefined;
    able: (string | undefined)[] | undefined;
    selected: string | undefined;
    others: string[];
}> => {
    const status = { launches: [], beads: { ...beads, unpushed: false }, ...answer };
    const host = iterationHost("studio", [], answered(status));
    const gate: StepResult = {
        step: "quota-gate",
        tier: "code",
        outcome: "advance",
        reasons: [],
        data: { local: quota },
    };
    const readers = [
        fakeReader(
            "beads",
            tasks.filter(({ source }) => source === "beads"),
            [],
        ),
        fakeReader(
            "linear",
            tasks.filter(({ source }) => source === "linear"),
            [],
        ),
    ];
    const ctx = {
        ...selectContext({
            workspace,
            calls: [],
            readers,
            config: { ...config(), hosts: [{ label: "studio" }] },
            results: [await capacityOf(), gate, beadsPull(pull)],
            args: { loop: true, apply: true },
        }),
        hosts: [waits === undefined ? host : { ...host, waits }, ...others],
        ownPush: {
            push: async (): Promise<never> => Promise.reject(new Error("no push was expected")),
            failure: (): string | null => pushFailure ?? null,
        },
    };
    const result = await selectStep.run(ctx);
    const { selected, excluded: left, hostEligibility } = result.data;
    const found = left.find(({ id }) => id === "X-12");
    const sent =
        selected === null
            ? undefined
            : await dispatchStep.run({ ...ctx, results: [...ctx.results, result] });
    return {
        exclusion: found && { reason: found.reason, detail: found.detail, stuck: found.stuck },
        able: hostEligibility?.able.map((each) => (each.kind === "local" ? "here" : each.label)),
        selected: selected?.id,
        others: sent?.data.others.map(({ why }) => why) ?? [],
    };
};

// An attempt of the task ended on `studio`, so the host is the task's.
const heldByStudio = async (): Promise<void> => {
    const { launch } = await dispatched(workspace.state, {
        task: REF,
        attempt: "beads:X-12:implement:1",
    });
    await updatePointer(workspace.state, launch, { state: "completed", open: false });
};

const clear = waiting({ kind: "clear" }, { task: REF, scope: "personal", stage: "implement" });
const unread = (error: string): HostTask =>
    waiting({ kind: "unreadable", error }, { task: REF, scope: null, stage: null });

describe("Hosts that can take a Beads task", () => {
    it("Beads task: studio can take it when its Beads is in step", async () => {
        const { able } = await choose({});
        expect(able).toEqual(["here", "studio"]);
    });

    it.each<[string, Run, string]>([
        ["Beads not in step on the host", { beads: PULL_FAILED }, NOT_IN_STEP],
        [
            "Beads not enabled there",
            { beads: { state: "not enabled" } },
            "studio: Beads is not in step there: it is not enabled",
        ],
        [
            "no remote there",
            { beads: { state: "no remote" } },
            "studio: Beads is not in step there: its database has no remote",
        ],
        [
            "a run lock held there",
            { beads: { state: "not checked" }, answer: { tasks: null } },
            "studio: Beads is not in step there: another run there held its run lock",
        ],
        [
            "No remote on the loop's machine",
            { pull: { result: "no-remote" } },
            "studio: this machine has no Beads remote",
        ],
        [
            "a push that failed here",
            { pushFailure: "authentication failed" },
            "studio: this machine cannot push Beads: authentication failed",
        ],
    ])("%s: only this machine can take it, with the reason", async (_, run, why) => {
        const { able, others } = await choose(run);

        expect(able).toEqual(["here"]);
        expect(others).toEqual([why]);
    });

    it("Other sources: studio can still take a Linear task", async () => {
        const linear = workTask("linear", "DOT-9", ["personal", "AFK", "implement"], {
            project: REPOSITORY,
        });
        const run = { beads: PULL_FAILED, pushFailure: "timed out", tasks: [linear] };
        const { able } = await choose(run);
        expect(able).toEqual(["here", "studio"]);
    });
});

describe("A Beads task no host can take", () => {
    it("this machine out of quota: excluded as no host with each reason, not stuck", async () => {
        const { exclusion } = await choose({ beads: PULL_FAILED, quota: "wait" });
        expect(exclusion).toEqual({
            reason: "no-host",
            detail: `this machine is out: no quota; ${NOT_IN_STEP}`,
            stuck: false,
        });
    });

    it("Beads not in step on the task's host: no host and not stuck, and a candidate again once it is", async () => {
        await heldByStudio();
        const failed = await choose({
            beads: PULL_FAILED,
            answer: { tasks: [unread(PULL_FAILED.reason)] },
        });
        const again = await choose({ answer: { tasks: [clear] } });

        expect(failed.exclusion).toEqual({
            reason: "no-host",
            detail: `${ELSEWHERE}; ${NOT_IN_STEP}`,
            stuck: false,
        });
        expect([again.selected, again.able]).toEqual(["X-12", ["studio"]]);
    });

    it("this machine cannot push: the task of another host is no host too", async () => {
        await heldByStudio();
        const { exclusion } = await choose({
            pushFailure: "timed out",
            answer: { tasks: [clear] },
        });
        expect(exclusion).toEqual({
            reason: "no-host",
            detail: `${ELSEWHERE}; studio: this machine cannot push Beads: timed out`,
            stuck: false,
        });
    });

    it("its host lacks the repository: excluded as repository, though Beads is not in step", async () => {
        await heldByStudio();
        const { exclusion } = await choose({
            beads: PULL_FAILED,
            answer: {
                tasks: [unread(PULL_FAILED.reason)],
                repositories: { ok: true, names: [] },
            },
        });
        expect(exclusion).toMatchObject({ reason: "repository" });
    });

    it("its host refuses its scope too: no host, and not a check that it could not make", async () => {
        await heldByStudio();
        const { exclusion } = await choose({
            beads: PULL_FAILED,
            answer: {
                scope: { ok: true, scope: "personal" },
                tasks: [unread(PULL_FAILED.reason)],
            },
            tasks: [workTask("beads", "X-12", ["work", "AFK", "implement", REPOSITORY])],
        });
        expect(exclusion).toMatchObject({
            reason: "no-host",
            stuck: false,
            detail: expect.stringContaining("studio is personal") as string,
        });
    });

    it("the run lock of its host held: its host is out, as for any source", async () => {
        await heldByStudio();
        const { exclusion } = await choose({
            beads: { state: "not checked" },
            answer: { tasks: null },
        });
        expect(exclusion).toEqual({
            reason: "host-out",
            detail: "studio checked no task: another run there held its run lock",
            stuck: false,
        });
    });

    it("Beads in step there and its tracker unread: its host is out", async () => {
        await heldByStudio();
        const { exclusion } = await choose({ answer: { tasks: [unread("bd failed")] } });
        expect(exclusion).toMatchObject({
            reason: "host-out",
            detail: "studio cannot check the task: bd failed",
        });
    });

    it("its host refuses its scope and its tracker is unread there, Beads in step: its host is out", async () => {
        await heldByStudio();
        const { exclusion } = await choose({
            answer: { scope: { ok: true, scope: "personal" }, tasks: [unread("bd failed")] },
            tasks: [workTask("beads", "X-12", ["work", "AFK", "implement", REPOSITORY])],
        });
        expect(exclusion).toMatchObject({ reason: "host-out" });
    });

    it("what its host excludes it for comes before the push that failed here", async () => {
        await heldByStudio();
        const told = excluded({
            reason: "waiting-for-replies",
            detail: "waiting for your replies",
        });
        const { exclusion } = await choose({
            pushFailure: "timed out",
            answer: { tasks: [{ ...told, task: REF, stage: "implement" }] },
        });
        expect(exclusion).toMatchObject({ reason: "waiting-for-replies" });
    });
});

describe("A work task whose host is in and refuses it, could not check it, or both", () => {
    const SCOPE = { scope: { ok: true, scope: "personal" } } as const;
    const ACCEPTED = { scope: { ok: true, scope: "work" } } as const;
    const NO_REPOSITORY: Partial<StatusAnswer> = {
        ...ACCEPTED,
        repositories: { ok: true, names: [] },
    };

    type Told = "clear" | "unreadable" | "left out" | "another stage" | "lock held";
    type Source = "linear" | "beads";

    const tasksOf = (source: Source, told: Told): HostTask[] | null => {
        const task = { ...REF, source };
        const error = "tracker read failed";
        const answers: Record<Told, HostTask[] | null> = {
            clear: [waiting({ kind: "clear" }, { task, scope: "work", stage: "implement" })],
            unreadable: [
                waiting({ kind: "unreadable", error }, { task, scope: null, stage: null }),
            ],
            "another stage": [waiting({ kind: "clear" }, { task, scope: "work", stage: "verify" })],
            "left out": [],
            "lock held": null,
        };
        return answers[told];
    };

    const reasonFor = async (
        source: Source,
        told: Told,
        answer: Partial<StatusAnswer>,
        run: Run = {},
    ): Promise<unknown> => {
        const { launch } = await dispatched(workspace.state, {
            task: { ...REF, source },
            attempt: `${source}:X-12:implement:1`,
        });
        await updatePointer(workspace.state, launch, { state: "completed", open: false });
        const labels = ["work", "AFK", "implement", REPOSITORY];
        const { exclusion } = await choose({
            ...(told === "lock held" && { beads: { state: "not checked" } }),
            ...run,
            answer: { ...answer, tasks: tasksOf(source, told) },
            tasks: [workTask(source, "X-12", labels, { project: REPOSITORY })],
        });
        return exclusion;
    };

    it.each<[string, Told, Partial<StatusAnswer>, string, string]>([
        ["scope refused", "clear", SCOPE, "no-host", "no-host"],
        ["scope refused, unreadable", "unreadable", SCOPE, "host-out", "host-out"],
        ["scope refused, left out", "left out", SCOPE, "host-out", "host-out"],
        ["scope refused, another stage", "another stage", SCOPE, "host-out", "host-out"],
        ["scope refused, run lock held", "lock held", SCOPE, "host-out", "host-out"],
        ["no repository, run lock held", "lock held", NO_REPOSITORY, "host-out", "host-out"],
        ["no repository, unreadable", "unreadable", NO_REPOSITORY, "host-out", "repository"],
        ["no repository, left out", "left out", NO_REPOSITORY, "repository", "repository"],
        [
            "no repository, another stage",
            "another stage",
            NO_REPOSITORY,
            "repository",
            "repository",
        ],
        ["run lock held", "lock held", ACCEPTED, "host-out", "host-out"],
        ["unreadable", "unreadable", ACCEPTED, "host-out", "host-out"],
    ])("%s", async (_, told, answer, linear, beads) => {
        expect(await reasonFor("linear", told, answer)).toMatchObject({ reason: linear });
        expect(await reasonFor("beads", told, answer)).toMatchObject({ reason: beads });
    });

    const differs = { task: REF, stage: "implement", reason: "not open", differs: true } as const;

    it.each<[string, Told, Run]>([
        ["Beads not in step there", "unreadable", { beads: PULL_FAILED }],
        ["a push that failed here", "left out", { pushFailure: "timed out" }],
        ["the task read differently there", "left out", { waits: [differs] }],
    ])("scope refused and %s: no host for Beads, its host out for Linear", async (_, told, run) => {
        expect(await reasonFor("linear", told, SCOPE, run)).toMatchObject({ reason: "host-out" });
        expect(await reasonFor("beads", told, SCOPE, run)).toMatchObject({ reason: "no-host" });
    });
});

describe("A Beads task whose prerequisite one host lacks", () => {
    const waits = [{ task: REF, stage: "implement", reason: "no change folder" }] as const;
    const states: [string, BeadsState][] = [
        ["not enabled", { state: "not enabled" }],
        ["without a remote", { state: "no remote" }],
        ["with a failed pull", PULL_FAILED],
        ["not checked", { state: "not checked" }],
    ];
    const laptop = (beads: BeadsState): IterationHost =>
        iterationHost(
            "laptop",
            [],
            answered({ launches: [], beads: { ...beads, unpushed: false } }),
        );

    it.each(states)(
        "the other host's Beads %s: stuck with the unmet prerequisite",
        async (_, beads) => {
            const { exclusion } = await choose({ waits, quota: "wait", others: [laptop(beads)] });
            expect(exclusion).toEqual({
                reason: "prerequisites",
                detail: "studio: no change folder",
                stuck: true,
            });
        },
    );

    it.each(states)("Beads %s and no prerequisite unmet: not stuck", async (_, beads) => {
        const { exclusion } = await choose({ beads, quota: "wait", others: [laptop(beads)] });
        expect(exclusion).toMatchObject({ reason: "no-host", stuck: false });
    });
});

describe("A Beads task the host reads differently", () => {
    const reason = "beads:X-12 is not an open task";
    const waits = [{ task: REF, stage: "implement", reason, differs: true }] as const;

    it("Another database on the host: no host with that answer, not stuck, and another is selected", async () => {
        const { exclusion, selected } = await choose({
            waits,
            quota: "wait",
            tasks: [beadsTask(), beadsTask("X-21")],
        });
        expect(exclusion).toEqual({
            reason: "no-host",
            detail: `this machine is out: no quota; studio: ${reason}`,
            stuck: false,
        });
        expect(selected).toBe("X-21");
    });

    it("the same when it is the task's host, whose answer leaves the task out", async () => {
        await heldByStudio();
        const { exclusion } = await choose({ waits, answer: { tasks: [] } });
        expect(exclusion).toEqual({
            reason: "no-host",
            detail: `${ELSEWHERE}; studio: ${reason}`,
            stuck: false,
        });
    });

    it("not stuck either when the other host lacks a prerequisite", async () => {
        const unmet = { task: REF, stage: "implement", reason: "no proposal" } as const;
        const laptop = {
            ...iterationHost("laptop", [], answered({ launches: [] })),
            waits: [unmet],
        };
        const { exclusion } = await choose({ waits, quota: "wait", others: [laptop] });
        expect(exclusion).toEqual({
            reason: "no-host",
            detail: `this machine is out: no quota; studio: ${reason}; laptop: no proposal`,
            stuck: false,
        });
    });

    it("this machine can still take it", async () => {
        const { able } = await choose({ waits });
        expect(able).toEqual(["here"]);
    });
});
