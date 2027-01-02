import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { writeRecord } from "./attempts/state.ts";
import {
    fakeSessions,
    fakeWorkspace,
    record,
    resolverOf,
    tempState as temporaryState,
} from "./attempts/test-fixtures.ts";
import { config, task, trackers } from "./label-triage/test-fixtures.ts";
import { logbookMarker } from "./logbook/marker.ts";
import type { PullRequests } from "./pull-request/port.ts";
import { conversationComment } from "./qa-comment/test-fixtures.ts";
import { main, type MainDeps as MainDependencies } from "./run.ts";

const ATTEMPT = "linear:DOT-109:test:1";

const states: string[] = [];
afterEach(() => {
    for (const state of states.splice(0)) {
        rmSync(state, { recursive: true, force: true });
    }
});

describe("main --discard: the configured review bots", () => {
    it("publishes the discard entry over a marker a review bot repeated", async () => {
        const state = temporaryState();
        states.push(state);
        mkdirSync(state, { recursive: true });
        const configPath = path.join(state, "config.json");
        writeFileSync(configPath, JSON.stringify(config()));
        await writeRecord(state, record());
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
        const gone = {
            state: "gone",
            status: "not found",
            busy: false,
            needsHuman: false,
            agentSessionId: null,
        } as const;
        const sessions = fakeSessions({
            observe: async () => Promise.resolve({ ok: true, value: gone }),
        });
        const out: string[] = [];
        // Only what a discard reaches.
        const dependencies: Partial<MainDependencies> = {
            now: () => new Date("2026-10-17T13:00:00.000Z"),
            env: { AUTONOMOUS_CONFIG: configPath, AUTONOMOUS_STATE: state, HOME: state },
            sessions: () => resolverOf(sessions),
            workspace: () => fakeWorkspace({}),
            trackers: () => trackers([], { linear: [task("linear", "DOT-109", ["taken"])] }),
            pullRequests: () => port as PullRequests,
            stdout: (text) => {
                out.push(text);
            },
            stderr: (text) => {
                out.push(text);
            },
        };

        const code = await main(
            ["--apply", "--discard", ATTEMPT, "--json"],
            dependencies as MainDependencies,
        );

        expect(code).toBe(0);
        expect(JSON.parse(out[0] ?? "")).toMatchObject({ outcome: "advance", notes: [] });
        expect(commented).toEqual([7]);
    });
});
