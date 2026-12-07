import { mkdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";

import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { CloseAs } from "../args.ts";
import { attemptId } from "../attempts/record.ts";
import { attemptDir, writeRecord } from "../attempts/state.ts";
import { record as startedAttempt, tempState } from "../attempts/test-fixtures.ts";
import type { Source } from "../config.ts";
import { config, task, trackers } from "../label-triage/test-fixtures.ts";
import type { Tracker, TrackerResult, Trackers } from "../label-triage/trackers/tracker.ts";
import { exitCodeFor } from "../report.ts";
import type { StageId } from "../stages/stage.ts";
import { runClose } from "./close.ts";
import {
    type CloseRequest,
    renderCloseJson,
    renderCloseText,
    unconfiguredClose,
} from "./report.ts";

const STARTED = new Date("2026-12-05T10:00:00.000Z");

const STATES: string[] = [];
afterAll(() => {
    for (const dir of STATES) {
        rmSync(dir, { recursive: true, force: true });
    }
});

// The read-back waits on setTimeout between reads; the fake clock fires each wait at once.
beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "Date"] });
});
afterEach(() => {
    vi.useRealTimers();
});

async function lagged<T>(pending: Promise<T>): Promise<T> {
    let done = false;
    const finish = () => {
        done = true;
    };
    pending.then(finish, finish);
    while (!done) {
        await vi.advanceTimersToNextTimerAsync();
        await new Promise((resolve) => setImmediate(resolve)); // real file I/O between the waits
    }
    return pending;
}

type Method = "readTask" | "readComments" | "addComment" | "closeTask" | "cancelTask";

interface TaskScript {
    labels?: string[];
    closed?: boolean;
    comments?: string[];
    // A method that fails: its `call`-th call (counted from 1), or every call when `call` is absent.
    failures?: readonly { method: Method; call?: number; error: string }[];
    dropComment?: boolean; // addComment succeeds, but the comment never shows in a read
    staysOpen?: boolean; // a close succeeds, but the task keeps reading open
}

interface FakeTask {
    tracker: Tracker;
    calls: string[]; // "<method> <task id>[ <argument>]", in order
    comments: () => readonly string[];
    closedAs: () => "done" | "cancelled" | null;
}

// A tracker that keeps one task's labels, comments and closed state, and reads the files it is handed.
function fakeTask(source: Source, script: TaskScript = {}): FakeTask {
    const calls: string[] = [];
    const counts = new Map<Method, number>();
    const stored = {
        labels: script.labels ?? ["personal", "HITL", "grill-me"],
        comments: [...(script.comments ?? [])],
        closed: script.closed ?? false,
        closedAs: null as "done" | "cancelled" | null,
    };
    const act = <T>(method: Method, call: string, work: () => T): Promise<TrackerResult<T>> => {
        calls.push(call);
        const count = (counts.get(method) ?? 0) + 1;
        counts.set(method, count);
        const failure = script.failures?.find(
            (candidate) =>
                candidate.method === method &&
                (candidate.call === undefined || candidate.call === count),
        );
        return Promise.resolve(
            failure === undefined
                ? { ok: true, value: work() }
                : { ok: false, error: failure.error },
        );
    };
    const close = (as: "done" | "cancelled") => () => {
        stored.closed = script.staysOpen !== true;
        stored.closedAs = as;
    };
    const tracker: Tracker = {
        ...trackers([], {})[source],
        readTask: (id) =>
            act("readTask", `readTask ${id}`, () =>
                task(source, id, [...stored.labels], {
                    title: "Drop the flag",
                    closed: stored.closed,
                }),
            ),
        readComments: (id) => act("readComments", `readComments ${id}`, () => [...stored.comments]),
        addComment: (id, file) =>
            act("addComment", `addComment ${id}`, () => {
                const body = readFileSync(file, "utf8");
                if (script.dropComment !== true) {
                    stored.comments.push(body);
                }
            }),
        closeTask: (id) => act("closeTask", `closeTask ${id}`, close("done")),
        cancelTask: (id, reason) =>
            act("cancelTask", `cancelTask ${id} ${reason}`, close("cancelled")),
    };
    return {
        tracker,
        calls,
        comments: () => stored.comments,
        closedAs: () => stored.closedAs,
    };
}

function trackersWith(fake: FakeTask): Trackers {
    return { ...trackers([], {}), [fake.tracker.source]: fake.tracker };
}

interface Arrange {
    source?: Source;
    taskId?: string;
    stage?: StageId;
    record?: boolean; // false: no attempt record
    as?: CloseAs;
    reason?: string;
    link?: string;
}

async function arrange(options: Arrange = {}, script: TaskScript = {}) {
    const { source = "linear", taskId = "DOT-121", stage = "grill-me" } = options;
    const state = tempState();
    STATES.push(state);
    const ref = { source, id: taskId };
    const id = attemptId(ref, stage, 1);
    if (options.record !== false) {
        await writeRecord(
            state,
            startedAttempt({ id, task: { ...ref, title: "Drop the flag" }, stage, attempt: 1 }),
        );
    }
    const fake = fakeTask(source, script);
    const deps = { config: config(), trackers: trackersWith(fake), state };
    const request: CloseRequest = {
        attempt: id,
        as: options.as ?? "cancelled",
        reason: options.reason ?? "The loop no longer uses this flag",
        link: options.link,
    };
    return {
        id,
        state,
        fake,
        request,
        run: (again: Partial<CloseRequest> = {}) =>
            lagged(runClose({ ...request, ...again }, deps, STARTED)),
    };
}

const firstLine = (body: string) => body.split("\n", 1)[0];

describe("close mode (spec autonomous-run, Close mode)", () => {
    it("Closed as done: comments with the header and the link, closes as done and exits 0", async () => {
        const link = "https://github.com/o/r/pull/7";
        const { id, fake, run } = await arrange(
            { source: "beads", taskId: "agentic-task-x1", as: "done", link },
            {},
        );
        const report = await run({ reason: "Done in the release flow" });
        expect(id).toBe("beads:agentic-task-x1:grill-me:1");
        expect(fake.comments()).toHaveLength(1);
        const [comment = ""] = fake.comments();
        expect(firstLine(comment)).toBe(
            "autonomous · grill-me · beads:agentic-task-x1:grill-me:1 · closed as done",
        );
        expect(comment).toBe(
            `autonomous · grill-me · beads:agentic-task-x1:grill-me:1 · closed as done\n\nDone in the release flow\n\n${link}\n`,
        );
        expect(fake.closedAs()).toBe("done");
        expect(report.outcome).toBe("advance");
        expect(report.comment).toMatchObject({ written: "posted", readBack: true });
        expect(report.closed).toEqual({ written: "closed", readBack: true });
        expect(exitCodeFor(report.outcome)).toBe(0);
    });

    it("Cancelled: closes by cancellation with the reason and no link, and exits 0", async () => {
        const { fake, run } = await arrange({ as: "cancelled" });
        const report = await run();
        expect(fake.closedAs()).toBe("cancelled");
        expect(fake.calls).toContain("cancelTask DOT-121 The loop no longer uses this flag");
        expect(fake.comments()).toEqual([
            "autonomous · grill-me · linear:DOT-121:grill-me:1 · closed as cancelled\n\nThe loop no longer uses this flag\n",
        ]);
        expect(exitCodeFor(report.outcome)).toBe(0);
    });

    it("Close fails: exits 3 naming the command, and a second run posts no second comment", async () => {
        const error =
            "linear api issue --variable id=DOT-121: the team DOT has no state of type canceled";
        const { fake, run } = await arrange(
            {},
            { failures: [{ method: "cancelTask", call: 1, error }] },
        );
        const first = await run();
        expect(first.outcome).toBe("not-evaluable");
        expect(exitCodeFor(first.outcome)).toBe(3);
        expect(first.reasons).toEqual([error]);
        expect(first.comment.written).toBe("posted");
        expect(first.closed.written).toBe("none");
        expect(fake.closedAs()).toBeNull();

        const second = await run();
        expect(fake.comments()).toHaveLength(1);
        expect(fake.calls.filter((call) => call.startsWith("addComment"))).toHaveLength(1);
        expect(second.comment).toMatchObject({ written: "existing", readBack: true });
        expect(second.closed).toEqual({ written: "closed", readBack: true });
        expect(fake.closedAs()).toBe("cancelled");
        expect(exitCodeFor(second.outcome)).toBe(0);
    });

    it("a task someone already closed gets the comment and is not closed again", async () => {
        const { fake, run } = await arrange({}, { closed: true });
        const report = await run();
        expect(fake.comments()).toHaveLength(1);
        expect(fake.calls.some((call) => /^(?:closeTask|cancelTask) /u.test(call))).toBe(false);
        expect(report.closed).toEqual({ written: "already-closed", readBack: true });
        expect(exitCodeFor(report.outcome)).toBe(0);
    });

    it("a comment that never reads back exits 3 and closes nothing", async () => {
        const { fake, run } = await arrange(
            {},
            {
                failures: [
                    {
                        method: "readComments",
                        call: 2,
                        error: "linear issue comment list DOT-121: offline",
                    },
                ],
            },
        );
        const report = await run();
        expect(report.reasons).toEqual(["linear issue comment list DOT-121: offline"]);
        expect(fake.closedAs()).toBeNull();
        expect(exitCodeFor(report.outcome)).toBe(3);
    });
});

describe("close mode failures (spec autonomous-run, Close mode)", () => {
    it("a comment that reads back without its header exits 3 and closes nothing", async () => {
        const { fake, run } = await arrange({}, { dropComment: true });
        const report = await run();
        expect(report.reasons).toHaveLength(1);
        expect(report.reasons[0]).toContain("was not found when read back");
        expect(report.comment).toMatchObject({ written: "posted", readBack: false });
        expect(fake.closedAs()).toBeNull();
        expect(exitCodeFor(report.outcome)).toBe(3);
    });

    it("a task that never reads closed after the close exits 3", async () => {
        const { run } = await arrange({}, { staysOpen: true });
        const report = await run();
        expect(report.reasons).toHaveLength(1);
        expect(report.reasons[0]).toContain("does not read as closed after the close");
        expect(report.closed).toMatchObject({ written: "closed", readBack: false });
        expect(exitCodeFor(report.outcome)).toBe(3);
    });

    it("a comment the tracker refuses exits 3 and closes nothing", async () => {
        const error = "linear issue comment add DOT-121: offline";
        const { fake, run } = await arrange({}, { failures: [{ method: "addComment", error }] });
        const report = await run();
        expect(report.reasons).toEqual([error]);
        expect(report.comment.written).toBe("none");
        expect(fake.calls.some((call) => /^(?:closeTask|cancelTask) /u.test(call))).toBe(false);
        expect(exitCodeFor(report.outcome)).toBe(3);
    });

    it("a comment file that cannot be written exits 3 and posts nothing", async () => {
        const { id, state, fake, run } = await arrange();
        mkdirSync(join(attemptDir(state, id), "close-comment.md"));
        const report = await run();
        expect(report.reasons).toHaveLength(1);
        expect(report.reasons[0]).toContain("cannot write");
        expect(fake.calls.some((call) => call.startsWith("addComment"))).toBe(false);
        expect(fake.closedAs()).toBeNull();
        expect(exitCodeFor(report.outcome)).toBe(3);
    });
});

describe("close preconditions (spec autonomous-run, Close preconditions)", () => {
    const writes = (calls: readonly string[]) =>
        calls.filter((call) => /^(?:addComment|closeTask|cancelTask) /u.test(call));

    it("Proposal attempt: writes nothing, says only a grill closes a task and exits 3", async () => {
        const { fake, run } = await arrange({ stage: "proposal" });
        const report = await run();
        expect(writes(fake.calls)).toEqual([]);
        expect(report.reasons).toHaveLength(1);
        expect(report.reasons[0]).toContain("only a grill closes a task");
        expect(exitCodeFor(report.outcome)).toBe(3);
    });

    it("an unknown attempt writes nothing and exits 3", async () => {
        const { fake, run } = await arrange({ record: false });
        const report = await run();
        expect(fake.calls).toEqual([]);
        expect(report.reasons[0]).toContain("unknown attempt linear:DOT-121:grill-me:1");
        expect(exitCodeFor(report.outcome)).toBe(3);
    });

    it("an attempt that is not open writes nothing and exits 3", async () => {
        const { id, state, fake, run } = await arrange();
        await writeRecord(
            state,
            startedAttempt({
                id,
                task: { source: "linear", id: "DOT-121", title: "Drop the flag" },
                stage: "grill-me",
                attempt: 1,
                state: "discarded",
            }),
        );
        const report = await run();
        expect(fake.calls).toEqual([]);
        expect(report.reasons).toEqual([`attempt ${id} is discarded, not open`]);
        expect(exitCodeFor(report.outcome)).toBe(3);
    });

    it("a task that does not carry grill-me writes nothing and exits 3", async () => {
        const { fake, run } = await arrange({}, { labels: ["personal", "AFK", "proposal"] });
        const report = await run();
        expect(writes(fake.calls)).toEqual([]);
        expect(report.reasons[0]).toContain("does not carry grill-me");
        expect(report.reasons[0]).toContain("proposal");
        expect(exitCodeFor(report.outcome)).toBe(3);
    });

    it("Run twice: the second run writes nothing and exits 0", async () => {
        const { fake, run } = await arrange();
        await run();
        const before = writes(fake.calls).length;
        const report = await run();
        expect(writes(fake.calls)).toHaveLength(before);
        expect(fake.comments()).toHaveLength(1);
        expect(report.comment).toMatchObject({ written: "existing", readBack: true });
        expect(report.closed).toEqual({ written: "already-closed", readBack: true });
        expect(exitCodeFor(report.outcome)).toBe(0);
    });

    it("Other outcome already recorded: writes nothing, names the recorded outcome and exits 3", async () => {
        const { id, fake, run } = await arrange(
            { as: "cancelled" },
            {
                closed: true,
                comments: [
                    `autonomous · grill-me · linear:DOT-121:grill-me:1 · closed as done\n\nDone\n\nhttps://github.com/o/r/pull/7\n`,
                ],
            },
        );
        const report = await run();
        expect(writes(fake.calls)).toEqual([]);
        expect(report.reasons).toHaveLength(1);
        expect(report.reasons[0]).toContain(`closing it as done for attempt ${id}`);
        expect(exitCodeFor(report.outcome)).toBe(3);
    });

    it("another attempt's close comment is not this attempt's outcome", async () => {
        const { fake, run } = await arrange(
            {},
            {
                comments: [
                    "autonomous · grill-me · linear:DOT-121:grill-me:2 · closed as done\n\nx\n",
                ],
            },
        );
        const report = await run();
        expect(fake.comments()).toHaveLength(2);
        expect(exitCodeFor(report.outcome)).toBe(0);
    });
});

describe("close report (spec autonomous-run, Return and close reports)", () => {
    it("Close report: one autonomous.close.v1 document with the outcome, cancelled and the comment", async () => {
        const { run } = await arrange({ as: "cancelled", reason: "x" });
        const report = await run();
        const json = JSON.parse(renderCloseJson(report)) as Record<string, unknown>;
        expect(json).toMatchObject({
            schema: "autonomous.close.v1",
            startedAt: STARTED.toISOString(),
            outcome: "advance",
            attempt: "linear:DOT-121:grill-me:1",
            as: "cancelled",
            task: {
                source: "linear",
                id: "DOT-121",
                title: "Drop the flag",
                labels: ["personal", "HITL", "grill-me"],
            },
            closed: { written: "closed", readBack: true },
            comment: {
                text: "autonomous · grill-me · linear:DOT-121:grill-me:1 · closed as cancelled\n\nx\n",
                written: "posted",
                readBack: true,
            },
            reasons: [],
        });
    });

    it("prints the same as text without --json", async () => {
        const { run } = await arrange();
        const text = renderCloseText(await run());
        expect(text).toContain("outcome: advance");
        expect(text).toContain("attempt: linear:DOT-121:grill-me:1");
        expect(text).toContain("as: cancelled");
        expect(text).toContain('task: linear DOT-121 → "Drop the flag" (personal, HITL, grill-me)');
        expect(text).toContain("comment: posted, found");
        expect(text).toContain("close: closed, read back");
    });

    it("an unreadable task is null, and the reasons are listed", async () => {
        const { run } = await arrange(
            {},
            { failures: [{ method: "readTask", error: "linear issue view DOT-121: offline" }] },
        );
        const report = await run();
        expect(report.task).toBeNull();
        expect(renderCloseText(report)).toContain("task: unread");
        expect(renderCloseText(report)).toContain(
            "reasons:\n  - linear issue view DOT-121: offline",
        );
    });

    it("a configuration that cannot be loaded is still one document", () => {
        const request: CloseRequest = {
            attempt: "linear:DOT-121:grill-me:1",
            as: "done",
            reason: "x",
            link: "https://github.com/o/r/pull/7",
        };
        const report = unconfiguredClose(request, "config.json", "not JSON", STARTED);
        expect(JSON.parse(renderCloseJson(report))).toMatchObject({
            schema: "autonomous.close.v1",
            outcome: "not-evaluable",
            config: { path: "config.json", error: "not JSON" },
        });
        expect(renderCloseText(report)).not.toContain("task:");
    });

    it("writes the comment beside the attempt record, not over persist mode's comment.md", async () => {
        const { id, state, run } = await arrange();
        await run();
        expect(readFileSync(join(attemptDir(state, id), "close-comment.md"), "utf8")).toContain(
            "closed as cancelled",
        );
    });
});
