import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { tempState } from "../attempts/test-fixtures.ts";
import type { HostRunResult } from "../hosts/contract.ts";
import type { HostRequest } from "../hosts/request.ts";
import { answers, asks, AT, LEFT, TASK } from "../hosts/request-fixtures.ts";
import { config, task, trackers } from "../label-triage/test-fixtures.ts";
import { main, type MainDeps } from "../run.ts";
import { dispatched } from "./test-fixtures.ts";
import { updatePointer } from "./pointers.ts";

const QUESTION = "transition:linear:DOT-9";
const TRANSITION = ["--apply", "--transition", "linear:DOT-9"];
const ANSWER = ["--apply", "--answer", `${QUESTION}=AFK`];

let state: string;

beforeEach(() => {
    state = tempState();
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
    const answering = request.op === "transition" && request.action === "answer";
    return { kind: "succeeded", stdout: JSON.stringify(answering ? ANSWERED : LEFT), stderr: "" };
};
const away = (): HostRunResult => ({ kind: "unreachable", reason: "studio: no Rex server" });

// The loop's machine, with the task in `grill-me`: the stage a task leaves with no check of its work.
function machine(reply: (request: HostRequest) => HostRunResult) {
    const asked: { label: string; request: HostRequest }[] = [];
    const calls: string[] = [];
    const out: string[] = [];
    const refused = () => Promise.resolve({ ok: false, error: "unused" });
    const deps = {
        now: () => new Date(AT),
        env: {
            AUTONOMOUS_CONFIG: join(state, "config.json"),
            AUTONOMOUS_STATE: state,
            AUTONOMOUS_HOST_RUNNER: "~/src/run.ts",
        },
        trackers: () =>
            trackers(calls, { linear: [task("linear", "DOT-9", ["work", "HITL", "grill-me"])] }),
        pullRequests: () => ({ find: refused }),
        git: refused,
        openspecIn: () => refused,
        stdout: (text: string) => out.push(text),
        stderr: (text: string) => out.push(text),
        copyDir: state,
        hostContract: {
            run: (label: string, argv: readonly string[]) => {
                const request = JSON.parse(argv.at(-1) ?? "") as HostRequest;
                asked.push({ label, request });
                return Promise.resolve(reply(request));
            },
        },
        steps: [],
    } as unknown as MainDeps;
    const moves = () => calls.filter((call) => /:(?:add|remove)Label:/.test(call));
    return { run: (...argv: string[]) => main(argv, deps), asked, out, moves };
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
