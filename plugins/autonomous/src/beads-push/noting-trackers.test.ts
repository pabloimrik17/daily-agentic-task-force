import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { launchStepFor } from "../attempts/launch.ts";
import { attemptId, type AttemptRecord, type Dispatch } from "../attempts/record.ts";
import {
    attemptDir as attemptDirectory,
    dispatchPath,
    recordPath,
    writeRecord,
} from "../attempts/state.ts";
import {
    fakeSessions,
    fakeWorkspace,
    record,
    resolverOf,
    tempState as temporaryState,
} from "../attempts/test-fixtures.ts";
import type { Source } from "../config.ts";
import { updatePointer } from "../dispatch/pointers.ts";
import { dispatched } from "../dispatch/test-fixtures.ts";
import { fakeBeadsSync } from "../label-triage/sync-fixtures.ts";
import { config, task, trackers } from "../label-triage/test-fixtures.ts";
import type { Tracker, TrackerResult, Trackers } from "../label-triage/trackers/tracker.ts";
import type { RunContext } from "../runner.ts";
import {
    holdPrerequisites,
    locatedReader,
    selectContext,
    selectWorkspace,
    workTask,
} from "../select/test-fixtures.ts";
import { STAGES } from "../stages/registry.ts";
import { notingTrackers, type NotingTrackers } from "./noting-trackers.ts";
import { pushUnpushed } from "./push.ts";
import { clearUnpushedIf, readUnpushed } from "./record.ts";

const WRITTEN_AT = new Date("2026-01-01T10:00:00.000Z");
const DISPATCH: Dispatch = { launch: "launch-1", loopMachine: "laptop" };

let state: string;
let file: string;

beforeEach(() => {
    vi.setSystemTime(WRITTEN_AT); // the age of a note is measured on one clock
    state = temporaryState();
    file = path.join(state, "beads-unpushed.json");
});

afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    rmSync(state, { recursive: true, force: true });
});

const attempt = async (
    changes: Partial<AttemptRecord> = {},
    source: Source = "beads",
): Promise<string> => {
    const ref = { source, id: source === "beads" ? "X-12" : "DOT-9" };
    const id = attemptId(ref, "implement", 1);
    const made = record({ id, task: { ...ref, title: "A task" }, stage: "implement", ...changes });
    await writeRecord(state, made);
    return attemptDirectory(state, id);
};

interface Noting extends Pick<NotingTrackers, "wrote" | "reader"> {
    factory: NotingTrackers["trackers"];
    calls: string[];
    wrapped: Trackers;
}

const noting = (beads: Partial<Tracker> = {}): Noting => {
    const calls: string[] = [];
    const made: Trackers = trackers(calls, {
        beads: [task("beads", "X-12", []), task("beads", "X-13", [])],
        linear: [task("linear", "DOT-9", [])],
    });
    const inner = { ...made, beads: { ...made.beads, ...beads } };
    const {
        trackers: factory,
        wrote,
        reader,
    } = notingTrackers(
        () => inner,
        state,
        () => WRITTEN_AT,
    );
    return { factory, wrote, reader, calls, wrapped: factory(config()) };
};

type Write = (tracker: Tracker) => Promise<TrackerResult<void>>;

const WRITES: [keyof Tracker, Write][] = [
    ["addLabel", async (t): Promise<TrackerResult<void>> => t.addLabel("X-12", "verify")],
    ["removeLabel", async (t): Promise<TrackerResult<void>> => t.removeLabel("X-12", "taken")],
    ["closeTask", async (t): Promise<TrackerResult<void>> => t.closeTask("X-12")],
    ["cancelTask", async (t): Promise<TrackerResult<void>> => t.cancelTask("X-12", "not needed")],
    [
        "updateDescription",
        async (t): Promise<TrackerResult<void>> => t.updateDescription("X-12", "/description.md"),
    ],
    ["addComment", async (t): Promise<TrackerResult<void>> => t.addComment("X-12", "/comment.md")],
    ["writeState", async (t): Promise<TrackerResult<void>> => t.writeState("X-12", "in_progress")],
];

const ARGUMENTS: Partial<Record<keyof Tracker, string[]>> = {
    addLabel: ["X-12", "verify"],
    removeLabel: ["X-12", "taken"],
    closeTask: ["X-12"],
    cancelTask: ["X-12", "not needed"],
    updateDescription: ["X-12", "/description.md"],
    addComment: ["X-12", "/comment.md"],
    writeState: ["X-12", "in_progress"],
};

const errorOf = (answer: TrackerResult<void>): string | null => (answer.ok ? null : answer.error);

const failureOf = async (write: () => Promise<TrackerResult<void>>): Promise<string | null> => {
    try {
        return errorOf(await write());
    } catch (error) {
        return (error as Error).message;
    }
};

// Another command's push, which read the first note and ended before the write reached Beads.
const pushWithoutIt = async (): Promise<void> => {
    const push = await pushUnpushed(state, fakeBeadsSync([]), () => 60_000);
    expect(push).toMatchObject({ outcome: "pushed" });
};

describe("A write to a Beads task that a loop dispatched here", () => {
    it.each(WRITES)("%s is noted before it is made and again after it", async (method, write) => {
        await attempt({ dispatch: DISPATCH });
        const during: (string | null)[] = [];
        const given: unknown[][] = [];
        const { wrapped, wrote } = noting({
            [method]: async (...values: unknown[]) => {
                given.push(values);
                during.push(await readUnpushed(state));
                return { ok: true, value: undefined };
            },
        });

        expect(wrote()).toBe(false);
        expect(await write(wrapped.beads)).toEqual({ ok: true, value: undefined });

        expect(given).toEqual([ARGUMENTS[method]]);
        expect(during).toEqual([expect.any(String)]);
        expect(await readUnpushed(state)).toEqual(expect.any(String));
        expect(await readUnpushed(state)).not.toBe(during[0]);
        expect(wrote()).toBe(true);
    });

    it("is still recorded when a push that did not carry it cleared the first note", async () => {
        await attempt({ dispatch: DISPATCH });
        const { wrapped } = noting({
            closeTask: async () => {
                await clearUnpushedIf(state, (await readUnpushed(state))!);
                return { ok: true, value: undefined };
            },
        });

        await wrapped.beads.closeTask("X-12");

        expect(await readUnpushed(state)).not.toBeNull();
    });

    it("is still to push when a push that did not carry it ended first and the second note fails", async () => {
        await attempt({ dispatch: DISPATCH });
        const { wrapped } = noting({
            closeTask: async () => {
                await pushWithoutIt();
                chmodSync(state, 0o555);
                return { ok: true, value: undefined };
            },
        });

        try {
            expect(await wrapped.beads.closeTask("X-12")).toEqual({ ok: true, value: undefined });
        } finally {
            chmodSync(state, 0o755);
        }

        expect(await readUnpushed(state)).not.toBeNull();
    });

    it("is still to push when its process is killed after it, and a push that did not carry it ended first", async () => {
        await attempt({ dispatch: DISPATCH });
        let left: string | null = null;
        const { wrapped } = noting({
            closeTask: async () => {
                await pushWithoutIt();
                // The write has reached Beads: what the state directory holds now is what a kill leaves.
                left = await readUnpushed(state);
                return { ok: true, value: undefined };
            },
        });

        await wrapped.beads.closeTask("X-12");

        expect(left).not.toBeNull();
    });

    it.each<[string, Tracker["closeTask"]]>([
        [
            "is refused",
            async (): Promise<TrackerResult<void>> =>
                Promise.resolve({ ok: false, error: "bd close: exit 1" }),
        ],
        [
            "throws",
            async (): Promise<TrackerResult<void>> => Promise.reject(new Error("bd close: exit 1")),
        ],
    ])("is noted again when it %s, and its failure is passed on", async (_, closeTask) => {
        await attempt({ dispatch: DISPATCH });
        let before: string | null = null;
        const { wrapped, wrote } = noting({
            closeTask: async (id) => {
                before = await readUnpushed(state);
                return closeTask(id);
            },
        });

        expect(await failureOf(async () => wrapped.beads.closeTask("X-12"))).toBe(
            "bd close: exit 1",
        );
        expect(await readUnpushed(state)).not.toBe(before);
        expect(wrote()).toBe(true);
    });

    it("is not made when it cannot be noted", async () => {
        await attempt({ dispatch: DISPATCH });
        mkdirSync(file);
        const { wrapped, wrote, calls } = noting();

        expect(await wrapped.beads.addLabel("X-12", "verify")).toEqual({
            ok: false,
            error: expect.stringContaining("not written: ") as string,
        });
        expect(calls).toEqual([]);
        expect(wrote()).toBe(false);
    });

    it("stands when only the second note cannot be made", async () => {
        await attempt({ dispatch: DISPATCH });
        const { wrapped, wrote } = noting({
            closeTask: async () => {
                rmSync(file);
                mkdirSync(file);
                return Promise.resolve({ ok: true, value: undefined });
            },
        });

        expect(await wrapped.beads.closeTask("X-12")).toEqual({ ok: true, value: undefined });
        expect(wrote()).toBe(true);
    });

    it.each(["completed", "discarded"] as const)("counts when its attempt is %s", async (ended) => {
        await attempt({ dispatch: DISPATCH, state: ended });
        const { wrapped, wrote } = noting();

        await wrapped.beads.removeLabel("X-12", "taken");

        expect(wrote()).toBe(true);
    });

    it("is told by every set of trackers made in the process", async () => {
        await attempt({ dispatch: DISPATCH });
        const { factory, wrote } = noting();

        await factory(config()).beads.addLabel("X-12", "verify");
        factory(config());

        expect(wrote()).toBe(true);
    });
});

const HELD = {
    task: { source: "beads", id: "X-12", title: "A task" },
    attempt: "beads:X-12:implement:1",
} as const;

// The pointer of `dispatched` is of 11:00 on 2026-09-23.
const sessionHere = async (at: string): Promise<string> =>
    attempt({ state: "completed", history: [{ state: "started", at }] });

const doesNote = async (id = "X-12"): Promise<boolean> => {
    const { wrapped, wrote } = noting();
    expect(await wrapped.beads.addLabel(id, "verify")).toMatchObject({ ok: true });
    expect(existsSync(file)).toBe(wrote());
    return wrote();
};

describe("A write to a Beads task that this machine's loop dispatched elsewhere", () => {
    it("is noted while its host holds the task, and read there", async () => {
        const { launch } = await dispatched(state, { ...HELD, state: "completed" });
        await updatePointer(state, launch, { open: false });
        const { wrapped, wrote, reader, calls } = noting();

        await wrapped.beads.removeLabel("X-12", "triage-me");

        expect(calls).toEqual(["beads:removeLabel:X-12:triage-me"]);
        expect(await readUnpushed(state)).toEqual(expect.any(String));
        expect(wrote()).toBe(true);
        expect(reader()).toBe("the task's host");
    });

    it("is noted while the launch there is not settled", async () => {
        await dispatched(state, { ...HELD, attempt: null });

        expect(await doesNote()).toBe(true);
    });

    it("is not noted when that launch gave the host no session", async () => {
        const { launch } = await dispatched(state, { ...HELD, attempt: null });
        await updatePointer(state, launch, { open: false });

        expect(await doesNote()).toBe(false);
    });

    it.each([
        [
            "is not noted when a later session of the task was here",
            "2026-09-24T11:00:00.000Z",
            false,
        ],
        ["is noted when the session here came before", "2026-09-22T11:00:00.000Z", true],
    ])("%s", async (_, at, expected) => {
        const { launch } = await dispatched(state, { ...HELD, state: "completed" });
        await updatePointer(state, launch, { open: false });
        await sessionHere(at);

        expect(await doesNote()).toBe(expected);
    });

    it("is not noted for another Beads task", async () => {
        await dispatched(state, HELD);

        expect(await doesNote("X-13")).toBe(false);
    });

    it("is made and noted when a pointer cannot be read, which may be the one of the task", async () => {
        await dispatched(state, HELD);
        writeFileSync(path.join(state, "dispatched", "launch-1.json"), "{");

        expect(await doesNote("X-13")).toBe(true);
    });

    it("is read by the loop that dispatched the task here, when one did", async () => {
        await attempt({ dispatch: DISPATCH });
        const { wrapped, reader } = noting();

        await wrapped.beads.addLabel("X-12", "verify");

        expect(reader()).toBe("the loop");
    });
});

describe("A write that no loop waits for", () => {
    it("Launched by hand on the host: is made and not noted", async () => {
        await attempt();
        const { wrapped, wrote, calls } = noting();

        await wrapped.beads.addLabel("X-12", "verify");

        expect(calls).toEqual(["beads:addLabel:X-12:verify"]);
        expect(existsSync(file)).toBe(false);
        expect(wrote()).toBe(false);
    });

    it("Task of another source: is made and not noted", async () => {
        await attempt({ dispatch: DISPATCH }, "linear");
        const { wrapped, wrote, calls } = noting();

        await wrapped.linear.addLabel("DOT-9", "verify");

        expect(calls).toEqual(["linear:addLabel:DOT-9:verify"]);
        expect(existsSync(file)).toBe(false);
        expect(wrote()).toBe(false);
    });

    it("is not noted for a Beads task other than the dispatched one, nor for a read", async () => {
        await attempt({ dispatch: DISPATCH });
        const { wrapped, wrote } = noting();

        await wrapped.beads.addLabel("X-13", "verify");
        await wrapped.beads.readTask("X-12");

        expect(existsSync(file)).toBe(false);
        expect(wrote()).toBe(false);
    });
});

describe("A record that cannot be read", () => {
    it.each([
        ["counts as dispatched with a dispatch file beside it", DISPATCH, true],
        ["does not without one", undefined, false],
    ])("%s", async (_, dispatch, isNoted) => {
        const directory = await attempt(dispatch === undefined ? {} : { dispatch });
        writeFileSync(recordPath(directory), "{");
        const { wrapped, wrote } = noting();

        expect(await wrapped.beads.addLabel("X-12", "verify")).toMatchObject({ ok: true });

        expect(wrote()).toBe(isNoted);
        expect(existsSync(file)).toBe(isNoted);
    });

    it("says nothing when a launch stopped before it wrote one", async () => {
        const directory = await attempt({ dispatch: DISPATCH });
        rmSync(recordPath(directory));
        expect(existsSync(dispatchPath(directory))).toBe(true);
        const { wrapped, wrote } = noting();

        await wrapped.beads.addLabel("X-12", "verify");

        expect(wrote()).toBe(false);
    });
});

describe("A launch that another machine's loop asked for", () => {
    it("has its first `taken` noted, its attempt being dispatched by then", async () => {
        const machine = selectWorkspace();
        try {
            holdPrerequisites();
            vi.spyOn(STAGES.get("implement")!, "prompt").mockReturnValue("the prompt");
            const calls: string[] = [];
            const noted: [string, boolean][] = [];
            const unpushed = path.join(machine.state, "beads-unpushed.json");
            const tasks = [workTask("beads", "X-12", ["personal", "AFK", "implement"])];
            const made = trackers(calls, { beads: tasks });
            const inner: Tracker = {
                ...made.beads,
                addLabel: async (id, label) => {
                    noted.push([label, existsSync(unpushed)]);
                    return made.beads.addLabel(id, label);
                },
            };
            const { trackers: factory, wrote } = notingTrackers(
                () => ({ ...made, beads: inner }),
                machine.state,
                () => WRITTEN_AT,
            );
            const base = selectContext({
                calls,
                readers: [locatedReader("beads", tasks, calls)],
                workspace: machine,
                config: { ...config(), workspace: { root: machine.root } },
                args: { apply: true },
            });
            const succeed =
                <T>(value: T): (() => Promise<{ ok: true; value: T }>) =>
                async () =>
                    Promise.resolve({ ok: true as const, value });
            const noModel = async (): Promise<{ ok: false; error: string }> =>
                Promise.resolve({ ok: false as const, error: "no model" });
            const sessions = fakeSessions({
                placement: succeed("Repo"),
                create: succeed({ id: "session-1", group: "Repo" }),
                start: succeed(undefined),
            });
            const prepare = succeed({ path: path.join(machine.root, "wt"), created: true });
            const ctx: RunContext = {
                ...base,
                io: {
                    ...base.io,
                    trackers: factory,
                    sessions: () => resolverOf(sessions),
                    workspace: () => fakeWorkspace({ prepare }),
                    naming: noModel,
                    advice: noModel,
                },
            };
            const unit = { task: { source: "beads", id: "X-12" }, stage: "implement" } as const;

            const launched = await launchStepFor(DISPATCH, unit).run(ctx);

            expect(launched.reasons[0]).toContain("launched beads:X-12:implement:1");
            expect(noted[0]).toEqual(["taken", true]);
            expect(wrote()).toBe(true);
            expect(readFileSync(unpushed, "utf8")).toContain("autonomous.beads-unpushed.v1");
        } finally {
            await machine.remove();
        }
    });
});
