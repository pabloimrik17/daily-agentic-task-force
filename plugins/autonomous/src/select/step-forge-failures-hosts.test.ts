// Forge failures in an iteration with hosts: one met on the loop's machine sets aside the tasks it
// reaches that this machine would launch, and one met on another host leaves that host's task as
// host-out. Spec work-selection, "Tasks that go to another host are not set aside".

import { rmSync } from "node:fs";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { writeRecord } from "../attempts/state.ts";
import type { CapacityData } from "../capacity/step.ts";
import { updatePointer } from "../dispatch/pointers.ts";
import { answered, dispatched, iterationHost } from "../dispatch/test-fixtures.ts";
import { record, tempState as temporaryState } from "../attempts/test-fixtures.ts";
import { ATTEMPT, waiting } from "../hosts/request-fixtures.ts";
import type { HostTask } from "../hosts/request-host-task.ts";
import { config } from "../label-triage/test-fixtures.ts";
import { appendStuck, UNREAD_FORGE } from "../loop/files.ts";
import { refusedByTwg } from "../pull-request/test-fixtures.ts";
import { grillMeStage } from "../stages/grill-me/stage.ts";
import {
    forgeWorkspace,
    OFFLINE,
    onForges,
    readsForge,
    type ForgeAnswers,
    type ForgeWorkspace,
} from "./forge-fixtures.ts";
import { selectStep } from "./step.ts";
import {
    fakeReader,
    fakeSelection,
    holdPrerequisites,
    selectContext,
    workTask,
} from "./test-fixtures.ts";
import type { SelectData, WorkTask } from "./types.ts";
import type { IterationHost } from "../dispatch/iteration-hosts.ts";
import type { ExecResult } from "../exec.ts";
import type { StepResult } from "../runner.ts";

let workspace: ForgeWorkspace;
let state: string;

beforeEach(async () => {
    workspace = forgeWorkspace();
    state = temporaryState();
    holdPrerequisites();
    vi.spyOn(grillMeStage, "prerequisites").mockImplementation(readsForge);
    // The task's one attempt ended on studio, which is so its host.
    const { launch } = await dispatched(state);
    await updatePointer(state, launch, { state: "completed", open: false });
});

afterEach(async () => {
    vi.restoreAllMocks();
    rmSync(state, { recursive: true, force: true });
    await workspace.remove();
});

const NO_LOGIN = (): ExecResult => refusedByTwg("No credentials.", "AUTH_REQUIRED", 77);

const grill = (id: string, project: string): WorkTask =>
    workTask("linear", id, ["personal", "grill-me"], { project });
const THERE = grill("DOT-9", "scratch");
// Neither has a host. Only this machine has the repository of the first; both have the second's.
const HERE = [grill("DOT-1", "sketch"), grill("DOT-2", "scratch")];

const studio = (check: HostTask["check"]): IterationHost =>
    iterationHost(
        "studio",
        [],
        answered({
            launches: [],
            repositories: { ok: true, names: ["scratch", "widgets"] },
            tasks: [waiting(check, { stage: "grill-me" })],
        }),
    );

const CLEAR: HostTask["check"] = { kind: "clear" };

// With an attempt of this loop open here and none on studio, dispatch prefers studio.
const openHere = (count: number): StepResult => {
    const none = { occupied: 0, limit: 9, source: "file", attempts: [], named: [], full: false };
    const work = { ...none, attempts: Array.from({ length: count }, () => ATTEMPT) };
    const data = { grill: none, work, merge: none } as unknown as CapacityData;
    return { step: "capacity", tier: "code", outcome: "advance", reasons: [], data };
};

interface Iteration {
    check?: HostTask["check"];
    open?: number;
    answers?: ForgeAnswers;
}

// One iteration whose machine has no login of `twg`. The comparison takes the first candidate.
const iteration = async (
    tasks: WorkTask[],
    { check = CLEAR, open = 0, answers = { twg: NO_LOGIN } }: Iteration = {},
): Promise<{ data: SelectData; gh: string[]; twg: string[] }> => {
    const { forges, gh, twg } = workspace.forges(answers);
    const selection = fakeSelection(({ candidates }) => ({
        ok: true,
        answer: { source: "linear", id: candidates[0]!.task.id, explanation: "First." },
    }));
    const base = selectContext({
        calls: [],
        readers: [fakeReader("linear", tasks, [])],
        config: { ...config(), hosts: [{ label: "studio" }], workspace: { root: workspace.root } },
        selection,
        state,
        args: { loop: true, apply: true },
        results: [openHere(open)],
        git: async () => Promise.resolve({ ok: true, stdout: "" }),
    });
    const ctx = { ...onForges(base, forges), hosts: [studio(check)] };
    return { data: (await selectStep.run(ctx)).data, gh, twg };
};

const reasons = (data: SelectData): string[][] =>
    data.excluded.map(({ id, reason }) => [id, reason]);

// The last attempt of `DOT-7` was here and had no session, so the task has no host and its pull request
// is read here.
const attemptedHere = async (): Promise<void> =>
    writeRecord(
        state,
        record({
            id: "linear:DOT-7:qa:1",
            task: { source: "linear", id: "DOT-7", title: "Task DOT-7" },
            stage: "qa",
            state: "completed",
            workspace: {
                manager: "worktrunk",
                repository: workspace.path("widgets"),
                inferredFrom: "widgets",
                branch: "feature/x",
                path: workspace.path("widgets"),
            },
            session: null,
        }),
    );

describe("select: a forge failure in an iteration with hosts", () => {
    it("Task that goes to another host: met here, sets aside the tasks this machine would launch, and studio's stays a candidate", async () => {
        const { data, twg } = await iteration([...HERE, THERE]);

        expect(twg).toEqual(["sketch: pull-requests query"]);
        expect(reasons(data)).toEqual([
            ["DOT-1", "forge-failure"],
            ["DOT-2", "forge-failure"],
        ]);
        expect(data.forgeFailures).toMatchObject([
            { forge: "bitbucket", repository: null, cause: "login", count: 2 },
        ]);
        expect(data.selected?.id).toBe("DOT-9");
        expect(data.hostEligibility?.able).toEqual([{ kind: "host", label: "studio" }]);
    });

    it("Task that two hosts can take: set aside while dispatch would keep it here, and a candidate once it chooses studio", async () => {
        const kept = await iteration(HERE);
        const sent = await iteration(HERE, { open: 1 });

        expect(reasons(kept.data)).toEqual([
            ["DOT-1", "forge-failure"],
            ["DOT-2", "forge-failure"],
        ]);
        expect(reasons(sent.data)).toEqual([["DOT-1", "forge-failure"]]);
        expect(sent.data.selected?.id).toBe("DOT-2");
    });

    it("met while the candidates are found, sets aside only those of this machine", async () => {
        await attemptedHere();
        const merging = workTask("linear", "DOT-7", ["personal", "AFK", "ready-to-merge"], {
            project: "widgets",
            closed: true,
        });
        const tasks = [merging, grill("DOT-1", "widgets"), grill("DOT-9", "widgets")];
        const { data, gh } = await iteration(tasks, { answers: { gh: () => OFFLINE } });

        expect(gh).toEqual(["widgets: pr list"]);
        expect(reasons(data)).toEqual([["DOT-1", "forge-failure"]]);
        expect(data.selected?.id).toBe("DOT-9");
    });

    it("met here by the wait of a task that dispatch would send to studio, sets that task aside", async () => {
        await attemptedHere();
        const waits = workTask("linear", "DOT-7", ["personal", "AFK", "external-review"], {
            project: "widgets",
        });
        const { data, gh } = await iteration([waits, grill("DOT-2", "widgets")], {
            open: 1,
            answers: { gh: () => OFFLINE },
        });

        expect(gh).toEqual(["widgets: pr list"]);
        expect(reasons(data)).toEqual([["DOT-7", "forge-failure"]]);
        expect(data.selected?.id).toBe("DOT-2");
    });

    it("met on studio, leaves its task as host-out, and is no forge failure of this machine", async () => {
        const error = "gh pr list: error connecting to api.github.com";
        const { data, twg } = await iteration([THERE], {
            check: { kind: "unreadable", error },
        });

        expect(twg).toEqual([]);
        expect(data.excluded).toMatchObject([
            { reason: "host-out", detail: `studio cannot check the task: ${error}`, stuck: false },
        ]);
        expect(data).not.toHaveProperty("forgeFailures");
    });

    it("met here, keeps host-out for the task that comes first with it", async () => {
        const { data } = await iteration([...HERE, THERE], {
            check: { kind: "unreadable", error: "no gh" },
        });

        expect(reasons(data)).toEqual([
            ["DOT-9", "host-out"],
            ["DOT-1", "forge-failure"],
            ["DOT-2", "forge-failure"],
        ]);
    });

    it("Still failing: one read before any comparison sets aside only the tasks of this machine", async () => {
        const entry = { exclusion: UNREAD_FORGE, detail: "bitbucket login" };
        await appendStuck(state, { task: "linear:DOT-2", ...entry });
        const { data, twg } = await iteration([...HERE, THERE]);

        expect(twg).toEqual(["scratch: pull-requests query"]);
        expect(reasons(data)).toEqual([
            ["DOT-1", "forge-failure"],
            ["DOT-2", "forge-failure"],
        ]);
        expect(data.selected?.id).toBe("DOT-9");
        expect(data.comparison).toBeNull();
    });

    it("Remembered task that now goes to another host: reads nothing here, and the task is a candidate", async () => {
        const entry = { exclusion: UNREAD_FORGE, detail: "bitbucket login" };
        await appendStuck(state, { task: "linear:DOT-9", ...entry });
        const { data, twg } = await iteration([THERE]);

        expect(twg).toEqual([]);
        expect(data.selected?.id).toBe("DOT-9");
        expect(data).not.toHaveProperty("forgeFailures");
    });
});
