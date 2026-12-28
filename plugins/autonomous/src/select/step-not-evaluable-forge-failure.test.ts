// Spec work-selection, "Tasks set aside for a forge failure" and "Forge failures in the report", and
// autonomous-loop, "Forge failure notices" and "Forge failures in the summary line", when the
// iteration that sets the tasks aside ends not evaluable for the local read of another task.

import { rmSync } from "node:fs";

import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { writeRecord } from "../attempts/state.ts";
import { record, tempState as temporaryState } from "../attempts/test-fixtures.ts";
import { config } from "../label-triage/test-fixtures.ts";
import { appendStuck, readStuck, UNREAD_FORGE, UNREAD_ONCE } from "../loop/files.ts";
import { forgeFailureNotices, iterationNotices } from "../loop/notices.ts";
import { report } from "../loop/test-fixtures.ts";
import type { StepResult } from "../runner.ts";
import { grillMeStage } from "../stages/grill-me/stage.ts";
import {
    forgeWorkspace,
    OFFLINE,
    onForges,
    readsForge,
    taskIn,
    type ForgeWorkspace,
} from "./forge-fixtures.ts";
import { selectStep } from "./step.ts";
import { fakeReader, holdPrerequisites, selectContext } from "./test-fixtures.ts";
import type { SelectData, WorkTask } from "./types.ts";

const LOCAL = "cannot read the plugin registry";

let workspace: ForgeWorkspace;
let state: string;

// The tasks named U-n cannot read a local file, as an earlier iteration found; the others read the
// forge.
const UNREAD = ["U-1", "U-2", "U-3", "U-4"].map((id) => taskIn("scratch", id));

beforeEach(async () => {
    workspace = forgeWorkspace();
    state = temporaryState();
    holdPrerequisites();
    vi.spyOn(grillMeStage, "prerequisites").mockImplementation(async (env) =>
        env.task.id.startsWith("U")
            ? Promise.resolve({ ok: false, reason: LOCAL, unreadable: true })
            : readsForge(env),
    );
    for (const { id } of UNREAD) {
        await appendStuck(state, { task: `beads:${id}`, exclusion: UNREAD_ONCE, detail: LOCAL });
    }
});

afterEach(async () => {
    vi.restoreAllMocks();
    rmSync(state, { recursive: true, force: true });
    await workspace.remove();
});

const iterationOffline = async (tasks: WorkTask[]): Promise<StepResult<SelectData>> => {
    const calls: string[] = [];
    const base = selectContext({
        calls,
        readers: [fakeReader("beads", tasks, calls)],
        config: { ...config(), workspace: { root: workspace.root } },
        state,
        args: { loop: true },
        git: async () => Promise.resolve({ ok: true, stdout: "" }),
    });
    const { forges } = workspace.forges({ gh: () => OFFLINE });
    return selectStep.run(onForges(base, forges));
};

const noticesOf = async (result: StepResult<SelectData>): Promise<string[]> => {
    const ended = report(result.outcome, [result]);
    const { notices } = forgeFailureNotices(ended, await readStuck(state));
    return iterationNotices(ended, notices, { ended: "10:40", next: "10:50" });
};

it("tells and counts the tasks of a forge that failed while the candidates were found", async () => {
    await writeRecord(
        state,
        record({
            id: "beads:E-1:qa:1",
            task: { source: "beads", id: "E-1", title: "Task E-1" },
            stage: "qa",
            state: "completed",
            workspace: {
                manager: "worktrunk",
                repository: workspace.path("widgets"),
                inferredFrom: "widgets",
                branch: "feature/x",
                path: workspace.path("widgets"),
            },
        }),
    );
    const result = await iterationOffline([
        taskIn("widgets", "E-1", ["personal", "AFK", "external-review"]),
        taskIn("widgets", "G-1"),
        taskIn("gadgets", "G-2"),
        ...UNREAD,
    ]);

    expect(result).toMatchObject({ outcome: "not-evaluable", reasons: [LOCAL] });
    expect(result.data.forgeFailures).toMatchObject([{ forge: "github", count: 3 }]);
    const [summary, ...details] = await noticesOf(result);
    expect(summary).toContain(" · 3 forge failure");
    expect(details).toEqual([
        expect.stringMatching(/^ {2}⚠ forge failure github: .* · 3 tasks set aside$/),
    ]);
});

it("counts the tasks of a forge that a remembered task found failing again", async () => {
    await appendStuck(state, {
        task: "beads:G-1",
        exclusion: UNREAD_FORGE,
        detail: "github network",
    });
    const result = await iterationOffline([
        taskIn("widgets", "G-1"),
        taskIn("gadgets", "G-2"),
        ...UNREAD,
    ]);

    expect(result).toMatchObject({ outcome: "not-evaluable", reasons: [LOCAL] });
    expect(result.data.forgeFailures).toMatchObject([{ forge: "github", count: 2 }]);
    expect((await noticesOf(result))[0]).toContain(" · 2 forge failure");
});
