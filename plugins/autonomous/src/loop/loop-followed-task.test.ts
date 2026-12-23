// An iteration of the loop while a task loop follows a task whose attempts are open.

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { acquireLoopLock } from "../attempts/lock.ts";
import { type ReconcileData, reconcileStep } from "../attempts/reconcile.ts";
import { writeRecord } from "../attempts/state.ts";
import { record } from "../attempts/test-fixtures.ts";
import { dispatched, pointersOf } from "../dispatch/test-fixtures.ts";
import { followed, status } from "../hosts/request-fixtures.ts";
import type { RunReport } from "../report.ts";
import { main } from "../run.ts";
import { type SelectWorkspace, selectWorkspace } from "../select/test-fixtures.ts";
import { writeCopy } from "../update/fixtures/fake-cache.ts";
import { loopEdges, loopFile } from "./dispatch-fixtures.ts";
import { writeLoopArgs } from "./files.ts";
import { taskLoopDir } from "./task-loops.ts";

const THERE = "linear:DOT-9:proposal:1";
const HERE = "linear:DOT-120:proposal:1";

let machine: SelectWorkspace;
let copyDir: string;

beforeEach(async () => {
    machine = selectWorkspace();
    copyDir = await writeCopy(machine.state, "3.9.0");
});

afterEach(async () => {
    await machine.remove();
});

// This process owns its lock, so it reads as alive.
async function liveTaskLoop(id: string): Promise<void> {
    const dir = taskLoopDir(machine.state, { source: "linear", id });
    expect(await acquireLoopLock(dir)).toMatchObject({ ok: true });
    await writeLoopArgs(dir, ["--loop", "--apply", "--task", `linear:${id}`]);
}

// `studio` answers that the launch it is asked about completed its stage.
async function iteration() {
    const { deps, requests } = loopEdges(machine, copyDir, {
        tasks: () => [],
        steps: [reconcileStep],
        answering: () =>
            status({
                launches: [
                    followed({
                        id: THERE,
                        state: "completed",
                        action: "finalised",
                        marker: { ok: true },
                        session: null,
                        stageNow: "implement",
                    }),
                ],
            }),
    });
    expect(await main(["--loop", "--apply", "--json"], deps)).toBe(0);
    const report = loopFile(machine, "loop.log")
        .split("\n")
        .find((line) => line.includes('"autonomous.run.v2"'));
    return {
        asked: requests.map(({ label, request }) => ({ label, request })),
        reconciled: (JSON.parse(report!) as RunReport).steps[0]!.data as ReconcileData,
        notices: loopFile(machine, "loop.notices"),
    };
}

describe("Which attempts reconcile takes", () => {
    it("Dispatched attempt of a followed task: the loop asks its host and tells how it ended", async () => {
        await liveTaskLoop("DOT-9");
        await dispatched(machine.state, { stage: "proposal", attempt: THERE });

        const { asked, notices } = await iteration();

        expect(asked).toMatchObject([
            { label: "studio", request: { op: "status", launches: ["launch-1"] } },
        ]);
        expect(notices).toContain("✔ linear:DOT-9 proposal → implement on studio");
        expect(await pointersOf(machine.state)).toMatchObject([{ attempt: THERE, open: false }]);
    });

    it("leaves this machine's attempt of a followed task alone in the same iteration", async () => {
        await liveTaskLoop("DOT-9");
        await liveTaskLoop("DOT-120");
        await dispatched(machine.state, { stage: "proposal", attempt: THERE });
        const task = { source: "linear", id: "DOT-120", title: "A task" } as const;
        await writeRecord(machine.state, record({ id: HERE, task, stage: "proposal" }));

        const { reconciled, notices } = await iteration();

        expect(reconciled.attempts.map(({ id }) => id)).toEqual([THERE]);
        expect(reconciled.leftOpen).toEqual([HERE]);
        expect(notices).not.toContain("DOT-120");
    });
});
