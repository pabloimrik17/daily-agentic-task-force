import { rmSync } from "node:fs";

import { afterEach, describe, expect, it } from "vitest";

import {
    ATTEMPT_SCHEMA,
    ATTEMPT_STATES,
    attemptId,
    doesHoldTask,
    isSource,
    OPEN_STATES,
    parseAttemptId,
    parseTaskRef,
    type AttemptRecord,
} from "./record.ts";
import { attemptDir, readRecord, recordPath, writeRecord } from "./state.ts";
import { tempState as temporaryState } from "./test-fixtures.ts";

const RECORD: AttemptRecord = {
    schema: ATTEMPT_SCHEMA,
    id: "linear:DOT-109:test:1",
    task: { source: "linear", id: "DOT-109", title: "Stage session manager" },
    stage: "test",
    attempt: 1,
    state: "pending",
    history: [{ state: "pending", at: "2026-10-17T12:00:00.000Z" }],
    taken: { added: null, removed: null },
    workspace: {
        manager: "worktrunk",
        repository: "/w/dotfiles",
        inferredFrom: "project Dotfiles",
        branch: "feature/DOT-109-stage-session-manager",
        path: "/w/dotfiles-worktrees/feature-DOT-109-stage-session-manager",
    },
    session: null,
    observed: null,
    cleanup: null,
    retained: null,
    agentArgs: null,
    named: false,
    advice: null,
};

it("identifies a record by its task, stage and number", () => {
    expect(RECORD.schema).toBe("autonomous.attempt.v1");
    expect(attemptId(RECORD.task, RECORD.stage, RECORD.attempt)).toBe(RECORD.id);
    expect(ATTEMPT_STATES).toContain(RECORD.state);
    expect(ATTEMPT_STATES).toHaveLength(7);
});

describe("attemptId", () => {
    it("joins source, task, stage and number with colons", () => {
        expect(attemptId({ source: "linear", id: "DOT-109" }, "grill-me", 2)).toBe(
            "linear:DOT-109:grill-me:2",
        );
        expect(attemptId({ source: "github", id: "owner/name#12" }, "test", 1)).toBe(
            "github:owner/name#12:test:1",
        );
    });
});

describe("parseTaskRef", () => {
    it("splits at the first colon", () => {
        expect(parseTaskRef("beads:agentic-task-2x0")).toEqual({
            source: "beads",
            id: "agentic-task-2x0",
        });
        expect(parseTaskRef("github:owner/name#12")).toEqual({
            source: "github",
            id: "owner/name#12",
        });
    });

    it.each(["DOT-109", "jira:DOT-109", "linear:", ":DOT-109"])("rejects %s", (value) => {
        expect(parseTaskRef(value)).toBeNull();
    });
});

describe("parseAttemptId", () => {
    it("reads the four parts", () => {
        expect(parseAttemptId("linear:DOT-109:test:3")).toEqual({
            id: "linear:DOT-109:test:3",
            task: { source: "linear", id: "DOT-109" },
            stage: "test",
            attempt: 3,
        });
    });

    it.each([
        "linear:DOT-109",
        "linear:DOT-109:test",
        "jira:DOT-109:test:1",
        "linear::test:1",
        "linear:DOT-109::1",
        "linear:DOT-109:grill:1",
        "linear:DOT-109:test:0",
        "linear:DOT-109:test:x",
        "linear:DOT-109:test:1:extra",
    ])("rejects %s", (value) => {
        expect(parseAttemptId(value)).toBeNull();
    });
});

describe("isSource", () => {
    it("accepts the three sources only", () => {
        expect(["linear", "beads", "github", "jira", ""].map(isSource)).toEqual([
            true,
            true,
            true,
            false,
            false,
        ]);
    });
});

it("holds the task while pending, created, started or retained", () => {
    expect(OPEN_STATES).toEqual(["pending", "created", "started", "retained"]);
});

it("holds the task while open, or completed with a cleanup still owed", () => {
    const cleanup = { pending: true as const, error: "aoe remove failed" };
    const held = ATTEMPT_STATES.map((state) => [
        state,
        doesHoldTask({ ...RECORD, state, cleanup: null }),
        doesHoldTask({ ...RECORD, state, cleanup }),
    ]);
    expect(held).toEqual([
        ["pending", true, true],
        ["created", true, true],
        ["started", true, true],
        ["completed", false, true],
        ["retained", true, true],
        ["aborted", false, false],
        ["discarded", false, false],
    ]);
});

describe("a record naming ready-to-merge", () => {
    const state = temporaryState();

    afterEach(() => {
        rmSync(state, { recursive: true, force: true });
    });

    it("Record naming ready-to-merge: matches the attempt schema and is read", async () => {
        const merge: AttemptRecord = {
            ...RECORD,
            id: "linear:DOT-109:ready-to-merge:1",
            stage: "ready-to-merge",
        };
        await writeRecord(state, merge);
        expect(await readRecord(recordPath(attemptDir(state, merge.id)))).toEqual(merge);
        expect(parseAttemptId(merge.id)).toEqual({
            id: merge.id,
            task: { source: "linear", id: "DOT-109" },
            stage: "ready-to-merge",
            attempt: 1,
        });
    });
});

describe("the record keeps the advice", () => {
    const state = temporaryState();

    afterEach(() => {
        rmSync(state, { recursive: true, force: true });
    });

    it("Advised attempt: keeps the pair, advised, the reason, no error and the task counts", async () => {
        const advised: AttemptRecord = {
            ...RECORD,
            id: "linear:DOT-121:implement:1",
            task: { source: "linear", id: "DOT-121", title: "Advise the session" },
            stage: "implement",
            agentArgs: ["--model", "opus", "--effort", "xhigh"],
            advice: {
                model: "opus",
                effort: "xhigh",
                origin: "advised",
                reason: "Twenty-four tasks across the plugin.",
                error: null,
                inputs: { tasks: { total: 24, unchecked: 10 }, diff: null, errors: [] },
            },
        };
        await writeRecord(state, advised);

        expect(await readRecord(recordPath(attemptDir(state, advised.id)))).toEqual(advised);
    });
});
