import { rm } from "node:fs/promises";

import { describe, expect, it, onTestFinished } from "vitest";

import {
    closingTrackers,
    fakeChezmoi,
    fakePullRequests,
    fakeReader,
    readyToMergeState,
    selectContext,
    workTask,
} from "../select/test-fixtures.ts";
import type { WorkTask } from "../select/types.ts";
import { launchStep } from "./launch.ts";

const REF = { source: "linear", id: "DOT-109" } as const;
const LABELS = ["personal", "AFK", "ready-to-merge"];
const UNREADABLE = "chezmoi: not found";

async function mergedByHand(task: Partial<WorkTask>, machine: Parameters<typeof fakeChezmoi>[0]) {
    const state = await readyToMergeState(REF);
    onTestFinished(async () => rm(state, { recursive: true, force: true }));
    const calls: string[] = [];
    const ctx = selectContext({
        calls,
        readers: [
            fakeReader("linear", [workTask(REF.source, REF.id, LABELS, task)], calls, {
                details: { [REF.id]: { project: "Dotfiles" } },
            }),
        ],
        chezmoi: fakeChezmoi(machine, calls),
        args: { apply: true, loop: true, task: REF, stage: undefined },
        pullRequests: fakePullRequests(calls, {
            any: {
                number: 12,
                url: "https://example.test/pull/12",
                title: "Build",
                state: "MERGED",
            },
        }),
        state,
        trackers: closingTrackers(calls, REF.id, LABELS),
    });
    return { ctx, calls };
}

const FINISHED = {
    outcome: "wait",
    reasons: ["linear:DOT-109 is excluded: merged"],
    data: { waited: "excluded", excluded: { reason: "merged" } },
};

describe("launch: a task loop finishes a merge by hand whatever the machine scope read gives", () => {
    it.each([
        ["readable", { machineType: "personal" }],
        ["unreadable", UNREADABLE],
    ])("Open task, machine scope %s: closed, and loses ready-to-merge", async (_, machine) => {
        const { ctx, calls } = await mergedByHand({}, machine);

        expect(await launchStep.run(ctx)).toMatchObject(FINISHED);
        expect(calls).toContain("linear:closeTask:DOT-109");
        expect(calls).toContain("linear:removeLabel:DOT-109:ready-to-merge");
    });

    it.each([
        ["readable", { machineType: "personal" }],
        ["unreadable", UNREADABLE],
    ])("Closed task, machine scope %s: loses the ready-to-merge left", async (_, machine) => {
        const { ctx, calls } = await mergedByHand({ closed: true }, machine);

        expect(await launchStep.run(ctx)).toMatchObject(FINISHED);
        expect(calls).toContain("linear:removeLabel:DOT-109:ready-to-merge");
    });
});
