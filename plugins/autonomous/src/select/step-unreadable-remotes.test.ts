// Spec work-selection, "Prerequisites that could not be read earlier in the loop", for a clone whose
// remotes Git cannot read: a failed local read, which holds back no task of another repository.

import { rmSync } from "node:fs";

import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { writeRecord } from "../attempts/state.ts";
import { record, tempState as temporaryState } from "../attempts/test-fixtures.ts";
import { config } from "../label-triage/test-fixtures.ts";
import { appendStuck, readStuck } from "../loop/files.ts";
import { stuckNotices } from "../loop/notices.ts";
import { report } from "../loop/test-fixtures.ts";
import type { StepResult } from "../runner.ts";
import { STAGES } from "../stages/registry.ts";
import {
    forgeWorkspace,
    onForges,
    ORIGINS,
    readsForge,
    taskIn,
    type ForgeWorkspace,
} from "./forge-fixtures.ts";
import { selectStep } from "./step.ts";
import { fakeReader, fakeSelection, selectContext } from "./test-fixtures.ts";
import type { SelectData, WorkTask } from "./types.ts";

let workspace: ForgeWorkspace;
let state: string;

beforeEach(() => {
    workspace = forgeWorkspace({ ...ORIGINS, unreadable: null });
    state = temporaryState();
    for (const stage of STAGES.values()) {
        vi.spyOn(stage, "prerequisites").mockImplementation(readsForge);
    }
});

afterEach(async () => {
    vi.restoreAllMocks();
    rmSync(state, { recursive: true, force: true });
    await workspace.remove();
});

// One iteration, after which the loop writes its memory. The comparison takes the first candidate.
const iteration = async (tasks: WorkTask[]): Promise<StepResult<SelectData>> => {
    const calls: string[] = [];
    const base = selectContext({
        calls,
        readers: [fakeReader("beads", tasks, calls)],
        config: { ...config(), workspace: { root: workspace.root } },
        selection: fakeSelection(({ candidates }) => ({
            ok: true,
            answer: { source: "beads", id: candidates[0]!.task.id, explanation: "First." },
        })),
        state,
        args: { loop: true },
        git: async () => Promise.resolve({ ok: true, stdout: "" }),
    });
    const result = await selectStep.run(onForges(base, workspace.forges().forges));
    const told = stuckNotices(report(result.outcome, [result]), await readStuck(state));
    for (const entry of told.entries) {
        await appendStuck(state, entry);
    }
    return result;
};

// The task's last attempt, whose record names the clone where a merge by hand is looked up.
const attempted = async (): Promise<void> =>
    writeRecord(
        state,
        record({
            id: "beads:X-1:ready-to-merge:1",
            task: { source: "beads", id: "X-1", title: "Task X-1" },
            stage: "ready-to-merge",
            state: "completed",
            workspace: {
                manager: "worktrunk",
                repository: workspace.path("unreadable"),
                inferredFrom: "unreadable",
                branch: "feature/x",
                path: workspace.path("unreadable"),
            },
        }),
    );

it.each([
    ["grill-me", "grill-me"],
    ["proposal", "proposal"],
    ["implement", "implement"],
    ["ready-to-merge with no attempt recorded", "ready-to-merge"],
])(
    "%s: a clone whose remotes Git cannot read does not hold the loop, and its task is told as stuck",
    async (_, stage) => {
        const labels = ["personal", "AFK", stage];
        const tasks = [taskIn("unreadable", "X-1", labels), taskIn("widgets", "G-1", labels)];

        await iteration(tasks);
        const later = await iteration(tasks);

        expect(later.outcome).toBe("advance");
        expect(later.data.selected).toMatchObject({ id: "G-1" });
        expect(later.data.excluded).toMatchObject([{ id: "X-1", stuck: true }]);
    },
);

// Design D13 of choose-forge-per-repository: the lookup of a merge by hand has no forge failure to
// set the task aside for, so it ends the step.
it.each([
    ["an open", false],
    ["a closed", true],
])(
    "ready-to-merge: the merge by hand of %s task that cannot be looked up in such a clone ends every selection",
    async (_, closed) => {
        await attempted();
        const labels = ["personal", "AFK", "ready-to-merge"];
        const tasks = [
            { ...taskIn("unreadable", "X-1", labels), closed },
            taskIn("widgets", "G-1", labels),
        ];

        await iteration(tasks);
        const later = await iteration(tasks);

        expect(later.outcome).toBe("not-evaluable");
        expect(later.reasons).toEqual([
            "cannot find the pull request of the branch feature/x: git failed: fatal: not a git repository",
        ]);
        expect(later.data).toMatchObject({ selected: null, excluded: [], unreadable: null });
    },
);
