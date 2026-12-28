// A loop whose hosts are its own machine, or one computer under two labels. Only the edges of the
// machine are faked.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AttemptId } from "../attempts/record.ts";
import { updatePointer } from "../dispatch/pointers.ts";
import type { DispatchData } from "../dispatch/step.ts";
import { dispatched as sent } from "../dispatch/test-fixtures.ts";
import { followed, status } from "../hosts/request-fixtures.ts";
import type { HostRequest } from "../hosts/request.ts";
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
import { LAUNCHED, loopEdges, loopFile } from "./dispatch-fixtures.ts";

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

const OWN = "ID-1 /laptop/state";
const STUDIO = "ID-1 /studio/state";

const HELD = "launch-held";

// DOT-1's earlier attempt, launched under the label `me`.
const heldByMe = async () =>
    sent(machine.state, {
        launch: HELD,
        host: "me",
        stage: "proposal",
        task: { source: "linear", id: "DOT-1", title: "Held" },
        attempt: "linear:DOT-1:proposal:1",
    });

type Computers = Record<string, string | null>; // by label

// Each iteration has one more task to launch, and what was launched on a host stays open there.
async function run(computers: Computers, iterations: number, own: string | null = OWN) {
    let iteration = 1;
    const launched = new Map<string, AttemptId>([[HELD, "linear:DOT-1:proposal:1"]]);
    const answering = (_label: string, request: HostRequest): object => {
        if (request.op === "launch") {
            const id = `linear:${request.task.id}:implement:1` as AttemptId;
            launched.set(request.launch, id);
            return { ...LAUNCHED, attempt: { ...LAUNCHED.attempt, id } };
        }
        const launches = request.op === "status" ? request.launches : [];
        return status({
            launches: launches.map((launch) => ({
                ...followed({ id: launched.get(launch)! }),
                launch,
            })),
        });
    };
    const { deps, requests, created } = loopEdges(machine, copyDir, {
        hosts: Object.keys(computers),
        iterations,
        tasks: () =>
            Array.from({ length: iteration }, (_, index) =>
                workTask("linear", `DOT-${index + 1}`, ["personal", "AFK", "implement"]),
            ),
        answering,
    });
    const { hostContract, sessions, wait } = deps;
    const working = { state: "open", status: "running", busy: true, needsHuman: false } as const;
    deps.sessions = (...args) => {
        const resolve = sessions(...args);
        return (name) => ({
            ...resolve(name),
            observe: async () =>
                Promise.resolve({ ok: true, value: { ...working, agentSessionId: null } }),
        });
    };
    deps.hostContract = {
        ...hostContract!,
        run: async (label, argv, limitMs) => {
            const answer = await hostContract!.run(label, argv, limitMs);
            const computer = computers[label] ?? null;
            const isTells =
                argv.some((word) => word.includes("--host-status")) && computer !== null;
            return answer.kind === "succeeded" && isTells
                ? { ...answer, stderr: `autonomous-computer: ${computer}\n` }
                : answer;
        },
    };
    deps.sh = async () =>
        Promise.resolve(
            own === null
                ? { ok: false, error: "sh failed" }
                : { ok: true, stdout: `autonomous-computer: ${own}\n` },
        );
    deps.wait = async (...args) => {
        iteration += 1;
        return wait(...args);
    };
    expect(await main(["--loop", "--apply", "--json", "--parallel", "6"], deps)).toBe(0);
    const log = loopFile(machine, "loop.log");
    const reports = log
        .split("\n")
        .filter((line) => line.includes('"autonomous.run.v2"'))
        .map((line) => JSON.parse(line) as RunReport);
    const notices = loopFile(machine, "loop.notices");
    // Neither the marker nor what it carries is shown or kept.
    expect(`${log}${notices}`).not.toMatch(/autonomous-computer|ID-1|sameAs|"computer"/);
    return {
        asked: requests.map(({ label, request }) => `${label} ${request.op}`),
        created,
        notices,
        dispatched: reports.map(({ steps }) => {
            const step = steps.find((each) => each.step === "dispatch");
            const { host = null, others = [] } = (step?.data ?? {}) as Partial<DispatchData>;
            const chosen = host?.kind === "host" ? host.label : "here";
            return [chosen, ...others.map(({ why }) => why)];
        }),
    };
}

const ME = "me is this machine, which is never listed";
const TWIN = "it is the same computer as";

describe("The loop's own machine listed as a host", () => {
    it("is never dispatched to nor asked, and the others go on", async () => {
        const { asked, created, dispatched, notices } = await run({ me: OWN, studio: STUDIO }, 3);
        expect(dispatched.map(([host]) => host)).toEqual(["here", "studio", "here"]);
        for (const [, ...others] of dispatched) {
            expect(others.filter((why) => why === ME)).toHaveLength(1);
        }
        expect(created).toEqual(["linear:DOT-1:implement:1", "linear:DOT-3:implement:1"]);
        expect(asked.filter((call) => call.startsWith("me "))).toEqual([]);
        expect(asked).toContain("studio launch");
        // The inventory's line has no words for it.
        expect(notices).toContain("  ⌂ me in · ");
    });

    it("alone: every task stays on this machine", async () => {
        const { asked, dispatched } = await run({ Me: OWN }, 2);
        const why = "Me is this machine, which is never listed";
        expect(dispatched).toEqual([
            ["here", why],
            ["here", why],
        ]);
        expect(asked).toEqual([]);
    });
});

describe("What the loop's own machine holds under a label", () => {
    it("a task whose earlier attempt is there is launched here", async () => {
        await heldByMe();
        await updatePointer(machine.state, HELD, { open: false });
        const { created, dispatched } = await run({ me: OWN, studio: STUDIO }, 1);
        expect(dispatched[0]).toEqual([
            "here",
            ME,
            "studio: the task's attempts are on this machine",
        ]);
        expect(created).toEqual(["linear:DOT-1:implement:1"]);
    });

    it("an open attempt there is still followed", async () => {
        await heldByMe();
        const { asked, created } = await run({ me: OWN, studio: STUDIO }, 1);
        expect(asked).toEqual(["studio status", "me status"]);
        expect(created).toEqual([]);
    });
});

describe("Two labels for one computer", () => {
    const told = (dispatched: string[][]) =>
        dispatched.map((lines) => lines.filter((line) => line.includes(TWIN)));

    it("both take tasks, and each report tells it once", async () => {
        const { dispatched } = await run({ studio: STUDIO, twin: STUDIO }, 3);
        expect(dispatched.map(([host]) => host)).toEqual(["here", "studio", "twin"]);
        expect(told(dispatched)).toEqual([
            [`twin can take it, with 0 open attempts of this loop; ${TWIN} studio`],
            [`twin can take it, with 0 open attempts of this loop; ${TWIN} studio`],
            [`studio can take it, with 1 open attempt of this loop; ${TWIN} twin`],
        ]);
    });

    it.each<[string, Computers, string | null]>([
        [
            "the hosts have one OS id and two state directories",
            { studio: STUDIO, mini: "ID-1 /mini/state" },
            OWN,
        ],
        ["the hosts' cannot be read", { studio: null, twin: null }, OWN],
        ["the loop's own cannot be read", { me: OWN, studio: STUDIO }, null],
    ])("says nothing when %s", async (_name, computers, own) => {
        const { asked, dispatched } = await run(computers, 1, own);
        const [first, second] = Object.keys(computers);
        expect(dispatched).toEqual([
            [
                "here",
                `${first} can take it, with 0 open attempts of this loop`,
                `${second} can take it, with 0 open attempts of this loop`,
            ],
        ]);
        expect(asked).toEqual([`${first} status`, `${second} status`]);
    });
});
