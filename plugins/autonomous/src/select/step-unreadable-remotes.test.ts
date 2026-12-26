// Spec work-selection, "Prerequisites that could not be read earlier in the loop", for a clone whose
// remotes Git cannot read: a failed local read, which holds back no task of another repository.

import { rmSync } from "node:fs";

import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { tempState } from "../attempts/test-fixtures.ts";
import { config } from "../label-triage/test-fixtures.ts";
import { appendStuck, readStuck } from "../loop/files.ts";
import { stuckNotices } from "../loop/notices.ts";
import { report } from "../loop/test-fixtures.ts";
import type { StepResult } from "../runner.ts";
import { STAGES } from "../stages/registry.ts";
import {
    forgeWorkspace,
    type ForgeWorkspace,
    onForges,
    ORIGINS,
    readsForge,
    taskIn,
} from "./forge-fixtures.ts";
import { selectStep } from "./step.ts";
import { fakeReader, fakeSelection, selectContext } from "./test-fixtures.ts";
import type { SelectData, WorkTask } from "./types.ts";

let workspace: ForgeWorkspace;
let state: string;

beforeEach(() => {
    workspace = forgeWorkspace({ ...ORIGINS, unreadable: null });
    state = tempState();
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
async function iteration(tasks: WorkTask[]): Promise<StepResult<SelectData>> {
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
        git: () => Promise.resolve({ ok: true, stdout: "" }),
    });
    const result = await selectStep.run(onForges(base, workspace.forges().forges));
    const told = stuckNotices(report(result.outcome, [result]), await readStuck(state));
    for (const entry of told.entries) {
        await appendStuck(state, entry);
    }
    return result;
}

it.each(["grill-me", "proposal", "implement", "ready-to-merge"])(
    "%s: a clone whose remotes Git cannot read does not hold the loop, and its task is told as stuck",
    async (stage) => {
        const labels = ["personal", "AFK", stage];
        const tasks = [taskIn("unreadable", "X-1", labels), taskIn("widgets", "G-1", labels)];

        await iteration(tasks);
        const later = await iteration(tasks);

        expect(later.outcome).toBe("advance");
        expect(later.data.selected).toMatchObject({ id: "G-1" });
        expect(later.data.excluded).toMatchObject([{ id: "X-1", stuck: true }]);
    },
);
