import { rmSync } from "node:fs";

import { afterEach, describe, expect, it } from "vitest";

import { writeRecord } from "../attempts/state.ts";
import {
    fakeSessions,
    fakeWorkspace,
    record,
    resolverOf,
    tempState as temporaryState,
} from "../attempts/test-fixtures.ts";
import type { Exec } from "../exec.ts";
import { config, task, trackers } from "../label-triage/test-fixtures.ts";
import { logbookMarker } from "../logbook/marker.ts";
import type { PullRequests } from "../pull-request/port.ts";
import { conversationComment } from "../qa-comment/test-fixtures.ts";
import type { RunContext } from "../runner.ts";
import { selectContext } from "../select/test-fixtures.ts";
import { answerDiscard } from "./answer-discard.ts";
import { ATTEMPT, DISCARD, LAUNCH, TASK } from "./request-fixtures.ts";

const UNUSED: Exec = async () => Promise.resolve({ ok: false, error: "unused" });

const states: string[] = [];
afterEach(() => {
    for (const state of states.splice(0)) {
        rmSync(state, { recursive: true, force: true });
    }
});

describe("answerDiscard: the configured review bots", () => {
    it("publishes the discard entry over a marker a review bot repeated", async () => {
        const state = temporaryState();
        states.push(state);
        await writeRecord(
            state,
            record({
                id: ATTEMPT,
                task: { ...TASK, title: "A task" },
                stage: "implement",
                dispatch: { launch: LAUNCH.launch, loopMachine: LAUNCH.loopMachine },
            }),
        );
        const repeated = conversationComment(`${logbookMarker(ATTEMPT)}\n### entry`, {
            author: "coderabbitai",
        });
        const commented: number[] = [];
        const port: Partial<PullRequests> = {
            find: async () =>
                Promise.resolve({ ok: true, value: { number: 7, url: "u", title: "t" } }),
            commentRecords: async () => Promise.resolve({ ok: true, value: [repeated] }),
            comment: async (number) => {
                commented.push(number);
                return Promise.resolve({ ok: true, value: undefined });
            },
        };
        const sessions = fakeSessions({
            observe: async () =>
                Promise.resolve({
                    ok: true,
                    value: {
                        state: "gone",
                        status: "not found",
                        busy: false,
                        needsHuman: false,
                        agentSessionId: null,
                    },
                }),
        });
        const base = selectContext({
            calls: [],
            readers: [],
            state,
            trackers: trackers([], { linear: [task("linear", "DOT-9", ["taken"])] }),
            config: config(),
            args: { apply: true },
            pullRequests: () => port as PullRequests,
        });
        const ctx: RunContext = {
            ...base,
            io: {
                ...base.io,
                sessions: () => resolverOf(sessions),
                workspace: () => fakeWorkspace({}),
            },
        };

        const answer = await answerDiscard(
            { ...DISCARD, releaseWorkspace: false },
            {
                ctx,
                now: () => new Date("2026-01-01T10:00:07.000Z"),
                copyDir: "/unused/copy",
                openspecIn: () => UNUSED,
            },
        );

        expect(answer).toMatchObject({ report: { outcome: "advance", notes: [] } });
        expect(commented).toEqual([7]);
    });
});
