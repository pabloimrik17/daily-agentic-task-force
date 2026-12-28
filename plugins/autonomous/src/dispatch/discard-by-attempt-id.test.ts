import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { writeRecord } from "../attempts/state.ts";
import { record, tempState as temporaryState } from "../attempts/test-fixtures.ts";
import type { HostRequest } from "../hosts/request.ts";
import { AT, TASK } from "../hosts/request-fixtures.ts";
import { config, task, trackers } from "../label-triage/test-fixtures.ts";
import { main, type MainDeps as MainDependencies } from "../run.ts";
import { updatePointer } from "./pointers.ts";
import { ATTEMPT, dispatched, pointersOf } from "./test-fixtures.ts";

let state: string;

beforeEach(() => {
    state = temporaryState();
    writeFileSync(join(state, "config.json"), JSON.stringify(config()));
});

afterEach(() => {
    rmSync(state, { recursive: true, force: true });
});

// The loop's machine, whose other hosts cannot be reached.
function machine() {
    const discards: string[] = [];
    const calls: string[] = [];
    const out: string[] = [];
    const dependencies = {
        now: () => new Date(AT),
        env: {
            AUTONOMOUS_CONFIG: join(state, "config.json"),
            AUTONOMOUS_STATE: state,
            AUTONOMOUS_HOST_RUNNER: "~/src/run.ts",
        },
        trackers: () =>
            trackers(calls, { linear: [task("linear", "DOT-9", ["implement", "taken"])] }),
        sessions: () => () => ({}),
        workspace: () => ({}),
        forges: () => ({ pullRequests: (): object => ({}) }),
        stdout: (text: string) => out.push(text),
        stderr: (text: string) => out.push(text),
        copyDir: state,
        hostContract: {
            run: async (label: string, argv: readonly string[]) => {
                const request = JSON.parse(argv.at(-1) ?? "") as HostRequest;
                if (request.op === "discard") {
                    discards.push(`${label} ${request.launch}`);
                }
                return Promise.resolve({ kind: "unreachable", reason: `${label}: no Rex server` });
            },
        },
        steps: [],
    } as unknown as MainDependencies;
    const discard = async (reference: string) =>
        main(["--apply", "--discard", reference], dependencies);
    const moves = () => calls.filter((call) => /:(?:add|remove)Label:/.test(call));
    return { discard, discards, out, moves };
}

async function endedThere(): Promise<void> {
    const { launch } = await dispatched(state, { launch: "launch-0" });
    await updatePointer(state, launch, { state: "completed", open: false });
}

const unanswered = async () => dispatched(state, { attempt: null });

const THERE = `attempt ${ATTEMPT} is on studio`;
const UNANSWERED =
    "the launch of linear:DOT-9 implement on studio has no answer yet; --discard linear:DOT-9 discards it";

describe("Discard by the id of an attempt that only another host holds", () => {
    it.each<[string, (() => Promise<unknown>)[], string]>([
        ["the attempt ended there", [endedThere], THERE],
        ["the launch of its stage has no answer yet", [unanswered], UNANSWERED],
        ["it ended there and a later launch has no answer yet", [endedThere, unanswered], THERE],
    ])("changes nothing and names the host when %s", async (_, before, reason) => {
        for (const make of before) {
            await make();
        }
        const pointers = await pointersOf(state);
        const { discard, discards, out, moves } = machine();

        expect(await discard(ATTEMPT)).toBe(3);

        expect(discards).toEqual([]);
        expect(moves()).toEqual([]);
        expect(await pointersOf(state)).toEqual(pointers);
        expect(out.join("\n")).toContain(reason);
    });
});

describe("Discard of an attempt that another host does not hold alone", () => {
    it("tells the ended one here over an ended one there", async () => {
        await endedThere();
        await writeRecord(
            state,
            record({
                id: ATTEMPT,
                task: { ...TASK, title: "Dispatch" },
                stage: "implement",
                state: "aborted",
            }),
        );
        const { discard, discards, out } = machine();

        expect(await discard(ATTEMPT)).toBe(3);

        expect(discards).toEqual([]);
        expect(out.join("\n")).toContain(`attempt ${ATTEMPT} is aborted; nothing to discard`);
    });

    it("still finds no attempt of an id that no machine knows", async () => {
        const { discard, discards, out } = machine();

        expect(await discard(ATTEMPT)).toBe(3);

        expect(discards).toEqual([]);
        expect(out.join("\n")).toContain(`attempt ${ATTEMPT} not found`);
    });

    it.each([
        ["of 21 digits", "1".repeat(21)],
        ["of 22 digits", "1".repeat(22)],
    ])("reports why it discards nothing for an attempt number %s", async (_, number) => {
        const { discard, discards, out } = machine();

        expect(await discard(`linear:DOT-9:implement:${number}`)).toBe(3);

        expect(discards).toEqual([]);
        expect(out.join("\n")).toContain("linear:DOT-9:implement:");
    });
});

describe("Discard by task id while a launch has no answer", () => {
    it("asks the host to discard what the launch made", async () => {
        await unanswered();
        const { discard, discards } = machine();

        await discard("linear:DOT-9");

        expect(discards).toEqual(["studio launch-1"]);
    });
});
