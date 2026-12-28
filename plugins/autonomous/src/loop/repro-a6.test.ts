import { rm } from "node:fs/promises";

import { afterEach, describe, expect, it } from "vitest";

import { launchStep } from "../attempts/launch.ts";
import type { Trackers } from "../label-triage/trackers/tracker.ts";
import {
    closingTrackers,
    fakePullRequests,
    fakeReader,
    readyToMergeState,
    selectContext,
    workTask,
} from "../select/test-fixtures.ts";
import { taskLoopEnd } from "./task-loop-end.ts";
import { reconciled, report } from "./test-fixtures.ts";

// A6: a task loop's iteration finds the task's pull request merged by hand, but finishing the task
// fails. Spec ready-to-merge-stage: "A failure SHALL be reported with its reason and tried again by
// the next run"; spec task-loop, "A task loop keeps waiting": an unreachable tracker does not end it.
// The task loop must keep iterating so its next iteration tries the finish again.

const REF = { source: "linear" as const, id: "DOT-109" };
const MERGING = ["personal", "AFK", "ready-to-merge"];
const MERGED = {
    number: 12,
    url: "https://example.test/pull/12",
    title: "Build",
    state: "MERGED",
} as const;

const kept: string[] = [];
afterEach(async () => {
    await Promise.all(kept.splice(0).map(async (dir) => rm(dir, { recursive: true, force: true })));
});

const offline = async () => Promise.resolve({ ok: false as const, error: "linear: offline" });

// One task loop iteration's launch over a state holding the task's completed ready-to-merge
// attempt, whose branch has a merged pull request; `broken` makes one tracker write fail.
async function iteration(broken: (trackers: Trackers) => Trackers): Promise<string | null> {
    const state = await readyToMergeState(REF);
    kept.push(state);
    const calls: string[] = [];
    const tracked = broken(closingTrackers(calls, REF.id, MERGING));
    const ctx = selectContext({
        calls,
        readers: [fakeReader("linear", [workTask("linear", REF.id, MERGING)], calls)],
        args: { loop: true, apply: true, task: REF, stage: undefined },
        pullRequests: fakePullRequests(calls, { any: MERGED }),
        trackers: tracked,
        state,
    });
    const launch = await launchStep.run(ctx);
    return taskLoopEnd(report(launch.outcome, [reconciled([]), launch]), REF, {
        unreadable: false,
    });
}

describe("A6: a merge by hand whose finish failed does not end the task loop", () => {
    it("closing the task fails: the task loop keeps iterating, so the next iteration tries again", async () => {
        const ended = await iteration((trackers) => ({
            ...trackers,
            linear: { ...trackers.linear, closeTask: offline },
        }));

        expect(ended).toBeNull();
    });

    it("removing ready-to-merge after the close fails: the task loop keeps iterating", async () => {
        const ended = await iteration((trackers) => ({
            ...trackers,
            linear: { ...trackers.linear, removeLabel: offline },
        }));

        expect(ended).toBeNull();
    });
});
