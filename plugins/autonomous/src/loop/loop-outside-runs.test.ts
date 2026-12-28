// The dispatch order after a run outside the loop left an attempt open on the loop's machine.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { listRecords } from "../attempts/state.ts";
import type { DispatchData } from "../dispatch/step.ts";
import type { RunReport } from "../report.ts";
import { main } from "../run.ts";
import {
    holdPrerequisites,
    selectWorkspace,
    workTask,
    type SelectWorkspace,
} from "../select/test-fixtures.ts";
import { STAGES } from "../stages/registry.ts";
import { writeCopy } from "../update/fixtures/fake-cache.ts";
import { LAUNCHED, loopEdges, loopFile, noAttempts } from "./dispatch-fixtures.ts";

let machine: SelectWorkspace;
let copyDir: string;

beforeEach(async () => {
    machine = selectWorkspace();
    copyDir = await writeCopy(machine.state, "3.9.0");
    holdPrerequisites();
    vi.spyOn(STAGES.get("implement")!, "prompt").mockReturnValue("the prompt");
});

afterEach(async () => {
    vi.restoreAllMocks();
    await machine.remove();
});

const task = (id: string) => workTask("linear", id, ["personal", "AFK", "implement"]);

function edges(ids: string[]) {
    const made = loopEdges(machine, copyDir, {
        tasks: () => ids.map(task),
        answering: (_label, request) =>
            request.op === "launch"
                ? LAUNCHED
                : noAttempts(request as Parameters<typeof noAttempts>[0]),
    });
    const { sessions } = made.deps;
    const working = { state: "open", status: "running", busy: true, needsHuman: false } as const;
    made.deps.sessions = (...args) => {
        const resolve = sessions(...args);
        return (name) => ({
            ...resolve(name),
            observe: async () =>
                Promise.resolve({ ok: true, value: { ...working, agentSessionId: null } }),
        });
    };
    return made;
}

async function firstDispatch(outside: string[] | null) {
    if (outside !== null) {
        const before = edges(["DOT-1"]);
        const exit = await main(outside, before.deps);
        expect(before.created, `exit ${exit}: ${before.out.join("\n")}`).toEqual([
            "linear:DOT-1:implement:1",
        ]);
        expect(before.requests).toEqual([]); // it dispatched nothing
        const [record] = await listRecords(machine.state);
        expect(record).toMatchObject({ state: "started", named: outside.includes("--task") });
    }
    const loop = edges(["DOT-1", "DOT-9"].slice(outside === null ? 1 : 0));
    await main(["--loop", "--apply", "--json", "--parallel", "6"], loop.deps);
    const report = loopFile(machine, "loop.log")
        .split("\n")
        .filter((line) => line.includes('"autonomous.run.v2"'))
        .map((line) => JSON.parse(line) as RunReport)[0]!;
    const step = report.steps.find((each) => each.step === "dispatch");
    const { task: sent, host, why, others } = step?.data as DispatchData;
    return { sent, host, why, others: others.map((other) => other.why) };
}

describe("fewest open attempts launched by this loop, which has launched none anywhere", () => {
    it.each([
        ["nothing else open", null],
        ["an attempt of a named launch open here", ["--apply", "--task", "linear:DOT-1"]],
        ["an attempt of a run without --task open here", ["--apply"]],
    ])("a tie stays on the loop's machine: %s", async (_name, outside) => {
        const dispatched = await firstDispatch(outside);
        expect(dispatched).toMatchObject({
            sent: "linear:DOT-9",
            host: { kind: "local" },
            others: ["studio can take it, with 0 open attempts of this loop"],
        });
    });
});
