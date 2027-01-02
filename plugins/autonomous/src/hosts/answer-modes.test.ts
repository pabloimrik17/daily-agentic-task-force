import { rm } from "node:fs/promises";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AttemptRecord } from "../attempts/record.ts";
import { attemptDir, readRecord, recordPath, writeRecord } from "../attempts/state.ts";
import {
    fakeSessions,
    fakeWorkspace,
    record,
    resolverOf,
    tempState as temporaryState,
} from "../attempts/test-fixtures.ts";
import type { ConfigLoad } from "../config.ts";
import type { Exec, ExecResult } from "../exec.ts";
import { config, task, trackers } from "../label-triage/test-fixtures.ts";
import type { RunContext } from "../runner.ts";
import { buildSelectionPrompt, claudeSelection } from "../select/compare.ts";
import { selectContext } from "../select/test-fixtures.ts";
import type { SessionManager } from "../sessions/manager.ts";
import type { GuardTools } from "../transition/guards.ts";
import { NO_TOOLS, PULL_REQUEST, stateInReview, workTools } from "../transition/test-fixtures.ts";
import { readTransitioned } from "../transition/transitioned.ts";
import { answerHostRequest } from "./answer.ts";
import { ANSWER, ATTEMPT, COMPARE, DISCARD, LAUNCH, LEAVE, TASK } from "./request-fixtures.ts";
import { parseHostAnswer, type AnswerTo, type HostRequest } from "./request.ts";

const LATER = new Date("2026-01-01T10:00:07.000Z");
const UNCONFIGURED: ConfigLoad = { ok: false, path: "config.json", error: "not valid JSON" };

let state: string;
const directories: string[] = [];

beforeEach(() => {
    state = temporaryState();
    directories.push(state);
});

afterEach(async () => {
    const made = directories.splice(0);
    await Promise.all(
        made.map(async (directory) => rm(directory, { recursive: true, force: true })),
    );
});

const succeed =
    <T>(value: T) =>
    async () =>
        Promise.resolve({ ok: true as const, value });

interface Machine {
    labels?: string[]; // DOT-9's
    config?: ConfigLoad;
    sessions?: Partial<SessionManager>;
    tools?: GuardTools;
    claude?: Exec;
}

function host({ labels = [], tools = NO_TOOLS, ...options }: Machine = {}) {
    const calls: string[] = [];
    const tracked = trackers(
        calls,
        { linear: [task("linear", "DOT-9", labels)] },
        { linear: { labels: [{ scope: "workspace", name: "external-review", colour: null }] } },
    );
    const base = selectContext({
        calls,
        readers: [],
        state,
        trackers: tracked,
        config: options.config ?? config(),
        args: { apply: true },
        git: tools.git,
        pullRequests: tools.pullRequests,
        ...(options.claude !== undefined && { selection: claudeSelection(options.claude) }),
    });
    const sessions = fakeSessions({
        calls,
        observe: succeed({
            state: "exited" as const,
            status: "exited",
            busy: false,
            needsHuman: false,
            agentSessionId: null,
        }),
        capture: succeed("the pane"),
        remove: succeed(undefined),
        ...options.sessions,
    });
    const workspace = fakeWorkspace({ release: succeed(undefined) });
    const ctx: RunContext = {
        ...base,
        io: { ...base.io, sessions: () => resolverOf(sessions), workspace: () => workspace },
    };
    // The answer as the host prints it and the loop reads it, which must be the same.
    const ask = async <R extends HostRequest>(request: R): Promise<AnswerTo<R>> => {
        const answer = await answerHostRequest(JSON.stringify(request), {
            ctx,
            now: () => LATER,
            copyDir: "/unused/copy",
            openspecIn: tools.openspecIn,
        });
        const read = parseHostAnswer(JSON.stringify(answer), request);
        expect(read).toEqual({ kind: "answer", answer });
        return answer as AnswerTo<R>;
    };
    const labelsNow = async () => {
        const read = await tracked.linear.readTask("DOT-9");
        return read.ok ? read.value.labels : read.error;
    };
    return { ask, calls, ctx, workspace, labelsNow };
}

const dispatched = (changes: Partial<AttemptRecord> = {}): AttemptRecord =>
    record({
        id: ATTEMPT,
        task: { ...TASK, title: "A task" },
        stage: "implement",
        dispatch: { launch: LAUNCH.launch, loopMachine: LAUNCH.loopMachine },
        ...changes,
    });
const readAttempt = async () => readRecord(recordPath(attemptDir(state, ATTEMPT)));

describe("discard", () => {
    const noPullRequest = {
        ...NO_TOOLS,
        pullRequests: workTools({ pullRequest: false }).pullRequests,
    };

    it("Discard by attempt: discards the launch's attempt with its session, taken and workspace", async () => {
        await writeRecord(state, dispatched());
        const own = { ...TASK, id: "DOT-10", title: "The host's own" };
        await writeRecord(state, record({ id: "linear:DOT-10:test:1", task: own }));
        const { ask, ctx, workspace, labelsNow } = host({
            labels: ["AFK", "taken"],
            tools: noPullRequest,
        });

        expect(await ask(DISCARD)).toEqual({
            schema: "autonomous.host-answer.v2",
            op: "discard",
            ok: true,
            outcome: "reported",
            session: true,
            beads: { unpushed: false },
            report: {
                schema: "autonomous.discard.v1",
                startedAt: ctx.now.toISOString(),
                outcome: "advance",
                attempt: ATTEMPT,
                task: TASK,
                found: [],
                removed: { session: true, taken: true, workspace: true },
                reasons: [
                    "session ef3fde3ca69c4b8b removed",
                    "taken removed from linear:DOT-9",
                    `attempt ${ATTEMPT} discarded`,
                    expect.stringMatching(/^worktree .+ released$/),
                ],
                notes: [],
            },
        });
        expect(await readAttempt()).toMatchObject({
            state: "discarded",
            taken: { removed: LATER.toISOString() },
        });
        expect(await labelsNow()).toEqual(["AFK"]);
        expect(workspace.calls).toHaveLength(1);
    });

    it.each([
        ["one that the launch had not recorded", [{ id: "s-1" }], true],
        ["none", [], false],
    ])("tells whether the attempt had a session: its manager finds %s", async (_, found, had) => {
        const { session } = record();
        const unrecorded = session && { ...session, id: null };
        await writeRecord(state, dispatched({ state: "pending", session: unrecorded }));
        const { ask } = host({
            labels: ["taken"],
            tools: noPullRequest,
            sessions: { find: succeed(found) },
        });

        expect(await ask(DISCARD)).toMatchObject({
            session: had,
            report: { outcome: "advance", removed: { session: had } },
        });
    });

    it("keeps the workspace unless the request releases it", async () => {
        await writeRecord(state, dispatched());
        const { ask, workspace } = host({ labels: ["taken"], tools: noPullRequest });

        expect(await ask({ ...DISCARD, releaseWorkspace: false })).toMatchObject({
            report: { outcome: "advance", removed: { workspace: false } },
        });
        expect(workspace.calls).toEqual([]);
    });

    it("tells the failure that stopped it, and leaves the attempt", async () => {
        await writeRecord(state, dispatched());
        const { ask } = host({
            sessions: { remove: async () => Promise.resolve({ ok: false, error: "rex failed" }) },
        });

        expect(await ask(DISCARD)).toMatchObject({
            outcome: "reported",
            report: {
                outcome: "not-evaluable",
                attempt: ATTEMPT,
                reasons: [
                    "removing session ef3fde3ca69c4b8b failed: rex failed; nothing was changed",
                ],
            },
        });
        expect((await readAttempt()).state).toBe("started");
    });

    it.each([
        ["discarded", `attempt ${ATTEMPT} is already discarded`],
        ["completed", `attempt ${ATTEMPT} is completed; nothing to discard`],
    ] as const)("tells an attempt already %s as the discard mode does", async (ended, reason) => {
        await writeRecord(state, dispatched({ state: ended }));
        const { ask, calls } = host();

        expect(await ask(DISCARD)).toMatchObject({
            report: { outcome: "not-evaluable", reasons: [reason] },
        });
        expect(calls).toEqual([]);
    });

    it("tells a launch that made no attempt, and touches no other", async () => {
        await writeRecord(state, record());
        const { ask, calls } = host();

        expect(await ask(DISCARD)).toMatchObject({
            report: {
                outcome: "not-evaluable",
                attempt: null,
                reasons: ["attempt of launch launch-1 not found"],
            },
        });
        expect(calls).toEqual([]);
    });

    it("carries the keys that took a default, as the discard mode's report does", async () => {
        const defaulted = ["runner"];
        const { ask } = host({ config: { ok: true, path: "", config: config(), defaulted } });

        expect(await ask(DISCARD)).toMatchObject({ report: { config: { defaulted } } });
    });

    it("tells a configuration that fails to load", async () => {
        const { ask } = host({ config: UNCONFIGURED });

        expect(await ask(DISCARD)).toMatchObject({
            report: {
                outcome: "not-evaluable",
                config: { path: "config.json", error: "not valid JSON" },
            },
        });
    });
});

describe("transition", () => {
    // DOT-9's finished QA attempt, on this host.
    async function inQa(): Promise<string> {
        const made = await stateInReview(TASK, { stage: "qa" });
        directories.push(made.state, made.workspace);
        state = made.state;
        return made.dir;
    }

    it("Leaving QA from the loop's machine: reads this host's receipts, asks, and moves the label once approved", async () => {
        const dir = await inQa();
        const read: string[] = [];
        const tools = workTools({ draft: true }, read);
        const { ask, ctx, labelsNow } = host({ labels: ["personal", "HITL", "qa"], tools });

        const asked = await ask(LEAVE);

        expect(asked).toMatchObject({
            ok: true,
            action: "leave",
            report: {
                schema: "autonomous.transition.v1",
                startedAt: ctx.now.toISOString(),
                outcome: "advance",
                applied: false,
                handoff: {
                    questions: [
                        {
                            id: "transition:linear:DOT-9",
                            options: [{ value: "external-review" }, { value: null }],
                        },
                    ],
                },
            },
        });
        expect(read).toContain(`pr state ${PULL_REQUEST}`);
        expect(await labelsNow()).toContain("qa");

        expect(await ask(ANSWER)).toMatchObject({
            ok: true,
            action: "answer",
            report: {
                schema: "autonomous.answers.v1",
                outcome: "advance",
                answers: [
                    {
                        id: "transition:linear:DOT-9",
                        labels: ["external-review"],
                        status: "applied",
                    },
                ],
            },
        });
        expect(await labelsNow()).toEqual(["personal", "HITL", "external-review"]);
        expect(read).toContain(`pr ready ${PULL_REQUEST}`);
        expect(await readTransitioned(dir)).toMatchObject({
            value: { answer: ["external-review"], by: "human", at: LATER.toISOString() },
        });
    });

    it("moves an AFK task at once", async () => {
        const dir = await inQa();
        const { ask, labelsNow } = host({ labels: ["personal", "AFK", "qa"], tools: workTools() });

        expect(await ask(LEAVE)).toMatchObject({ report: { outcome: "advance", applied: true } });
        expect(await labelsNow()).toEqual(["personal", "AFK", "external-review"]);
        expect(await readTransitioned(dir)).toMatchObject({
            value: { by: "agent", at: LATER.toISOString() },
        });
    });

    it("tells unfinished work, and moves nothing", async () => {
        await inQa();
        const labels = ["personal", "HITL", "qa"];
        const { ask, labelsNow } = host({ labels, tools: workTools({ status: " M a.ts\n" }) });

        const answer = await ask({ ...LEAVE, from: null });

        expect(answer).toMatchObject({ report: { outcome: "not-evaluable", applied: false } });
        expect(answer.ok && answer.action === "leave" && answer.report.reasons).not.toEqual([]);
        expect(await labelsNow()).toEqual(labels);
    });

    it("refuses a task that is not in the stage the request expects it to leave", async () => {
        const { ask } = host({ labels: ["personal", "HITL", "verify"] });

        const answer = await ask(LEAVE);

        expect(answer.ok && answer.action === "leave" && answer.report.reasons).toEqual([
            expect.stringContaining("is in verify, not qa"),
        ]);
    });

    it.each([
        ["the first call", LEAVE],
        ["the answer", ANSWER],
    ])("tells a configuration that fails to load to %s", async (_, request) => {
        const { ask } = host({ config: UNCONFIGURED });

        expect(await ask(request)).toMatchObject({
            action: request.action,
            report: {
                outcome: "not-evaluable",
                config: { path: "config.json", error: "not valid JSON" },
            },
        });
    });
});

describe("compare", () => {
    const envelope = (output: object): ExecResult => ({
        ok: true,
        stdout: JSON.stringify({
            type: "result",
            subtype: "success",
            is_error: false,
            structured_output: output,
        }),
    });
    const flag = (args: readonly string[] | undefined, name: string) =>
        args?.[args.indexOf(name) + 1];

    it("calls claude once with the given model, effort and prompt, and leaves the choice to the loop", async () => {
        const answer = { source: "beads", id: "no-candidate", explanation: "" };
        const claude = vi.fn<Exec>().mockResolvedValue(envelope(answer));
        const { ask } = host({ claude });

        expect(await ask(COMPARE)).toEqual({
            schema: "autonomous.host-answer.v2",
            op: "compare",
            ok: true,
            answer,
        });
        expect(claude).toHaveBeenCalledTimes(1);
        const [args, prompt] = claude.mock.calls[0]!;
        expect(flag(args, "--model")).toBe("opus");
        expect(flag(args, "--effort")).toBe("high");
        expect(prompt).toBe(buildSelectionPrompt(COMPARE));
    });

    it("fails with the call's error, and does not try again", async () => {
        const claude = vi.fn<Exec>().mockResolvedValue({ ok: false, error: "claude timed out" });
        const { ask } = host({ claude });

        expect(await ask(COMPARE)).toMatchObject({ ok: false, reason: "claude timed out" });
        expect(claude).toHaveBeenCalledTimes(1);
    });
});
