import { readdirSync, rmSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { AttemptId } from "../attempts/record.ts";
import { writeRecord } from "../attempts/state.ts";
import { record, tempState as temporaryState } from "../attempts/test-fixtures.ts";
import { attempt, holding } from "../capacity/test-fixtures.ts";
import type { Asking } from "./ask-for.ts";
import { refusalText, type HostEligibility } from "./eligible.ts";
import {
    capacityOf,
    LAPTOP,
    LOCAL,
    loopContext,
    selecting,
    sentTo,
    STUDIO,
} from "./launch-fixtures.ts";
import type { RunContext } from "../runner.ts";
import { dispatchedTo, dispatchStep } from "./step.ts";
import { ATTEMPT, dispatched } from "./test-fixtures.ts";

let state: string;

beforeEach(() => {
    state = temporaryState();
});

afterEach(() => {
    rmSync(state, { recursive: true, force: true });
});

type Capacity = Parameters<typeof capacityOf>[0];

const OPEN: AttemptId[] = ["linear:DOT-1:implement:1", "linear:DOT-2:grill-me:1"];
const here = (count: number) => ({ attempts: OPEN.slice(0, count).map((id) => attempt(id)) });
const onStudio = { hosts: [holding(ATTEMPT)] };

const all: HostEligibility = { able: [LOCAL, STUDIO, LAPTOP], refused: [] };

async function dispatch(
    hostEligibility: HostEligibility | undefined,
    capacity: Capacity = {},
    askHost?: Asking["ask"],
) {
    const results = [await capacityOf(capacity), selecting(hostEligibility)];
    const ctx = loopContext(state, results, askHost);
    const result = await dispatchStep.run(ctx);
    return { ...result, text: dispatchStep.render(result) };
}

describe("The dispatch order", () => {
    it("Fewest attempts", async () => {
        const { data, reasons } = await dispatch(
            { able: [LOCAL, STUDIO], refused: [] },
            { ...here(2), ...onStudio },
        );
        expect(data.host).toEqual(STUDIO);
        expect(reasons).toEqual([
            "linear:DOT-9 goes to studio because it has the fewest open attempts of this loop, 1",
        ]);
        expect(data.others).toEqual([
            { host: LOCAL, why: "this machine can take it, with 2 open attempts of this loop" },
        ]);
    });

    it("Tie", async () => {
        const { data } = await dispatch(
            { able: [STUDIO, LOCAL], refused: [] },
            { ...here(1), ...onStudio },
        );
        expect(data.host).toEqual(LOCAL);
        expect(data.why).toContain("this machine wins a tie");
    });

    it("breaks a tie between other hosts by the order of the hosts block, whatever the order given", async () => {
        const { data } = await dispatch({ able: [LAPTOP, STUDIO, LOCAL], refused: [] }, here(1));
        expect(data.host).toEqual(STUDIO);
        expect(data.others.map(({ host }) => host)).toEqual([LOCAL, LAPTOP]);
    });

    it("counts the slots of a host whose label is spelled in another case", async () => {
        const hostEligibility = {
            able: [{ kind: "host", label: "STUDIO" } as const, LAPTOP],
            refused: [],
        };
        expect((await dispatch(hostEligibility, onStudio)).data.host).toEqual(LAPTOP);
    });

    it("counts only the attempts this loop launched here", async () => {
        const { data } = await dispatch(
            { able: [LOCAL, STUDIO], refused: [] },
            {
                ...here(2),
                named: [OPEN[0]!],
                dispatchedHere: [{ attempt: OPEN[1]!, loopMachine: "laptop" }],
                ...onStudio,
            },
        );
        expect(data.host).toEqual(LOCAL);
    });

    it("does not count the attempts of a run outside the loop", async () => {
        const { data } = await dispatch(
            { able: [LOCAL, STUDIO], refused: [] },
            { ...here(2), outsideLoop: OPEN, ...onStudio },
        );
        expect(data.host).toEqual(LOCAL);
        expect(data.why).toBe("it has the fewest open attempts of this loop, 0");
    });
});

describe("The dispatch step", () => {
    it("Host chosen", async () => {
        await dispatched(state, { attempt: "linear:DOT-9:implement:1" });
        const refused: HostEligibility["refused"] = [
            { host: LOCAL, out: false, reason: "repository", detail: "no signal" },
            { host: LAPTOP, out: true, reason: "unreachable", detail: null },
        ];
        const [here, laptop] = refused.map(refusalText);
        const { outcome, data, reasons, text } = await dispatch({ able: [STUDIO], refused });
        expect(outcome).toBe("advance");
        expect(data.host).toEqual(STUDIO);
        expect(reasons).toEqual([
            "linear:DOT-9 goes to studio because its earlier attempts are there",
        ]);
        expect(data.others).toEqual([
            { host: LOCAL, why: here },
            { host: LAPTOP, why: laptop },
        ]);
        expect(text).toBe(
            [
                "[dispatch] advance (code)",
                "  task   linear:DOT-9",
                "  host   studio",
                "  not chosen:",
                `    - ${here}`,
                `    - ${laptop}`,
                "  reasons:",
                "    - linear:DOT-9 goes to studio because its earlier attempts are there",
            ].join("\n"),
        );
    });

    it("keeps a task on this machine because its earlier attempts are here", async () => {
        const task = { source: "linear", id: "DOT-9", title: "Dispatch" } as const;
        await writeRecord(
            state,
            record({ id: "linear:DOT-9:proposal:1", task, stage: "proposal" }),
        );
        const { data } = await dispatch({ able: [LOCAL], refused: [] });
        expect(data).toMatchObject({ host: LOCAL, why: "its earlier attempts are here" });
    });

    it("says that no other host can take the task", async () => {
        const { data } = await dispatch({ able: [STUDIO], refused: [] });
        expect(data.why).toBe("no other host can take it");
    });

    it("writes nothing and makes no host call", async () => {
        const asked: string[] = [];
        await dispatch(all, {}, async (label) => {
            asked.push(label);
            return Promise.resolve({ kind: "unreachable", reason: label });
        });
        expect(asked).toEqual([]);
        expect(readdirSync(state)).toEqual([]);
    });

    it("waits when no host can take the task", async () => {
        const refused: HostEligibility["refused"] = [
            { host: STUDIO, out: false, reason: "Beads", detail: null },
            { host: LOCAL, out: false, reason: "prerequisites", detail: "no proposal" },
        ];
        const { outcome, data, reasons } = await dispatch({ able: [], refused });
        expect(outcome).toBe("wait");
        expect(data.host).toBeNull();
        expect(reasons).toEqual([
            "no host can take linear:DOT-9",
            refusalText(refused[1]!),
            refusalText(refused[0]!),
        ]);
    });

    it("does not guess when select gave no host eligibility", async () => {
        const { outcome, data } = await dispatch(undefined);
        expect([outcome, data.host]).toEqual(["not-evaluable", null]);
    });

    it("does not guess without the capacity step", async () => {
        const { outcome } = await dispatchStep.run(loopContext(state, [selecting(all)]));
        expect(outcome).toBe("not-evaluable");
    });

    it("does not guess when a pointer cannot be read", async () => {
        await mkdir(join(state, "dispatched"));
        await writeFile(join(state, "dispatched", "launch-1.json"), "{ not json");
        const { outcome, reasons } = await dispatch(all);
        expect(outcome).toBe("not-evaluable");
        expect(reasons[0]).toContain("launch-1.json");
    });
});

describe("where a task goes", () => {
    const unit = { source: "linear", id: "DOT-9" } as const;

    it("is what the step chose for that very task", () => {
        expect(dispatchedTo([sentTo(STUDIO)], unit)).toEqual(STUDIO);
        expect(dispatchedTo([sentTo(STUDIO)], { ...unit, id: "DOT-8" })).toBeNull();
        expect(dispatchedTo([{ ...sentTo(STUDIO), outcome: "wait" }], unit)).toBeNull();
        expect(dispatchedTo([], unit)).toBeNull();
    });
});

describe("an iteration that asked no host", () => {
    const placed = async (ctx: Partial<RunContext>) => {
        const base = loopContext(state, [await capacityOf(), selecting(undefined)]);
        return dispatchStep.run({ ...base, hosts: undefined, ...ctx });
    };

    it("advances without a place when it is dry, and says why", async () => {
        const { args } = loopContext(state, []);
        const { outcome, data, reasons } = await placed({ args: { ...args, apply: false } });
        expect(outcome).toBe("advance");
        expect(data).toEqual({
            task: "linear:DOT-9",
            host: null,
            why: null,
            others: [
                { host: STUDIO, why: "studio was not asked" },
                { host: LAPTOP, why: "laptop was not asked" },
            ],
        });
        expect(reasons).toEqual([
            "the other hosts are asked only with --apply, so a dry iteration cannot say where linear:DOT-9 would go",
        ]);
    });

    it("keeps the task here when no inventory has the hosts yet", async () => {
        const { outcome, data } = await placed({});
        expect([outcome, data.host]).toEqual(["advance", LOCAL]);
        expect(data.why).toBe("no inventory has the listed hosts yet");
    });
});
