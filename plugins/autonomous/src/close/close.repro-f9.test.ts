import { rmSync } from "node:fs";

import { afterAll, describe, expect, it } from "vitest";

import { attemptId } from "../attempts/record.ts";
import { writeRecord } from "../attempts/state.ts";
import {
    record as startedAttempt,
    tempState as temporaryState,
} from "../attempts/test-fixtures.ts";
import { config, task, trackers } from "../label-triage/test-fixtures.ts";
import type { Tracker, TrackerResult } from "../label-triage/trackers/tracker.ts";
import { runClose } from "./close.ts";
import type { CloseRequest } from "./report.ts";

const STARTED = new Date("2026-12-05T10:00:00.000Z");
const STATES: string[] = [];
afterAll(() => {
    for (const state of STATES) {
        rmSync(state, { recursive: true, force: true });
    }
});

const ok = async <T>(value: T): Promise<TrackerResult<T>> => Promise.resolve({ ok: true, value });

describe("repro f9: close trusts a closed state read before the comment", () => {
    it("does not report advance for a task that was reopened while the comment was posted", async () => {
        const state = temporaryState();
        STATES.push(state);
        const ref = { source: "linear" as const, id: "DOT-121" };
        const id = attemptId(ref, "grill-me", 1);
        await writeRecord(
            state,
            startedAttempt({
                id,
                task: { ...ref, title: "Drop the flag" },
                stage: "grill-me",
                attempt: 1,
            }),
        );
        const stored = { closed: true, comments: [] as string[] };
        const tracker: Tracker = {
            ...trackers([], {}).linear,
            readTask: async (taskId) =>
                ok(
                    task("linear", taskId, ["personal", "HITL", "grill-me"], {
                        title: "t",
                        closed: stored.closed,
                    }),
                ),
            readComments: async () => ok([...stored.comments]),
            addComment: async () => {
                stored.comments.push(`autonomous · grill-me · ${id} · closed as cancelled\n`);
                stored.closed = false; // a user reopens the task while the comment is posted
                return ok(undefined);
            },
            closeTask: async () => {
                stored.closed = true;
                return ok(undefined);
            },
            cancelTask: async () => {
                stored.closed = true;
                return ok(undefined);
            },
        };
        const request: CloseRequest = {
            attempt: id,
            as: "cancelled",
            reason: "no longer used",
            link: undefined,
        };
        const report = await runClose(
            request,
            { config: config(), trackers: { ...trackers([], {}), linear: tracker }, state },
            STARTED,
        );
        expect(stored.closed || report.outcome !== "advance").toBe(true);
    });
});
