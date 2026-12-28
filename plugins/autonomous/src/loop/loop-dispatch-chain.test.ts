// The steps of a run as they are, with hosts: only the edges of the machine are faked.

import { rmSync } from "node:fs";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { listRecords } from "../attempts/state.ts";
import { ATTEMPT, pointersOf } from "../dispatch/test-fixtures.ts";
import { answers, followed, status, waiting } from "../hosts/request-fixtures.ts";
import type { StatusRequest } from "../hosts/request.ts";
import { main } from "../run.ts";
import {
    holdPrerequisites,
    REPOSITORY,
    selectWorkspace,
    workTask,
    type SelectWorkspace,
} from "../select/test-fixtures.ts";
import type { SelectData } from "../select/types.ts";
import type { RunReport } from "../report.ts";
import { STAGES } from "../stages/registry.ts";
import { writeCopy } from "../update/fixtures/fake-cache.ts";
import {
    LAUNCHED,
    loopEdges,
    loopFile,
    noAttempts,
    RUNNER,
    type Edges,
} from "./dispatch-fixtures.ts";

const STEPS = [
    "reconcile",
    "capacity",
    "quota-gate",
    "select",
    "dispatch",
    "launch",
    "label-triage",
];

let machine: SelectWorkspace;
let copyDir: string;

beforeEach(async () => {
    machine = selectWorkspace();
    copyDir = await writeCopy(machine.state, "3.9.0");
    holdPrerequisites();
    for (const stage of STAGES.values()) {
        vi.spyOn(stage, "prompt").mockReturnValue("the prompt");
    }
});

afterEach(async () => {
    vi.restoreAllMocks();
    await machine.remove();
});

const linear = (id: string, stage: string, scope = "personal") =>
    workTask("linear", id, [scope, "AFK", stage]);

async function run(edges: Edges, isJson = true) {
    const { deps, requests, created, workspace, out } = loopEdges(machine, copyDir, edges);
    expect(await main(["--loop", "--apply", ...(isJson ? ["--json"] : [])], deps)).toBe(0);
    const log = loopFile(machine, "loop.log");
    const reports = log
        .split("\n")
        .filter((line) => isJson && line.includes('"autonomous.run.v2"'))
        .map((line) => JSON.parse(line) as RunReport);
    return {
        reports,
        ran: reports.map(({ steps }) => steps.map(({ step }) => step)),
        asked: requests.map(({ label, request }) => `${label} ${request.op}`),
        requests: requests.map(({ request }) => request),
        prepared: [...created, ...workspace.calls],
        log,
        notices: loopFile(machine, "loop.notices"),
        out: out.join("\n"),
    };
}

const CHOSEN = {
    ...answers,
    op: "compare",
    answer: { source: "linear", id: "DOT-9", explanation: "it unblocks the rest" },
};

const NEXT = "linear:DOT-9:verify:1";

describe("The whole chain with a host, this machine out of quota", () => {
    it("studio compares two candidates, then launches the one it chose", async () => {
        const { ran, asked, requests, prepared, notices } = await run({
            tasks: () => [linear("DOT-8", "implement"), linear("DOT-9", "implement")],
            spent: () => true,
            answering: (_label, request) =>
                request.op === "status"
                    ? noAttempts(request)
                    : request.op === "compare"
                      ? CHOSEN
                      : LAUNCHED,
        });

        expect(ran).toEqual([STEPS]);
        expect(asked).toEqual(["studio status", "studio compare", "studio launch"]);
        expect(requests[1]).toMatchObject({
            candidates: [{ task: { id: "DOT-8" } }, { task: { id: "DOT-9" } }],
        });
        expect(requests[2]).toMatchObject({ task: { id: "DOT-9" }, stage: "implement" });
        expect(await pointersOf(machine.state)).toMatchObject([
            { host: "studio", attempt: ATTEMPT, open: true, session: true },
        ]);
        expect(prepared).toEqual([]);
        expect(await listRecords(machine.state)).toEqual([]);
        expect(notices).toMatch(/ ▶ launched \S+ implement linear:DOT-9 on studio · next /);
    });

    it("the next stage of a task that ended on studio goes there, though this machine has quota again", async () => {
        let stage = "implement";
        // DOT-9 moved on in studio's session, and the call that names its launch finalises it.
        const answerStatus = (request: StatusRequest) => {
            const [launch] = request.launches;
            if (launch === undefined) {
                return noAttempts(request);
            }
            const ended = { state: "completed", action: "finalised", stageNow: "verify" } as const;
            return status({
                launches: [
                    { ...followed({ ...ended, marker: { ok: true }, session: null }), launch },
                ],
                tasks: [waiting({ kind: "clear" }, { scope: "personal", stage: "verify" })],
            });
        };
        const { ran, asked, requests, prepared, notices } = await run({
            tasks: () => [linear("DOT-9", stage)],
            iterations: 2,
            spent: (iteration) => iteration === 1,
            answering: (_label, request) => {
                if (request.op === "status") {
                    return answerStatus(request);
                }
                if (stage === "verify") {
                    return { ...LAUNCHED, attempt: { ...LAUNCHED.attempt, id: NEXT } };
                }
                stage = "verify";
                return LAUNCHED;
            },
        });

        expect(ran).toEqual([STEPS, STEPS]);
        expect(asked).toEqual(["studio status", "studio launch", "studio status", "studio launch"]);
        expect(requests[3]).toMatchObject({ task: { id: "DOT-9" }, stage: "verify" });
        const pointers = await pointersOf(machine.state);
        expect(pointers.map(({ attempt, open }) => [attempt, open]).toSorted()).toEqual([
            [ATTEMPT, false],
            [NEXT, true],
        ]);
        expect(prepared).toEqual([]);
        expect(notices).toContain("✔ linear:DOT-9 implement → verify on studio");
        expect(notices).toMatch(/ ▶ launched \S+ verify linear:DOT-9 on studio · next /);
    });

    it("a work task goes nowhere when studio is personal, with the reason of each host", async () => {
        const { ran, reports, asked, prepared } = await run({
            tasks: () => [linear("DOT-9", "implement", "work")],
            spent: () => true,
            answering: (_label, request) =>
                request.op === "status"
                    ? { ...noAttempts(request), scope: { ok: true, scope: "personal" } }
                    : LAUNCHED,
        });

        expect(ran).toEqual([[...STEPS.slice(0, 4), "label-triage"]]);
        expect(asked).toEqual(["studio status"]);
        expect(prepared).toEqual([]);
        const { excluded } = reports[0]!.steps.find(({ step }) => step === "select")!
            .data as SelectData;
        expect(excluded).toMatchObject([{ id: "DOT-9", reason: "no-host", stuck: false }]);
        expect(excluded[0]?.detail).toMatch(
            /^this machine is out: no quota.*; studio is personal$/,
        );
    });

    it("the stuck notice names whole, once, a host that cannot read its repositories", async () => {
        const reason = `config.json: ${"not valid JSON ".repeat(20)}`.trim();
        rmSync(join(machine.root, REPOSITORY), { recursive: true });
        const { notices } = await run({
            tasks: () => [linear("DOT-9", "implement")],
            iterations: 2,
            answering: (_label, request) => ({
                ...noAttempts(request as StatusRequest),
                repositories: { ok: false, reason },
            }),
        });
        expect(notices.split("\n").filter((line) => line.includes("⚠ stuck"))).toEqual([
            `  ⚠ stuck linear:DOT-9: no repository under the workspace root matches linear signals [${REPOSITORY}]; studio's repositories cannot be read: ${reason}`,
        ]);
    });

    it.each([
        ["text", false],
        ["JSON", true],
    ])("no %s output tells the path of a runner that fails to launch", async (_, json) => {
        const { asked, log, notices, out } = await run(
            {
                tasks: () => [linear("DOT-9", "implement")],
                iterations: 2,
                spent: (iteration) => iteration === 1,
                answering: (_label, request) =>
                    request.op === "status"
                        ? noAttempts(request)
                        : {
                              kind: "failed",
                              code: 1,
                              stdout: "",
                              stderr: `error: Module not found "${RUNNER}"`,
                          },
            },
            json,
        );

        expect(asked).toEqual(["studio status", "studio launch", "studio status"]);
        // The next iteration, with quota here, says why studio does not take the task.
        expect(log).toContain("studio is out: launch failed: the runner failed with exit code 1");
        for (const text of [log, notices, out]) {
            const lines = text.split("\n");
            // The inventory says where the hosts run from.
            const inventory = lines.filter((line) => /running from|"host-inventory"/.test(line));
            expect(inventory).toHaveLength(1);
            expect(lines.filter((line) => !inventory.includes(line)).join("\n")).not.toContain(
                "/opt/autonomous",
            );
        }
    });
});

describe("A task whose prerequisites studio cannot read, this machine out of quota", () => {
    // The text of the read error changes with each answer.
    const unread = async (
        iterations: number,
        hosts = ["studio"],
        waited: "unreadable-prerequisites" | "forge-failure" = "unreadable-prerequisites",
    ) => {
        let answered = 0;
        const { requests, reports, notices } = await run({
            tasks: () => [linear("DOT-74", "implement"), linear("DOT-76", "proposal")],
            hosts,
            iterations,
            spent: () => true,
            answering: (label, request) => {
                if (request.op === "status") {
                    return noAttempts(request);
                }
                if (request.op !== "launch" || request.task.id === "DOT-76" || label !== "studio") {
                    return LAUNCHED;
                }
                answered += 1;
                return {
                    ...answers,
                    op: "launch",
                    outcome: "waits",
                    waited,
                    reason: `gh failed: request ${answered}`,
                };
            },
        });
        return {
            notices,
            launches: requests.flatMap((each) => (each.op === "launch" ? [each.task.id] : [])),
            chosen: reports.map(({ steps }) => {
                const data = steps.find(({ step }) => step === "dispatch")?.data;
                return (data as { host: unknown }).host;
            }),
        };
    };

    it("one failure: the iteration ends with the reason and the next one tries again", async () => {
        const { launches, notices } = await unread(2);
        expect(launches).toEqual(["DOT-74", "DOT-74"]);
        expect(notices).toContain("studio: gh failed: request 1");
        expect(notices).not.toContain("stuck");
    });

    it.each(["unreadable-prerequisites", "forge-failure"] as const)(
        "two in a row (%s): it is told as stuck once, and the second candidate is launched",
        async (waited) => {
            const { launches, notices } = await unread(4, ["studio"], waited);
            expect(launches.slice(0, 3)).toEqual(["DOT-74", "DOT-74", "DOT-76"]);
            expect(launches.slice(3)).not.toContain("DOT-74");
            expect(notices.match(/⚠ stuck .*/g)).toEqual([
                "⚠ stuck linear:DOT-74: studio: gh failed: request 1",
            ]);
            const pointers = await pointersOf(machine.state);
            expect(pointers.filter(({ task }) => task.id === "DOT-74")).toHaveLength(2);
        },
    );

    it("another host that can take it takes it", async () => {
        const { launches, chosen, notices } = await unread(3, ["studio", "laptop"]);
        expect(launches).toEqual(["DOT-74", "DOT-74", "DOT-74"]);
        expect(chosen).toEqual(
            ["studio", "studio", "laptop"].map((label) => ({ kind: "host", label })),
        );
        expect(notices).not.toContain("stuck");
    });
});
