import { readFileSync, rmSync } from "node:fs";

import { afterEach, describe, expect, it } from "vitest";

import type { CloseAs } from "../args.ts";
import { attemptId } from "../attempts/record.ts";
import { writeRecord } from "../attempts/state.ts";
import { addTaken, removeTaken } from "../attempts/taken.ts";
import { record, tempState } from "../attempts/test-fixtures.ts";
import { runClose } from "../close/close.ts";
import type { AutonomousConfig, Source } from "../config.ts";
import { GROUPS } from "../label-contract/contract.ts";
import { config, task, trackers } from "../label-triage/test-fixtures.ts";
import { finishMergedTask } from "../merge/finish.ts";
import type { Tracker, TrackerResult, TrackerState } from "../label-triage/trackers/tracker.ts";
import { followStage } from "./follow.ts";

const DOT_STATES: TrackerState[] = [
    { name: "Backlog", finished: false, phase: null },
    { name: "Todo", finished: false, phase: "unstarted" },
    { name: "In Progress", finished: false, phase: "started" },
    { name: "In Review", finished: false, phase: "started" },
    { name: "Done", finished: true, phase: null },
    { name: "Canceled", finished: true, phase: null },
    { name: "Duplicate", finished: true, phase: null },
];

const BEADS_STATUSES: TrackerState[] = [
    { name: "open", finished: false, phase: "unstarted" },
    { name: "in_progress", finished: false, phase: "started" },
    { name: "blocked", finished: false, phase: null },
    { name: "closed", finished: true, phase: null },
    { name: "shipped", finished: true, phase: null },
];

function mapped(): AutonomousConfig {
    const given = config();
    return {
        ...given,
        sources: {
            ...given.sources,
            linear: {
                ...given.sources.linear,
                states: {
                    DOT: {
                        implement: "In Progress",
                        verify: "Testing",
                        "code-review": "In Review",
                        "ready-to-merge": "Done",
                    },
                },
            },
            beads: { ...given.sources.beads, states: { "grill-me": "open", qa: "shipped" } },
        },
    };
}

interface Fake {
    tracker: Tracker;
    calls: string[];
}

// The shared fake, its states read from `states` and its state write failing with `writeError`.
function fake(
    source: Source,
    id: string,
    states: TrackerResult<TrackerState[]>,
    options: { writeError?: string; status?: string } = {},
): Fake {
    const calls: string[] = [];
    const base = trackers(calls, { [source]: [task(source, id, [], { status: options.status })] })[
        source
    ];
    return {
        calls,
        tracker: {
            ...base,
            readStates: (scope) => {
                calls.push(`${source}:readStates:${scope}`);
                return Promise.resolve(states);
            },
            writeState: (taskId, state) => {
                calls.push(`${source}:writeState:${taskId}:${state}`);
                return Promise.resolve(
                    options.writeError === undefined
                        ? { ok: true, value: undefined }
                        : { ok: false, error: options.writeError },
                );
            },
        },
    };
}

const dot = (options: { writeError?: string; status?: string } = {}) =>
    fake("linear", "DOT-172", { ok: true, value: DOT_STATES }, options);

describe("The state follows a stage change", () => {
    it("writes the mapped state of the task's team, read by the identifier's prefix", async () => {
        const { tracker, calls } = dot();
        const notice = await followStage(
            mapped(),
            tracker,
            { source: "linear", id: "DOT-172" },
            "code-review",
        );
        expect(notice).toBeNull();
        expect(calls).toEqual(["linear:readStates:DOT", "linear:writeState:DOT-172:In Review"]);
    });

    it("writes the mapped status of the Beads directory", async () => {
        const { tracker, calls } = fake("beads", "repo-1", { ok: true, value: BEADS_STATUSES });
        const notice = await followStage(
            mapped(),
            tracker,
            { source: "beads", id: "repo-1" },
            "grill-me",
        );
        expect(notice).toBeNull();
        expect(calls).toEqual(["beads:readStates:beads", "beads:writeState:repo-1:open"]);
    });
});

describe("Unmapped stages leave the state untouched", () => {
    it("Stage not mapped", async () => {
        const { tracker, calls } = dot();
        const notice = await followStage(
            mapped(),
            tracker,
            { source: "linear", id: "DOT-172" },
            "qa",
        );
        expect(notice).toBeNull();
        expect(calls).toEqual([]);
    });

    it("Team without a mapping", async () => {
        const { tracker, calls } = fake("linear", "MON-12", { ok: true, value: DOT_STATES });
        const notice = await followStage(
            mapped(),
            tracker,
            { source: "linear", id: "MON-12" },
            "implement",
        );
        expect(notice).toBeNull();
        expect(calls).toEqual([]);
    });

    it("a Beads source with no mapping writes nothing", async () => {
        const { tracker, calls } = fake("beads", "repo-1", { ok: true, value: BEADS_STATUSES });
        const notice = await followStage(
            config(),
            tracker,
            { source: "beads", id: "repo-1" },
            "qa",
        );
        expect(notice).toBeNull();
        expect(calls).toEqual([]);
    });

    it("GitHub task", async () => {
        const { tracker, calls } = fake("github", "owner/repo#7", {
            ok: false,
            error: "no states",
        });
        const notice = await followStage(
            mapped(),
            tracker,
            { source: "github", id: "owner/repo#7" },
            "implement",
        );
        expect(notice).toBeNull();
        expect(calls).toEqual([]);
    });
});

describe("Finished states are never written", () => {
    it("Mapped to Done", async () => {
        const { tracker, calls } = dot();
        const notice = await followStage(
            mapped(),
            tracker,
            { source: "linear", id: "DOT-172" },
            "ready-to-merge",
        );
        expect(notice).toBe(
            "linear DOT-172: state Done of team DOT not written: Done is a finished state of team DOT",
        );
        expect(calls).toEqual(["linear:readStates:DOT"]);
    });

    it("Custom done status", async () => {
        const { tracker, calls } = fake("beads", "repo-1", { ok: true, value: BEADS_STATUSES });
        const notice = await followStage(
            mapped(),
            tracker,
            { source: "beads", id: "repo-1" },
            "qa",
        );
        expect(notice).toBe(
            "beads repo-1: state shipped of Beads directory /repo not written: shipped is a finished state of Beads directory /repo",
        );
        expect(calls).toEqual(["beads:readStates:beads"]);
    });

    it("State the team lacks", async () => {
        const { tracker, calls } = dot();
        const notice = await followStage(
            mapped(),
            tracker,
            { source: "linear", id: "DOT-172" },
            "verify",
        );
        expect(notice).toBe(
            "linear DOT-172: state Testing of team DOT not written: team DOT has no state named Testing",
        );
        expect(calls).toEqual(["linear:readStates:DOT"]);
    });

    it("states that cannot be read are a notice, and nothing is written", async () => {
        const error = "linear api --variable key=DOT: Linear CLI is not authenticated";
        const { tracker, calls } = fake("linear", "DOT-172", { ok: false, error });
        const notice = await followStage(
            mapped(),
            tracker,
            { source: "linear", id: "DOT-172" },
            "implement",
        );
        expect(notice).toBe(
            `linear DOT-172: state In Progress of team DOT not written: its states could not be read: ${error}`,
        );
        expect(calls).toEqual(["linear:readStates:DOT"]);
    });
});

describe("A failed state write keeps the stage change", () => {
    it("Linear refuses the state", async () => {
        const error = "linear issue update DOT-172 --state In Review: exit 1: network unreachable";
        const { tracker, calls } = dot({ writeError: error });
        const notice = await followStage(
            mapped(),
            tracker,
            { source: "linear", id: "DOT-172" },
            "code-review",
        );
        expect(notice).toBe(`linear DOT-172: state In Review of team DOT not written: ${error}`);
        // One try: nothing is retried.
        expect(calls.filter((call) => call.includes(":writeState:"))).toHaveLength(1);
    });
});

describe("The task's state is never read", () => {
    it("Moved by hand", async () => {
        const { tracker, calls } = dot({ status: "Todo" });
        await followStage(mapped(), tracker, { source: "linear", id: "DOT-172" }, "code-review");
        expect(calls).toEqual(["linear:readStates:DOT", "linear:writeState:DOT-172:In Review"]);
    });

    it("Already in the state", async () => {
        const { tracker, calls } = dot({ status: "In Review" });
        const notice = await followStage(
            mapped(),
            tracker,
            { source: "linear", id: "DOT-172" },
            "code-review",
        );
        expect(notice).toBeNull();
        expect(calls).toContain("linear:writeState:DOT-172:In Review");
        expect(calls.some((call) => call.includes(":readTask:"))).toBe(false);
    });
});

// Every stage mapped, so any state write would show.
function everyStageMapped(): AutonomousConfig {
    const given = config();
    const all = Object.fromEntries(GROUPS.stage.map((stage) => [stage, "In Progress"]));
    return {
        ...given,
        sources: {
            ...given.sources,
            linear: { ...given.sources.linear, states: { DOT: all } },
            beads: { ...given.sources.beads, states: all },
        },
    };
}

// A Linear task that closes and keeps its comments, logging every call.
function closable(labels: string[]): Fake {
    const { tracker: base, calls } = dot();
    const comments: string[] = [];
    let closed = false;
    const close = (call: string) => {
        calls.push(call);
        closed = true;
        return Promise.resolve({ ok: true as const, value: undefined });
    };
    const tracker: Tracker = {
        ...base,
        readTask: async (id) => {
            const read = await base.readTask(id);
            return read.ok ? { ok: true, value: { ...read.value, labels, closed } } : read;
        },
        addLabel: (id, label) => {
            calls.push(`linear:addLabel:${id}:${label}`);
            labels = [...labels, label];
            return Promise.resolve({ ok: true, value: undefined });
        },
        removeLabel: (id, label) => {
            calls.push(`linear:removeLabel:${id}:${label}`);
            labels = labels.filter((name) => name !== label);
            return Promise.resolve({ ok: true, value: undefined });
        },
        readComments: () => Promise.resolve({ ok: true, value: [...comments] }),
        addComment: (_id, path) => {
            comments.push(readFileSync(path, "utf8"));
            return Promise.resolve({ ok: true, value: undefined });
        },
        closeTask: (id) => close(`linear:closeTask:${id}`),
        cancelTask: (id) => close(`linear:cancelTask:${id}`),
    };
    return { tracker, calls };
}

const stateCalls = (calls: readonly string[]) =>
    calls.filter((call) => call.includes(":readStates:") || call.includes(":writeState:"));

const STATES: string[] = [];
afterEach(() => {
    for (const dir of STATES.splice(0)) {
        rmSync(dir, { recursive: true, force: true });
    }
});

async function closeGrill(as: CloseAs): Promise<Fake> {
    const fake = closable(["personal", "HITL", "grill-me"]);
    const state = tempState();
    STATES.push(state);
    const ref = { source: "linear", id: "DOT-172" } as const;
    const id = attemptId(ref, "grill-me", 1);
    await writeRecord(
        state,
        record({ id, task: { ...ref, title: "Task DOT-172" }, stage: "grill-me", attempt: 1 }),
    );
    const report = await runClose(
        { attempt: id, as, reason: "No longer needed", link: "https://example.com/pull/1" },
        {
            config: everyStageMapped(),
            trackers: { ...trackers([], {}), linear: fake.tracker },
            state,
        },
        new Date("2026-12-12T10:00:00.000Z"),
    );
    expect(report.outcome).toBe("advance");
    return fake;
}

describe("Stage changes outside the mapping", () => {
    it("Launch", async () => {
        const { tracker, calls } = closable(["personal", "AFK", "implement"]);
        expect(await addTaken(tracker, "DOT-172")).toEqual({ ok: true });
        expect(calls).toContain("linear:addLabel:DOT-172:taken");
        expect(stateCalls(calls)).toEqual([]);
    });

    it("removing taken writes no state", async () => {
        const { tracker, calls } = closable(["personal", "AFK", "implement", "taken"]);
        expect(await removeTaken(tracker, "DOT-172")).toEqual({ ok: true });
        expect(calls).toContain("linear:removeLabel:DOT-172:taken");
        expect(stateCalls(calls)).toEqual([]);
    });

    it("the merge closes the task and writes no mapped state", async () => {
        const { tracker, calls } = closable(["personal", "AFK", "ready-to-merge"]);
        expect(await finishMergedTask({ tracker, id: "DOT-172" })).toEqual({
            ok: true,
            value: undefined,
        });
        expect(calls).toContain("linear:closeTask:DOT-172");
        expect(stateCalls(calls)).toEqual([]);
    });

    it.each(["done", "cancelled"] as const)("closing as %s writes no mapped state", async (as) => {
        const { calls } = await closeGrill(as);
        expect(calls.some((call) => /:(?:close|cancel)Task:/u.test(call))).toBe(true);
        expect(stateCalls(calls)).toEqual([]);
    });
});
