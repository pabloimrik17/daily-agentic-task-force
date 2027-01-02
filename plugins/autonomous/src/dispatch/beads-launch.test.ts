// The launch of a Beads task on another host, which reads it from the remote.

import { rmSync } from "node:fs";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { launchStep } from "../attempts/launch.ts";
import { tempState as temporaryState } from "../attempts/test-fixtures.ts";
import type { PushReport } from "../hosts/request-beads.ts";
import { answers, NOTHING_UNPUSHED } from "../hosts/request-fixtures.ts";
import type { Asking } from "./ask-for.ts";
import type { OwnPush } from "./host-push.ts";
import { loopContext, selecting, sentTo, STUDIO } from "./launch-fixtures.ts";
import { dispatched, pointersOf } from "./test-fixtures.ts";

let state: string;

beforeEach(() => {
    state = temporaryState();
});

afterEach(() => {
    rmSync(state, { recursive: true, force: true });
});

const ID = "beads:X-20:implement:1";
const BEADS = { source: "beads", id: "X-20" } as const;
const PUSHED = { outcome: "pushed" } as const;

interface Options {
    unit?: { source: "beads" | "linear"; id: string };
    pushed?: PushReport;
    hasPush?: boolean;
}

// Launches the unit on `studio`. `events`: each push and request, with the pointers on disk then.
const launch = async ({ unit = BEADS, pushed = PUSHED, hasPush = true }: Options = {}): Promise<
    Awaited<ReturnType<typeof launchStep.run>> & { events: [string, number][] }
> => {
    const events: [string, number][] = [];
    const note = async (event: string): Promise<void> => {
        const pointers = await pointersOf(state);
        events.push([event, pointers.length]);
    };
    const ask: Asking["ask"] = async (_label, { op }) => {
        await note(op);
        return {
            kind: "answered",
            answer: {
                ...answers,
                ...NOTHING_UNPUSHED,
                op: "launch",
                outcome: "launched",
                attempt: { id: ID, state: "started", session: "session-1" },
                warnings: [],
            },
        } as never;
    };
    const ownPush: OwnPush = {
        push: async () => {
            await note("push here");
            return pushed;
        },
        failure: () => null,
    };
    const sent = sentTo(STUDIO);
    const task = `${unit.source}:${unit.id}`;
    const results = [selecting(undefined, unit), { ...sent, data: { ...sent.data, task } }];
    const ctx = loopContext(state, results, ask);
    const result = await launchStep.run({ ...ctx, ...(hasPush && { ownPush }) });
    return { ...result, events };
};

describe("The loop's machine pushes before a Beads launch elsewhere", () => {
    it("pushes, then writes the pointer, then asks the host", async () => {
        const { outcome, data, events } = await launch();

        expect(events).toEqual([
            ["push here", 0],
            ["launch", 1],
        ]);
        expect(outcome).toBe("advance");
        expect(data).toMatchObject({ host: "studio", attempt: { id: ID }, ownPush: PUSHED });
    });

    it("Push fails: no pointer, no request, and it waits with the reason", async () => {
        const failed = { outcome: "failed", reason: "authentication failed" } as const;
        const { outcome, reasons, data, events } = await launch({ pushed: failed });

        expect(events).toEqual([["push here", 0]]);
        expect(outcome).toBe("wait");
        expect(reasons).toEqual(["this machine cannot push Beads: authentication failed"]);
        expect(data).toMatchObject({ attempt: null, ownPush: failed });
        expect(data).not.toHaveProperty("waited");
        expect(await pointersOf(state)).toEqual([]);
    });

    it("pushes nothing for a task of another source", async () => {
        const { data, events } = await launch({ unit: { source: "linear", id: "DOT-9" } });

        expect(events).toEqual([["launch", 1]]);
        expect(data).not.toHaveProperty("ownPush");
    });

    it("pushes nothing for a task that an attempt holds", async () => {
        await dispatched(state, {
            host: "laptop",
            task: { ...BEADS, title: "Dispatch" },
            attempt: ID,
        });
        const { outcome, data, events } = await launch();

        expect(events).toEqual([]);
        expect([outcome, data.waited]).toEqual(["wait", "open-attempt"]);
    });

    it("launches nothing in a run that cannot push", async () => {
        const { outcome, events } = await launch({ hasPush: false });

        expect([outcome, events]).toEqual(["not-evaluable", []]);
    });
});
