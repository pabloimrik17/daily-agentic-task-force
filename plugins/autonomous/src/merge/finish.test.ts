import { describe, expect, it } from "vitest";

import { task, trackers } from "../label-triage/test-fixtures.ts";
import type { Tracker, TrackerResult } from "../label-triage/trackers/tracker.ts";
import { READ_BACK_DELAYS_MS, READ_BACK_TRIES } from "../read-back.ts";
import { finishMergedTask } from "./finish.ts";

const ID = "DOT-121";

interface Script {
    closed?: boolean;
    labels?: string[];
    closeError?: string;
    removeError?: string;
    readError?: string; // every read from the first one that follows the close
    stale?: number; // reads that still show the task as before the writes
}

// A tracker whose task really closes and loses its label, logging each call. Reads lag by `stale`.
function fake(calls: string[], script: Script = {}): Tracker {
    const state = { closed: script.closed ?? false, labels: script.labels ?? ["ready-to-merge"] };
    const before = { ...state, labels: [...state.labels] };
    let stale = script.stale ?? 0;
    const base = trackers([], { linear: [task("linear", ID, state.labels)] }).linear;
    return {
        ...base,
        readTask: async (id): Promise<TrackerResult<ReturnType<typeof task>>> => {
            calls.push(`readTask ${id}`);
            if (script.readError !== undefined) {
                return Promise.resolve({ ok: false, error: script.readError });
            }
            const shown = stale-- > 0 ? before : state;
            return Promise.resolve({
                ok: true,
                value: task("linear", id, shown.labels, { closed: shown.closed }),
            });
        },
        closeTask: async (id) => {
            calls.push(`closeTask ${id}`);
            if (script.closeError !== undefined) {
                return Promise.resolve({ ok: false, error: script.closeError });
            }
            state.closed = true;
            return Promise.resolve({ ok: true, value: undefined });
        },
        removeLabel: async (id, label) => {
            calls.push(`removeLabel ${id} ${label}`);
            if (script.removeError !== undefined) {
                return Promise.resolve({ ok: false, error: script.removeError });
            }
            state.labels = state.labels.filter((name) => name !== label);
            return Promise.resolve({ ok: true, value: undefined });
        },
    };
}

const noWait = async () => Promise.resolve();

describe("finishMergedTask", () => {
    it("Merged: closes the task, removes ready-to-merge, then reads it back", async () => {
        const calls: string[] = [];
        const result = await finishMergedTask({ tracker: fake(calls), id: ID, wait: noWait });
        expect(result).toEqual({
            ok: true,
            value: task("linear", ID, [], { closed: true }),
        });
        expect(calls).toEqual([
            `closeTask ${ID}`,
            `readTask ${ID}`,
            `removeLabel ${ID} ready-to-merge`,
            `readTask ${ID}`,
        ]);
    });

    it("Merged and closed: removes ready-to-merge and the closed task keeps by-autonomous", async () => {
        const tracker = fake([], { labels: ["ready-to-merge", "by-autonomous"] });
        expect(await finishMergedTask({ tracker, id: ID, wait: noWait })).toEqual({
            ok: true,
            value: task("linear", ID, ["by-autonomous"], { closed: true }),
        });
        const after = await tracker.readTask(ID);
        expect(after.ok && after.value).toMatchObject({ closed: true });
        expect(after.ok && after.value.labels).toEqual(["by-autonomous"]);
    });

    it("Task left open after the merge: finishes a task that is closed and no longer carries the label", async () => {
        const calls: string[] = [];
        const tracker = fake(calls, { closed: true, labels: [] });
        expect(await finishMergedTask({ tracker, id: ID, wait: noWait })).toEqual({
            ok: true,
            value: task("linear", ID, [], { closed: true }),
        });
        expect(calls.some((call) => call.startsWith("removeLabel"))).toBe(false);
    });

    it("Close failed: stops, the label is kept and the error names the step", async () => {
        const calls: string[] = [];
        const tracker = fake(calls, { closeError: "linear issue update: network down" });
        const result = await finishMergedTask({ tracker, id: ID, wait: noWait });
        expect(result).toEqual({
            ok: false,
            error: `closing ${ID}: linear issue update: network down`,
        });
        expect(calls).toEqual([`closeTask ${ID}`]);
    });

    it("Removal failed: the task stays closed and the error names the step", async () => {
        const tracker = fake([], { removeError: "linear issue update: rate limited" });
        const result = await finishMergedTask({ tracker, id: ID, wait: noWait });
        expect(result).toEqual({
            ok: false,
            error: `removing ready-to-merge from ${ID}: linear issue update: rate limited`,
        });
    });

    it("A read that fails before the removal is reported and nothing is removed", async () => {
        const calls: string[] = [];
        const result = await finishMergedTask({
            tracker: fake(calls, { readError: "linear: timeout" }),
            id: ID,
            wait: noWait,
        });
        expect(result).toEqual({
            ok: false,
            error: `reading ${ID} before removing ready-to-merge: linear: timeout`,
        });
        expect(calls.some((call) => call.startsWith("removeLabel"))).toBe(false);
    });

    it("Read-back lag: reads again after each delay until the task settles", async () => {
        const waits: number[] = [];
        const tracker = fake([], { stale: 3 });
        // The first read (before the removal) is stale too, so it shows the label and the removal runs.
        const result = await finishMergedTask({
            tracker,
            id: ID,
            wait: async (ms) => {
                waits.push(ms);
                return Promise.resolve();
            },
        });
        expect(result.ok).toBe(true);
        expect(waits).toEqual(READ_BACK_DELAYS_MS.slice(0, 2));
    });

    it("Read-back that never settles: fails with what it read and the tries", async () => {
        const waits: number[] = [];
        const tracker = fake([], { stale: 100 });
        const result = await finishMergedTask({
            tracker,
            id: ID,
            wait: async (ms) => {
                waits.push(ms);
                return Promise.resolve();
            },
        });
        expect(waits).toEqual([...READ_BACK_DELAYS_MS]);
        expect(result).toEqual({
            ok: false,
            error: `read back of ${ID}: open with labels [ready-to-merge], expected closed without ready-to-merge (${READ_BACK_TRIES})`,
            task: task("linear", ID, ["ready-to-merge"], { closed: false }),
        });
    });
});
