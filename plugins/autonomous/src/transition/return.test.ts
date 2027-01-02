import { chmodSync, existsSync, rmSync } from "node:fs";

import { afterEach, describe, expect, it } from "vitest";

import type { AttemptId, AttemptRecord } from "../attempts/record.ts";
import {
    attemptDir,
    receiptPath,
    transitionedPath,
    writeJsonAtomic,
    writeRecord,
} from "../attempts/state.ts";
import { record, tempState as temporaryState } from "../attempts/test-fixtures.ts";
import type { AutonomousConfig, Source } from "../config.ts";
import { config, task, trackers } from "../label-triage/test-fixtures.ts";
import { READ_BACK_MISMATCH } from "../label-triage/write.ts";
import type { Trackers } from "../label-triage/trackers/tracker.ts";
import { READ_BACK_DELAYS_MS } from "../read-back.ts";
import { exitCodeFor } from "../report.ts";
import {
    renderReturnJson,
    renderReturnText,
    RETURN_ANSWER,
    runReturn,
    unconfiguredReturn,
} from "./return.ts";
import { workTools } from "./test-fixtures.ts";
import { readTransitioned } from "./transitioned.ts";

const STARTED = new Date("2026-12-05T10:00:00.000Z");
const AT = new Date("2026-12-05T10:00:05.000Z");
const ATTEMPT: AttemptId = "linear:DOT-121:proposal:1";

const STATES: string[] = [];

afterEach(() => {
    for (const dir of STATES.splice(0)) {
        rmSync(dir, { recursive: true, force: true });
    }
});

const { pullRequests } = workTools();

interface Arranged {
    state: string;
    calls: string[];
    fakes: Trackers;
}

interface Options {
    id?: AttemptId;
    source?: Source;
    taskId?: string;
    attempt?: Partial<AttemptRecord>;
    receipt?: boolean;
    closed?: boolean;
    known?: boolean;
}

async function arrange(labels: string[], options: Options = {}): Promise<Arranged> {
    const state = temporaryState();
    STATES.push(state);
    const { id = ATTEMPT, source = "linear", taskId = "DOT-121" } = options;
    const stage = id.split(":").at(-2) as AttemptRecord["stage"];
    if (options.known ?? true) {
        await writeRecord(
            state,
            record({
                id,
                stage,
                task: { source, id: taskId, title: "Returned task" },
                ...options.attempt,
            }),
        );
    }
    if (options.receipt ?? true) {
        await writeJsonAtomic(receiptPath(attemptDir(state, id)), { schema: "x" });
    }
    const calls: string[] = [];
    const listed = [task(source, taskId, labels, { closed: options.closed ?? false })];
    return { state, calls, fakes: trackers(calls, { [source]: listed }) };
}

const run = async ({ state, fakes }: Arranged, id: AttemptId = ATTEMPT) =>
    runReturn(
        id,
        { config: config(), trackers: fakes, state, pullRequests, now: () => AT },
        STARTED,
    );

const writes = (calls: readonly string[]) =>
    calls.filter((call) => call.includes(":addLabel:") || call.includes(":removeLabel:"));

async function labelsOf({ fakes }: Arranged, source: Source = "linear", id = "DOT-121") {
    const read = await fakes[source].readTask(id);
    return read.ok ? read.value.labels : null;
}

describe("Return mode", () => {
    it("AFK task returned: carries personal, AFK and grill-me, no handoff, exit 0", async () => {
        const arranged = await arrange(["personal", "AFK", "proposal"]);
        const report = await run(arranged);
        expect(report.outcome).toBe("advance");
        expect(exitCodeFor(report.outcome)).toBe(0);
        expect(await labelsOf(arranged)).toEqual(["personal", "AFK", "grill-me"]);
        expect(report.task?.labels).toEqual(["personal", "AFK", "grill-me"]);
        expect(report).not.toHaveProperty("handoff");
        expect(renderReturnText(report)).toContain("returned: proposal → grill-me");
        expect(renderReturnText(report)).not.toContain("handoff");
    });

    it("HITL task returned: returned the same way, with no handoff", async () => {
        const arranged = await arrange(["personal", "HITL", "proposal"]);
        const report = await run(arranged);
        expect(exitCodeFor(report.outcome)).toBe(0);
        expect(await labelsOf(arranged)).toEqual(["personal", "HITL", "grill-me"]);
        expect(report).not.toHaveProperty("handoff");
    });

    it("adds grill-me and reads it back before it removes proposal", async () => {
        const arranged = await arrange(["personal", "AFK", "proposal"]);
        await run(arranged);
        expect(arranged.calls).toEqual([
            "linear:readTask:DOT-121",
            "linear:addLabel:DOT-121:grill-me",
            "linear:readTask:DOT-121",
            "linear:removeLabel:DOT-121:proposal",
            "linear:readTask:DOT-121",
        ]);
    });

    it("records the return as the attempt's transition, by the agent", async () => {
        const arranged = await arrange(["personal", "AFK", "proposal"]);
        await run(arranged);
        const read = await readTransitioned(attemptDir(arranged.state, ATTEMPT));
        expect(read).toEqual({
            ok: true,
            value: {
                schema: "autonomous.transitioned.v1",
                answer: [RETURN_ANSWER],
                at: AT.toISOString(),
                by: "agent",
            },
        });
        expect(RETURN_ANSWER).toBe("return");
    });

    it("Second run after a cut-short return: removes proposal only, and exits 0", async () => {
        const arranged = await arrange(["personal", "AFK", "proposal", "grill-me"]);
        const report = await run(arranged);
        expect(exitCodeFor(report.outcome)).toBe(0);
        expect(writes(arranged.calls)).toEqual(["linear:removeLabel:DOT-121:proposal"]);
        expect(await labelsOf(arranged)).toEqual(["personal", "AFK", "grill-me"]);
    });

    it("run from the session, keeps taken and writes only the two stage labels", async () => {
        const arranged = await arrange(["taken", "personal", "AFK", "proposal"]);
        const report = await run(arranged);
        expect(exitCodeFor(report.outcome)).toBe(0);
        expect(await labelsOf(arranged)).toEqual(["taken", "personal", "AFK", "grill-me"]);
        expect(writes(arranged.calls)).toEqual([
            "linear:addLabel:DOT-121:grill-me",
            "linear:removeLabel:DOT-121:proposal",
        ]);
    });

    it("a return of a task that carries by-autonomous keeps it", async () => {
        const arranged = await arrange(["personal", "AFK", "proposal", "by-autonomous"]);
        const report = await run(arranged);
        expect(exitCodeFor(report.outcome)).toBe(0);
        expect(await labelsOf(arranged)).toEqual(["personal", "AFK", "by-autonomous", "grill-me"]);
    });

    it("a retained attempt, rerun by a person, completes a cut-short return", async () => {
        const arranged = await arrange(["personal", "AFK", "proposal", "grill-me"], {
            attempt: { state: "retained" },
        });
        const report = await run(arranged);
        expect(exitCodeFor(report.outcome)).toBe(0);
        expect(await labelsOf(arranged)).toEqual(["personal", "AFK", "grill-me"]);
    });

    it("a run after a whole return writes no label and exits 0", async () => {
        const arranged = await arrange(["personal", "AFK", "grill-me"]);
        const report = await run(arranged);
        expect(exitCodeFor(report.outcome)).toBe(0);
        expect(writes(arranged.calls)).toEqual([]);
    });

    it("a removal that fails says that proposal may remain and a second run completes it", async () => {
        const arranged = await arrange(["personal", "AFK", "proposal"]);
        arranged.fakes.linear = {
            ...arranged.fakes.linear,
            removeLabel: async () =>
                Promise.resolve({ ok: false, error: "linear issue update DOT-121: network down" }),
        };
        const report = await run(arranged);
        expect(exitCodeFor(report.outcome)).toBe(3);
        expect(report.reasons).toEqual([
            "linear issue update DOT-121: network down; proposal may remain beside grill-me, running return mode again completes the return",
        ]);
        expect(existsSync(transitionedPath(attemptDir(arranged.state, ATTEMPT)))).toBe(false);
    });

    it("an addition that fails says that proposal was not removed, and removes nothing", async () => {
        const arranged = await arrange(["personal", "AFK", "proposal"]);
        arranged.fakes = trackers(
            arranged.calls,
            { linear: [task("linear", "DOT-121", ["personal", "AFK", "proposal"])] },
            { linear: { addLabelError: "linear issue update DOT-121: network down" } },
        );
        const report = await run(arranged);
        expect(exitCodeFor(report.outcome)).toBe(3);
        expect(report.reasons).toEqual([
            "linear issue update DOT-121: network down; proposal was not removed",
        ]);
        expect(arranged.calls).not.toContain("linear:removeLabel:DOT-121:proposal");
        expect(await labelsOf(arranged)).toEqual(["personal", "AFK", "proposal"]);
        expect(existsSync(transitionedPath(attemptDir(arranged.state, ATTEMPT)))).toBe(false);
    });

    it("an addition that never shows in the read-back is read again, then removes nothing", async () => {
        const arranged = await arrange(["personal", "AFK", "proposal"]);
        arranged.fakes.linear = {
            ...arranged.fakes.linear,
            addLabel: async () => Promise.resolve({ ok: true, value: undefined }),
        };
        const waits: number[] = [];
        const report = await runReturn(
            ATTEMPT,
            {
                config: config(),
                trackers: arranged.fakes,
                state: arranged.state,
                pullRequests,
                now: () => AT,
                wait: async (ms) => {
                    waits.push(ms);
                    return Promise.resolve();
                },
            },
            STARTED,
        );
        expect(exitCodeFor(report.outcome)).toBe(3);
        expect(report.reasons).toHaveLength(1);
        expect(report.reasons[0]).toContain(READ_BACK_MISMATCH);
        expect(report.reasons[0]).toContain(
            "before [personal, AFK, proposal], expected [personal, AFK, proposal, grill-me] → after [personal, AFK, proposal]",
        );
        expect(report.reasons[0]).toMatch(/; proposal was not removed$/);
        expect(waits).toEqual([...READ_BACK_DELAYS_MS]);
        expect(arranged.calls).not.toContain("linear:removeLabel:DOT-121:proposal");
        expect(existsSync(transitionedPath(attemptDir(arranged.state, ATTEMPT)))).toBe(false);
    });

    it("a record that cannot be written still returns the task, with the failure in the reasons", async () => {
        const arranged = await arrange(["personal", "AFK", "proposal"]);
        const dir = attemptDir(arranged.state, ATTEMPT);
        chmodSync(dir, 0o500);
        try {
            const report = await run(arranged);
            expect(report.outcome).toBe("advance");
            expect(exitCodeFor(report.outcome)).toBe(0);
            expect(report.task?.labels).toEqual(["personal", "AFK", "grill-me"]);
            expect(await labelsOf(arranged)).toEqual(["personal", "AFK", "grill-me"]);
            expect(report.reasons).toHaveLength(1);
            expect(report.reasons[0]).toContain(
                `the task was returned, but its transition record could not be written in ${dir}: `,
            );
            expect(renderReturnText(report)).toContain("returned: proposal → grill-me");
            expect(renderReturnText(report)).toContain("reasons:");
            expect(existsSync(transitionedPath(dir))).toBe(false);
        } finally {
            chmodSync(dir, 0o700);
        }
    });

    it("a missing grill-me label in a tracker that creates labels writes nothing", async () => {
        const arranged = await arrange(["personal", "AFK", "proposal"]);
        arranged.fakes = trackers(
            arranged.calls,
            { linear: [task("linear", "DOT-121", ["personal", "AFK", "proposal"])] },
            { linear: { createsLabels: true, labels: [] } },
        );
        const report = await run(arranged);
        expect(exitCodeFor(report.outcome)).toBe(3);
        expect(report.reasons[0]).toContain("grill-me");
        expect(writes(arranged.calls)).toEqual([]);
    });
});

describe("The return to the grill", () => {
    it("HITL task returned: carries personal, HITL and grill-me, proposal removed, nothing asked", async () => {
        const arranged = await arrange(["personal", "HITL", "proposal"]);
        const report = await run(arranged);
        expect(await labelsOf(arranged)).toEqual(["personal", "HITL", "grill-me"]);
        expect(arranged.calls).toContain("linear:removeLabel:DOT-121:proposal");
        expect(report).not.toHaveProperty("handoff");
    });

    it("AFK task returned: carries work, AFK and grill-me", async () => {
        const id: AttemptId = "beads:agentic-task-x1:proposal:1";
        const arranged = await arrange(["work", "AFK", "proposal"], {
            id,
            source: "beads",
            taskId: "agentic-task-x1",
        });
        const report = await run(arranged, id);
        expect(exitCodeFor(report.outcome)).toBe(0);
        expect(await labelsOf(arranged, "beads", "agentic-task-x1")).toEqual([
            "work",
            "AFK",
            "grill-me",
        ]);
    });
});

describe("Return preconditions", () => {
    it("Not a proposal attempt: names the attempt's stage, writes nothing and exits 3", async () => {
        const id: AttemptId = "linear:DOT-121:implement:1";
        const arranged = await arrange(["personal", "AFK", "implement"], { id });
        const report = await run(arranged, id);
        expect(exitCodeFor(report.outcome)).toBe(3);
        expect(report.reasons).toEqual([
            "attempt linear:DOT-121:implement:1 is of stage implement: return mode takes only proposal attempts",
        ]);
        expect(writes(arranged.calls)).toEqual([]);
    });

    it("Task already moved on: names implement, writes nothing and exits 3", async () => {
        const arranged = await arrange(["personal", "AFK", "implement"]);
        const report = await run(arranged);
        expect(exitCodeFor(report.outcome)).toBe(3);
        expect(report.reasons).toEqual([
            "linear DOT-121 is in implement, not proposal (labels [personal, AFK, implement])",
        ]);
        expect(writes(arranged.calls)).toEqual([]);
    });

    it("No persistence receipt: says to run persist mode first, writes nothing and exits 3", async () => {
        const arranged = await arrange(["personal", "AFK", "proposal"], { receipt: false });
        const report = await run(arranged);
        expect(exitCodeFor(report.outcome)).toBe(3);
        expect(report.reasons).toHaveLength(1);
        expect(report.reasons[0]).toContain("has no persistence receipt");
        expect(report.reasons[0]).toContain(
            `run persist mode first with --apply --persist ${ATTEMPT}`,
        );
        expect(writes(arranged.calls)).toEqual([]);
        expect(existsSync(transitionedPath(attemptDir(arranged.state, ATTEMPT)))).toBe(false);
    });

    it("an unknown attempt writes nothing and exits 3", async () => {
        const arranged = await arrange(["personal", "AFK", "proposal"], {
            known: false,
            receipt: false,
        });
        const report = await run(arranged);
        expect(exitCodeFor(report.outcome)).toBe(3);
        expect(report.reasons[0]).toContain(`unknown attempt ${ATTEMPT}`);
        expect(arranged.calls).toEqual([]);
    });

    it("an attempt that is not open writes nothing and exits 3", async () => {
        const arranged = await arrange(["personal", "AFK", "proposal"], {
            attempt: { state: "completed" },
        });
        const report = await run(arranged);
        expect(exitCodeFor(report.outcome)).toBe(3);
        expect(report.reasons).toEqual([`attempt ${ATTEMPT} is completed, not open`]);
        expect(arranged.calls).toEqual([]);
    });

    it("a closed task writes nothing and exits 3", async () => {
        const arranged = await arrange(["personal", "AFK", "proposal"], { closed: true });
        const report = await run(arranged);
        expect(exitCodeFor(report.outcome)).toBe(3);
        expect(report.reasons).toEqual(["linear DOT-121 is closed"]);
        expect(writes(arranged.calls)).toEqual([]);
    });

    it("a task with no stage label writes nothing and exits 3", async () => {
        const arranged = await arrange(["personal", "AFK"]);
        const report = await run(arranged);
        expect(exitCodeFor(report.outcome)).toBe(3);
        expect(report.reasons[0]).toContain("carries no stage label");
        expect(writes(arranged.calls)).toEqual([]);
    });
});

describe("Return and close reports", () => {
    it("Return report: one JSON document with the schema, the outcome, the attempt and the labels after the return", async () => {
        const arranged = await arrange(["personal", "AFK", "proposal"]);
        const report = await run(arranged);
        expect(JSON.parse(renderReturnJson(report))).toEqual({
            schema: "autonomous.return.v1",
            startedAt: STARTED.toISOString(),
            outcome: "advance",
            attempt: ATTEMPT,
            task: {
                source: "linear",
                id: "DOT-121",
                title: "Task DOT-121",
                labels: ["personal", "AFK", "grill-me"],
            },
            reasons: [],
        });
    });

    it("prints the same as text, with the task unreadable when it was not read", async () => {
        const arranged = await arrange(["personal", "AFK", "proposal"], {
            known: false,
            receipt: false,
        });
        const text = renderReturnText(await run(arranged));
        expect(text.split("\n")).toEqual([
            `autonomous return — started ${STARTED.toISOString()}`,
            "outcome: not-evaluable",
            `attempt: ${ATTEMPT}`,
            "task: unreadable",
            "reasons:",
            expect.stringContaining(`  - unknown attempt ${ATTEMPT}`),
        ]);
    });

    it("an unloadable configuration still yields one document naming it", () => {
        const report = unconfiguredReturn(ATTEMPT, "config.json", "not JSON", STARTED);
        expect(JSON.parse(renderReturnJson(report))).toMatchObject({
            schema: "autonomous.return.v1",
            outcome: "not-evaluable",
            attempt: ATTEMPT,
            task: null,
            config: { path: "config.json", error: "not JSON" },
        });
        expect(renderReturnText(report).split("\n")).toHaveLength(3);
    });
});

describe("Return mode: the state follows the return", () => {
    const BEADS_ATTEMPT: AttemptId = "beads:repo-1:proposal:1";

    function mappingGrillMe(): AutonomousConfig {
        const given = config();
        return {
            ...given,
            sources: {
                ...given.sources,
                beads: { ...given.sources.beads, states: { "grill-me": "open" } },
            },
        };
    }

    function withStatuses({ calls, fakes }: Arranged, writeError?: string): Trackers {
        return {
            ...fakes,
            beads: {
                ...fakes.beads,
                readStates: async () =>
                    Promise.resolve({
                        ok: true,
                        value: [
                            { name: "open", finished: false, phase: "unstarted" },
                            { name: "closed", finished: true, phase: null },
                        ],
                    }),
                writeState: async (id: string, state: string) => {
                    calls.push(`beads:writeState:${id}:${state}`);
                    return Promise.resolve(
                        writeError === undefined
                            ? { ok: true, value: undefined }
                            : { ok: false, error: writeError },
                    );
                },
            },
        };
    }

    const returnBeads = async (arranged: Arranged, writeError?: string) =>
        runReturn(
            BEADS_ATTEMPT,
            {
                config: mappingGrillMe(),
                trackers: withStatuses(arranged, writeError),
                state: arranged.state,
                pullRequests,
                now: () => AT,
            },
            STARTED,
        );

    it("Return to the grill", async () => {
        const arranged = await arrange(["personal", "AFK", "proposal"], {
            id: BEADS_ATTEMPT,
            source: "beads",
            taskId: "repo-1",
        });
        const report = await returnBeads(arranged);
        expect(report).toMatchObject({ outcome: "advance", reasons: [] });
        expect(arranged.calls.slice(-2)).toEqual([
            "beads:readTask:repo-1",
            "beads:writeState:repo-1:open",
        ]);
        expect(await labelsOf(arranged, "beads", "repo-1")).toEqual([
            "personal",
            "AFK",
            "grill-me",
        ]);
    });

    it("a refused status is a reason of a return that still advances", async () => {
        const arranged = await arrange(["personal", "AFK", "proposal"], {
            id: BEADS_ATTEMPT,
            source: "beads",
            taskId: "repo-1",
        });
        const error = "bd update repo-1 --status open: exit 1: database locked";
        const report = await returnBeads(arranged, error);
        expect(report).toMatchObject({
            outcome: "advance",
            reasons: [`beads repo-1: state open of Beads directory /repo not written: ${error}`],
        });
        expect(exitCodeFor(report.outcome)).toBe(0);
        expect(await labelsOf(arranged, "beads", "repo-1")).toEqual([
            "personal",
            "AFK",
            "grill-me",
        ]);
    });

    it("a return cut short writes no state", async () => {
        const arranged = await arrange(["personal", "AFK", "proposal"], {
            id: BEADS_ATTEMPT,
            source: "beads",
            taskId: "repo-1",
        });
        const failing = withStatuses(arranged);
        const report = await runReturn(
            BEADS_ATTEMPT,
            {
                config: mappingGrillMe(),
                trackers: {
                    ...failing,
                    beads: {
                        ...failing.beads,
                        addLabel: async () =>
                            Promise.resolve({ ok: false, error: "bd label add: offline" }),
                    },
                },
                state: arranged.state,
                pullRequests,
                now: () => AT,
            },
            STARTED,
        );
        expect(report.outcome).toBe("not-evaluable");
        expect(arranged.calls.some((call) => call.includes(":writeState:"))).toBe(false);
    });
});
