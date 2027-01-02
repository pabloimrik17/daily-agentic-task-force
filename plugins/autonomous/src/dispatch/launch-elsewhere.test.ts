import { chmodSync, rmSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { launchStep } from "../attempts/launch.ts";
import { listRecords, writeRecord } from "../attempts/state.ts";
import { record, tempState as temporaryState } from "../attempts/test-fixtures.ts";
import type { HostReply } from "../hosts/ask.ts";
import type { PushReport } from "../hosts/request-beads.ts";
import { answers, NOTHING_UNPUSHED } from "../hosts/request-fixtures.ts";
import {
    failedAnswer,
    type HostRequest,
    type LaunchRequest,
    type PushRequest,
} from "../hosts/request.ts";
import type { LaunchReport } from "../hosts/request-launch.ts";
import { hostMemory, rememberingAsk } from "../loop/host-inventory.ts";
import type { StepResult } from "../runner.ts";
import type { SelectedUnit } from "../select/types.ts";
import type { Asking } from "./ask-for.ts";
import { LOCAL, loopContext, selecting, sentTo, STUDIO } from "./launch-fixtures.ts";
import type { Pointer } from "./pointers.ts";
import { ATTEMPT, dispatched, hostIn, pointersOf } from "./test-fixtures.ts";

let state: string;

beforeEach(() => {
    state = temporaryState();
});

afterEach(() => {
    chmodSync(state, 0o755);
    rmSync(state, { recursive: true, force: true });
});

type Reply = HostReply<LaunchRequest>;

const said = (report: LaunchReport): Reply => ({
    kind: "answered",
    answer: { ...answers, ...NOTHING_UNPUSHED, op: "launch", ...report },
});
const LAUNCHED = said({
    outcome: "launched",
    attempt: { id: ATTEMPT, state: "started", session: "session-1" },
    warnings: [],
});
const BUSY = said({ outcome: "busy" });
const WAITS = said({ outcome: "waits", waited: "prerequisites", reason: "no proposal" });
const FAILED: Reply = {
    kind: "answered",
    answer: failedAnswer("launch", "wt: no space left"),
};
const LOST: Reply = { kind: "unreachable", reason: "studio: no answer within 600 s" };

// What `studio` was asked, with the pointers on disk at that moment.
interface Asked {
    label: string;
    request: HostRequest;
    pointers: Pointer[];
}

async function launch(
    reply: Reply,
    unit: Partial<SelectedUnit> = {},
    results?: StepResult[],
    whileAsked = () => {},
) {
    const asked: Asked[] = [];
    const ask: Asking["ask"] = async (label, request) => {
        asked.push({ label, request, pointers: await pointersOf(state) });
        whileAsked();
        return reply as never;
    };
    const placed = results ?? [selecting(undefined, unit), sentTo(STUDIO)];
    const result = await launchStep.run(loopContext(state, placed, ask));
    return { ...result, asked, text: launchStep.render(result) };
}

const only = async () => {
    const [pointer, ...others] = await pointersOf(state);
    expect(others).toEqual([]);
    return pointer!;
};

describe("The time left of a run that waited for the run lock", () => {
    const now = new Date("2026-10-18T12:00:00.000Z");
    const launchWith = async (leftMs: number) => {
        const asked: string[] = [];
        const ask: Asking["ask"] = async (label) => {
            asked.push(label);
            return Promise.resolve(LAUNCHED as never);
        };
        const deadline = new Date(now.getTime() + leftMs);
        const ctx = loopContext(state, [selecting(undefined), sentTo(STUDIO)], ask);
        const limit = { deadline, waitedMs: 300_000, now: () => now };
        return { ...(await launchStep.run({ ...ctx, limit })), asked };
    };

    it("Too little time left: asks no host and writes no pointer", async () => {
        const { outcome, reasons, data, asked } = await launchWith(119_999);

        expect(outcome).toBe("wait");
        expect(reasons).toEqual([
            "too little time left to launch: the run waited 5 min for the run lock; run it again",
        ]);
        expect(data).toMatchObject({ waited: "no-time-left", host: "studio", attempt: null });
        expect(asked).toEqual([]);
        expect(await pointersOf(state)).toEqual([]);
    });

    it("Enough time left: launches there", async () => {
        const { outcome, asked } = await launchWith(120_000);

        expect([outcome, asked]).toEqual(["advance", ["studio"]]);
    });
});

describe("Launch on another host", () => {
    it("carries the autonomy of the selected unit into the launch data", async () => {
        const { data } = await launch(LAUNCHED, { autonomy: "HITL" });
        expect(data.autonomy).toBe("HITL");
    });

    it("Launched on a host: this machine holds an open pointer and nothing else", async () => {
        const { outcome, reasons, data, text } = await launch(LAUNCHED);

        expect(outcome).toBe("advance");
        expect(reasons).toEqual([`launched ${ATTEMPT} on studio`]);
        expect(data).toMatchObject({
            task: { source: "linear", id: "DOT-9", title: "Dispatch" },
            stage: "implement",
            input: "selected",
            host: "studio",
            attempt: { id: ATTEMPT, state: "started", session: "session-1" },
            workspace: null,
            // The host's own, which its answer does not carry.
            recommendation: null,
            advice: null,
        });
        expect(text).toContain(`launched ${ATTEMPT} on studio`);
        expect(text).not.toMatch(/recommend|advice/);
        expect(await only()).toMatchObject({
            host: "studio",
            attempt: ATTEMPT,
            open: true,
            session: true,
            state: "started",
        });
        expect(await listRecords(state)).toEqual([]);
    });

    it("Label not added there: advances, with the host's warning after the launch", async () => {
        const warning = "warning: by-autonomous: linear issue update DOT-9: 503";
        const { outcome, reasons, text } = await launch(
            said({
                outcome: "launched",
                attempt: { id: ATTEMPT, state: "started", session: "session-1" },
                warnings: [warning],
            }),
        );

        expect(outcome).toBe("advance");
        expect(reasons).toEqual([`launched ${ATTEMPT} on studio`, `studio: ${warning}`]);
        expect(text).toContain(`studio: ${warning}`);
        expect(await only()).toMatchObject({ attempt: ATTEMPT, open: true });
    });

    it("Pull request labels not set there: the warning reaches the report naming the host", async () => {
        const warning =
            "warning: pull request labels: changing the labels of #7: gh pr edit 7: HTTP 503";
        const { outcome, reasons, text } = await launch(
            said({
                outcome: "launched",
                attempt: { id: ATTEMPT, state: "started", session: "session-1" },
                warnings: [warning],
            }),
        );

        expect(outcome).toBe("advance");
        expect(reasons).toEqual([`launched ${ATTEMPT} on studio`, `studio: ${warning}`]);
        expect(text).toContain(`studio: ${warning}`);
    });

    it.each([
        ["a grill-me stage", { stage: "grill-me", autonomy: null }],
        ["an HITL task", { stage: "implement", autonomy: "HITL" }],
    ] as const)("Any stage and autonomy: asks for %s", async (_, unit) => {
        const { asked } = await launch(BUSY, unit);
        expect(asked[0]?.request).toMatchObject({ op: "launch", stage: unit.stage });
    });
});

describe("The loop's pointer to a dispatched attempt", () => {
    it("is written open, with no attempt, before the host is asked for that launch", async () => {
        const { asked } = await launch(LAUNCHED);
        expect(asked).toHaveLength(1);
        const { label, request, pointers } = asked[0]!;
        expect(label).toBe("studio");
        expect(pointers).toMatchObject([{ host: "studio", attempt: null, open: true }]);
        expect(request).toMatchObject({
            op: "launch",
            launch: pointers[0]!.launch,
            task: { source: "linear", id: "DOT-9" },
            stage: "implement",
            loopMachine: expect.stringMatching(/^[^.]+$/) as string,
        });
    });

    it("does not say that the attempt has a session when the answer shows none", async () => {
        await launch(
            said({
                outcome: "launched",
                attempt: { id: ATTEMPT, state: "pending", session: null },
                warnings: [],
            }),
        );
        expect(await only()).toMatchObject({ attempt: ATTEMPT, session: false, open: true });
    });

    it("that cannot be written stops the launch before the host is asked", async () => {
        chmodSync(state, 0o555);
        const { outcome, asked } = await launch(LAUNCHED);
        expect([outcome, asked]).toEqual(["not-evaluable", []]);
    });

    it("that cannot be read stops the launch before the host is asked", async () => {
        await mkdir(join(state, "dispatched"));
        await writeFile(join(state, "dispatched", "launch-1.json"), "{ not json");
        const { outcome, asked } = await launch(LAUNCHED);
        expect([outcome, asked]).toEqual(["not-evaluable", []]);
    });

    it("stays open when the attempt cannot be saved, and the step says so", async () => {
        const lockDown = () => {
            chmodSync(join(state, "dispatched"), 0o555);
        };
        const { outcome, reasons, data } = await launch(LAUNCHED, {}, undefined, lockDown);
        chmodSync(join(state, "dispatched"), 0o755);
        expect(outcome).toBe("not-evaluable");
        expect(data.attempt?.id).toBe(ATTEMPT);
        expect(reasons).toEqual([
            `launched ${ATTEMPT} on studio`,
            "the pointer to the launch of linear:DOT-9 implement on studio cannot be saved: EACCES",
        ]);
        expect(await only()).toMatchObject({ attempt: null, open: true });
    });

    it("stays open when the host names an attempt of another task", async () => {
        const { outcome } = await launch(
            said({
                outcome: "launched",
                attempt: { id: "linear:DOT-7:implement:1", state: "started", session: "s" },
                warnings: [],
            }),
        );
        expect(outcome).toBe("not-evaluable");
        expect(await only()).toMatchObject({ attempt: null, open: true });
    });
});

describe("A launch that waits on a host", () => {
    it("waits with the host and the reason, and closes the pointer", async () => {
        const { outcome, reasons, data, asked } = await launch(WAITS);
        expect(outcome).toBe("wait");
        expect(reasons).toEqual(["studio: no proposal"]);
        expect(data).toMatchObject({ host: "studio", waited: "prerequisites", attempt: null });
        expect(asked).toHaveLength(1);
        expect(await only()).toMatchObject({ open: false, attempt: null, session: false });
    });

    it("Person's run on the host: waits saying that studio is busy, and closes the pointer", async () => {
        const { outcome, reasons, data } = await launch(BUSY);
        expect(outcome).toBe("wait");
        expect(reasons).toEqual(["studio is busy: another run holds its run lock"]);
        expect(data.waited).toBeUndefined();
        expect((await only()).open).toBe(false);
    });
});

describe("A launch that fails puts the host out", () => {
    it.each<[string, Reply, string]>([
        ["Worktree cannot be prepared", FAILED, "studio: wt: no space left"],
        ["a call past its limit", LOST, "studio: no answer within 600 s"],
        [
            "a call that ends without an answer",
            { kind: "failed", reason: "studio: the runner failed with exit code 1" },
            "studio: the runner failed with exit code 1",
        ],
        [
            "an answer of a schema the loop does not read",
            {
                kind: "other-schema",
                schema: "autonomous.host-answer.v1",
                reason: "studio answers with autonomous.host-answer.v1",
            },
            "studio answers with autonomous.host-answer.v1",
        ],
    ])("%s: not evaluable, and the pointer stays open", async (_, reply, reason) => {
        const { outcome, reasons, data, asked } = await launch(reply);
        expect(outcome).toBe("not-evaluable");
        expect(reasons).toEqual([reason]);
        expect(data).toMatchObject({ host: "studio", attempt: null });
        expect(asked).toHaveLength(1);
        expect(await only()).toMatchObject({ open: true, attempt: null });
    });
});

describe("The launch step", () => {
    // The context's trackers, workspace and session manager throw when they are used.
    it("Task dispatched to another host: checks no repository or prerequisite here", async () => {
        expect((await launch(LAUNCHED)).outcome).toBe("advance");
    });

    it("asks nothing when a launch of the task is open on a host", async () => {
        await dispatched(state, { host: "laptop" });
        const { outcome, reasons, data, asked } = await launch(LAUNCHED);
        expect([outcome, data.waited, asked]).toEqual(["wait", "open-attempt", []]);
        expect(reasons).toEqual([`attempt ${ATTEMPT} is open on laptop`]);
        expect(await pointersOf(state)).toHaveLength(1);
    });

    it("asks nothing when an attempt of the task is open here", async () => {
        const task = { source: "linear", id: "DOT-9", title: "Dispatch" } as const;
        await writeRecord(
            state,
            record({ id: "linear:DOT-9:proposal:1", task, stage: "proposal" }),
        );
        const { outcome, data, asked } = await launch(LAUNCHED);
        expect([outcome, data.waited, asked]).toEqual(["wait", "open-attempt", []]);
        expect(await pointersOf(state)).toEqual([]);
    });

    it.each<[string, StepResult[]]>([
        ["did not run", [selecting(undefined)]],
        ["chose no host", [selecting(undefined), sentTo(null)]],
        ["placed another task", [selecting(undefined, { id: "DOT-8" }), sentTo(STUDIO)]],
        ["kept another task here", [selecting(undefined, { id: "DOT-8" }), sentTo(LOCAL)]],
    ])("launches nowhere, not even here, when dispatch %s", async (_, results) => {
        const { outcome, asked } = await launch(LAUNCHED, {}, results);
        expect([outcome, asked]).toEqual(["wait", []]);
        expect(await pointersOf(state)).toEqual([]);
        expect(await listRecords(state)).toEqual([]);
    });

    it("writes no pointer when the run has no way to ask a host", async () => {
        const results = [selecting(undefined), sentTo(STUDIO)];
        const { outcome } = await launchStep.run(loopContext(state, results));
        expect(outcome).toBe("not-evaluable");
        expect(await pointersOf(state)).toEqual([]);
    });
});

type PushReply = HostReply<PushRequest>;

const unpushed = (report: LaunchReport): Reply => ({
    kind: "answered",
    answer: { ...answers, beads: { unpushed: true }, op: "launch", ...report },
});
const pushing = (report: PushReport): PushReply => ({
    kind: "answered",
    answer: { ...answers, op: "push", ...report },
});
const STARTED: LaunchReport = {
    outcome: "launched",
    attempt: { id: ATTEMPT, state: "started", session: "session-1" },
    warnings: [],
};

// A launch there, and the pointer on disk when the push was asked for.
const launchThenPush = async (
    reply: Reply,
    push: PushReply,
): Promise<Awaited<ReturnType<typeof launchStep.run>> & { asked: string[]; before: Pointer[] }> => {
    const asked: string[] = [];
    const before: Pointer[] = [];
    const ask: Asking["ask"] = async (label, { op }) => {
        asked.push(`${label} ${op}`);
        if (op === "push") {
            before.push(...(await pointersOf(state)));
        }
        return (op === "push" ? push : reply) as never;
    };
    const placed = [selecting(undefined), sentTo(STUDIO)];
    const result = await launchStep.run(loopContext(state, placed, ask));
    return { ...result, asked, before };
};

describe("The machine that asked requests the push, after a launch", () => {
    it("Launch on a host: one push, once the pointer is saved", async () => {
        const reply = unpushed(STARTED);
        const { outcome, reasons, data, asked, before } = await launchThenPush(
            reply,
            pushing({ outcome: "pushed" }),
        );

        expect(asked).toEqual(["studio launch", "studio push"]);
        expect(before).toMatchObject([{ attempt: ATTEMPT, state: "started", open: true }]);
        expect(outcome).toBe("advance");
        expect(reasons).toEqual([`launched ${ATTEMPT} on studio`]);
        expect(data.push).toEqual({ host: "studio", outcome: "pushed" });
    });

    it.each<[string, PushReply, string]>([
        [
            "fails there",
            pushing({ outcome: "failed", reason: "authentication\n failed" }),
            "authentication failed",
        ],
        [
            "gets no answer",
            { kind: "unreachable", reason: "studio: no answer within 300 s" },
            "no answer within 300 s",
        ],
        [
            "is refused",
            { kind: "answered", answer: failedAnswer("push", "no state folder") },
            "no state folder",
        ],
    ])("the launch stands when the push %s", async (_, push, reason) => {
        const { outcome, reasons, data } = await launchThenPush(unpushed(STARTED), push);

        expect(outcome).toBe("advance");
        expect(reasons).toEqual([
            `launched ${ATTEMPT} on studio`,
            `studio cannot push Beads: ${reason}`,
        ]);
        expect(data).toMatchObject({
            attempt: { id: ATTEMPT, state: "started" },
            push: { host: "studio", outcome: "failed", reason },
        });
        expect(await only()).toMatchObject({ open: true, attempt: ATTEMPT, state: "started" });
    });

    it("a push with no answer leaves the host in for the loop", async () => {
        const memory = { ...hostMemory(), hostInventory: [hostIn("studio")] };
        const asked: string[] = [];
        const ask = rememberingAsk(memory, async (_label, { op }) => {
            asked.push(op);
            return Promise.resolve((op === "push" ? LOST : unpushed(STARTED)) as never);
        });
        const placed = [selecting(undefined), sentTo(STUDIO)];
        const { outcome } = await launchStep.run(loopContext(state, placed, ask));

        expect([outcome, asked]).toEqual(["advance", ["launch", "push"]]);
        expect(memory.hostInventory).toEqual([hostIn("studio")]);
    });

    it.each<[string, LaunchReport]>([
        ["waits", { outcome: "waits", waited: "taken", reason: "it carries taken" }],
        ["is busy", { outcome: "busy" }],
    ])("asks for the push of a host that %s and has writes of before", async (_, report) => {
        const { outcome, asked, before } = await launchThenPush(
            unpushed(report),
            pushing({ outcome: "pushed" }),
        );

        expect(outcome).toBe("wait");
        expect(asked).toEqual(["studio launch", "studio push"]);
        expect(before).toMatchObject([{ open: false }]);
    });

    it.each<[string, Reply]>([
        ["has nothing to push", LAUNCHED],
        ["failed", FAILED],
        ["is lost", LOST],
    ])("asks for none when the answer %s", async (_, reply) => {
        const { data, asked } = await launchThenPush(reply, pushing({ outcome: "pushed" }));

        expect(asked).toEqual(["studio launch"]);
        expect(data).not.toHaveProperty("push");
    });
});
