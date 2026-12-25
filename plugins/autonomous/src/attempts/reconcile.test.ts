import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AutonomousConfig, ConfigLoad } from "../config.ts";
import type { Exec } from "../exec.ts";
import { config, task, trackers, triageContext } from "../label-triage/test-fixtures.ts";
import type { Trackers } from "../label-triage/trackers/tracker.ts";
import { digestOf, FINDINGS_FILE, writePublishReceipt } from "../publish/receipt.ts";
import { QA_FILE } from "../qa-comment/receipt.ts";
import type { QaRecord } from "../qa-comment/record.ts";
import { qaRecord, scenario } from "../qa-comment/test-fixtures.ts";
import { NOW } from "../quota-gate/test-fixtures.ts";
import type { RunContext } from "../runner.ts";
import { mapStatus } from "../sessions/aoe.ts";
import type { Observed, SessionManager } from "../sessions/manager.ts";
import type { SessionManagerName } from "../sessions/names.ts";
import { sharedSessionResolver } from "../sessions/registry.ts";
import { STAGES } from "../stages/registry.ts";
import { selectCandidates } from "../select/candidates.ts";
import { workTask } from "../select/test-fixtures.ts";
import type { Stage } from "../stages/stage.ts";
import { withoutImplementation } from "../stages/test-fixtures.ts";
import { testStage } from "../stages/test.ts";
import type { AttemptId, AttemptRecord } from "./record.ts";
import { reconcileStep } from "./reconcile.ts";
import { RESULT_SCHEMA } from "./result.ts";
import {
    attemptDir,
    capturePath,
    listRecords,
    readRecord,
    recordPath,
    logbookReceiptPath,
    receiptPath,
    resultPath,
    writeJsonAtomic,
    writeRecord,
} from "./state.ts";
import { writeTransitioned } from "../transition/transitioned.ts";
import { fakeSessions, record, resolverOf, tempState } from "./test-fixtures.ts";

const AT = NOW.toISOString();
const SESSION = "ef3fde3ca69c4b8b";
const AGENT = "4daf1b40-6249-4a25-bdd7-0a69bc77e342";
const ID = "linear:DOT-109:test:1";
const PATH = "/w/dotfiles-worktrees/feature-DOT-109-stage-session-manager";
const NOTE = `attempt ${ID} left no logbook entry (no logbook.json)`;
const TITLE = "auto 🧪 Stage session manager (DOT-109)";
// What a pending attempt's recovery asks its manager, as the fake logs it.
const FIND = `find ${JSON.stringify({ path: PATH, title: TITLE, attempt: ID })}`;

// A session listed at the workspace path, titled as the record names it unless told otherwise.
const listed = (id: string, title = TITLE) => ({ id, title });

let state: string;

beforeEach(() => {
    state = tempState();
});

afterEach(() => {
    vi.restoreAllMocks();
    rmSync(state, { recursive: true, force: true });
});

// What the AoE adapter reports for a status word (design D3); `gone` is a missing session.
function seen(status: string): Observed {
    if (status === "gone") {
        return {
            state: "gone",
            status: "not found",
            busy: false,
            needsHuman: false,
            agentSessionId: null,
        };
    }
    return { ...mapStatus(status), status, agentSessionId: AGENT };
}

const ok = <T>(value: T) => Promise.resolve({ ok: true as const, value });
const fail = (error: string) => Promise.resolve({ ok: false as const, error });

function linear(calls: string[], labels = ["taken", "grill-me"]): Trackers {
    return trackers(calls, { linear: [task("linear", "DOT-109", labels)] });
}

function failingRemoval(calls: string[]): Trackers {
    const fakes = linear(calls);
    fakes.linear = {
        ...fakes.linear,
        removeLabel: (id, label) => {
            calls.push(`linear:removeLabel:${id}:${label}`);
            return fail(`linear issue update ${id} --remove-label ${label}: network down`);
        },
    };
    return fakes;
}

// One fake answers for every manager, unless each manager is given its own.
function context(options: {
    sessions: SessionManager | Partial<Record<SessionManagerName, SessionManager>>;
    trackers: Trackers;
    apply?: boolean;
    config?: ConfigLoad | AutonomousConfig;
    git?: Exec;
}): RunContext {
    const base = triageContext({
        trackers: options.trackers,
        args: { apply: options.apply ?? true },
        ...(options.config === undefined ? {} : { config: options.config }),
    });
    const git = options.git ?? base.io.git;
    const sessions = () => resolverOf(options.sessions);
    return { ...base, io: { ...base.io, sessions, state, git } };
}

async function given(...records: AttemptRecord[]): Promise<void> {
    for (const each of records) {
        await writeRecord(state, each);
    }
}

async function marker(id: AttemptId = ID, attempt = id, outcome = "completed"): Promise<void> {
    await writeJsonAtomic(resultPath(attemptDir(state, id)), {
        schema: RESULT_SCHEMA,
        attempt,
        outcome,
        summary: "Wrote the marker.",
        artifacts: [],
        finishedAt: "2026-09-23T11:59:00.000Z",
    });
}

const stored = (id: AttemptId = ID) => readRecord(recordPath(attemptDir(state, id)));
const rawRecord = (id: AttemptId = ID) => readFileSync(recordPath(attemptDir(state, id)), "utf8");
const captured = (id: AttemptId = ID) => capturePath(attemptDir(state, id));

const pending = (overrides: Partial<AttemptRecord> = {}) =>
    record({
        state: "pending",
        history: [{ state: "pending", at: "2026-10-17T12:00:00.000Z" }],
        session: { ...record().session!, id: null },
        ...overrides,
    });

const created = (overrides: Partial<AttemptRecord> = {}) =>
    record({ state: "created", history: record().history.slice(0, 2), ...overrides });

describe("reconcile: the step", () => {
    it("is advance with nothing to reconcile and builds no session manager", async () => {
        const base = triageContext({ trackers: linear([]), args: { apply: true } });
        let built = 0;
        const ctx: RunContext = {
            ...base,
            io: {
                ...base.io,
                state,
                sessions: () => {
                    built++;
                    return resolverOf(fakeSessions({}));
                },
            },
        };
        const result = await reconcileStep.run(ctx);
        expect(result).toEqual({
            step: "reconcile",
            tier: "code",
            outcome: "advance",
            reasons: ["nothing to reconcile"],
            data: { attempts: [], retained: [], cleanups: [], needsHuman: [], errors: [] },
        });
        expect(built).toBe(0);
    });

    it("is not evaluable with the configuration error", async () => {
        await given(record());
        const sessions = fakeSessions({});
        const result = await reconcileStep.run(
            context({
                sessions,
                trackers: linear([]),
                config: { ok: false, path: "/home/me/config.json", error: "no configuration" },
            }),
        );
        expect(result.outcome).toBe("not-evaluable");
        expect(result.reasons).toEqual(["no configuration"]);
        expect(sessions.calls).toEqual([]);
    });

    it("is not evaluable naming the file of a malformed record, changing nothing", async () => {
        await given(
            record({ id: "linear:DOT-200:test:1", task: { ...record().task, id: "DOT-200" } }),
        );
        const dir = attemptDir(state, ID);
        await mkdir(dir, { recursive: true });
        writeFileSync(recordPath(dir), "{ not json");
        const sessions = fakeSessions({});
        const result = await reconcileStep.run(context({ sessions, trackers: linear([]) }));
        expect(result.outcome).toBe("not-evaluable");
        expect(result.reasons).toHaveLength(1);
        expect(result.reasons[0]).toContain(recordPath(dir));
        expect(sessions.calls).toEqual([]);
    });

    it("is not evaluable for several malformed records, naming the first in path order and the count", async () => {
        const files = ["DOT-3", "DOT-1", "DOT-2"].map((task) => {
            const dir = attemptDir(state, `linear:${task}:test:1`);
            return { dir, file: recordPath(dir) };
        });
        for (const { dir, file } of files) {
            await mkdir(dir, { recursive: true });
            writeFileSync(file, "{ not json");
        }
        const sessions = fakeSessions({});
        const result = await reconcileStep.run(context({ sessions, trackers: linear([]) }));
        expect(result.outcome).toBe("not-evaluable");
        expect(result.reasons).toHaveLength(1);
        expect(result.reasons[0]).toContain(files[1]?.file);
        expect(result.reasons[0]).toMatch(/; 2 more attempt records cannot be read$/);
        expect(sessions.calls).toEqual([]);
    });

    it("is not evaluable when the directory of the records cannot be listed", async () => {
        writeFileSync(join(state, "attempts"), "not a directory");
        const sessions = fakeSessions({});
        const result = await reconcileStep.run(context({ sessions, trackers: linear([]) }));
        expect(result.outcome).toBe("not-evaluable");
        expect(result.reasons).toEqual([expect.stringContaining("ENOTDIR")]);
        expect(sessions.calls).toEqual([]);
    });

    it("is not blocked by a malformed record only among a session's working files", async () => {
        const nested = join(attemptDir(state, ID), "scratch", "state", "attempts", "linear");
        await mkdir(nested, { recursive: true });
        writeFileSync(join(nested, "record.json"), "{ not json");
        const dir = join(nested, "DOT-109", "test", "1");
        await mkdir(dir, { recursive: true });
        writeFileSync(recordPath(dir), "{ not json");
        const sessions = fakeSessions({});
        const result = await reconcileStep.run(context({ sessions, trackers: linear([]) }));
        expect(result.outcome).toBe("advance");
        expect(result.reasons).toEqual(["nothing to reconcile"]);
        expect(sessions.calls).toEqual([]);
    });

    it("finalises a completed stage, as it runs before the quota gate", async () => {
        await given(record());
        await marker();
        const sessions = fakeSessions({
            observe: () => ok(seen("idle")),
            capture: () => ok("pane"),
            remove: () => ok(undefined),
        });
        const result = await reconcileStep.run(context({ sessions, trackers: linear([]) }));
        expect(result.outcome).toBe("advance");
        expect(result.data.attempts[0]?.action).toBe("finalised");
        expect((await stored()).state).toBe("completed");
    });

    it("advances naming the command when the session manager cannot be read", async () => {
        await given(record());
        const before = rawRecord();
        const sessions = fakeSessions({
            observe: () =>
                fail("aoe session show ef3fde3ca69c4b8b --json: aoe CLI not found on PATH"),
        });
        const result = await reconcileStep.run(context({ sessions, trackers: linear([]) }));
        expect(result.outcome).toBe("advance");
        const error = `${ID}: aoe session show ef3fde3ca69c4b8b --json: aoe CLI not found on PATH`;
        expect(result.reasons).toEqual([error, "nothing changed"]);
        expect(result.data.errors).toEqual([error]);
        expect(result.data.attempts[0]).toMatchObject({
            before: "started",
            state: "started",
            action: "reconcile-failed",
        });
        expect(rawRecord()).toBe(before);
    });

    it.each([
        ["created", created],
        ["started", record],
    ])("fails only the attempt when a %s record names no session", async (recorded, attemptIn) => {
        await given(attemptIn({ session: { ...record().session!, id: null } }));
        const before = rawRecord();
        const sessions = fakeSessions({});
        const result = await reconcileStep.run(context({ sessions, trackers: linear([]) }));
        expect(result.outcome).toBe("advance");
        expect(result.reasons).toEqual([
            `${ID}: record in state ${recorded} names no session`,
            "nothing changed",
        ]);
        expect(result.data.attempts[0]).toMatchObject({
            state: recorded,
            action: "reconcile-failed",
        });
        expect(sessions.calls).toEqual([]);
        expect(rawRecord()).toBe(before);
    });

    it("writes nothing without --apply and reports what it would do", async () => {
        await given(record());
        await marker();
        const before = rawRecord();
        const calls: string[] = [];
        const sessions = fakeSessions({ calls, observe: () => ok(seen("idle")) });
        const result = await reconcileStep.run(
            context({ sessions, trackers: linear(calls), apply: false }),
        );
        expect(result.outcome).toBe("advance");
        expect(result.data.attempts[0]).toMatchObject({
            before: "started",
            state: "started",
            action: "finalised",
            marker: { ok: true },
        });
        expect(result.reasons).toEqual([
            "1 attempt observed",
            "1 would-finalise",
            "nothing changed",
        ]);
        expect(calls).toEqual([`observe ${SESSION}`, "linear:readTask:DOT-109"]);
        expect(rawRecord()).toBe(before);
        expect(existsSync(captured())).toBe(false);
    });

    it("fails only the attempt without --apply, still advancing and writing nothing", async () => {
        await given(record());
        await marker();
        const before = rawRecord();
        const calls: string[] = [];
        const sessions = fakeSessions({ calls, observe: () => ok(seen("idle")) });
        const fakes = trackers(calls, { linear: [] });
        const result = await reconcileStep.run(
            context({ sessions, trackers: fakes, apply: false }),
        );
        expect(result.outcome).toBe("advance");
        expect(result.reasons).toEqual([
            `${ID}: DOT-109 not found`,
            "1 attempt observed",
            "nothing changed",
        ]);
        expect(result.data.attempts[0]).toMatchObject({
            state: "started",
            action: "reconcile-failed",
        });
        expect(calls).toEqual([`observe ${SESSION}`, "linear:readTask:DOT-109"]);
        expect(rawRecord()).toBe(before);
        expect(existsSync(captured())).toBe(false);
    });

    it("reports a pending recovery without --apply and writes nothing", async () => {
        await given(pending());
        const before = rawRecord();
        const calls: string[] = [];
        const sessions = fakeSessions({ calls, find: () => ok([]) });
        const result = await reconcileStep.run(
            context({ sessions, trackers: linear(calls), apply: false }),
        );
        expect(result.data.attempts[0]).toMatchObject({
            before: "pending",
            state: "pending",
            action: "aborted",
        });
        expect(calls).toEqual([FIND]);
        expect(rawRecord()).toBe(before);
    });
});

describe("reconcile: the named attempts it hands to capacity", () => {
    const OTHER_ID = "linear:DOT-120:test:1";
    const other = (overrides: Partial<AttemptRecord> = {}) =>
        record({
            id: OTHER_ID,
            task: { source: "linear", id: "DOT-120", title: "Other" },
            ...overrides,
        });
    const idle = () => fakeSessions({ observe: () => ok(seen("idle")) });

    it("Named attempt taken: its id is in named", async () => {
        await given(record({ named: true }));
        const result = await reconcileStep.run(context({ sessions: idle(), trackers: linear([]) }));

        expect(result.data.attempts.map(({ id }) => id)).toEqual([ID]);
        expect(result.data.named).toEqual([ID]);
    });

    it("lists the named ids in record order, and leaves out launches that were not named", async () => {
        await given(
            record({ named: true }),
            other({ named: true }),
            record({ id: "linear:DOT-109:test:2", attempt: 2, named: false }),
        );
        const result = await reconcileStep.run(context({ sessions: idle(), trackers: linear([]) }));

        expect(result.data.named).toEqual([ID, OTHER_ID]);
    });

    it("Legacy record taken: named is absent", async () => {
        await given(record({ named: null }));
        const result = await reconcileStep.run(context({ sessions: idle(), trackers: linear([]) }));

        expect(result.data.attempts.map(({ id }) => id)).toEqual([ID]);
        expect(result.data).not.toHaveProperty("named");
    });

    it("Named attempt that does not hold its task: named is absent", async () => {
        await given(record({ named: true, state: "completed" }));
        const result = await reconcileStep.run(context({ sessions: idle(), trackers: linear([]) }));

        expect(result.data).not.toHaveProperty("named");
    });
});

describe("reconcile: observed session state", () => {
    it("reports a waiting session as open and needing a person, changing nothing", async () => {
        await given(record());
        const sessions = fakeSessions({ observe: () => ok(seen("waiting")) });
        const result = await reconcileStep.run(context({ sessions, trackers: linear([]) }));
        expect(result.data.attempts[0]).toMatchObject({
            state: "started",
            session: { state: "open", status: "waiting", busy: false, needsHuman: true },
            action: "observed",
        });
        expect(result.data.needsHuman).toEqual([ID]);
        expect(result.reasons).toEqual([
            "1 attempt observed",
            "1 attempt needs a person",
            "nothing changed",
        ]);
        const after = await stored();
        expect(after.state).toBe("started");
        expect(after.observed).toEqual({
            status: "waiting",
            state: "open",
            needsHuman: true,
            at: AT,
        });
        expect(sessions.calls).toEqual([`observe ${SESSION}`]);
    });

    it("keeps an idle session without a result started and says so", async () => {
        await given(record());
        const sessions = fakeSessions({ observe: () => ok(seen("idle")) });
        const result = await reconcileStep.run(context({ sessions, trackers: linear([]) }));
        expect(result.data.attempts[0]).toMatchObject({
            state: "started",
            session: { status: "idle", state: "open" },
            marker: { ok: false, reason: "no result marker" },
            action: "observed",
        });
        expect((await stored()).state).toBe("started");
    });

    it("treats an unknown session as open and changes nothing", async () => {
        await given(record());
        const sessions = fakeSessions({ observe: () => ok(seen("unknown")) });
        const result = await reconcileStep.run(context({ sessions, trackers: linear([]) }));
        expect(result.data.attempts[0]).toMatchObject({
            state: "started",
            session: { state: "open", status: "unknown", needsHuman: false },
            action: "observed",
        });
        expect(sessions.calls).toEqual([`observe ${SESSION}`]);
    });
});

describe("reconcile: completion needs two proofs", () => {
    it("counts a marker naming another attempt as absent", async () => {
        const second = record({ id: "linear:DOT-109:test:2", attempt: 2 });
        await given(second);
        await marker(second.id, ID);
        const sessions = fakeSessions({ observe: () => ok(seen("idle")) });
        const result = await reconcileStep.run(context({ sessions, trackers: linear([]) }));
        expect(result.data.attempts[0]).toMatchObject({
            id: second.id,
            state: "started",
            marker: {
                ok: false,
                reason: `result marker names attempt ${ID}, expected ${second.id}`,
            },
            action: "observed",
        });
    });

    it("does not complete when the tracker check holds but no marker was written", async () => {
        await given(record());
        const calls: string[] = [];
        const sessions = fakeSessions({ calls, observe: () => ok(seen("idle")) });
        const result = await reconcileStep.run(context({ sessions, trackers: linear(calls) }));
        expect(result.data.attempts[0]?.action).toBe("observed");
        expect(calls).not.toContain(`remove ${SESSION}`);
        expect((await stored()).state).toBe("started");
    });

    // The session's state does not matter: only the build that implements the stage may
    // retain or finalise its attempt.
    it.each(["idle", "stopped", "gone"])(
        "reads a record of a stage this build does not implement and only observes it, its session %s",
        async (status) => {
            withoutImplementation("wrap-up");
            const declared = record({
                id: "linear:DOT-121:wrap-up:1",
                task: { source: "linear", id: "DOT-121", title: "Wrap-up stage" },
                stage: "wrap-up",
            });
            await given(declared);
            await marker(declared.id);
            const sessions = fakeSessions({ observe: () => ok(seen(status)) });
            const fakes = trackers([], {
                linear: [task("linear", "DOT-121", ["taken", "wrap-up"])],
            });
            const result = await reconcileStep.run(context({ sessions, trackers: fakes }));
            expect(result.data.attempts).toHaveLength(1);
            expect(result.data.attempts[0]).toMatchObject({
                id: declared.id,
                state: "started",
                marker: { ok: true },
                action: "observed",
            });
            expect(result.data.retained).toEqual([]);
            expect(result.reasons).toEqual(["1 attempt observed", "nothing changed"]);
            const after = await stored(declared.id);
            expect(after.state).toBe("started");
            expect(after.retained).toBeNull();
            expect(after.taken.removed).toBeNull();
            expect(sessions.calls).toEqual([`observe ${SESSION}`]);
        },
    );

    it("makes an attempt with both proofs eligible for finalisation", async () => {
        await given(record());
        await marker();
        const sessions = fakeSessions({
            observe: () => ok(seen("idle")),
            capture: () => ok("pane"),
            remove: () => ok(undefined),
        });
        const result = await reconcileStep.run(context({ sessions, trackers: linear([]) }));
        expect(result.data.attempts[0]).toMatchObject({
            marker: { ok: true },
            action: "finalised",
        });
    });

    it("fails only the attempt when the task cannot be read for the tracker check", async () => {
        await given(record());
        await marker();
        const calls: string[] = [];
        const sessions = fakeSessions({ calls, observe: () => ok(seen("idle")) });
        const fakes = trackers(calls, { linear: [] });
        const result = await reconcileStep.run(context({ sessions, trackers: fakes }));
        expect(result.outcome).toBe("advance");
        expect(result.reasons).toEqual([
            `${ID}: DOT-109 not found`,
            "1 attempt observed",
            "nothing changed",
        ]);
        expect(result.data.attempts[0]?.action).toBe("reconcile-failed");
        expect(calls).toEqual([`observe ${SESSION}`, "linear:readTask:DOT-109"]);
        expect((await stored()).state).toBe("started");
    });
});

describe("reconcile: an ended round completes its attempt", () => {
    const ROUND: AttemptId = "linear:DOT-121:external-review:1";
    const FINDINGS = '{"findings":[]}';

    // A stage that declares the check of an ended round: reconcile reads the registry, which holds
    // no such stage until the external review stage registers one.
    const roundStage: Stage = {
        ...testStage,
        id: "external-review",
        completed: () => false,
        roundEnded: ({ labels }) => labels.includes("external-review"),
    };
    let registered: Stage | undefined;

    beforeEach(() => {
        registered = STAGES.get("external-review");
        (STAGES as Map<string, Stage>).set("external-review", roundStage);
    });

    afterEach(() => {
        const stages = STAGES as Map<string, Stage>;
        if (registered === undefined) {
            stages.delete("external-review");
        } else {
            stages.set("external-review", registered);
        }
    });

    interface Receipts {
        persisted?: boolean;
        published?: boolean;
        digest?: string; // the digest the publish receipt names
    }

    async function ended(receipts: Receipts, labels = ["taken", "external-review"]) {
        await given(
            record({
                id: ROUND,
                stage: "external-review",
                task: { source: "linear", id: "DOT-121", title: "External review" },
            }),
        );
        await marker(ROUND, ROUND, "round-ended");
        const dir = attemptDir(state, ROUND);
        writeFileSync(join(dir, FINDINGS_FILE), FINDINGS);
        if (receipts.persisted ?? true) {
            await writeJsonAtomic(receiptPath(dir), { schema: "x" });
        }
        if (receipts.published ?? true) {
            await writePublishReceipt(dir, {
                schema: "autonomous.published.v1",
                attempt: ROUND,
                pullRequest: { number: 7, url: "https://example.test/pull/7" },
                findingsDigest: receipts.digest ?? digestOf(FINDINGS),
                walkthroughDigest: null,
                publishedAt: AT,
            });
        }
        return trackers([], { linear: [task("linear", "DOT-121", labels)] });
    }

    const run = (fakes: Trackers, status = "idle") =>
        reconcileStep.run(
            context({
                sessions: fakeSessions({
                    observe: () => ok(seen(status)),
                    capture: () => ok("pane"),
                    remove: () => ok(undefined),
                }),
                trackers: fakes,
            }),
        );

    it("Round ended: finalises the attempt, frees the slot and keeps external-review", async () => {
        const fakes = await ended({});
        const result = await run(fakes);
        expect(result.data.attempts[0]).toMatchObject({
            marker: { ok: true },
            state: "completed",
            action: "finalised",
            stageNow: "external-review",
        });
        expect((await stored(ROUND)).taken.removed).toBe(AT);
        const after = await fakes.linear.readTask("DOT-121");
        expect(after.ok && after.value.labels).toEqual(["external-review"]);
    });

    // Spec work-selection, "A task left out by no-loop": the label stops selection, not reconcile.
    it("Round ended on a task that carries no-loop: finalises as usual, keeps external-review and is then left out as no-loop", async () => {
        const fakes = await ended({}, ["taken", "external-review", "no-loop"]);
        const result = await run(fakes);
        expect(result.data.attempts[0]).toMatchObject({
            marker: { ok: true },
            state: "completed",
            action: "finalised",
            stageNow: "external-review",
        });
        expect((await stored(ROUND)).taken.removed).toBe(AT);
        const after = await fakes.linear.readTask("DOT-121");
        expect(after.ok && after.value.labels).toEqual(["external-review", "no-loop"]);

        const selection = await selectCandidates(
            [
                workTask("linear", "DOT-121", [
                    "personal",
                    "AFK",
                    ...(after.ok ? after.value.labels : []),
                ]),
            ],
            {
                config: config(),
                details: (listed) => Promise.resolve({ ok: true, value: [...listed] }),
            },
        );
        expect(selection).toMatchObject({
            ok: true,
            value: { candidates: [], excluded: [{ id: "DOT-121", reason: "no-loop" }] },
        });
    });

    it("Round ended without a publish receipt: is not completed and is retained when its session ends", async () => {
        const open = await ended({ published: false });
        const waiting = await run(open);
        expect(waiting.data.attempts[0]).toMatchObject({
            marker: { ok: true },
            action: "observed",
        });
        expect((await stored(ROUND)).state).toBe("started");
        const stopped = await run(open, "stopped");
        expect(stopped.data.attempts[0]).toMatchObject({ state: "retained", action: "retained" });
        expect((await stored(ROUND)).retained?.reason).toBe(
            "session stopped; round ended without a publish receipt (published.json)",
        );
    });

    it("Round ended without a persistence receipt: is not completed", async () => {
        const result = await run(await ended({ persisted: false }));
        expect(result.data.attempts[0]).toMatchObject({ state: "started", action: "observed" });
    });

    it("Round ended with a findings record that differs from the published one: is not completed", async () => {
        const fakes = await ended({ digest: digestOf("another record") });
        const result = await run(fakes, "stopped");
        expect(result.data.attempts[0]?.state).toBe("retained");
        expect((await stored(ROUND)).retained?.reason).toBe(
            `session stopped; round ended with a ${FINDINGS_FILE} that differs from the one published`,
        );
    });

    it("Round ended after the task left the stage: is not completed", async () => {
        const result = await run(await ended({}, ["taken", "wrap-up"]));
        expect(result.data.attempts[0]).toMatchObject({ state: "started", action: "observed" });
    });

    it("Round ended in a stage that has no rounds: counts the marker as absent and reports it", async () => {
        const verify = record({ id: "linear:DOT-109:verify:1", stage: "verify" });
        await given(verify);
        await marker(verify.id, verify.id, "round-ended");
        const result = await run(trackers([], { linear: [task("linear", "DOT-109", ["verify"])] }));
        expect(result.data.attempts[0]).toMatchObject({
            state: "started",
            marker: {
                ok: false,
                reason: 'result marker outcome is "round-ended", expected "completed"',
            },
            action: "observed",
        });
    });
});

const MERGE: AttemptId = "linear:DOT-121:ready-to-merge:1";

describe("reconcile: a deferred merge completes its attempt", () => {
    async function deferred(answer: string[] | null, labels = ["taken", "ready-to-merge"]) {
        await given(
            record({
                id: MERGE,
                stage: "ready-to-merge",
                task: { source: "linear", id: "DOT-121", title: "Ready to merge" },
            }),
        );
        await marker(MERGE, MERGE, "deferred");
        if (answer !== null) {
            await writeTransitioned(attemptDir(state, MERGE), answer, NOW, "human");
        }
        return trackers([], { linear: [task("linear", "DOT-121", labels)] });
    }

    const run = (fakes: Trackers, status = "idle") =>
        reconcileStep.run(
            context({
                sessions: fakeSessions({
                    observe: () => ok(seen(status)),
                    capture: () => ok("pane"),
                    remove: () => ok(undefined),
                }),
                trackers: fakes,
            }),
        );

    it("Merge deferred: finalises the attempt, frees the slot and keeps ready-to-merge", async () => {
        const fakes = await deferred(["later"]);
        const result = await run(fakes);
        expect(result.data.attempts[0]).toMatchObject({
            marker: { ok: true },
            state: "completed",
            action: "finalised",
            stageNow: "ready-to-merge",
        });
        expect((await stored(MERGE)).taken.removed).toBe(AT);
        const after = await fakes.linear.readTask("DOT-121");
        expect(after.ok && after.value.labels).toEqual(["ready-to-merge"]);
    });

    it("Deferred without a recorded answer: is not completed and is retained when its session ends", async () => {
        const open = await deferred(null);
        const waiting = await run(open);
        expect(waiting.data.attempts[0]).toMatchObject({
            marker: { ok: true },
            action: "observed",
        });
        expect((await stored(MERGE)).state).toBe("started");
        const stopped = await run(open, "stopped");
        expect(stopped.data.attempts[0]).toMatchObject({ state: "retained", action: "retained" });
        expect((await stored(MERGE)).retained?.reason).toBe(
            "session stopped; deferred merge has no record of the answer later",
        );
    });

    it("Deferred with a record of another answer: is not completed", async () => {
        const result = await run(await deferred(["merge@4f2a9c1"]));
        expect(result.data.attempts[0]).toMatchObject({ state: "started", action: "observed" });
    });

    it("Deferred after the task left ready-to-merge: is not completed", async () => {
        const result = await run(await deferred(["later"], ["taken", "wrap-up"]));
        expect(result.data.attempts[0]).toMatchObject({ state: "started", action: "observed" });
    });

    it("Deferred in a stage that asks no merge: counts the marker as absent and reports it", async () => {
        const verify = record({ id: "linear:DOT-109:verify:1", stage: "verify" });
        await given(verify);
        await marker(verify.id, verify.id, "deferred");
        const result = await run(trackers([], { linear: [task("linear", "DOT-109", ["verify"])] }));
        expect(result.data.attempts[0]).toMatchObject({
            state: "started",
            marker: {
                ok: false,
                reason: 'result marker outcome is "deferred", expected "completed"',
            },
            action: "observed",
        });
    });
});

// What a fake `git` is asked, and how it answers: the status of the worktree, then the removal.
function fakeGit(
    calls: string[],
    answers: { status?: string; statusError?: string; removalError?: string },
): Exec {
    return (args) => {
        calls.push(args.join(" "));
        if (args.includes("status")) {
            return Promise.resolve(
                answers.statusError === undefined
                    ? { ok: true, stdout: answers.status ?? "" }
                    : { ok: false, error: answers.statusError },
            );
        }
        return Promise.resolve(
            answers.removalError === undefined
                ? { ok: true, stdout: "" }
                : { ok: false, error: answers.removalError },
        );
    };
}

describe("reconcile: the workspace after a merge", () => {
    const STATUS = `-c status.showUntrackedFiles=all -C ${PATH} status --porcelain`;
    const REMOVAL = `-c status.showUntrackedFiles=all -C /w/dotfiles worktree remove ${PATH}`;

    async function merged(outcome = "completed") {
        await given(
            record({
                id: MERGE,
                stage: "ready-to-merge",
                task: { source: "linear", id: "DOT-121", title: "Ready to merge" },
            }),
        );
        await marker(MERGE, MERGE, outcome);
        if (outcome === "deferred") {
            await writeTransitioned(attemptDir(state, MERGE), ["later"], NOW, "human");
        }
    }

    const run = (git: Exec, labels = ["taken"], closed = true, apply = true) =>
        reconcileStep.run(
            context({
                sessions: fakeSessions({
                    observe: () => ok(seen("idle")),
                    capture: () => ok("pane"),
                    remove: () => ok(undefined),
                }),
                trackers: trackers([], {
                    linear: [task("linear", "DOT-121", labels, { closed })],
                }),
                git,
                apply,
            }),
        );

    it("Finalisation after a merge: removes the clean worktree, never by force, after the session and taken", async () => {
        await merged();
        const calls: string[] = [];
        const result = await run(fakeGit(calls, {}));
        expect(calls).toEqual([STATUS, REMOVAL]);
        expect(calls.join(" ")).not.toContain("--force");
        expect(calls.join(" ")).not.toContain("branch");
        expect(result.data.attempts[0]).toMatchObject({ state: "completed", action: "finalised" });
        expect(result.data.attempts[0]?.detail).toContain("no logbook entry");
        expect((await stored(MERGE)).taken.removed).toBe(AT);
    });

    it("Clean workspace: the report carries no note about the worktree", async () => {
        await merged();
        const result = await run(fakeGit([], {}));
        expect(result.data.attempts[0]?.detail).not.toContain("workspace");
    });

    it("Workspace with changes: keeps the worktree, the attempt reads completed and the report carries a note", async () => {
        await merged();
        const calls: string[] = [];
        const result = await run(fakeGit(calls, { status: "?? notes.txt\n" }));
        expect(calls).toEqual([STATUS]);
        expect(result.outcome).toBe("advance");
        expect(result.data.attempts[0]).toMatchObject({ state: "completed", action: "finalised" });
        expect(result.data.attempts[0]?.detail).toContain(
            `workspace ${PATH} kept: it has uncommitted or untracked changes`,
        );
        expect((await stored(MERGE)).state).toBe("completed");
    });

    it("A removal that fails is a note and does not stop the reconcile", async () => {
        await merged();
        const result = await run(fakeGit([], { removalError: "git failed: worktree locked" }));
        expect(result.outcome).toBe("advance");
        expect(result.data.attempts[0]).toMatchObject({ state: "completed", action: "finalised" });
        expect(result.data.attempts[0]?.detail).toContain("kept: git failed: worktree locked");
    });

    it("A status that fails is a note and the worktree is not removed", async () => {
        await merged();
        const calls: string[] = [];
        const result = await run(fakeGit(calls, { statusError: "git failed: not a repository" }));
        expect(calls).toEqual([STATUS]);
        expect(result.data.attempts[0]?.detail).toContain("kept: git failed: not a repository");
    });

    it("removes the clean worktree once the pending cleanup clears", async () => {
        await merged();
        const fakes = trackers([], {
            linear: [task("linear", "DOT-121", ["taken"], { closed: true })],
        });
        const calls: string[] = [];
        const git: Exec = (args) => {
            calls.push(args.join(" "));
            return Promise.resolve({ ok: true, stdout: "" });
        };
        const again = (sessions: SessionManager) =>
            reconcileStep.run(context({ sessions, trackers: fakes, git }));

        const first = await again(
            fakeSessions({
                observe: () => ok(seen("idle")),
                capture: () => ok("pane"),
                remove: () => fail("aoe remove: busy"),
            }),
        );
        expect(first.data.attempts[0]).toMatchObject({
            state: "completed",
            action: "cleanup-pending",
        });

        const second = await again(
            fakeSessions({ observe: () => ok(seen("idle")), remove: () => ok(undefined) }),
        );
        expect(second.data.attempts[0]).toMatchObject({ action: "cleanup-cleared" });
        expect((await stored(MERGE)).cleanup).toBeNull();

        // A later run does nothing more for it.
        const third = await again(fakeSessions({ observe: () => ok(seen("idle")) }));
        expect(third.data.attempts[0]).toMatchObject({ action: "none", state: "completed" });

        expect(calls).toContain(REMOVAL);
    });

    it("Deferred merge: keeps the worktree and runs no git command", async () => {
        await merged("deferred");
        const calls: string[] = [];
        const result = await run(fakeGit(calls, {}), ["taken", "ready-to-merge"], false);
        expect(calls).toEqual([]);
        expect(result.data.attempts[0]).toMatchObject({ state: "completed", action: "finalised" });
    });

    it("Without --apply: writes nothing and runs no git command", async () => {
        await merged();
        const calls: string[] = [];
        const result = await run(fakeGit(calls, {}), ["taken"], true, false);
        expect(calls).toEqual([]);
        expect(result.data.attempts[0]).toMatchObject({ state: "started", action: "finalised" });
    });

    it("A finalised attempt of another stage keeps its worktree", async () => {
        await given(record());
        await marker();
        const calls: string[] = [];
        const result = await reconcileStep.run(
            context({
                sessions: fakeSessions({
                    observe: () => ok(seen("idle")),
                    capture: () => ok("pane"),
                    remove: () => ok(undefined),
                }),
                trackers: linear([]),
                git: fakeGit(calls, {}),
            }),
        );
        expect(result.data.attempts[0]?.action).toBe("finalised");
        expect(calls).toEqual([]);
    });
});

describe("reconcile: finalisation", () => {
    it("leaves a running agent alone and reports it completing", async () => {
        await given(record());
        await marker();
        const calls: string[] = [];
        const sessions = fakeSessions({ calls, observe: () => ok(seen("running")) });
        const result = await reconcileStep.run(context({ sessions, trackers: linear(calls) }));
        expect(result.data.attempts[0]).toMatchObject({
            state: "started",
            session: { busy: true },
            action: "completing",
        });
        expect(calls).toEqual([`observe ${SESSION}`, "linear:readTask:DOT-109"]);
        expect((await stored()).state).toBe("started");
    });

    it("captures, removes, records completed and then removes taken, in that order", async () => {
        await given(record());
        await marker();
        const calls: string[] = [];
        let onDisk: AttemptRecord | null = null;
        const sessions = fakeSessions({
            calls,
            observe: () => ok(seen("idle")),
            capture: () => ok("the last lines"),
            remove: () => {
                onDisk = JSON.parse(rawRecord()) as AttemptRecord;
                return ok(undefined);
            },
        });
        const fakes = linear(calls);
        const result = await reconcileStep.run(context({ sessions, trackers: fakes }));
        expect(calls).toEqual([
            `observe ${SESSION}`,
            "linear:readTask:DOT-109",
            `capture ${SESSION} 200`,
            `remove ${SESSION}`,
            "linear:readTask:DOT-109",
            "linear:removeLabel:DOT-109:taken",
            "linear:readTask:DOT-109",
        ]);
        expect(result.outcome).toBe("advance");
        expect(result.reasons).toEqual(["1 attempt observed", "1 finalised"]);
        const beforeRemove = onDisk as AttemptRecord | null;
        expect(beforeRemove?.state).toBe("started");
        expect(beforeRemove?.session?.agentSessionId).toBe(AGENT);
        const after = await stored();
        expect(after.state).toBe("completed");
        expect(after.history.at(-1)).toEqual({ state: "completed", at: AT });
        expect(after.session?.agentSessionId).toBe(AGENT);
        expect(after.taken.removed).toBe(AT);
        expect(after.cleanup).toBeNull();
        expect(readFileSync(captured(), "utf8")).toBe("the last lines");
        const labels = await fakes.linear.readTask("DOT-109");
        expect(labels.ok && labels.value.labels).toEqual(["grill-me"]);
    });

    it("finalisation removes taken and keeps by-autonomous", async () => {
        await given(record());
        await marker();
        const sessions = fakeSessions({ observe: () => ok(seen("gone")) });
        const fakes = linear([], ["taken", "grill-me", "by-autonomous"]);
        await reconcileStep.run(context({ sessions, trackers: fakes }));
        expect((await stored()).state).toBe("completed");
        const read = await fakes.linear.readTask("DOT-109");
        expect(read.ok && read.value.labels).toEqual(["grill-me", "by-autonomous"]);
    });

    it("finalises a gone session without capturing or removing it", async () => {
        await given(record());
        await marker();
        const calls: string[] = [];
        const sessions = fakeSessions({ calls, observe: () => ok(seen("gone")) });
        const result = await reconcileStep.run(context({ sessions, trackers: linear(calls) }));
        expect(result.data.attempts[0]?.action).toBe("finalised");
        expect(calls.filter((call) => !call.startsWith("linear:"))).toEqual([`observe ${SESSION}`]);
        expect((await stored()).state).toBe("completed");
    });

    it("keeps the conversation id saved earlier when the session is already gone", async () => {
        await given(record({ session: { ...record().session!, agentSessionId: AGENT } }));
        await marker();
        const sessions = fakeSessions({ observe: () => ok(seen("gone")) });
        await reconcileStep.run(context({ sessions, trackers: linear([]) }));
        expect((await stored()).session?.agentSessionId).toBe(AGENT);
    });

    it("keeps finalising when the capture fails, naming it in the detail", async () => {
        await given(record());
        await marker();
        const sessions = fakeSessions({
            observe: () => ok(seen("idle")),
            capture: () => fail("aoe session capture: pane gone"),
            remove: () => ok(undefined),
        });
        const result = await reconcileStep.run(context({ sessions, trackers: linear([]) }));
        expect(result.data.attempts[0]).toMatchObject({
            action: "finalised",
            detail: `capture failed: aoe session capture: pane gone; ${NOTE}`,
        });
        expect(result.outcome).toBe("advance");
    });

    it("keeps finalising when the capture cannot be written, naming it in the detail", async () => {
        await given(record());
        await marker();
        await mkdir(captured());
        const sessions = fakeSessions({
            observe: () => ok(seen("idle")),
            capture: () => ok("the last lines"),
            remove: () => ok(undefined),
        });
        const result = await reconcileStep.run(context({ sessions, trackers: linear([]) }));
        expect(result.outcome).toBe("advance");
        expect(result.data.attempts[0]?.action).toBe("finalised");
        expect(result.data.attempts[0]?.detail).toMatch(/^saving the capture failed: .*EISDIR/);
        expect(sessions.calls).toEqual([
            `observe ${SESSION}`,
            `capture ${SESSION} 200`,
            `remove ${SESSION}`,
        ]);
        expect((await stored()).state).toBe("completed");
    });
});

describe("reconcile: a completed attempt without a logbook entry", () => {
    const finalise = async (receipt: boolean) => {
        await given(record());
        await marker();
        if (receipt) {
            await writeJsonAtomic(logbookReceiptPath(attemptDir(state, ID)), { schema: "x" });
        }
        const sessions = fakeSessions({ observe: () => ok(seen("gone")) });
        return reconcileStep.run(context({ sessions, trackers: linear([]) }));
    };

    it("is noted when the task closed in the grill and no entry was published", async () => {
        const result = await finalise(false);
        expect(result.data.attempts[0]).toMatchObject({
            state: "completed",
            action: "finalised",
            detail: NOTE,
        });
        expect((await stored()).state).toBe("completed");
    });

    it("is not noted when its directory holds the logbook receipt", async () => {
        const result = await finalise(true);
        expect(result.data.attempts[0]).toMatchObject({ action: "finalised", detail: null });
    });

    it("leaves the step's outcome and reasons the same with and without the note", async () => {
        const without = await finalise(false);
        rmSync(state, { recursive: true, force: true });
        state = tempState();
        const withReceipt = await finalise(true);
        expect(without.outcome).toBe(withReceipt.outcome);
        expect(without.reasons).toEqual(withReceipt.reasons);
    });

    it("is not noted for a retained attempt", async () => {
        await given(record());
        const sessions = fakeSessions({ observe: () => ok(seen("stopped")) });
        const result = await reconcileStep.run(context({ sessions, trackers: linear([]) }));
        expect(result.data.attempts[0]?.action).toBe("retained");
        expect(result.data.attempts[0]?.detail).not.toContain("logbook");
    });
});

describe("reconcile: the stage the task carries after finalisation", () => {
    const GRILL: AttemptId = "linear:DOT-109:grill-me:1";

    async function finalised(fakes: Trackers, dry = false) {
        await given(record({ id: GRILL, stage: "grill-me" }));
        await marker(GRILL);
        const sessions = fakeSessions({
            observe: () => ok(seen("idle")),
            capture: () => ok("pane"),
            remove: () => ok(undefined),
        });
        const result = await reconcileStep.run(context({ sessions, trackers: fakes, apply: !dry }));
        return result.data.attempts[0];
    }

    it("is the stage label the task now carries", async () => {
        const fakes = linear([], ["taken", "proposal", "AFK"]);
        expect(await finalised(fakes)).toMatchObject({ action: "finalised", stageNow: "proposal" });
    });

    it("is closed when the task is closed", async () => {
        const closed = task("linear", "DOT-109", ["taken", "grill-me"], { closed: true });
        const fakes = trackers([], { linear: [closed] });
        expect(await finalised(fakes)).toMatchObject({ action: "finalised", stageNow: "closed" });
    });

    it("is reported by a dry run too", async () => {
        const fakes = linear([], ["taken", "proposal", "AFK"]);
        expect(await finalised(fakes, true)).toMatchObject({
            action: "finalised",
            stageNow: "proposal",
        });
    });

    it("is null for an attempt that is not finalised", async () => {
        await given(record());
        const sessions = fakeSessions({ observe: () => ok(seen("running")) });
        const result = await reconcileStep.run(
            context({ sessions, trackers: linear([], ["taken", "grill-me"]) }),
        );
        expect(result.data.attempts[0]?.stageNow).toBeNull();
    });
});

describe("reconcile: pending cleanup", () => {
    it("records completed with the error and keeps taken when removal fails", async () => {
        await given(record());
        await marker();
        const calls: string[] = [];
        const sessions = fakeSessions({
            calls,
            observe: () => ok(seen("idle")),
            capture: () => ok("pane"),
            remove: () => fail("aoe remove ef3fde3ca69c4b8b --purge: busy"),
        });
        const result = await reconcileStep.run(context({ sessions, trackers: linear(calls) }));
        expect(result.outcome).toBe("advance");
        expect(result.data.attempts[0]).toMatchObject({
            state: "completed",
            action: "cleanup-pending",
        });
        expect(result.data.cleanups).toEqual([ID]);
        expect(result.reasons).toContain("1 cleanup pending");
        expect(calls).not.toContain("linear:removeLabel:DOT-109:taken");
        const after = await stored();
        expect(after.cleanup).toEqual({
            pending: true,
            error: "aoe remove ef3fde3ca69c4b8b --purge: busy",
        });
        expect(after.taken.removed).toBeNull();
    });

    it("keeps the cleanup pending when taken cannot be removed after the session was", async () => {
        await given(record());
        await marker();
        const calls: string[] = [];
        const sessions = fakeSessions({
            calls,
            observe: () => ok(seen("idle")),
            capture: () => ok("pane"),
            remove: () => ok(undefined),
        });
        const result = await reconcileStep.run(
            context({ sessions, trackers: failingRemoval(calls) }),
        );
        expect(result.data.attempts[0]).toMatchObject({
            state: "completed",
            action: "cleanup-pending",
        });
        const after = await stored();
        expect(after.cleanup?.error).toBe(
            "linear issue update DOT-109 --remove-label taken: network down",
        );
        expect(after.taken.removed).toBeNull();
    });

    it("clears the cleanup and removes taken on a later run", async () => {
        const error = "aoe remove ef3fde3ca69c4b8b --purge: busy";
        await given(record({ state: "completed", cleanup: { pending: true, error } }));
        const calls: string[] = [];
        const sessions = fakeSessions({
            calls,
            observe: () => ok(seen("idle")),
            remove: () => ok(undefined),
        });
        const result = await reconcileStep.run(context({ sessions, trackers: linear(calls) }));
        expect(calls).toEqual([
            `observe ${SESSION}`,
            `remove ${SESSION}`,
            "linear:readTask:DOT-109",
            "linear:removeLabel:DOT-109:taken",
            "linear:readTask:DOT-109",
        ]);
        expect(result.data.attempts[0]).toMatchObject({
            before: "completed",
            state: "completed",
            action: "cleanup-cleared",
        });
        expect(result.data.cleanups).toEqual([]);
        expect(result.reasons).toEqual(["1 attempt observed", "1 cleanup cleared"]);
        const after = await stored();
        expect(after.cleanup).toBeNull();
        expect(after.taken.removed).toBe(AT);
    });

    it("retries only taken when the session is already gone", async () => {
        const error = "linear issue update DOT-109 --remove-label taken: network down";
        await given(record({ state: "completed", cleanup: { pending: true, error } }));
        const calls: string[] = [];
        const sessions = fakeSessions({ calls, observe: () => ok(seen("gone")) });
        const result = await reconcileStep.run(context({ sessions, trackers: linear(calls) }));
        expect(calls).toEqual([
            `observe ${SESSION}`,
            "linear:readTask:DOT-109",
            "linear:removeLabel:DOT-109:taken",
            "linear:readTask:DOT-109",
        ]);
        expect(result.data.attempts[0]?.action).toBe("cleanup-cleared");
    });

    it("updates the cleanup error when the removal fails again", async () => {
        await given(record({ state: "completed", cleanup: { pending: true, error: "first" } }));
        const sessions = fakeSessions({
            observe: () => ok(seen("stopped")),
            remove: () => fail("aoe remove: second"),
        });
        const result = await reconcileStep.run(context({ sessions, trackers: linear([]) }));
        expect(result.data.attempts[0]).toMatchObject({
            action: "cleanup-pending",
            detail: "aoe remove: second",
        });
        expect((await stored()).cleanup).toEqual({ pending: true, error: "aoe remove: second" });
    });

    it("keeps the cleanup pending when the session cannot be observed", async () => {
        await given(record({ state: "completed", cleanup: { pending: true, error: "first" } }));
        const before = rawRecord();
        const calls: string[] = [];
        const sessions = fakeSessions({ calls, observe: () => fail("aoe show: daemon down") });
        const result = await reconcileStep.run(context({ sessions, trackers: linear(calls) }));
        expect(result.outcome).toBe("advance");
        expect(result.reasons).toEqual([
            `${ID}: aoe show: daemon down`,
            "1 cleanup pending",
            "nothing changed",
        ]);
        expect(result.data.attempts[0]?.action).toBe("reconcile-failed");
        expect(result.data.cleanups).toEqual([ID]);
        expect(calls).toEqual([`observe ${SESSION}`]);
        expect(rawRecord()).toBe(before);
    });

    it("reports a pending cleanup without --apply, running no command", async () => {
        await given(record({ state: "completed", cleanup: { pending: true, error: "busy" } }));
        const sessions = fakeSessions({});
        const result = await reconcileStep.run(
            context({ sessions, trackers: linear([]), apply: false }),
        );
        expect(result.data.attempts[0]).toMatchObject({
            action: "cleanup-pending",
            detail: "busy",
        });
        expect(result.data.cleanups).toEqual([ID]);
        expect(sessions.calls).toEqual([]);
    });
});

describe("reconcile: retained attempts", () => {
    it("retains a stopped session without a result, with a capture, keeping taken", async () => {
        await given(record());
        const calls: string[] = [];
        const sessions = fakeSessions({
            calls,
            observe: () => ok(seen("stopped")),
            capture: () => ok("the last lines"),
        });
        const result = await reconcileStep.run(context({ sessions, trackers: linear(calls) }));
        expect(result.data.attempts[0]).toMatchObject({ state: "retained", action: "retained" });
        expect(result.data.retained).toEqual([ID]);
        expect(calls).toEqual([`observe ${SESSION}`, `capture ${SESSION} 200`]);
        const after = await stored();
        expect(after.state).toBe("retained");
        expect(after.retained).toEqual({ at: AT, reason: "session stopped; no result marker" });
        expect(after.taken.removed).toBeNull();
        expect(readFileSync(captured(), "utf8")).toBe("the last lines");
    });

    it("retains a gone session without capturing it", async () => {
        await given(record());
        const sessions = fakeSessions({ observe: () => ok(seen("gone")) });
        await reconcileStep.run(context({ sessions, trackers: linear([]) }));
        expect((await stored()).retained?.reason).toBe("session not found; no result marker");
        expect(existsSync(captured())).toBe(false);
        expect(sessions.calls).toEqual([`observe ${SESSION}`]);
    });

    it("lists a retained attempt on later runs and touches nothing", async () => {
        const retained = record({
            state: "retained",
            retained: {
                at: "2026-09-22T12:00:00.000Z",
                reason: "session stopped; no result marker",
            },
        });
        await given(retained);
        const before = rawRecord();
        const calls: string[] = [];
        const sessions = fakeSessions({ calls });
        const result = await reconcileStep.run(context({ sessions, trackers: linear(calls) }));
        expect(result.outcome).toBe("advance");
        expect(result.data.retained).toEqual([ID]);
        expect(result.data.attempts[0]).toMatchObject({
            before: "retained",
            state: "retained",
            action: "none",
        });
        expect(result.reasons).toEqual(["1 retained", "nothing changed"]);
        expect(calls).toEqual([]);
        expect(rawRecord()).toBe(before);
    });
});

describe("reconcile: recovery of a pending attempt", () => {
    it("adopts the one session at the workspace path, creating nothing", async () => {
        await given(pending());
        const sessions = fakeSessions({ find: () => ok([listed(SESSION)]) });
        const result = await reconcileStep.run(context({ sessions, trackers: linear([]) }));
        expect(result.data.attempts[0]).toMatchObject({
            before: "pending",
            state: "created",
            action: "adopted",
            detail: SESSION,
        });
        expect(sessions.calls).toEqual([FIND]);
        const after = await stored();
        expect(after.state).toBe("created");
        expect(after.session?.id).toBe(SESSION);
        expect(after.history.at(-1)).toEqual({ state: "created", at: AT });
    });

    it("removes taken and aborts when no session has the path", async () => {
        await given(pending());
        const calls: string[] = [];
        const sessions = fakeSessions({ calls, find: () => ok([]) });
        const result = await reconcileStep.run(context({ sessions, trackers: linear(calls) }));
        expect(result.data.attempts[0]).toMatchObject({ state: "aborted", action: "aborted" });
        expect(calls).toEqual([
            FIND,
            "linear:readTask:DOT-109",
            "linear:removeLabel:DOT-109:taken",
            "linear:readTask:DOT-109",
        ]);
        const after = await stored();
        expect(after.state).toBe("aborted");
        expect(after.taken.removed).toBe(AT);
    });

    // The manager narrows its candidates (in AoE by the recorded title, covered in aoe.test.ts).
    it("adopts the one candidate its manager finds, filtering it no further", async () => {
        await given(pending());
        const sessions = fakeSessions({ find: () => ok([listed(SESSION, "renamed by hand")]) });
        const result = await reconcileStep.run(context({ sessions, trackers: linear([]) }));
        expect(result.data.attempts[0]).toMatchObject({ action: "adopted", detail: SESSION });
        expect((await stored()).session?.id).toBe(SESSION);
    });

    it("never adopts a session its manager does not find, and aborts", async () => {
        await given(pending());
        const calls: string[] = [];
        const sessions = fakeSessions({ calls, find: () => ok([]) });
        const result = await reconcileStep.run(context({ sessions, trackers: linear(calls) }));
        expect(result.data.attempts[0]).toMatchObject({ state: "aborted", action: "aborted" });
        expect(calls).toEqual([
            FIND,
            "linear:readTask:DOT-109",
            "linear:removeLabel:DOT-109:taken",
            "linear:readTask:DOT-109",
        ]);
        const after = await stored();
        expect(after.state).toBe("aborted");
        expect(after.session?.id).toBeNull();
    });

    it("removes a taken the record never showed added, without find", async () => {
        await given(pending({ taken: { added: null, removed: null } }));
        const calls: string[] = [];
        const sessions = fakeSessions({ calls, find: () => ok([listed(SESSION)]) });
        const fakes = linear(calls);
        const result = await reconcileStep.run(context({ sessions, trackers: fakes }));
        expect(result.outcome).toBe("advance");
        expect(result.data.attempts[0]).toMatchObject({ state: "aborted", action: "aborted" });
        expect(calls).toEqual([
            "linear:readTask:DOT-109",
            "linear:removeLabel:DOT-109:taken",
            "linear:readTask:DOT-109",
        ]);
        const after = await stored();
        expect(after.state).toBe("aborted");
        expect(after.taken).toEqual({ added: null, removed: AT });
        const read = await fakes.linear.readTask("DOT-109");
        expect(read.ok && read.value.labels).toEqual(["grill-me"]);
    });

    it("only reads a task without taken that the record never showed added, and aborts", async () => {
        await given(pending({ taken: { added: null, removed: null } }));
        const calls: string[] = [];
        const sessions = fakeSessions({ calls });
        const result = await reconcileStep.run(
            context({ sessions, trackers: linear(calls, ["grill-me"]) }),
        );
        expect(result.data.attempts[0]).toMatchObject({ state: "aborted", action: "aborted" });
        expect(calls).toEqual(["linear:readTask:DOT-109"]);
        expect((await stored()).state).toBe("aborted");
    });

    it("fails the attempt, leaving it pending, when the task cannot be read to abort", async () => {
        await given(pending({ taken: { added: null, removed: null } }));
        const calls: string[] = [];
        const fakes = trackers(
            calls,
            { linear: [task("linear", "DOT-109", ["taken"])] },
            { linear: { readErrors: { "DOT-109": "linear issue view DOT-109: network down" } } },
        );
        const result = await reconcileStep.run(
            context({ sessions: fakeSessions({ calls }), trackers: fakes }),
        );
        expect(result.outcome).toBe("advance");
        expect(result.reasons).toEqual([
            `${ID}: linear issue view DOT-109: network down`,
            "nothing changed",
        ]);
        expect(result.data.attempts[0]?.action).toBe("reconcile-failed");
        expect(calls).toEqual(["linear:readTask:DOT-109"]);
        const after = await stored();
        expect(after.state).toBe("pending");
        expect(after.taken).toEqual({ added: null, removed: null });
    });

    it("aborts without asking the manager when the record holds no session", async () => {
        await given(pending({ session: null }));
        const calls: string[] = [];
        const sessions = fakeSessions({ calls });
        const result = await reconcileStep.run(context({ sessions, trackers: linear(calls) }));
        expect(result.data.attempts[0]?.action).toBe("aborted");
        expect(calls).toEqual([
            "linear:readTask:DOT-109",
            "linear:removeLabel:DOT-109:taken",
            "linear:readTask:DOT-109",
        ]);
    });

    it("fails the attempt, leaving it pending, when the session search fails", async () => {
        await given(pending());
        const calls: string[] = [];
        const sessions = fakeSessions({ calls, find: () => fail("aoe list: daemon down") });
        const result = await reconcileStep.run(context({ sessions, trackers: linear(calls) }));
        expect(result.outcome).toBe("advance");
        expect(result.reasons).toEqual([`${ID}: aoe list: daemon down`, "nothing changed"]);
        expect(result.data.attempts[0]?.action).toBe("reconcile-failed");
        expect(calls).toEqual([FIND]);
        expect((await stored()).state).toBe("pending");
    });

    it("fails the attempt, leaving it pending, when taken cannot be removed", async () => {
        await given(pending());
        const calls: string[] = [];
        const sessions = fakeSessions({ calls, find: () => ok([]) });
        const result = await reconcileStep.run(
            context({ sessions, trackers: failingRemoval(calls) }),
        );
        expect(result.outcome).toBe("advance");
        expect(result.reasons).toEqual([
            `${ID}: linear issue update DOT-109 --remove-label taken: network down`,
            "nothing changed",
        ]);
        expect(result.data.attempts[0]?.action).toBe("reconcile-failed");
        expect((await stored()).state).toBe("pending");
    });

    it("retains a recovery with two candidates, touching neither", async () => {
        await given(pending());
        const sessions = fakeSessions({ find: () => ok([listed("aaaa"), listed("bbbb")]) });
        const result = await reconcileStep.run(context({ sessions, trackers: linear([]) }));
        const reason = "2 sessions match the attempt: aaaa, bbbb";
        expect(result.data.attempts[0]).toMatchObject({
            state: "retained",
            action: "ambiguous",
            detail: reason,
        });
        expect(sessions.calls).toEqual([FIND]);
        expect((await stored()).retained).toEqual({ at: AT, reason });
    });

    it("starts a created attempt", async () => {
        await given(created());
        const sessions = fakeSessions({ start: () => ok(undefined) });
        const result = await reconcileStep.run(context({ sessions, trackers: linear([]) }));
        expect(result.data.attempts[0]).toMatchObject({
            before: "created",
            state: "started",
            action: "started",
        });
        expect(sessions.calls).toEqual([`start ${SESSION}`]);
        expect((await stored()).history.at(-1)).toEqual({ state: "started", at: AT });
    });

    // Agent of Empires 1.26.0 answers `Session not found` for an id of another profile. The fake
    // `aoe` mimics that, and as the only one on PATH it keeps the real one out of reach.
    it("starts a created attempt in the profile its record names, whatever the configuration names", async () => {
        await given(created({ session: { ...record().session!, profile: "main" } }));
        const bin = mkdtempSync(join(tmpdir(), "fake-aoe-"));
        writeFileSync(
            join(bin, "aoe"),
            `#!/bin/sh\ncase "$*" in\n*"--profile main"*) ;;\n*) echo 'Error: Session not found: ${SESSION}' >&2; exit 1 ;;\nesac\n`,
            { mode: 0o755 },
        );
        const settings = config();
        const base = context({
            sessions: fakeSessions({}),
            trackers: linear([]),
            config: { ...settings, sessions: { ...settings.sessions, profile: "work" } },
        });
        const ctx = { ...base, io: { ...base.io, sessions: sharedSessionResolver() } };
        vi.stubEnv("PATH", bin);
        try {
            const result = await reconcileStep.run(ctx);
            expect(result.data.attempts[0]).toMatchObject({
                before: "created",
                state: "started",
                action: "started",
            });
            expect((await stored()).state).toBe("started");
        } finally {
            vi.unstubAllEnvs();
            rmSync(bin, { recursive: true, force: true });
        }
    });

    it("Launch cut short after the session was created: adopts and starts it without by-autonomous", async () => {
        await given(pending());
        const calls: string[] = [];
        const sessions = fakeSessions({
            calls,
            find: () => ok([listed(SESSION)]),
            start: () => ok(undefined),
        });
        const fakes = linear(calls);

        const adopted = await reconcileStep.run(context({ sessions, trackers: fakes }));
        const started = await reconcileStep.run(context({ sessions, trackers: fakes }));

        expect(adopted.data.attempts[0]).toMatchObject({ action: "adopted", state: "created" });
        expect(started.data.attempts[0]).toMatchObject({ action: "started", state: "started" });
        expect(calls.filter((call) => call.includes(":addLabel:"))).toEqual([]);
        const read = await fakes.linear.readTask("DOT-109");
        expect(read.ok && read.value.labels).toEqual(["taken", "grill-me"]);
    });
});

describe("reconcile: a created attempt whose start fails", () => {
    const START_ERROR = "aoe session start: daemon down";
    const GONE = { state: "gone" as const, status: "not found", needsHuman: false, at: AT };
    const START_AND_OBSERVE = [`start ${SESSION}`, `observe ${SESSION}`];

    // One run in which the start fails and the session then reads as `observe` says.
    async function startFails(
        observe: SessionManager["observe"],
        calls: string[],
        fakes: Trackers,
    ) {
        const sessions = fakeSessions({ calls, start: () => fail(START_ERROR), observe });
        const result = await reconcileStep.run(context({ sessions, trackers: fakes }));
        expect(result.outcome).toBe("advance");
        return result;
    }

    const gone = () => ok(seen("gone"));
    const labelsOf = async (fakes: Trackers, id = "DOT-109") => {
        const read = await fakes.linear.readTask(id);
        return read.ok && read.value.labels;
    };

    it("is finalised when its session is gone and both proofs are present", async () => {
        await given(created());
        await marker();
        const calls: string[] = [];
        const fakes = linear(calls);
        const result = await startFails(gone, calls, fakes);
        expect(result.data.attempts[0]).toMatchObject({
            before: "created",
            state: "completed",
            action: "finalised",
            session: { state: "gone" },
            marker: { ok: true },
        });
        expect(result.data.errors).toEqual([]);
        expect(result.reasons).toEqual(["1 attempt observed", "1 finalised"]);
        expect(calls.filter((call) => !call.startsWith("linear:"))).toEqual(START_AND_OBSERVE);
        expect(await labelsOf(fakes)).toEqual(["grill-me"]);
        expect(await listRecords(state)).toEqual([
            created({
                state: "completed",
                history: [...created().history, { state: "completed", at: AT }],
                observed: GONE,
                taken: { ...created().taken, removed: AT },
            }),
        ]);
    });

    it("is finalised with its cleanup pending when taken cannot be removed", async () => {
        await given(created());
        await marker();
        const calls: string[] = [];
        const result = await startFails(gone, calls, failingRemoval(calls));
        const error = "linear issue update DOT-109 --remove-label taken: network down";
        expect(result.data.attempts[0]).toMatchObject({
            before: "created",
            state: "completed",
            action: "cleanup-pending",
            detail: `start failed: ${START_ERROR}; ${NOTE}; ${error}`,
        });
        expect(result.data.errors).toEqual([]);
        expect(result.data.cleanups).toEqual([ID]);
        const after = await stored();
        expect(after.cleanup).toEqual({ pending: true, error });
        expect(after.taken.removed).toBeNull();
    });

    it("is retained when its session is gone without a result, keeping taken", async () => {
        await given(created());
        const calls: string[] = [];
        const fakes = linear(calls);
        const result = await startFails(gone, calls, fakes);
        const reason = "session not found; no result marker";
        expect(result.data.attempts[0]).toMatchObject({
            before: "created",
            state: "retained",
            action: "retained",
            detail: expect.stringContaining(reason) as string,
        });
        expect(result.data.errors).toEqual([]);
        expect(calls).toEqual(START_AND_OBSERVE);
        expect(existsSync(captured())).toBe(false);
        expect(await labelsOf(fakes)).toEqual(["taken", "grill-me"]);
        expect(await listRecords(state)).toEqual([
            created({
                state: "retained",
                history: [...created().history, { state: "retained", at: AT }],
                observed: GONE,
                retained: { at: AT, reason },
            }),
        ]);
    });

    it.each(["retained", "finalised"])(
        "names the start's error in the detail when it is %s for a gone session",
        async (action) => {
            await given(created());
            if (action === "finalised") {
                await marker();
            }
            const calls: string[] = [];
            const result = await startFails(gone, calls, linear(calls));
            expect(result.data.attempts[0]).toMatchObject({
                action,
                detail: expect.stringContaining(START_ERROR) as string,
            });
            expect(result.data.errors).toEqual([]);
        },
    );

    it("stays created with both errors when its session is gone and the task cannot be read", async () => {
        await given(created());
        await marker();
        const calls: string[] = [];
        const result = await startFails(gone, calls, trackers(calls, { linear: [] }));
        const error = `${START_ERROR}; DOT-109 not found`;
        expect(result.data.attempts[0]).toMatchObject({
            state: "created",
            action: "reconcile-failed",
            detail: error,
            session: { state: "gone" },
            marker: { ok: true },
        });
        expect(result.data.errors).toEqual([`${ID}: ${error}`]);
        expect(calls).toEqual([...START_AND_OBSERVE, "linear:readTask:DOT-109"]);
        expect(await listRecords(state)).toEqual([created({ observed: GONE })]);
    });

    it("stays created with the start's error when this build does not implement its stage", async () => {
        withoutImplementation("code-review");
        const review = created({
            id: "linear:DOT-121:code-review:1",
            task: { source: "linear", id: "DOT-121", title: "Code review stage" },
            stage: "code-review",
        });
        await given(review);
        await marker(review.id);
        const calls: string[] = [];
        const fakes = trackers(calls, {
            linear: [task("linear", "DOT-121", ["taken", "code-review"])],
        });
        const result = await startFails(gone, calls, fakes);
        expect(result.data.attempts[0]).toMatchObject({
            state: "created",
            action: "reconcile-failed",
            detail: START_ERROR,
            session: { state: "gone" },
        });
        expect(result.data.errors).toEqual([`${review.id}: ${START_ERROR}`]);
        expect(calls).toEqual([...START_AND_OBSERVE, "linear:readTask:DOT-121"]);
        expect(await labelsOf(fakes, "DOT-121")).toEqual(["taken", "code-review"]);
        expect(await listRecords(state)).toEqual([{ ...review, observed: GONE }]);
    });

    // Both proofs are present, so only the session's state keeps the attempt from being finalised.
    it.each([
        ["open", "running"],
        ["exited", "stopped"],
    ])("stays created when its session is %s, writing nothing", async (sessionState, status) => {
        await given(created());
        await marker();
        const before = rawRecord();
        const calls: string[] = [];
        const result = await startFails(() => ok(seen(status)), calls, linear(calls));
        expect(result.data.attempts[0]).toMatchObject({
            state: "created",
            action: "reconcile-failed",
            detail: START_ERROR,
            session: { state: sessionState, status },
        });
        expect(result.data.errors).toEqual([`${ID}: ${START_ERROR}`]);
        expect(calls).toEqual(START_AND_OBSERVE);
        expect(rawRecord()).toBe(before);
    });

    it("stays created with both errors when the observation fails too", async () => {
        await given(created());
        const before = rawRecord();
        const calls: string[] = [];
        const result = await startFails(() => fail("aoe show: daemon down"), calls, linear(calls));
        const error = `${START_ERROR}; aoe show: daemon down`;
        expect(result.data.attempts[0]).toMatchObject({
            state: "created",
            action: "reconcile-failed",
            detail: error,
            session: null,
        });
        expect(result.reasons).toEqual([`${ID}: ${error}`, "nothing changed"]);
        expect(calls).toEqual(START_AND_OBSERVE);
        expect(rawRecord()).toBe(before);
    });

    it.each([
        ["its session is open", () => ok(seen("running"))],
        ["its observation failed", () => fail("aoe show: daemon down")],
    ])("is started again by the next run when %s", async (_, observe) => {
        await given(created());
        const calls: string[] = [];
        const fakes = linear(calls);
        await startFails(observe, calls, fakes);
        await startFails(observe, calls, fakes);
        const sessions = fakeSessions({ calls, start: () => ok(undefined) });
        const result = await reconcileStep.run(context({ sessions, trackers: fakes }));
        expect(calls).toEqual([...START_AND_OBSERVE, ...START_AND_OBSERVE, `start ${SESSION}`]);
        expect(result.data.attempts[0]).toMatchObject({ state: "started", action: "started" });
        expect((await stored()).state).toBe("started");
    });

    it("is neither started nor observed without --apply", async () => {
        await given(created());
        const before = rawRecord();
        const calls: string[] = [];
        const result = await reconcileStep.run(
            context({ sessions: fakeSessions({ calls }), trackers: linear(calls), apply: false }),
        );
        expect(result.data.attempts[0]).toMatchObject({
            state: "created",
            action: "started",
            session: null,
        });
        expect(result.reasons).toEqual(["1 would-start", "nothing changed"]);
        expect(calls).toEqual([]);
        expect(rawRecord()).toBe(before);
    });
});

describe("reconcile: manual sessions are untouched", () => {
    it("runs no session command for a completed attempt sharing its path with a manual session", async () => {
        await given(record({ state: "completed", taken: { added: AT, removed: AT } }));
        const sessions = fakeSessions({
            find: () => ok([listed("manual0000000000", "my own session")]),
        });
        const result = await reconcileStep.run(context({ sessions, trackers: linear([]) }));
        expect(result.data.attempts[0]?.action).toBe("none");
        expect(sessions.calls).toEqual([]);
    });
});

describe("reconcile: each attempt uses the session manager in its record", () => {
    const REX_ID: AttemptId = "linear:DOT-110:test:1";
    const BLOCK = "01900000-0000-7000-8000-000000000110";
    const REX_PATH = "/w/dotfiles-worktrees/feature-DOT-110-rex-tab";
    const REX_TITLE = "auto 🧪 Rex tab (DOT-110)";
    const working: Observed = {
        state: "open",
        status: "working",
        busy: true,
        needsHuman: false,
        agentSessionId: null,
    };

    // A started attempt of linear:DOT-110 recorded in Rex, its session a terminal block.
    const inRex = (overrides: Partial<AttemptRecord> = {}) =>
        record({
            id: REX_ID,
            task: { source: "linear", id: "DOT-110", title: "Rex tab" },
            workspace: { ...record().workspace, branch: "feature/DOT-110-rex-tab", path: REX_PATH },
            session: { ...record().session!, manager: "rex", id: BLOCK, title: REX_TITLE },
            ...overrides,
        });

    const both = (calls: string[]) =>
        trackers(calls, {
            linear: [
                task("linear", "DOT-109", ["taken", "grill-me"]),
                task("linear", "DOT-110", ["taken", "grill-me"]),
            ],
        });

    // One open attempt in each manager, each manager its own fake.
    async function bothOpen() {
        await given(record(), inRex());
        const aoe = fakeSessions({ observe: () => ok(seen("running")) });
        const rex = fakeSessions({ observe: () => ok(working) });
        const result = await reconcileStep.run(
            context({ sessions: { rex, aoe }, trackers: both([]) }),
        );
        return { aoe, rex, result };
    }

    it("Attempts of both managers: each is observed through its own manager", async () => {
        const { aoe, rex, result } = await bothOpen();
        expect(aoe.calls).toEqual([`observe ${SESSION}`]);
        expect(rex.calls).toEqual([`observe ${BLOCK}`]);
        expect(result.outcome).toBe("advance");
        expect(result.data.attempts).toMatchObject([
            { id: ID, manager: "aoe", action: "observed", session: { status: "running" } },
            { id: REX_ID, manager: "rex", action: "observed", session: { status: "working" } },
        ]);
    });

    it("Reconcile names each manager: beside each attempt, and in --json", async () => {
        const { result } = await bothOpen();
        const text = reconcileStep.render(result);
        expect(text).toContain(
            `  ${ID}  started → started  manager aoe  session running/open, busy  marker no result marker  observed`,
        );
        expect(text).toContain(
            `  ${REX_ID}  started → started  manager rex  session working/open, busy  marker no result marker  observed`,
        );
        const json = JSON.parse(JSON.stringify(result)) as typeof result;
        expect(json.data.attempts.map(({ manager }) => manager)).toEqual(["aoe", "rex"]);
    });

    it("Attempt opened in Agent of Empires before the default changed: no Rex command runs", async () => {
        await given(record());
        const aoe = fakeSessions({ observe: () => ok(seen("running")) });
        const rex = fakeSessions({});
        const selectsRex = {
            ...config(),
            sessions: { ...config().sessions, manager: "rex" as const },
        };
        const result = await reconcileStep.run(
            context({ sessions: { rex, aoe }, trackers: linear([]), config: selectsRex }),
        );
        expect(aoe.calls).toEqual([`observe ${SESSION}`]);
        expect(rex.calls).toEqual([]);
        expect(result.data.attempts[0]).toMatchObject({ manager: "aoe", action: "observed" });
    });

    it("One manager down: only its attempts fail, and the others are reconciled", async () => {
        await given(record(), inRex());
        await marker(REX_ID);
        const before = rawRecord();
        const aoe = fakeSessions({
            observe: () =>
                fail("aoe session show ef3fde3ca69c4b8b --json: aoe CLI not found on PATH"),
        });
        const rex = fakeSessions({
            observe: () => ok({ ...working, status: "idle", busy: false }),
            capture: () => ok("pane"),
            remove: () => ok(undefined),
        });
        const result = await reconcileStep.run(
            context({ sessions: { rex, aoe }, trackers: both([]) }),
        );
        expect(result.outcome).toBe("advance");
        expect(result.data.errors).toEqual([
            `${ID}: aoe session show ef3fde3ca69c4b8b --json: aoe CLI not found on PATH`,
        ]);
        expect(result.data.attempts).toMatchObject([
            { id: ID, manager: "aoe", state: "started", action: "reconcile-failed" },
            { id: REX_ID, manager: "rex", state: "completed", action: "finalised" },
        ]);
        expect(rawRecord()).toBe(before);
        expect((await stored(REX_ID)).state).toBe("completed");
        expect(aoe.calls).toEqual([`observe ${SESSION}`]);
        expect(rex.calls).toEqual([`observe ${BLOCK}`, `capture ${BLOCK} 200`, `remove ${BLOCK}`]);
    });

    it("one start fails and another attempt is ready: the other is finalised", async () => {
        await given(created(), inRex());
        await marker(REX_ID);
        const aoe = fakeSessions({
            start: () => fail("aoe session start: daemon down"),
            observe: () => ok(seen("running")),
        });
        const rex = fakeSessions({
            observe: () => ok({ ...working, status: "idle", busy: false }),
            capture: () => ok("pane"),
            remove: () => ok(undefined),
        });
        const result = await reconcileStep.run(
            context({ sessions: { rex, aoe }, trackers: both([]) }),
        );
        expect(result.outcome).toBe("advance");
        expect(result.reasons).toEqual([
            `${ID}: aoe session start: daemon down`,
            "2 attempts observed",
            "1 finalised",
        ]);
        expect(result.data.attempts).toMatchObject([
            {
                id: ID,
                state: "created",
                action: "reconcile-failed",
                session: { state: "open", status: "running" },
            },
            { id: REX_ID, state: "completed", action: "finalised" },
        ]);
        expect((await stored()).state).toBe("created");
        expect((await stored(REX_ID)).state).toBe("completed");
    });

    it("recovers a pending attempt of each manager through that manager's find", async () => {
        const pendingInRex = inRex({
            state: "pending",
            history: [{ state: "pending", at: "2026-10-17T12:00:00.000Z" }],
            session: { ...inRex().session!, id: null },
        });
        await given(pending(), pendingInRex);
        const aoe = fakeSessions({ find: () => ok([listed(SESSION)]) });
        const rex = fakeSessions({ find: () => ok([listed(BLOCK, REX_TITLE)]) });
        const result = await reconcileStep.run(
            context({ sessions: { rex, aoe }, trackers: both([]) }),
        );
        expect(aoe.calls).toEqual([FIND]);
        expect(rex.calls).toEqual([
            `find ${JSON.stringify({ path: REX_PATH, title: REX_TITLE, attempt: REX_ID })}`,
        ]);
        expect(result.data.attempts).toMatchObject([
            { id: ID, manager: "aoe", state: "created", action: "adopted", detail: SESSION },
            { id: REX_ID, manager: "rex", state: "created", action: "adopted", detail: BLOCK },
        ]);
        expect((await stored()).session).toMatchObject({ manager: "aoe", id: SESSION });
        expect((await stored(REX_ID)).session).toMatchObject({ manager: "rex", id: BLOCK });
    });

    it("starts a created attempt through the manager in its record", async () => {
        await given(inRex({ state: "created", history: record().history.slice(0, 2) }));
        const rex = fakeSessions({ start: () => ok(undefined) });
        const result = await reconcileStep.run(context({ sessions: { rex }, trackers: both([]) }));
        expect(result.data.attempts[0]).toMatchObject({ manager: "rex", action: "started" });
        expect(rex.calls).toEqual([`start ${BLOCK}`]);
    });
});

describe("reconcile: the report", () => {
    it("names the attempt, waiting, needs a person and that nothing changed", async () => {
        await given(record());
        const sessions = fakeSessions({ observe: () => ok(seen("waiting")) });
        const result = await reconcileStep.run(context({ sessions, trackers: linear([]) }));
        const text = reconcileStep.render(result);
        expect(text).toBe(
            [
                "[reconcile] advance (code)",
                `  ${ID}  started → started  manager aoe  session waiting/open, needs a person  marker no result marker  observed`,
                "  needs a person:",
                `    ${ID}`,
                "  reasons:",
                "    - 1 attempt observed",
                "    - 1 attempt needs a person",
                "    - nothing changed",
            ].join("\n"),
        );
    });

    it("lists retained attempts and pending cleanups", async () => {
        const second = record({ id: "linear:DOT-109:test:2", attempt: 2, state: "completed" });
        await given(
            record({
                state: "retained",
                retained: { at: AT, reason: "session stopped; no result marker" },
            }),
            { ...second, cleanup: { pending: true, error: "busy" } },
        );
        const result = await reconcileStep.run(
            context({ sessions: fakeSessions({}), trackers: linear([]), apply: false }),
        );
        const text = reconcileStep.render(result);
        expect(text).toContain(
            `  ${ID}  retained → retained  manager aoe  session not observed  marker not checked  none`,
        );
        expect(text).toContain(`  retained:\n    ${ID}`);
        expect(text).toContain(`  cleanups:\n    ${second.id}`);
        expect(text).toContain(`cleanup-pending: busy`);
    });
});

// Spec qa-stage, "A QA skip still closes the stage", "A partial QA skip" and "The missing-tool rule".
describe("reconcile: a QA attempt announces what it left out", () => {
    const QA: AttemptId = "linear:DOT-121:qa:1";
    const QA_TASK = { source: "linear" as const, id: "DOT-121", title: "QA" };

    // A QA attempt whose qa.json is the record (as given when a string; none when null).
    async function qaAttempt(qa: QaRecord | string | null, overrides: Partial<AttemptRecord> = {}) {
        await given(record({ id: QA, stage: "qa", task: QA_TASK, ...overrides }));
        if (qa !== null) {
            const text = typeof qa === "string" ? qa : JSON.stringify(qa);
            writeFileSync(join(attemptDir(state, QA), QA_FILE), text);
        }
    }

    // Finalises the attempt, its task now in external-review.
    async function finalised() {
        await marker(QA);
        const sessions = fakeSessions({
            observe: () => ok(seen("idle")),
            capture: () => ok("pane"),
            remove: () => ok(undefined),
        });
        const fakes = trackers([], {
            linear: [task("linear", "DOT-121", ["taken", "external-review", "AFK"])],
        });
        return reconcileStep.run(context({ sessions, trackers: fakes }));
    }

    const missingDevice = qaRecord({
        scenarios: [],
        skip: { reason: "not-runnable-here", justification: [], missing: "an iOS device" },
    });

    it("Skip for something missing: the run's report announces the skip and names the device", async () => {
        await qaAttempt(missingDevice);
        const result = await finalised();
        expect(result.data.attempts[0]).toMatchObject({
            action: "finalised",
            qa: "QA skip: an iOS device",
        });
        expect(reconcileStep.render(result)).toContain(
            `(no logbook.json)\n    QA skip: an iOS device\n`,
        );
        const json = JSON.parse(JSON.stringify(result)) as typeof result;
        expect(json.data.attempts[0]?.qa).toBe("QA skip: an iOS device");
    });

    it("One scenario needs a missing device: the run's report announces it", async () => {
        const passed = ["a", "b", "c", "d", "e"].map((id) => scenario({ id }));
        const left = scenario({
            id: "f",
            verdict: "skipped",
            ranOn: [],
            evidence: [],
            missing: "a mobile device",
        });
        await qaAttempt(qaRecord({ scenarios: [...passed, left] }));
        const result = await finalised();
        expect(result.data.attempts[0]?.qa).toBe("QA skipped 1 of 6 scenarios: a mobile device");
    });

    it("Skip that reaches nobody: the run's report announces nothing missing", async () => {
        const justification = [{ file: ".github/workflows/ci.yml", why: "CI configuration" }];
        await qaAttempt(
            qaRecord({ scenarios: [], skip: { reason: "no-end-user", justification } }),
        );
        const result = await finalised();
        expect(result.data.attempts[0]?.action).toBe("finalised");
        expect(result.data.attempts[0]).not.toHaveProperty("qa");
        expect(reconcileStep.render(result)).not.toContain("QA");
    });

    it("Declared tool missing, AFK: every run lists the retained attempt with the tool", async () => {
        const stopped = (id: string) =>
            scenario({
                id,
                verdict: "not run",
                ranOn: [],
                evidence: [],
                reason: "the terminal recorder is missing",
            });
        await qaAttempt(qaRecord({ scenarios: [scenario(), stopped("b"), stopped("c")] }), {
            state: "retained",
            retained: { at: AT, reason: "session stopped; no result marker" },
        });
        const result = await reconcileStep.run(
            context({ sessions: fakeSessions({}), trackers: linear([]) }),
        );
        expect(result.data.retained).toEqual([QA]);
        expect(result.data.attempts[0]).toMatchObject({
            action: "none",
            qa: "QA did not run 2 of 3 scenarios: the terminal recorder is missing",
        });
    });

    it("announces nothing and finalises as before when qa.json is absent or invalid", async () => {
        await qaAttempt("{ not json");
        const result = await finalised();
        expect(result.outcome).toBe("advance");
        expect(result.data.attempts[0]?.action).toBe("finalised");
        expect(result.data.attempts[0]).not.toHaveProperty("qa");
        rmSync(join(attemptDir(state, QA), QA_FILE));
        await given(record({ id: QA, stage: "qa", task: QA_TASK }));
        expect((await finalised()).data.attempts[0]).not.toHaveProperty("qa");
    });

    it("is told by the run that finalises the attempt, not by the runs after", async () => {
        await qaAttempt(missingDevice, { state: "completed" });
        const result = await reconcileStep.run(
            context({ sessions: fakeSessions({}), trackers: linear([]) }),
        );
        expect(result.data.attempts[0]).not.toHaveProperty("qa");
    });
});

describe("reconcile: a proposal attempt returned to the grill", () => {
    const PROPOSAL: AttemptId = "linear:DOT-121:proposal:1";

    async function returned(labels: string[]) {
        await given(
            record({
                id: PROPOSAL,
                stage: "proposal",
                task: { source: "linear", id: "DOT-121", title: "Returned to the grill" },
            }),
        );
        await marker(PROPOSAL, PROPOSAL);
        const fakes = trackers([], { linear: [task("linear", "DOT-121", labels)] });
        const sessions = fakeSessions({
            observe: () => ok(seen("idle")),
            capture: () => ok("pane"),
            remove: () => ok(undefined),
        });
        return reconcileStep.run(context({ sessions, trackers: fakes }));
    }

    it("Returned to the grill: finalises the attempt with the task in grill-me", async () => {
        const result = await returned(["taken", "personal", "HITL", "grill-me"]);
        expect(result.data.attempts[0]).toMatchObject({
            marker: { ok: true },
            state: "completed",
            action: "finalised",
            stageNow: "grill-me",
        });
        expect((await stored(PROPOSAL)).state).toBe("completed");
    });

    it("a return cut short, with grill-me beside proposal, is not completed", async () => {
        const result = await returned(["taken", "personal", "HITL", "grill-me", "proposal"]);
        expect(result.data.attempts[0]).not.toMatchObject({ action: "finalised" });
        expect((await stored(PROPOSAL)).state).toBe("started");
    });
});
