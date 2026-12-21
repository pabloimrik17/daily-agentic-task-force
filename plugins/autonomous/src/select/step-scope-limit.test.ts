// The limit of failed choices on a work machine (design D3 of select-by-accepted-scopes: "The
// set-aside list of the final round is what the report shows").

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { grillMeStage } from "../stages/grill-me/stage.ts";
import {
    fakeChezmoi,
    fakeSelection,
    holdPrerequisites,
    locatedReader,
    selectContext,
    selectWorkspace,
    type SelectWorkspace,
    workTask,
} from "./test-fixtures.ts";
import { selectStep } from "./step.ts";

let workspace: SelectWorkspace;

beforeEach(() => {
    workspace = selectWorkspace();
    holdPrerequisites();
});

afterEach(async () => {
    vi.restoreAllMocks();
    await workspace.remove();
});

describe("select: the limit of failed choices on a work machine", () => {
    it("four work choices fail and a personal candidate remains: the report keeps the last round's split, the personal candidate set aside as lower scope tier", async () => {
        const workIds = ["W-1", "W-2", "W-3", "W-4"];
        vi.spyOn(grillMeStage, "prerequisites").mockImplementation(({ task }) =>
            Promise.resolve(
                workIds.includes(task.id)
                    ? { ok: false, reason: `${task.id} lacks a skill` }
                    : { ok: true, context: {} },
            ),
        );
        const calls: string[] = [];
        const selection = fakeSelection(({ candidates }) => ({
            ok: true,
            answer: { source: "linear", id: candidates[0]!.task.id, explanation: "First." },
        }));
        const result = await selectStep.run(
            selectContext({
                workspace,
                calls,
                chezmoi: fakeChezmoi({ machineType: "work" }, calls),
                readers: [
                    locatedReader(
                        "linear",
                        [
                            ...workIds.map((id) => workTask("linear", id, ["work", "grill-me"])),
                            workTask("linear", "P-1", ["personal", "grill-me"]),
                        ],
                        calls,
                    ),
                ],
                selection,
            }),
        );

        expect(result.outcome).toBe("wait");
        expect(result.reasons[0]).toBe("4 choices failed their prerequisites");
        expect(result.data.selected).toBeNull();
        expect(result.data.excluded).toHaveLength(4);
        // The loop ended after the fourth round, whose split set P-1 aside behind the work tier.
        expect(result.data.setAside).toMatchObject([{ id: "P-1", reason: "lower-scope-tier" }]);
        expect(result.data.candidates).toEqual([]);
    });
});
