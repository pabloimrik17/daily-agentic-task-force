import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { attemptId, type Dispatch } from "./attempts/record.ts";
import { RESULT_SCHEMA } from "./attempts/result.ts";
import {
    attemptDir as attemptDirectory,
    readRecord,
    receiptPath,
    recordPath,
    resultPath,
    writeRecord,
} from "./attempts/state.ts";
import {
    fakeSessions,
    fakeWorkspace,
    resolverOf,
    tempState as temporaryState,
} from "./attempts/test-fixtures.ts";
import { noteWriting, readUnpushed } from "./beads-push/record.ts";
import type { Source } from "./config.ts";
import { dispatched as dispatchedElsewhere } from "./dispatch/test-fixtures.ts";
import { HOST_REQUEST_SCHEMA } from "./hosts/request.ts";
import { config, task, trackers } from "./label-triage/test-fixtures.ts";
import type { BeadsSyncFactory, PushResult } from "./label-triage/trackers/beads-sync.ts";
import type { ReadTask, Tracker, TrackerResult } from "./label-triage/trackers/tracker.ts";
import { startAttempt } from "./persist/test-fixtures.ts";
import { openUsageSource } from "./quota-gate/openusage.ts";
import {
    ANA,
    fakeExec,
    fakeLogin,
    NOW,
    provider,
    session,
    limits as usageLimits,
    weekly,
} from "./quota-gate/test-fixtures.ts";
import type { RunReport } from "./report.ts";
import { main, type MainDeps as MainDependencies } from "./run.ts";
import type { Step, StepResult } from "./runner.ts";
import type { StageId } from "./stages/stage.ts";

const DISPATCH: Dispatch = { launch: "launch-1", loopMachine: "laptop" };
const PUSHED = "Beads: pushed from this machine";

const made: string[] = [];

afterEach(() => {
    for (const directory of made.splice(0)) {
        rmSync(directory, { recursive: true, force: true });
    }
});

const refused = async (): Promise<{ ok: false; error: string }> =>
    Promise.resolve({ ok: false, error: "unused" });

// A tracker that keeps what is written to its one task, so that each mode reads its writes back.
const keeping = (tracker: Tracker): Tracker => {
    const comments: string[] = [];
    let description: string | null = null;
    let isClosed = false;
    const close = async (): Promise<TrackerResult<void>> => {
        isClosed = true;
        return Promise.resolve({ ok: true, value: undefined });
    };
    return {
        ...tracker,
        readTask: async (id): Promise<TrackerResult<ReadTask>> => {
            const read = await tracker.readTask(id);
            return read.ok
                ? {
                      ok: true,
                      value: {
                          ...read.value,
                          closed: isClosed,
                          description: description ?? read.value.description,
                      },
                  }
                : read;
        },
        closeTask: close,
        cancelTask: close,
        updateDescription: async (_, file): Promise<TrackerResult<void>> => {
            description = readFileSync(file, "utf8");
            return Promise.resolve({ ok: true, value: undefined });
        },
        addComment: async (_, file): Promise<TrackerResult<void>> => {
            comments.push(readFileSync(file, "utf8"));
            return Promise.resolve({ ok: true, value: undefined });
        },
        readComments: async () => Promise.resolve({ ok: true, value: [...comments] }),
        readStates: async () =>
            Promise.resolve({
                ok: true,
                value: [{ name: "in_progress", finished: false, phase: "started" }],
            }),
    };
};

// A step that writes to the task, as `reconcile` does when it finalises a stage.
const writing = (after?: () => void | Promise<void>): Step => ({
    id: "writing",
    run: async (ctx): Promise<StepResult> => {
        if (ctx.config.ok) {
            await ctx.io.trackers(ctx.config.config).beads.removeLabel("X-12", "taken");
        }
        await after?.();
        return { step: "writing", tier: "code", outcome: "advance", reasons: [], data: null };
    },
    render: () => "[writing] advance",
});

interface Studio {
    source?: Source;
    stage: StageId;
    labels: string[];
    isDispatched?: boolean;
    hasReceipt?: boolean;
    push?: () => Promise<PushResult>;
    hasRemote?: boolean;
    overrides?: Partial<MainDependencies>;
}

interface Host {
    run: (...argv: string[]) => Promise<number>;
    report: () => string[]; // without the one thing that differs between two state directories
    isUnpushed: () => Promise<boolean>;
    state: string;
    events: string[]; // "report", "push" and "line", in order
    out: string[];
    err: string[];
    calls: string[];
    limits: (number | undefined)[]; // the time each push was given
    synced: unknown[]; // the options each sync was made with
}

// The host `studio`, with one attempt of one task.
const studio = async (options: Studio): Promise<Host> => {
    const { source = "beads", stage, labels, isDispatched = true } = options;
    const state = temporaryState();
    made.push(state);
    const taskId = source === "beads" ? "X-12" : "DOT-9";
    const { dir: directory } = await startAttempt(state, { source, taskId, stage });
    if (isDispatched) {
        await writeRecord(state, {
            ...(await readRecord(recordPath(directory))),
            dispatch: DISPATCH,
        });
    }
    if (options.hasReceipt === true) {
        writeFileSync(receiptPath(directory), "{}");
    }
    const settings = config();
    const beads = { ...settings.sources.beads, states: { implement: "in_progress" } };
    const configFile = path.join(state, "config.json");
    writeFileSync(
        configFile,
        JSON.stringify({ ...settings, sources: { ...settings.sources, beads } }),
    );

    const events: string[] = [];
    const out: string[] = [];
    const err: string[] = [];
    const calls: string[] = [];
    const limits: (number | undefined)[] = [];
    const synced: unknown[] = [];
    const fake = trackers(calls, { [source]: [task(source, taskId, labels)] });
    const kept = { ...fake, [source]: keeping(fake[source]) };
    const beadsSync: BeadsSyncFactory = (_, given) => {
        synced.push(given);
        return {
            remotes: async () => Promise.resolve({ ok: true, value: options.hasRemote ?? true }),
            pull: async () => Promise.resolve({ ok: true }),
            push: async (limit): Promise<PushResult> => {
                events.push("push");
                limits.push(limit);
                return options.push?.() ?? Promise.resolve({ ok: true });
            },
        };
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
    const dependencies = {
        now: () => NOW,
        env: { AUTONOMOUS_CONFIG: configFile, AUTONOMOUS_STATE: state, HOME: state },
        quota: { read: refused },
        login: refused,
        trackers: () => kept,
        beadsSync,
        judgement: refused,
        selection: refused,
        chezmoi: refused,
        work: () => [],
        sessions: () => resolverOf(sessions),
        workspace: () => fakeWorkspace({}),
        pullRequests: () => ({ find: refused }),
        git: refused,
        openspecIn: () => refused,
        claude: refused,
        copyDir: state,
        stdout: (text: string) => {
            events.push("report");
            out.push(text);
        },
        stderr: (text: string) => {
            events.push("line");
            err.push(text);
        },
        ...options.overrides,
    } as unknown as MainDependencies;
    return {
        run: async (...argv: string[]) => main(argv, dependencies),
        report: () => out.map((text) => text.replaceAll(state, "<state>")),
        isUnpushed: async () => (await readUnpushed(state)) !== null,
        state,
        events,
        out,
        err,
        calls,
        limits,
        synced,
    };
};

const ID = attemptId({ source: "beads", id: "X-12" }, "implement", 1);

interface Command {
    name: string;
    argv: string[];
    on: Studio;
}

const IN_PROPOSAL = ["work", "AFK", "proposal"];
const IN_GRILL = ["work", "HITL", "grill-me"];

const COMMANDS: Command[] = [
    {
        name: "persist",
        argv: ["--apply", "--persist", ID],
        on: { stage: "implement", labels: ["work", "AFK", "implement"] },
    },
    {
        name: "transition",
        argv: ["--apply", "--transition", "beads:X-12"],
        on: { stage: "proposal", labels: IN_PROPOSAL, hasReceipt: true },
    },
    {
        name: "answers",
        argv: ["--apply", "--answer", "transition:beads:X-12=AFK"],
        on: { stage: "grill-me", labels: IN_GRILL, hasReceipt: true },
    },
    {
        name: "return",
        argv: ["--apply", "--return", "beads:X-12:proposal:1"],
        on: { stage: "proposal", labels: IN_PROPOSAL, hasReceipt: true },
    },
    {
        name: "close",
        argv: [
            "--apply",
            "--close",
            "beads:X-12:grill-me:1",
            "--as",
            "cancelled",
            "--reason",
            "not needed",
        ],
        on: { stage: "grill-me", labels: IN_GRILL },
    },
    {
        name: "discard",
        argv: ["--apply", "--discard", ID],
        on: { stage: "implement", labels: ["work", "AFK", "implement", "taken"] },
    },
    {
        name: "a person's pipeline run",
        argv: ["--apply"],
        on: {
            stage: "implement",
            labels: ["work", "AFK", "implement", "taken"],
            overrides: { steps: [writing()] },
        },
    },
];

const commandOf = (name: string): Command => COMMANDS.find((command) => command.name === name)!;

describe.each(COMMANDS)("Commands run on the host push before they end: $name", ({ argv, on }) => {
    it("prints its report, pushes once and says so", async () => {
        const { run, events, err, isUnpushed } = await studio(on);

        expect(await run(...argv)).toBe(0);

        expect(events).toEqual(["report", "push", "line"]);
        expect(err).toEqual([PUSHED]);
        expect(await isUnpushed()).toBe(false);
    });

    it("Launched by hand on the host: pushes nothing, with the same report", async () => {
        const dispatched = await studio(on);
        const byHand = await studio({ ...on, isDispatched: false });

        expect(await byHand.run(...argv)).toBe(await dispatched.run(...argv));

        expect(byHand.events).toEqual(["report"]);
        expect(await byHand.isUnpushed()).toBe(false);
        expect(byHand.report()).toEqual(dispatched.report());
    });

    it("keeps its exit code, its report and the record when the push fails", async () => {
        const failing = await studio({
            ...on,
            push: async () =>
                Promise.resolve({ ok: false, behind: false, error: "bd dolt push:\nexit 1" }),
        });
        const pushing = await studio(on);

        expect(await failing.run(...argv)).toBe(0);
        await pushing.run(...argv);

        expect(failing.err).toEqual([
            "Beads: the push failed: bd dolt push: exit 1 · the loop does not see this change yet; the next command or iteration pushes again",
        ]);
        expect(failing.report()).toEqual(pushing.report());
        expect(await failing.isUnpushed()).toBe(true);
    });
});

describe("The push at the end of a command", () => {
    const transition = commandOf("transition");
    const persist = commandOf("persist");

    it("Several labels in one command: is one", async () => {
        const { run, calls, events } = await studio(transition.on);

        await run(...transition.argv);

        expect(calls.filter((call) => !call.includes(":readTask:"))).toEqual([
            "beads:addLabel:X-12:implement",
            "beads:removeLabel:X-12:proposal",
            "beads:writeState:X-12:in_progress",
        ]);
        expect(events.filter((event) => event === "push")).toHaveLength(1);
    });

    it("Task of another source: is not made", async () => {
        const { run, events, isUnpushed } = await studio({ ...persist.on, source: "linear" });

        expect(await run("--apply", "--persist", "linear:DOT-9:implement:1")).toBe(0);

        expect(events).toEqual(["report"]);
        expect(await isUnpushed()).toBe(false);
    });

    it("Dispatched stage finalised by a named run: follows its report, which pulls no Beads", async () => {
        const claude = provider({ session: session(20), weekly: weekly(30) });
        const { run, state, events, out, err, isUnpushed } = await studio({
            stage: "implement",
            labels: ["work", "AFK", "verify", "taken"],
            overrides: {
                quota: openUsageSource(fakeExec(usageLimits({ claude }))),
                login: fakeLogin(ANA),
            },
        });
        writeFileSync(
            resultPath(attemptDirectory(state, ID)),
            JSON.stringify({
                schema: RESULT_SCHEMA,
                attempt: ID,
                outcome: "completed",
                summary: "done",
                artifacts: [],
                finishedAt: NOW.toISOString(),
            }),
        );

        await run("--apply", "--json", "--task", "linear:DOT-120");

        const { steps } = JSON.parse(out.join("")) as RunReport;
        expect(steps[0]?.data).toMatchObject({ attempts: [{ id: ID, action: "finalised" }] });
        // The quota gate advanced, so only the task's source keeps the pull out.
        expect(steps.map(({ step }) => step)).toEqual([
            "reconcile",
            "capacity",
            "quota-gate",
            "launch",
        ]);
        expect(events).toEqual(["report", "push", "line"]);
        expect(err).toEqual([PUSHED]);
        expect(await isUnpushed()).toBe(false);
    });

    it("Stopped during the push: the report was printed and the record is there", async () => {
        let seen: unknown;
        const host = await studio({
            ...transition.on,
            push: async () => {
                seen = { events: [...host.events], isUnpushed: await host.isUnpushed() };
                return Promise.resolve({ ok: true });
            },
        });

        await host.run(...transition.argv);

        expect(seen).toEqual({ events: ["report", "push"], isUnpushed: true });
    });

    it("The next write pushes too: the push after the transition carries what persist left", async () => {
        let pushes = 0;
        const { run, err, isUnpushed } = await studio({
            stage: "proposal",
            labels: IN_PROPOSAL,
            push: async () => {
                pushes += 1;
                return Promise.resolve(
                    pushes === 1
                        ? { ok: false, behind: false, error: "authentication failed" }
                        : { ok: true },
                );
            },
        });

        expect(await run("--apply", "--persist", "beads:X-12:proposal:1")).toBe(0);
        expect(await isUnpushed()).toBe(true);
        expect(await run(...transition.argv)).toBe(0);

        expect(pushes).toBe(2);
        expect(err).toEqual([expect.stringContaining("authentication failed"), PUSHED]);
        expect(await isUnpushed()).toBe(false);
    });

    it("Killed between the write and the push: the record is there once the write is made", async () => {
        let isUnpushedByThen = false;
        const host = await studio({
            ...commandOf("a person's pipeline run").on,
            overrides: {
                steps: [
                    writing(async () => {
                        isUnpushedByThen = await host.isUnpushed();
                    }),
                ],
            },
        });

        await host.run("--apply");

        expect(isUnpushedByThen).toBe(true);
    });

    it("says that it pushed while another command's write may be running, and keeps the record", async () => {
        const host = await studio({
            ...commandOf("a person's pipeline run").on,
            overrides: { steps: [writing(async () => noteWriting(host.state, NOW))] },
        });

        expect(await host.run("--apply")).toBe(0);

        expect(host.events).toEqual(["report", "push", "line"]);
        expect(host.err).toEqual([PUSHED]);
        expect(await host.isUnpushed()).toBe(true);
    });

    it("leaves one JSON document on the output with --json", async () => {
        const { run, out, err } = await studio(persist.on);

        await run(...persist.argv, "--json");

        expect(out).toHaveLength(1);
        expect(JSON.parse(out[0]!)).toMatchObject({ schema: "autonomous.persist.v1" });
        expect(err).toEqual([PUSHED]);
    });

    it("is not told when there is no remote", async () => {
        const { run, events, isUnpushed } = await studio({ ...persist.on, hasRemote: false });

        expect(await run(...persist.argv)).toBe(0);

        expect(events).toEqual(["report"]);
        expect(await isUnpushed()).toBe(false);
    });

    it("takes a push that its time limit cut short as failed", async () => {
        const { run, synced } = await studio(persist.on);

        await run(...persist.argv);

        expect(synced).toEqual([{ failOnLateExit: true }]);
    });

    it("leaves the sync of the triage push as it was, without that option", async () => {
        const { run, state, synced } = await studio(persist.on);
        writeFileSync(path.join(state, "triage-unpushed.json"), "{}");

        expect(await run("--apply", "--triage-push")).toBe(0);

        expect(synced).toEqual([undefined]);
    });

    it("has what is left of 9 minutes from the start of the command", async () => {
        let passed = 0;
        const { run, limits } = await studio({
            ...commandOf("a person's pipeline run").on,
            overrides: {
                now: () => new Date(NOW.getTime() + passed),
                steps: [
                    writing(() => {
                        passed = 8 * 60_000;
                    }),
                ],
            },
        });

        await run("--apply");

        expect(limits).toEqual([55_000]);
    });

    it("is not made once the 9 minutes are over, and the record stays", async () => {
        let passed = 0;
        const { run, events, err, isUnpushed } = await studio({
            ...commandOf("a person's pipeline run").on,
            overrides: {
                now: () => new Date(NOW.getTime() + passed),
                steps: [
                    writing(() => {
                        passed = 9 * 60_000;
                    }),
                ],
            },
        });

        expect(await run("--apply")).toBe(0);

        expect(events).toEqual(["report", "line"]);
        expect(err[0]).toContain("the push failed: the time ran out");
        expect(await isUnpushed()).toBe(true);
    });

    it("is made when the mode throws after a write, with the exit code of the failure", async () => {
        const { run, events, err } = await studio({
            ...commandOf("a person's pipeline run").on,
            overrides: {
                steps: [
                    writing(() => {
                        throw new Error("boom");
                    }),
                ],
            },
        });

        expect(await run("--apply")).toBe(1);

        expect(events).toEqual(["line", "push", "line"]);
        expect(err).toEqual(["autonomous run failed: boom", PUSHED]);
    });

    it("changes no exit code when it throws", async () => {
        const { run, err } = await studio({
            ...persist.on,
            overrides: {
                beadsSync: () => {
                    throw new Error("no sync");
                },
            },
        });

        expect(await run(...persist.argv)).toBe(0);

        expect(err).toEqual([expect.stringContaining("the push failed: no sync")]);
    });

    it("leaves the record of unpushed triage answers alone, which a triage answer sets too", async () => {
        const { run, events, state, isUnpushed } = await studio({
            stage: "implement",
            labels: ["work", "implement"],
        });

        expect(await run("--apply", "--answer", "label-triage:beads:X-12:autonomy=AFK")).toBe(0);

        expect(events).toEqual(["report", "push", "line"]);
        expect(await isUnpushed()).toBe(false);
        expect(existsSync(path.join(state, "triage-unpushed.json"))).toBe(true);
    });
});

const heldOnStudio = async (options: Partial<Studio> = {}): Promise<Host> => {
    const host = await studio({
        ...commandOf("a person's pipeline run").on,
        isDispatched: false,
        ...options,
    });
    await dispatchedElsewhere(host.state, {
        task: { source: "beads", id: "X-12", title: "Dispatch" },
        attempt: ID,
    });
    return host;
};

describe("A run started by hand on the loop's machine", () => {
    it("that writes to a task held by another host pushes once at its end and says so", async () => {
        const { run, events, err, isUnpushed } = await heldOnStudio();

        expect(await run("--apply")).toBe(0);

        expect(events).toEqual(["report", "push", "line"]);
        expect(err).toEqual([PUSHED]);
        expect(await isUnpushed()).toBe(false);
    });

    it("keeps the record when that push fails, and says that the host does not see the change", async () => {
        const { run, err, isUnpushed } = await heldOnStudio({
            push: async () =>
                Promise.resolve({ ok: false, behind: false, error: "authentication failed" }),
        });

        expect(await run("--apply")).toBe(0);

        expect(err).toEqual([
            "Beads: the push failed: authentication failed · the task's host does not see this change yet; the next command or iteration pushes again",
        ]);
        expect(await isUnpushed()).toBe(true);
    });
});

describe("The processes that leave the push to the loop", () => {
    it("--host-request: writes, pushes nothing and keeps the record", async () => {
        const { run, calls, events, isUnpushed } = await studio(commandOf("transition").on);
        const request = {
            schema: HOST_REQUEST_SCHEMA,
            op: "transition",
            action: "leave",
            task: { source: "beads", id: "X-12" },
            from: "proposal",
        };

        expect(await run("--host-request", JSON.stringify(request))).toBe(0);

        expect(calls).toContain("beads:removeLabel:X-12:proposal");
        expect(events).toEqual(["report"]);
        expect(await isUnpushed()).toBe(true);
    });

    it("--host-request for the status: finalises a stage, pushes nothing and says it is unpushed", async () => {
        const { run, state, calls, events, out, isUnpushed } = await studio({
            stage: "implement",
            labels: ["work", "AFK", "verify", "taken"],
            // the status answers with the version of the copy it runs from
            overrides: { copyDir: path.join(import.meta.dirname, "..") },
        });
        writeFileSync(
            resultPath(attemptDirectory(state, ID)),
            JSON.stringify({
                schema: RESULT_SCHEMA,
                attempt: ID,
                outcome: "completed",
                summary: "done",
                artifacts: [],
                finishedAt: NOW.toISOString(),
            }),
        );
        const request = {
            schema: HOST_REQUEST_SCHEMA,
            op: "status",
            launches: [DISPATCH.launch],
            askAgainMinutes: 60,
        };

        expect(await run("--host-request", JSON.stringify(request))).toBe(0);

        expect(calls).toContain("beads:removeLabel:X-12:taken");
        expect(JSON.parse(out.join(""))).toMatchObject({
            beads: { state: "in step", unpushed: true },
            launches: [{ attempt: { id: ID, action: "finalised" } }],
        });
        expect(events).toEqual(["report"]);
        expect(await isUnpushed()).toBe(true);
    });

    it("--loop --apply: writes, pushes nothing and keeps the record", async () => {
        const controller = new AbortController();
        const { run, calls, events, isUnpushed } = await studio({
            ...commandOf("a person's pipeline run").on,
            overrides: {
                steps: [writing()],
                stopSignal: () => controller.signal,
                wait: async () => {
                    controller.abort("received SIGTERM");
                    return Promise.resolve();
                },
            },
        });

        expect(await run("--loop", "--apply")).toBe(0);

        expect(calls).toContain("beads:removeLabel:X-12:taken");
        expect(events).not.toContain("push");
        expect(await isUnpushed()).toBe(true);
    });
});
