import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { tempState as temporaryState } from "../attempts/test-fixtures.ts";
import type { HostRunResult } from "../hosts/contract.ts";
import type { HostRequest } from "../hosts/request.ts";
import { answers, asks, AT, LEFT, TASK } from "../hosts/request-fixtures.ts";
import { config, task, trackers } from "../label-triage/test-fixtures.ts";
import { main, type MainDeps as MainDependencies } from "../run.ts";
import { dispatched } from "./test-fixtures.ts";
import { updatePointer } from "./pointers.ts";

const QUESTION = "transition:linear:DOT-9";
const TRANSITION = ["--apply", "--transition", "linear:DOT-9"];
const ANSWER = ["--apply", "--answer", `${QUESTION}=AFK`];

let state: string;

beforeEach(() => {
    state = temporaryState();
    writeFileSync(join(state, "config.json"), JSON.stringify(config()));
});

afterEach(() => {
    rmSync(state, { recursive: true, force: true });
});

const ANSWERED = {
    ...answers,
    op: "transition",
    action: "answer",
    report: {
        schema: "autonomous.answers.v1",
        startedAt: AT,
        outcome: "advance",
        answers: [{ id: QUESTION, labels: ["AFK"], status: "applied", detail: "moved there" }],
    },
};

const carriesOut = (request: HostRequest): HostRunResult => {
    const isAnswering = request.op === "transition" && request.action === "answer";
    return { kind: "succeeded", stdout: JSON.stringify(isAnswering ? ANSWERED : LEFT), stderr: "" };
};
const away = (): HostRunResult => ({ kind: "unreachable", reason: "studio: no Rex server" });

// The loop's machine, with the task in `grill-me`: the stage a task leaves with no check of its work.
function machine(reply: (request: HostRequest) => HostRunResult) {
    const asked: { label: string; request: HostRequest }[] = [];
    const calls: string[] = [];
    const out: string[] = [];
    const refused = async () => Promise.resolve({ ok: false, error: "unused" });
    const dependencies = {
        now: () => new Date(AT),
        env: {
            AUTONOMOUS_CONFIG: join(state, "config.json"),
            AUTONOMOUS_STATE: state,
            AUTONOMOUS_HOST_RUNNER: "~/src/run.ts",
        },
        trackers: () =>
            trackers(calls, { linear: [task("linear", "DOT-9", ["work", "HITL", "grill-me"])] }),
        forges: () => ({ pullRequests: (): { find: typeof refused } => ({ find: refused }) }),
        git: refused,
        openspecIn: () => refused,
        stdout: (text: string) => out.push(text),
        stderr: (text: string) => out.push(text),
        copyDir: state,
        hostContract: {
            run: async (label: string, argv: readonly string[]) => {
                const request = JSON.parse(argv.at(-1) ?? "") as HostRequest;
                asked.push({ label, request });
                return Promise.resolve(reply(request));
            },
        },
        steps: [],
    } as unknown as MainDependencies;
    const moves = () => calls.filter((call) => /:(?:add|remove)Label:/.test(call));
    return { run: async (...argv: string[]) => main(argv, dependencies), asked, out, moves };
}

describe("Transition while a launch on another host has no answer", () => {
    beforeEach(async () => {
        await dispatched(state, { stage: "grill-me", attempt: null });
    });

    it("is carried out by the host of the launch", async () => {
        const { run, asked, moves } = machine(carriesOut);

        await run(...TRANSITION);

        const request = { ...asks, op: "transition", action: "leave", task: TASK, from: null };
        expect(asked).toEqual([{ label: "studio", request }]);
        expect(moves()).toEqual([]);
    });

    it("sends the answer to its question to the same host", async () => {
        const { run, asked, moves } = machine(carriesOut);

        await run(...ANSWER);

        const answer = { id: QUESTION, values: ["AFK"] };
        const request = { ...asks, op: "transition", action: "answer", answer };
        expect(asked).toEqual([{ label: "studio", request }]);
        expect(moves()).toEqual([]);
    });

    it("sends the answer to the host that asked, once that host says it made no attempt", async () => {
        const { run, asked, out, moves } = machine(carriesOut);
        await run(...TRANSITION, "--json");
        const { handoff } = JSON.parse(out[0] ?? "") as typeof LEFT.report;
        const [question] = handoff?.questions ?? [];

        await updatePointer(state, "launch-1", { open: false });
        await run("--apply", "--answer", `${question?.id}=AFK`);

        const answering = { op: "transition", action: "answer" };
        expect(asked.slice(1)).toMatchObject([{ label: "studio", request: answering }]);
        expect(moves()).toEqual([]);
    });

    it.each(["a=b", "o'brien", "50%"])(
        "sends the answer back to a host labelled %s, by the id it printed",
        async (label) => {
            await updatePointer(state, "launch-1", { open: false });
            await dispatched(state, {
                launch: "launch-2",
                host: label,
                stage: "grill-me",
                attempt: null,
            });
            const { run, asked, out } = machine(carriesOut);
            await run(...TRANSITION, "--json");
            const { handoff } = JSON.parse(out[0] ?? "") as typeof LEFT.report;
            const id = handoff?.questions[0]?.id ?? "";

            await updatePointer(state, "launch-2", { open: false });
            const code = await run("--apply", "--answer", `${id}=AFK`);

            expect(id).not.toMatch(/[=']/);
            const answer = { id: QUESTION, values: ["AFK"] };
            expect(asked.slice(1)).toMatchObject([{ label, request: { answer } }]);
            expect(out.join("\n")).toContain(`applied   ${id}`);
            expect(code).toBe(0);
        },
    );

    it("rejects an id whose host does not decode, asking no host", async () => {
        const { run, asked, out, moves } = machine(carriesOut);

        const code = await run("--apply", "--answer", `${QUESTION}:%zz=AFK`);

        expect(out.join("\n")).toContain("its host does not decode");
        expect(out.join("\n")).toContain("rejected");
        expect(code).toBe(3);
        expect(asked).toEqual([]);
        expect(moves()).toEqual([]);
    });

    it.each([
        ["the transition", TRANSITION],
        ["the answer to its question", ANSWER],
    ])("fails %s, naming the host, while it cannot be reached", async (_, argv) => {
        const { run, out, moves } = machine(away);

        const code = await run(...argv);

        expect(out.join("\n")).toContain("studio could not be reached");
        expect(code).toBe(3);
        expect(moves()).toEqual([]);
    });
});

describe("Transition while a pointer cannot be read", () => {
    it.each([
        ["the transition", TRANSITION],
        ["the answer to its question", ANSWER],
    ])("fails %s, carrying it out neither here nor on a host", async (_, argv) => {
        mkdirSync(join(state, "dispatched"));
        writeFileSync(join(state, "dispatched", "broken.json"), "{");
        const { run, asked, out, moves } = machine(away);

        const code = await run(...argv);

        expect(out.join("\n")).toContain("dispatched pointer broken.json");
        expect(code).toBe(3);
        expect(asked).toEqual([]);
        expect(moves()).toEqual([]);
    });
});

describe("Transition of a task that no other host holds", () => {
    it.each([
        ["was never dispatched", false],
        ["had only a launch that made no session", true],
    ])("runs here when the task %s", async (_, launched) => {
        if (launched) {
            const { launch } = await dispatched(state, { stage: "grill-me", attempt: null });
            await updatePointer(state, launch, { open: false });
        }
        const { run, asked, moves } = machine(away);

        expect(await run(...TRANSITION)).toBe(0);
        expect(await run(...ANSWER)).toBe(0);

        expect(asked).toEqual([]);
        expect(moves()).toContain("linear:addLabel:DOT-9:proposal");
    });
});
