import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { AttemptRecord } from "../attempts/record.ts";
import { attemptDir, readRecord, recordPath, writeRecord } from "../attempts/state.ts";
import {
    fakeSessions,
    fakeWorkspace,
    record,
    resolverOf,
    tempState as temporaryState,
} from "../attempts/test-fixtures.ts";
import { answerHostRequest } from "../hosts/answer.ts";
import { AT, TASK } from "../hosts/request-fixtures.ts";
import { config, task, trackers, triageContext } from "../label-triage/test-fixtures.ts";
import { main, type MainDeps as MainDependencies } from "../run.ts";
import { taskHost } from "./pointers.ts";
import { ATTEMPT, dispatched, pointersOf } from "./test-fixtures.ts";

const DISCARD = ["--apply", "--discard", "linear:DOT-9"];

let state: string;
let hostState: string;

// The launch made its attempt on `studio`, and its answer never came.
beforeEach(async () => {
    state = temporaryState();
    hostState = temporaryState();
    writeFileSync(join(state, "config.json"), JSON.stringify(config()));
    await dispatched(state, { attempt: null });
});

afterEach(() => {
    rmSync(state, { recursive: true, force: true });
    rmSync(hostState, { recursive: true, force: true });
});

async function onStudio(changes: Partial<AttemptRecord> = {}): Promise<void> {
    return writeRecord(
        hostState,
        record({
            id: ATTEMPT,
            task: { ...TASK, title: "Dispatch" },
            stage: "implement",
            dispatch: { launch: "launch-1", loopMachine: "laptop" },
            ...changes,
        }),
    );
}

const stateThere = async () => (await readRecord(recordPath(attemptDir(hostState, ATTEMPT)))).state;

interface Studio {
    session: "open" | "gone";
    trackerError?: string; // the tracker fails on `studio` with it
}

// A discard given on the loop's machine, which `studio` answers from its own state directory.
async function discardFromHere({ session, trackerError }: Studio): Promise<number> {
    const seen = { status: "idle", busy: false, needsHuman: false, agentSessionId: null };
    const sessions = fakeSessions({
        observe: async () => Promise.resolve({ ok: true, value: { ...seen, state: session } }),
        capture: async () => Promise.resolve({ ok: true, value: "the pane" }),
        remove: async () => Promise.resolve({ ok: true, value: undefined }),
    });
    const base = triageContext({
        config: config(),
        args: { apply: true },
        trackers: trackers(
            [],
            { linear: [task("linear", "DOT-9", ["work", "AFK", "implement", "taken"])] },
            trackerError === undefined ? {} : { linear: { readErrors: { "DOT-9": trackerError } } },
        ),
    });
    const refused = async () => Promise.resolve({ ok: false as const, error: "unused" });
    const io = {
        ...base.io,
        state: hostState,
        sessions: () => resolverOf(sessions),
        workspace: () => fakeWorkspace({}),
    };
    const now = () => new Date(AT);
    const dependencies = {
        now,
        env: {
            AUTONOMOUS_CONFIG: join(state, "config.json"),
            AUTONOMOUS_STATE: state,
            AUTONOMOUS_HOST_RUNNER: "~/src/run.ts",
        },
        stdout: () => {},
        stderr: () => {},
        copyDir: state,
        hostContract: {
            run: async (_label: string, argv: readonly string[]) => {
                const answer = await answerHostRequest(argv.at(-1) ?? "", {
                    ctx: { ...base, io },
                    now,
                    copyDir: hostState,
                    openspecIn: () => refused,
                });
                return { kind: "succeeded", stdout: JSON.stringify(answer), stderr: "" };
            },
        },
        steps: [],
    } as unknown as MainDependencies;
    return main(DISCARD, dependencies);
}

const hostOfTask = async () => taskHost(TASK, [], await pointersOf(state));

const STUDIO = { kind: "host", label: "studio" };

describe("The task's host after a discard of a launch whose answer was lost", () => {
    it("is still the host when the discard needed two goes", async () => {
        await onStudio();

        expect(await discardFromHere({ session: "open", trackerError: "rate limited" })).toBe(3);
        expect(await stateThere()).toBe("started");
        expect(await discardFromHere({ session: "gone" })).toBe(0);
        expect(await stateThere()).toBe("discarded");

        expect(await hostOfTask()).toEqual(STUDIO);
    });

    it("is still the host when the session was gone before the discard", async () => {
        await onStudio();

        expect(await discardFromHere({ session: "gone" })).toBe(0);
        expect(await stateThere()).toBe("discarded");

        expect(await hostOfTask()).toEqual(STUDIO);
    });

    it("is still the host when the discard removed the session in one go", async () => {
        await onStudio();

        expect(await discardFromHere({ session: "open" })).toBe(0);

        expect(await hostOfTask()).toEqual(STUDIO);
    });

    it("is none when the attempt never had a session", async () => {
        await onStudio({ state: "pending", session: null });

        expect(await discardFromHere({ session: "gone" })).toBe(0);
        expect(await stateThere()).toBe("discarded");

        expect(await pointersOf(state)).toMatchObject([{ open: false }]);
        expect(await hostOfTask()).toBeNull();
    });
});
