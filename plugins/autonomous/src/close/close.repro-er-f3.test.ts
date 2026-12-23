import { readFileSync, rmSync } from "node:fs";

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

describe("repro er-f3: the report text of a retried close", () => {
    it("does not report as found a comment text that was never posted", async () => {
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
        const stored = { closed: false, comments: [] as string[], failClose: true };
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
            addComment: async (_taskId, file) => {
                stored.comments.push(readFileSync(file, "utf8"));
                return ok(undefined);
            },
            closeTask: async () => {
                stored.closed = true;
                return ok(undefined);
            },
            cancelTask: async () =>
                stored.failClose
                    ? Promise.resolve({ ok: false as const, error: "cancel failed" })
                    : ((stored.closed = true), ok(undefined)),
        };
        const dependencies = {
            config: config(),
            trackers: { ...trackers([], {}), linear: tracker },
            state,
        };
        const first: CloseRequest = {
            attempt: id,
            as: "cancelled",
            reason: "first reason",
            link: undefined,
        };
        await runClose(first, dependencies, STARTED);
        stored.failClose = false;
        const retry: CloseRequest = { ...first, reason: "a different reason", link: "DOT-999" };
        const report = await runClose(retry, dependencies, STARTED);

        expect(stored.comments).toHaveLength(1);
        expect(report.comment.written).toBe("existing");
        expect(report.comment.readBack).toBe(true);
        expect(report.comment.text).toBe(stored.comments[0]);
    });
});
