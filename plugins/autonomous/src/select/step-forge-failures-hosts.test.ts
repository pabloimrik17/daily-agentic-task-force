// Forge failures in an iteration with hosts: one met on the loop's machine sets aside every task that it
// reaches, and one met on another host leaves that host's task as host-out.

import { rmSync } from "node:fs";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { updatePointer } from "../dispatch/pointers.ts";
import { answered, dispatched, iterationHost } from "../dispatch/test-fixtures.ts";
import { tempState as temporaryState } from "../attempts/test-fixtures.ts";
import { waiting } from "../hosts/request-fixtures.ts";
import type { HostTask } from "../hosts/request-host-task.ts";
import { config } from "../label-triage/test-fixtures.ts";
import { appendStuck, UNREAD_FORGE } from "../loop/files.ts";
import { refusedByTwg } from "../pull-request/test-fixtures.ts";
import { grillMeStage } from "../stages/grill-me/stage.ts";
import { forgeWorkspace, onForges, readsForge, type ForgeWorkspace } from "./forge-fixtures.ts";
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
const HERE = [grill("DOT-1", "sketch"), grill("DOT-2", "scratch")];

const studio = (check: HostTask["check"]): IterationHost =>
    iterationHost(
        "studio",
        [],
        answered({
            launches: [],
            repositories: { ok: true, names: ["scratch", "sketch"] },
            tasks: [waiting(check, { stage: "grill-me" })],
        }),
    );

const CLEAR: HostTask["check"] = { kind: "clear" };

// One iteration whose machine has no login of `twg`. The comparison takes the first candidate.
const iteration = async (
    tasks: WorkTask[],
    check: HostTask["check"] = CLEAR,
): Promise<{ data: SelectData; twg: string[] }> => {
    const { forges, twg } = workspace.forges({ twg: NO_LOGIN });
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
        git: async () => Promise.resolve({ ok: true, stdout: "" }),
    });
    const ctx = { ...onForges(base, forges), hosts: [studio(check)] };
    return { data: (await selectStep.run(ctx)).data, twg };
};

const reasons = (data: SelectData): string[][] =>
    data.excluded.map(({ id, reason }) => [id, reason]);

describe("select: a forge failure in an iteration with hosts", () => {
    it("met here, sets aside every task it reaches, the one that would go to studio included", async () => {
        const { data, twg } = await iteration([...HERE, THERE, grill("DOT-3", "widgets")]);

        expect(twg).toEqual(["sketch: pull-requests query"]);
        expect(reasons(data)).toEqual([
            ["DOT-1", "forge-failure"],
            ["DOT-2", "forge-failure"],
            ["DOT-9", "forge-failure"],
        ]);
        expect(data.forgeFailures).toMatchObject([
            { forge: "bitbucket", repository: null, cause: "login", count: 3 },
        ]);
        expect(data.selected?.id).toBe("DOT-3");
    });

    it("met on studio, leaves its task as host-out, and is no forge failure of this machine", async () => {
        const error = "gh pr list: error connecting to api.github.com";
        const { data, twg } = await iteration([THERE], { kind: "unreadable", error });

        expect(twg).toEqual([]);
        expect(data.excluded).toMatchObject([
            { reason: "host-out", detail: `studio cannot check the task: ${error}`, stuck: false },
        ]);
        expect(data).not.toHaveProperty("forgeFailures");
    });

    it("met here, keeps host-out for the task that comes first with it", async () => {
        const { data } = await iteration([...HERE, THERE], { kind: "unreadable", error: "no gh" });

        expect(reasons(data)).toEqual([
            ["DOT-9", "host-out"],
            ["DOT-1", "forge-failure"],
            ["DOT-2", "forge-failure"],
        ]);
    });

    it("reads nothing here for a remembered task that now goes to studio", async () => {
        const entry = { exclusion: UNREAD_FORGE, detail: "bitbucket login" };
        await appendStuck(state, { task: "linear:DOT-9", ...entry });
        const { data, twg } = await iteration([THERE]);

        expect(twg).toEqual([]);
        expect(data.selected?.id).toBe("DOT-9");
        expect(data).not.toHaveProperty("forgeFailures");
    });
});
