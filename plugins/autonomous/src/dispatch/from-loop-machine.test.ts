import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { DiscardReport } from "../attempts/discard.ts";
import { acquireLock } from "../attempts/lock.ts";
import type { AttemptId } from "../attempts/record.ts";
import { attemptDir, readRecord, recordPath, writeRecord } from "../attempts/state.ts";
import {
    fakeSessions,
    fakeWorkspace,
    lockClock,
    record,
    resolverOf,
    tempState as temporaryState,
} from "../attempts/test-fixtures.ts";
import type { Exec } from "../exec.ts";
import { answerHostRequest } from "../hosts/answer.ts";
import type { HostContract, HostRunResult } from "../hosts/contract.ts";
import type { PushReport } from "../hosts/request-beads.ts";
import { HOST_REQUEST_SCHEMA, type HostRequest } from "../hosts/request.ts";
import { answers, AT, ATTEMPT, LEFT, NOTHING_UNPUSHED, TASK } from "../hosts/request-fixtures.ts";
import { config, task, trackers } from "../label-triage/test-fixtures.ts";
import { main, type MainDeps as MainDependencies } from "../run.ts";
import { selectContext } from "../select/test-fixtures.ts";
import type { GuardTools } from "../transition/guards.ts";
import { PULL_REQUEST, stateInReview, workTools } from "../transition/test-fixtures.ts";
import { createPointer, readPointers, updatePointer, type Pointer } from "./pointers.ts";
import { pushAnswer } from "./test-fixtures.ts";

const NOW = new Date("2026-10-18T12:00:00.000Z");
const STUDIO_LAUNCH = "0b7f4a1e-2c1d-4f0a-9a57-1f6f0d3c9b10";

let state: string;

beforeEach(() => {
    state = temporaryState();
    writeFileSync(join(state, "config.json"), JSON.stringify(config()));
});

afterEach(() => {
    rmSync(state, { recursive: true, force: true });
});

const succeeded = (answer: object): HostRunResult => ({
    kind: "succeeded",
    stdout: JSON.stringify(answer),
    stderr: "",
});
// The request never left.
const NO_CONNECTION: HostRunResult = {
    kind: "unreachable",
    reason: "studio: no Rex server",
    started: false,
};

// The loop's machine, whose other hosts reply with `reply`. Each request they get is recorded.
function machine(
    reply: (request: HostRequest) => HostRunResult | Promise<HostRunResult> = () => NO_CONNECTION,
    labels: string[] = ["work", "HITL", "implement"],
    clock?: ReturnType<typeof lockClock>,
    overrides: Partial<MainDependencies> = {},
) {
    const asked: { label: string; request: HostRequest }[] = [];
    const limits: number[] = [];
    const out: string[] = [];
    const err: string[] = [];
    const writes: string[] = [];
    const signals: number[] = [];
    const hostContract: Partial<HostContract> = {
        run: async (label, argv, limitMs) => {
            const request = JSON.parse(argv.at(-1) ?? "") as HostRequest;
            asked.push({ label, request });
            limits.push(limitMs);
            return Promise.resolve(reply(request));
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
    const refused = async () => Promise.resolve({ ok: false, error: "unused" });
    const dependencies = {
        now: () => NOW,
        env: {
            AUTONOMOUS_CONFIG: join(state, "config.json"),
            AUTONOMOUS_STATE: state,
            AUTONOMOUS_HOST_RUNNER: "~/src/run.ts",
            HOME: join(state, "home"),
        },
        trackers: () => trackers(writes, { linear: [task("linear", "DOT-9", labels)] }),
        sessions: () => resolverOf(sessions),
        workspace: () => fakeWorkspace({}),
        work: () => ({}),
        pullRequests: () => ({ find: refused }),
        git: refused,
        openspecIn: () => refused,
        plannotatorIn: () => refused,
        stdout: (text: string) => out.push(text),
        stderr: (text: string) => err.push(text),
        // The loop ends at the first look after its signal.
        wait: async () => {
            rmSync(join(state, "loop.lock"), { force: true });
            return Promise.resolve();
        },
        signalLoop: (pid: number) => signals.push(pid),
        copyDir: state,
        hostContract,
        steps: [],
        ...(clock !== undefined && { now: clock.now, wait: clock.wait }),
        ...overrides,
    } as unknown as MainDependencies;
    return {
        run: async (...argv: string[]) => main(argv, dependencies),
        asked,
        limits,
        out,
        err,
        writes,
        signals,
    };
}

interface Dispatched {
    stage?: "grill-me" | "implement" | "qa";
    attemptKnown?: boolean;
    open?: boolean;
}

// The pointer to the task's attempt on `studio`, which had its session.
async function dispatched(changes: Dispatched = {}): Promise<void> {
    const { stage = "implement", attemptKnown = true, open = true } = changes;
    await createPointer(
        state,
        { host: "studio", task: { ...TASK, title: "Dispatch" }, stage },
        { newId: () => STUDIO_LAUNCH, now: () => new Date(AT) },
    );
    if (attemptKnown) {
        const attempt: AttemptId = `linear:DOT-9:${stage}:1`;
        await updatePointer(state, STUDIO_LAUNCH, { attempt, session: true, state: "started" });
    }
    if (!open) {
        await updatePointer(state, STUDIO_LAUNCH, { state: "completed", open: false });
    }
}

async function pointer(): Promise<Pointer | undefined> {
    const read = await readPointers(state);
    if (!read.ok) {
        throw new Error(read.error);
    }
    return read.value[0];
}

// An attempt of the task on the loop's machine.
async function local(stage: "implement" | "verify", changes: Parameters<typeof record>[0] = {}) {
    const id: AttemptId = `linear:DOT-9:${stage}:1`;
    return writeRecord(
        state,
        record({ id, task: { ...TASK, title: "Dispatch" }, stage, ...changes }),
    );
}

function storedState(id: AttemptId): string {
    const text = readFileSync(recordPath(attemptDir(state, id)), "utf8");
    return (JSON.parse(text) as { state: string }).state;
}

function discarded(changes: Partial<DiscardReport> = {}) {
    const report: DiscardReport = {
        schema: "autonomous.discard.v1",
        startedAt: AT,
        outcome: "advance",
        attempt: ATTEMPT,
        task: TASK,
        found: [],
        removed: { session: true, taken: true, workspace: false },
        reasons: ["session s1 removed", `attempt ${ATTEMPT} discarded`],
        notes: [],
        ...changes,
    };
    return {
        ...answers,
        ...NOTHING_UNPUSHED,
        op: "discard",
        outcome: "reported",
        session: true,
        report,
    };
}

const documentOf = (text = "") => JSON.parse(text) as Record<string, unknown>;

const DISCARD = ["--apply", "--discard", ATTEMPT];

describe("Discarding a dispatched attempt", () => {
    it("Discard by attempt", async () => {
        await dispatched();
        const { run, asked, out, writes } = machine(() => succeeded(discarded()));

        expect(await run(...DISCARD)).toBe(0);

        const request = {
            schema: HOST_REQUEST_SCHEMA,
            op: "discard",
            launch: STUDIO_LAUNCH,
            releaseWorkspace: false,
        };
        expect(asked).toEqual([{ label: "studio", request }]);
        expect(out[0]?.split("\n")).toEqual([
            `autonomous discard — started ${AT}`,
            "host: studio",
            "outcome: advance",
            `attempt: ${ATTEMPT}`,
            "task: linear:DOT-9",
            "removed: session yes, taken yes, workspace no",
            "reasons:",
            "  session s1 removed",
            `  attempt ${ATTEMPT} discarded`,
        ]);
        expect(await pointer()).toMatchObject({ open: false, state: "discarded", session: true });
        expect(writes).toEqual([]);
        expect(readdirSync(state)).not.toContain("run.lock");
    });

    it("Discard during an iteration: waits for this machine's run lock, then asks the host", async () => {
        await dispatched();
        const lock = await acquireLock(state);
        if (!lock.ok) {
            throw new Error(lock.error);
        }
        let freed: Promise<void> | undefined;
        const clock = lockClock(NOW, (elapsed) => {
            expect(asked).toEqual([]);
            if (elapsed === 240_000) {
                freed = lock.release();
            }
        });
        const { run, asked } = machine(() => NO_CONNECTION, undefined, clock);
        expect(await run("--apply", "--discard", ATTEMPT)).toBe(3);
        await freed;
        expect(asked).toMatchObject([{ label: "studio", request: { op: "discard" } }]);
    });

    it("Discard refused: asks no host when this machine's run lock is still held after the wait", async () => {
        await dispatched();
        const lock = await acquireLock(state);
        if (!lock.ok) {
            throw new Error(lock.error);
        }
        const { run, asked, out } = machine(undefined, undefined, lockClock(NOW));
        expect(await run("--apply", "--discard", ATTEMPT)).toBe(3);
        await lock.release();
        expect(asked).toEqual([]);
        expect(out[0]).toContain("another run holds");
    });

    it("Host unreachable", async () => {
        await dispatched();
        const before = await pointer();
        const { run, out } = machine();

        expect(await run(...DISCARD, "--json")).toBe(3);

        expect(documentOf(out[0])).toMatchObject({
            schema: "autonomous.discard.v1",
            outcome: "not-evaluable",
            attempt: ATTEMPT,
            reasons: ["studio could not be reached", "studio: no connection: no Rex server"],
            host: "studio",
        });
        expect(await pointer()).toEqual(before);
    });

    it.each<[string, object, string]>([
        [
            "is busy",
            { ...answers, ...NOTHING_UNPUSHED, op: "discard", outcome: "busy" },
            "studio is busy: another run holds its run lock",
        ],
        [
            "fails",
            { ...answers, op: "discard", ok: false, reason: "no attempts folder" },
            "studio: no attempts folder",
        ],
        [
            "could not discard it",
            discarded({ outcome: "not-evaluable", reasons: ["removing session s1 failed"] }),
            "removing session s1 failed",
        ],
        [
            "answers with another schema",
            { schema: "autonomous.host-answer.v1" },
            "studio answers with autonomous.host-answer.v1",
        ],
    ])("exits 3 and leaves the pointer as it was when the host %s", async (_, answer, reason) => {
        await dispatched();
        const before = await pointer();
        const { run, out } = machine(() => succeeded(answer));

        expect(await run(...DISCARD)).toBe(3);

        expect(out[0]).toContain("host: studio");
        expect(out[0]).toContain(reason);
        expect(await pointer()).toEqual(before);
    });

    it.each([
        ["already discarded", `attempt ${ATTEMPT} is already discarded`],
        ["finished", `attempt ${ATTEMPT} is completed; nothing to discard`],
        ["never made", `attempt of launch ${STUDIO_LAUNCH} not found`],
    ])("says the host has no such open attempt when it was %s there", async (_, reason) => {
        await dispatched();
        const before = await pointer();
        const none = { session: false, taken: false, workspace: false };
        const answer = discarded({
            outcome: "not-evaluable",
            attempt: null,
            task: null,
            removed: none,
            reasons: [reason],
        });
        const { run, out } = machine(() => succeeded(answer));

        expect(await run(...DISCARD)).toBe(3);

        expect(out[0]).toContain(reason);
        expect(out[0]).toContain("studio has no such open attempt");
        expect(await pointer()).toEqual(before);
    });

    it("sends --release-workspace, for a task whose attempt is not known yet", async () => {
        await dispatched({ attemptKnown: false });
        const { run, asked, out } = machine(() => succeeded(discarded()));

        const argv = ["--apply", "--discard", "linear:DOT-9", "--release-workspace", "--json"];
        expect(await run(...argv)).toBe(0);

        expect(asked[0]?.request).toMatchObject({ launch: STUDIO_LAUNCH, releaseWorkspace: true });
        expect(documentOf(out[0])).toEqual({ ...discarded().report, host: "studio" });
        expect(await pointer()).toMatchObject({ attempt: ATTEMPT, session: true, open: false });
    });

    it("tells the host's configuration error on the error output", async () => {
        await dispatched();
        const failure = { path: "/c.json", error: "bad configuration" };
        const answer = discarded({ outcome: "not-evaluable", config: failure });
        const { run, err } = machine(() => succeeded(answer));

        expect(await run(...DISCARD)).toBe(3);

        expect(err).toEqual(["studio: bad configuration"]);
    });

    it("notes a pointer that could not be closed", async () => {
        await dispatched();
        const other = discarded({ attempt: "linear:DOT-9:verify:1" });
        const { run, out } = machine(() => succeeded(other));

        expect(await run(...DISCARD)).toBe(0);

        expect(out[0]).toContain("the pointer to the attempt is still open");
        expect(await pointer()).toMatchObject({ open: true });
    });

    it("asks no host while a pointer cannot be read", async () => {
        await dispatched();
        writeFileSync(join(state, "dispatched", "broken.json"), "{");
        const { run, asked, out } = machine();

        expect(await run(...DISCARD)).toBe(3);

        expect(asked).toEqual([]);
        expect(out[0]).toContain("dispatched pointer broken.json");
    });

    it("discards here, asking no host, when no pointer of the task is open", async () => {
        await dispatched({ open: false });
        await local("verify");
        const { run, asked } = machine();

        expect(await run("--apply", "--discard", "linear:DOT-9")).toBe(0);

        expect(asked).toEqual([]);
        expect(storedState("linear:DOT-9:verify:1")).toBe("discarded");
    });
});

describe("Discard mode", () => {
    it("Attempt on another host, with an ended one of the same id here", async () => {
        await dispatched();
        await local("implement", { state: "aborted" });
        const { run, asked } = machine(() => succeeded(discarded()));

        expect(await run(...DISCARD)).toBe(0);

        expect(asked).toHaveLength(1);
        expect(storedState(ATTEMPT)).toBe("aborted");
        expect(await pointer()).toMatchObject({ open: false });
    });
});

describe("Discard by task id", () => {
    it.each<[string, "implement" | "verify", string]>([
        ["One attempt here and one on another host", "verify", "linear:DOT-9"],
        ["The same attempt id here and on another host", "implement", ATTEMPT],
    ])("%s", async (_, stage, reference) => {
        await dispatched();
        await local(stage);
        const here: AttemptId = `linear:DOT-9:${stage}:1`;
        const { run, asked, out, writes } = machine();

        expect(await run("--apply", "--discard", reference, "--json")).toBe(3);

        expect(asked).toEqual([]);
        expect(writes).toEqual([]);
        const places = `${here} on this machine, ${ATTEMPT} on studio`;
        expect(documentOf(out[0])).toMatchObject({
            found: [here, ATTEMPT],
            reasons: [`2 open attempts of ${reference}: ${places}`],
        });
        expect(storedState(here)).toBe("started");
        expect(await pointer()).toMatchObject({ open: true });
    });
});

const QUESTION = "transition:linear:DOT-9";
const TRANSITION = ["--apply", "--transition", "linear:DOT-9"];
const APPROVE = ["--apply", "--answer", `${QUESTION}=external-review`];

function answered(status: "applied" | "rejected", detail: string) {
    const report = {
        schema: "autonomous.answers.v1",
        startedAt: AT,
        outcome: status === "applied" ? "advance" : "not-evaluable",
        answers: [{ id: QUESTION, labels: ["external-review"], status, detail }],
    };
    return { ...answers, ...NOTHING_UNPUSHED, op: "transition", action: "answer", report };
}

describe("Transition of a task on another host", () => {
    it("Leaving QA from the loop's machine", async () => {
        await dispatched({ stage: "qa", open: false });
        const { run, asked, out, writes } = machine((request) => {
            const isApproving = request.op === "transition" && request.action === "answer";
            return succeeded(isApproving ? answered("applied", "qa → external-review") : LEFT);
        });

        expect(await run(...TRANSITION, "--from", "qa")).toBe(0);

        const lines = out[0]?.split("\n") ?? [];
        expect(lines.slice(0, 3)).toEqual([
            `autonomous transition — started ${AT}`,
            "host: studio",
            "outcome: advance",
        ]);
        expect(lines.at(-1)).toContain("Approve it?");

        expect(await run(...APPROVE)).toBe(0);

        expect(out[1]).toContain("applied");
        expect(out[1]).toContain("studio: qa → external-review");
        const asks = { schema: HOST_REQUEST_SCHEMA, op: "transition" };
        const answer = { id: QUESTION, values: ["external-review"] };
        expect(asked).toEqual([
            { label: "studio", request: { ...asks, action: "leave", task: TASK, from: "qa" } },
            { label: "studio", request: { ...asks, action: "answer", answer } },
        ]);
        expect(writes).toEqual([]);
    });

    it("changes nothing and exits 3 when the host does not answer", async () => {
        await dispatched();
        const { run, out, writes } = machine();

        expect(await run(...TRANSITION, "--json")).toBe(3);
        expect(await run(...APPROVE, "--json")).toBe(3);

        const reasons = ["studio could not be reached", "studio: no connection: no Rex server"];
        expect(documentOf(out[0])).toMatchObject({
            schema: "autonomous.transition.v1",
            applied: false,
            reasons,
            host: "studio",
        });
        expect(documentOf(out[1])).toMatchObject({
            answers: [{ id: QUESTION, status: "failed", detail: reasons.join("; ") }],
        });
        expect(writes).toEqual([]);
    });

    it("exits 3 when the host rejects the answer", async () => {
        await dispatched();
        const { run, out } = machine(() => succeeded(answered("rejected", "qa is not finished")));

        expect(await run(...APPROVE)).toBe(3);

        expect(out[0]).toContain("rejected");
        expect(out[0]).toContain("studio: qa is not finished");
    });

    it("fails the answer with the host's configuration error", async () => {
        await dispatched();
        const { report, ...rest } = answered("rejected", "");
        const failure = { path: "/c.json", error: "bad configuration" };
        const answer = { ...rest, report: { ...report, answers: [], config: failure } };
        const { run, out } = machine(() => succeeded(answer));

        expect(await run(...APPROVE)).toBe(3);

        expect(out[0]).toContain("studio: bad configuration");
    });

    it("runs here, asking no host, when the task's latest attempt is here", async () => {
        await dispatched({ open: false });
        await local("verify");
        const { run, asked, out } = machine(undefined, ["work", "HITL", "grill-me"]);

        expect(await run(...TRANSITION)).toBe(0);
        await run("--apply", "--answer", `${QUESTION}=AFK`);

        expect(asked).toEqual([]);
        expect(out[0]).not.toContain("host:");
        expect(out[1]).toContain(QUESTION);
        expect(out[1]).not.toContain("studio");
    });
});

const PUSHED: PushReport = { outcome: "pushed" };

// A host whose answer to anything but a push says that it has Beads writes to push.
const unpushed =
    (answer: object, push: PushReport | HostRunResult = PUSHED) =>
    ({ op }: HostRequest): HostRunResult => {
        if (op !== "push") {
            return succeeded({ ...answer, beads: { unpushed: true } });
        }
        return "kind" in push ? push : succeeded(pushAnswer(push));
    };

const TIMED_OUT: HostRunResult = { kind: "timed-out", reason: "studio: run sh did not end" };

describe("The machine that asked requests the push, after a person's command", () => {
    const REFUSED = { outcome: "failed", reason: "authentication failed" } as const;

    it("Discard from the loop's machine: one push, told after the host", async () => {
        await dispatched();
        const { run, asked, out } = machine(unpushed(discarded()));

        expect(await run(...DISCARD)).toBe(0);

        expect(asked).toMatchObject([
            { label: "studio", request: { op: "discard" } },
            { label: "studio", request: { schema: HOST_REQUEST_SCHEMA, op: "push" } },
        ]);
        expect(out).toHaveLength(1);
        expect(out[0]?.split("\n").slice(1, 4)).toEqual([
            "host: studio",
            "Beads push: pushed",
            "outcome: advance",
        ]);
        expect(await pointer()).toMatchObject({ open: false, state: "discarded" });
    });

    it("closes the pointer before it asks for the push", async () => {
        await dispatched();
        const open: (boolean | undefined)[] = [];
        const reply = unpushed(discarded());
        const { run } = machine(async (request) => {
            const now = await pointer();
            open.push(now?.open);
            return reply(request);
        });

        await run(...DISCARD);

        expect(open).toEqual([true, false]);
    });

    it("a discard asks for the push once this machine's run lock is free", async () => {
        await dispatched();
        const held: [string, boolean][] = [];
        const reply = unpushed(discarded());
        const { run, out } = machine((request) => {
            held.push([request.op, existsSync(join(state, "run.lock"))]);
            expect(out).toEqual([]);
            return reply(request);
        });

        expect(await run(...DISCARD)).toBe(0);

        expect(held).toEqual([
            ["discard", true],
            ["push", false],
        ]);
        expect(out[0]).toContain("Beads push: pushed");
    });

    it.each<[string, PushReport | HostRunResult, string]>([
        ["fails there", REFUSED, "authentication failed"],
        ["gets no answer", TIMED_OUT, "no answer within 300 s"],
    ])("a push that %s changes neither the outcome nor the exit code", async (_, push, reason) => {
        await dispatched();
        const { run, out } = machine(unpushed(discarded(), push));

        expect(await run(...DISCARD, "--json")).toBe(0);

        expect(documentOf(out[0])).toEqual({
            ...discarded().report,
            host: "studio",
            push: { outcome: "failed", reason },
        });
    });

    it("a transition is followed by one push, and its question stays on the last line", async () => {
        await dispatched({ stage: "qa", open: false });
        const { run, asked, out } = machine(unpushed(LEFT, REFUSED));

        expect(await run(...TRANSITION)).toBe(0);
        expect(await run(...TRANSITION, "--json")).toBe(0);

        expect(asked.map(({ request }) => request.op)).toEqual([
            "transition",
            "push",
            "transition",
            "push",
        ]);
        const lines = out[0]?.split("\n") ?? [];
        expect(lines[2]).toBe("Beads push: failed: authentication failed");
        expect(lines.at(-1)).toContain("Approve it?");
        expect(documentOf(out[1])).toMatchObject({ host: "studio", push: REFUSED });
    });

    it("so is the answer to its question, whose record says what became of it", async () => {
        await dispatched({ stage: "qa", open: false });
        const applied = answered("applied", "qa → external-review");
        const { run, asked, out } = machine(unpushed(applied));
        const failing = machine(unpushed(applied, REFUSED));

        expect(await run(...APPROVE)).toBe(0);
        expect(await failing.run(...APPROVE, "--json")).toBe(0);

        expect(asked.map(({ request }) => request.op)).toEqual(["transition", "push"]);
        expect(out[0]).toContain("studio: qa → external-review; Beads push: pushed");
        expect(documentOf(failing.out[0])).toMatchObject({
            outcome: "advance",
            answers: [
                {
                    status: "applied",
                    detail: "studio: qa → external-review; Beads push: failed: authentication failed",
                },
            ],
        });
    });

    it("two answers carried out on one host are followed by one push", async () => {
        const { run, asked, out } = machine((request) => {
            const { report, ...rest } = answered("applied", "moved");
            const id = "answer" in request ? request.answer.id : "";
            const told = report.answers.map((each) => ({ ...each, id }));
            return unpushed({ ...rest, report: { ...report, answers: told } })(request);
        });

        const first = "transition:linear:DOT-9:studio=AFK";
        const second = "transition:linear:DOT-10:Studio=AFK";
        expect(await run("--apply", "--answer", first, "--answer", second)).toBe(0);

        expect(asked.map(({ request }) => request.op)).toEqual([
            "transition",
            "transition",
            "push",
        ]);
        expect(out[0]?.match(/Beads push: pushed/g)).toHaveLength(2);
    });

    it.each<[string, string[], object]>([
        ["a discard", DISCARD, discarded()],
        ["a transition", TRANSITION, LEFT],
        ["an answer", APPROVE, answered("applied", "moved")],
    ])("sends none after %s that leaves nothing to push", async (_, argv, answer) => {
        await dispatched();
        const { run, asked, out } = machine(() => succeeded(answer));

        expect(await run(...argv)).toBe(0);

        expect(asked).toHaveLength(1);
        expect(out[0]).not.toContain("Beads push");
    });

    it("sends none after an answer that is lost", async () => {
        await dispatched();
        const { run, asked } = machine(() => TIMED_OUT);

        expect(await run(...DISCARD)).toBe(3);

        expect(asked).toHaveLength(1);
    });
});

// The host takes `seconds` to carry out the command, and the push is left unanswered.
const taking = (seconds: number, answer: object): ReturnType<typeof machine> => {
    const clock = lockClock(NOW);
    const reply = unpushed(answer, TIMED_OUT);
    return machine(
        (request) => {
            clock.passTo(seconds * 1000);
            return reply(request);
        },
        undefined,
        clock,
    );
};
// The call itself counts from the real clock, which goes on between the two.
const expectAbout = (limitMs: number | undefined, seconds: number): void => {
    expect(limitMs).toBeLessThanOrEqual(seconds * 1000);
    expect(limitMs).toBeGreaterThan((seconds - 5) * 1000);
};

describe("The time a person's command leaves for the push", () => {
    const COMMANDS: [string, string[], object][] = [
        ["a discard", DISCARD, discarded()],
        ["a transition", TRANSITION, LEFT],
        ["an answer", APPROVE, answered("applied", "moved")],
    ];

    it.each(COMMANDS)("%s with more than 5 minutes left gives it 5", async (_, argv, answer) => {
        await dispatched();
        const { run, limits } = taking(60, answer);
        await run(...argv);
        expect(limits).toHaveLength(2);
        expectAbout(limits[1], 300);
    });

    it.each(COMMANDS)("%s gives it what is left of its 9 minutes", async (_, argv, answer) => {
        await dispatched();
        const { run, limits, out } = taking(440, answer);
        expect(await run(...argv)).toBe(0);
        expectAbout(limits[1], 100);
        expect(out[0]).toContain("Beads push: failed: no answer within 100 s");
    });

    it.each(COMMANDS)("%s with none left sends no push and says so", async (_, argv, answer) => {
        await dispatched();
        const { run, asked, out } = taking(540, answer);
        expect(await run(...argv)).toBe(0);
        expect(asked).toHaveLength(1);
        expect(out[0]).toContain(
            "Beads push: not sent: this command has no time left, and the loop's next iteration asks for it",
        );
    });
});

const sleep = async (ms: number): Promise<void> =>
    new Promise((resolve) => {
        setTimeout(resolve, ms);
    });

describe("The time a person's command leaves for the push, with no runner known", () => {
    const LIMIT_MS = 9 * 60_000;
    const CLAUDE_MS = 120_000; // the shared limit of a `claude` call

    beforeEach(() => {
        vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"], now: NOW });
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    // `claude plugin list` answers at once until the host has carried out the command, and then
    // runs to its limit. When the report was printed, in milliseconds from the command's start.
    const printedAfter = async (
        argv: string[],
        answer: object,
        hostMs: number,
    ): Promise<number> => {
        let isSlow = false;
        let sleeping = 0;
        let printedAt: number | undefined;
        const listing =
            (limitMs: number): Exec =>
            async () => {
                if (!isSlow) {
                    const own = { id: "autonomous@market", version: "3.9.0", scope: "user" };
                    return { ok: true, stdout: JSON.stringify([{ ...own, installPath: state }]) };
                }
                sleeping += 1;
                await sleep(Math.min(limitMs, CLAUDE_MS));
                sleeping -= 1;
                return { ok: false, error: "claude timed out" };
            };
        const reply = unpushed(answer, TIMED_OUT);
        const { run, asked } = machine(
            (request) => {
                if (request.op !== "push") {
                    vi.setSystemTime(Date.now() + hostMs);
                    isSlow = true;
                }
                return reply(request);
            },
            undefined,
            undefined,
            {
                now: () => new Date(),
                env: {
                    AUTONOMOUS_CONFIG: join(state, "config.json"),
                    AUTONOMOUS_STATE: state,
                    HOME: join(state, "home"),
                },
                claude: listing(CLAUDE_MS),
                claudeWithin: listing,
                stdout: () => {
                    printedAt ??= Date.now() - NOW.getTime();
                },
            },
        );
        const ended = { isOver: false };
        const runToEnd = async (): Promise<number> => {
            try {
                return await run(...argv);
            } finally {
                ended.isOver = true;
            }
        };
        const running = runToEnd();
        while (!ended.isOver) {
            // The command's file calls are real, and run between the steps of the fake clock.
            await new Promise((resolve) => {
                setImmediate(resolve);
            });
            await vi.advanceTimersByTimeAsync(sleeping > 0 ? 1000 : 0);
        }
        expect(await running).toBe(0);
        expect(asked[0]?.request.op).not.toBe("push");
        return printedAt ?? NaN;
    };

    // Up to 5 minutes for this machine's run lock and 3 for the host come before the push.
    it("a discard prints its report within its 9 minutes when finding the runner is slow", async () => {
        await dispatched();
        const printedAt = await printedAfter(DISCARD, discarded(), 480_000);
        expect(printedAt).toBeLessThanOrEqual(LIMIT_MS);
    });
});

describe("The limit of finding the runner for the push", () => {
    it.each([
        ["the one of any claude call with more time left", 60, 120_000],
        ["what is left of the 9 minutes with less", 480, 60_000],
    ])("is %s, and the command's own request keeps its own", async (_, seconds, limitMs) => {
        await dispatched();
        const clock = lockClock(NOW);
        const reply = unpushed(discarded());
        const lookups: (number | "unbounded")[] = [];
        const listing =
            (limit: number | "unbounded"): Exec =>
            async () => {
                lookups.push(limit);
                const own = { id: "autonomous@market", version: "3.9.0", scope: "user" };
                const stdout = JSON.stringify([{ ...own, installPath: state }]);
                return Promise.resolve({ ok: true, stdout });
            };
        const { run, asked } = machine(
            (request) => {
                clock.passTo(seconds * 1000);
                return reply(request);
            },
            undefined,
            clock,
            {
                env: {
                    AUTONOMOUS_CONFIG: join(state, "config.json"),
                    AUTONOMOUS_STATE: state,
                    HOME: join(state, "home"),
                },
                claude: listing("unbounded"),
                claudeWithin: listing,
            },
        );

        expect(await run(...DISCARD)).toBe(0);

        expect(asked.map(({ request }) => request.op)).toEqual(["discard", "push"]);
        expect(lookups).toEqual(["unbounded", limitMs]);
    });
});

describe("An answer that is lost, when the host may have done it", () => {
    const LOST: [string, HostRunResult][] = [
        ["the link is cut", { kind: "unreachable", reason: "studio: connection closed" }],
        ["the time limit passes", { kind: "timed-out", reason: "studio: run sh did not end" }],
        ["Rex loses the output", { kind: "error", reason: "studio: run sh: 500 internal" }],
        ["the runner breaks", { kind: "failed", code: 1, stdout: "", stderr: "out of memory" }],
        ["the answer cannot be read", { kind: "succeeded", stdout: "hello", stderr: "" }],
        ["the answer has another schema", succeeded({ schema: "autonomous.host-answer.v1" })],
    ];
    const MAY = "studio may have";

    it.each(LOST)("a transition says how to repeat it safely when %s", async (_, reply) => {
        await dispatched();
        const { run, out, writes } = machine(() => reply);

        expect(await run(...TRANSITION)).toBe(3);

        expect(out[0]).toContain(`${MAY} moved linear:DOT-9 all the same`);
        expect(out[0]).toContain("look at its stage label first");
        expect(out[0]).toMatch(
            /--apply --transition linear:DOT-9 --from <the stage it was in before this command>$/,
        );
        expect(writes).toEqual([]);
    });

    // A person put the task back in an earlier stage than its open attempt's.
    it("a transition names no stage that was not typed, the open attempt's neither", async () => {
        await dispatched({ stage: "qa" });
        const { run, out } = machine(() => LOST[0]![1], ["work", "AFK", "implement"]);

        await run(...TRANSITION);
        await run(...TRANSITION, "--from", "implement");

        expect(out[0]).not.toContain("--from qa");
        expect(out[0]).toMatch(/--from <the stage it was in before this command>$/);
        expect(out[1]).toMatch(/--apply --transition linear:DOT-9 --from implement$/);
    });

    it.each(LOST)("an answer says that it can be given again when %s", async (_, reply) => {
        await dispatched();
        const { run, out } = machine(() => reply);

        expect(await run(...APPROVE, "--json")).toBe(3);

        const { answers: told } = documentOf(out[0]) as { answers: object[] };
        expect(told).toMatchObject([
            {
                id: QUESTION,
                status: "failed",
                detail: expect.stringMatching(
                    /^studio.*; studio may have applied it all the same: the same --answer can be given again/,
                ) as string,
            },
        ]);
    });

    it.each(LOST)("a discard does not say what was removed when %s", async (_, reply) => {
        await dispatched();
        const before = await pointer();
        const { run, out } = machine(() => reply);

        expect(await run(...DISCARD)).toBe(3);
        expect(await run(...DISCARD, "--json")).toBe(3);

        const text = out[0] ?? "";
        expect(text).toContain("removed: not known\n");
        expect(text).toContain(`${MAY} discarded it all the same`);
        expect(text).toContain("the loop's next iteration settles it");
        const document = documentOf(out[1]);
        expect(document).toMatchObject({
            outcome: "not-evaluable",
            attempt: ATTEMPT,
            task: TASK,
            removed: null,
        });
        expect((document.reasons as string[]).at(-1)).toContain(`${MAY} discarded it`);
        expect(await pointer()).toEqual(before);
    });

    it("a discard is repeated by the attempt's id, never by its task", async () => {
        await dispatched();
        const { run, out } = machine(() => LOST[0]![1]);
        const byTask = ["--apply", "--discard", "linear:DOT-9"];

        await run(...byTask);
        await run(...byTask, "--release-workspace");

        expect(out[0]).toMatch(/--apply --discard linear:DOT-9:implement:1$/);
        expect(out[1]).toMatch(/--apply --discard linear:DOT-9:implement:1 --release-workspace$/);
    });

    it("a discard gives no repeat when the attempt is not known", async () => {
        await dispatched({ attemptKnown: false });
        const { run, out } = machine(() => LOST[0]![1]);

        await run("--apply", "--discard", "linear:DOT-9");

        expect(out[0]).toMatch(/the loop's next iteration settles it here$/);
        expect(out[0]).not.toContain("--discard");
    });

    const refusal = (op: "discard" | "transition") =>
        succeeded({ ...answers, op, ok: false, reason: "no state folder" });
    const unread = (op: "discard" | "transition") =>
        succeeded({
            ...answers,
            op,
            ok: false,
            reason: "not read",
            unread: HOST_REQUEST_SCHEMA,
        });

    it.each<[string, (op: "discard" | "transition") => HostRunResult]>([
        ["the request never left", () => NO_CONNECTION],
        ["the host refuses", refusal],
        ["the host does not read the request", unread],
    ])("warns of nothing when %s", async (_, reply) => {
        await dispatched();
        const { run, out } = machine(({ op }) => reply(op === "discard" ? op : "transition"));

        expect(await run(...TRANSITION)).toBe(3);
        expect(await run(...APPROVE)).toBe(3);
        expect(await run(...DISCARD)).toBe(3);

        expect(out.join("\n")).not.toContain("may have");
        expect(out[2]).toContain("removed: session no, taken no, workspace no");
    });

    it("warns of nothing when the host is busy", async () => {
        await dispatched();
        const busy = { ...answers, ...NOTHING_UNPUSHED, op: "discard", outcome: "busy" };
        const { run, out } = machine(() => succeeded(busy));

        expect(await run(...DISCARD)).toBe(3);

        expect(out[0]).not.toContain("may have");
        expect(out[0]).toContain("removed: session no, taken no, workspace no");
    });
});

describe("Stage commands of an attempt on another host", () => {
    it.each<[string, "grill-me" | "implement", string, string[]]>([
        ["Persist on the wrong machine", "implement", "--persist", []],
        ["Pull request on the wrong machine", "implement", "--pull-request", []],
        ["Log on the wrong machine", "implement", "--log", []],
        ["Publish on the wrong machine", "implement", "--publish", []],
        ["QA comment on the wrong machine", "implement", "--qa-comment", []],
        ["Return on the wrong machine", "implement", "--return", []],
        [
            "Close on the wrong machine",
            "grill-me",
            "--close",
            ["--as", "cancelled", "--reason", "No"],
        ],
    ])("%s", async (_, stage, flag, rest) => {
        await dispatched({ stage });
        const attempt = `linear:DOT-9:${stage}:1`;
        const { run, asked, out, writes } = machine();

        expect(await run("--apply", flag, attempt, ...rest)).toBe(3);

        expect(out[0]).toContain(`attempt ${attempt} is on studio`);
        expect(asked).toEqual([]);
        expect(writes).toEqual([]);
    });

    it.each<[string, boolean, boolean, string]>([
        ["names the host of an attempt that ended there", false, false, "is on studio"],
        ["names the host of an open one over an ended one here", true, true, "is on studio"],
        ["tells the ended one here over an ended one there", false, true, "is aborted, not open"],
    ])("%s", async (_, open, endedHere, text) => {
        await dispatched({ open });
        if (endedHere) {
            await local("implement", { state: "aborted" });
        }
        const { run, out } = machine();

        expect(await run("--apply", "--persist", ATTEMPT)).toBe(3);

        expect(out[0]).toContain(`attempt ${ATTEMPT} ${text}`);
    });
});

describe("Stopping the loop leaves dispatched attempts", () => {
    it("Loop stopped", async () => {
        await dispatched();
        const before = await pointer();
        const lock = { pid: process.pid, startedAt: NOW.toISOString() };
        writeFileSync(join(state, "loop.lock"), JSON.stringify(lock));
        const { run, asked, out, signals } = machine();

        expect(await run("--stop-loop")).toBe(0);

        expect(out).toEqual(["loop stopped"]);
        expect(signals).toEqual([process.pid]);
        expect(asked).toEqual([]);
        expect(await pointer()).toEqual(before);
    });
});

// The other host: the plugin's own answer to a request, over a state directory of its own.
function studio(hostState: string, labels: string[], tools: GuardTools) {
    const calls: string[] = [];
    const tracked = trackers(
        calls,
        { linear: [task("linear", "DOT-9", labels)] },
        { linear: { labels: [{ scope: "workspace", name: "external-review", colour: null }] } },
    );
    const base = selectContext({
        calls,
        readers: [],
        state: hostState,
        trackers: tracked,
        config: config(),
        args: { apply: true },
        git: tools.git,
        pullRequests: tools.pullRequests,
    });
    const open = {
        state: "open",
        status: "idle",
        busy: false,
        needsHuman: false,
        agentSessionId: null,
    } as const;
    const sessions = fakeSessions({
        observe: async () => Promise.resolve({ ok: true, value: open }),
        capture: async () => Promise.resolve({ ok: true, value: "the pane" }),
        remove: async () => Promise.resolve({ ok: true, value: undefined }),
    });
    const io = {
        ...base.io,
        sessions: () => resolverOf(sessions),
        workspace: () => fakeWorkspace({}),
    };
    const reply = async (request: HostRequest) =>
        succeeded(
            await answerHostRequest(JSON.stringify(request), {
                ctx: { ...base, io },
                now: () => NOW,
                copyDir: hostState,
                openspecIn: tools.openspecIn,
            }),
        );
    const labelsNow = async () => {
        const read = await tracked.linear.readTask("DOT-9");
        return read.ok ? read.value.labels : read.error;
    };
    return { reply, sessions, labelsNow };
}

describe("The two machines together", () => {
    const made: string[] = [];

    afterEach(() => {
        for (const directory of made.splice(0)) {
            rmSync(directory, { recursive: true, force: true });
        }
    });

    // The attempt runs on `studio`, and the loop's machine has its pointer.
    async function running() {
        const hostState = temporaryState();
        made.push(hostState);
        await dispatched();
        await writeRecord(
            hostState,
            record({
                id: ATTEMPT,
                task: { ...TASK, title: "Dispatch" },
                stage: "implement",
                dispatch: { launch: STUDIO_LAUNCH, loopMachine: "laptop" },
            }),
        );
        const tools = workTools({ pullRequest: false });
        const host = studio(hostState, ["work", "AFK", "implement", "taken"], tools);
        const stateThere = async () =>
            (await readRecord(recordPath(attemptDir(hostState, ATTEMPT)))).state;
        return { ...host, stateThere };
    }

    it("discards the attempt there and closes its pointer here", async () => {
        const { reply, sessions, labelsNow, stateThere } = await running();
        const { run, out, writes } = machine(reply);

        expect(await run(...DISCARD)).toBe(0);

        expect(out[0]).toContain("host: studio");
        expect(out[0]).toContain("removed: session yes, taken yes, workspace no");
        expect(sessions.calls.some((call) => call.startsWith("remove "))).toBe(true);
        expect(await labelsNow()).toEqual(["work", "AFK", "implement"]);
        expect(await stateThere()).toBe("discarded");
        expect(await pointer()).toMatchObject({ open: false, state: "discarded" });
        expect(writes).toEqual([]);
    });

    it("keeps the pointer open when the answer to a discard is lost, and says so if asked again", async () => {
        const { reply, stateThere } = await running();
        const before = await pointer();
        let isLost = true;
        const { run, out } = machine(async (request) => {
            const answer = await reply(request);
            return isLost ? { kind: "timed-out", reason: "studio: run sh did not end" } : answer;
        });

        expect(await run(...DISCARD)).toBe(3);

        expect(out[0]).toContain("studio: no answer within 180 s");
        expect(await stateThere()).toBe("discarded");
        expect(await pointer()).toEqual(before);

        isLost = false;
        expect(await run(...DISCARD)).toBe(3);

        expect(out[1]).toContain(`attempt ${ATTEMPT} is already discarded`);
        expect(out[1]).toContain("studio has no such open attempt");
        expect(await pointer()).toEqual(before);
    });

    it("asks here the question of the host's transition, and applies its answer there", async () => {
        const review = await stateInReview(TASK, { stage: "qa" });
        made.push(review.state, review.workspace);
        await dispatched({ stage: "qa" });
        const read: string[] = [];
        const tools = workTools({ draft: true }, read);
        const { reply, labelsNow } = studio(review.state, ["personal", "HITL", "qa"], tools);
        const { run, out, writes } = machine(reply);

        expect(await run(...TRANSITION, "--json")).toBe(0);

        const { host, handoff } = documentOf(out[0]) as {
            host: string;
            handoff: NonNullable<typeof LEFT.report.handoff>;
        };
        const [question] = handoff.questions;
        expect(host).toBe("studio");
        expect(await labelsNow()).toEqual(["personal", "HITL", "qa"]);

        const answer = `${question?.id}=${question?.options[0]?.value}`;
        expect(await run("--apply", "--answer", answer)).toBe(0);

        expect(out[1]).toContain("studio: ");
        expect(await labelsNow()).toEqual(["personal", "HITL", "external-review"]);

        // As after an answer that was lost.
        expect(await run("--apply", "--answer", answer)).toBe(0);
        expect(out[2]).toContain("already moved on");
        expect(await labelsNow()).toEqual(["personal", "HITL", "external-review"]);
        expect(read).toContain(`pr ready ${PULL_REQUEST}`);
        expect(writes).toEqual([]);
    });
});
