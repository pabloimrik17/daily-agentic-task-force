// Beads tasks in the loop, with the steps of a run as they are: each machine has its own copy of the
// database, and only a push and a pull carry a change from one to the other.

import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { RESULT_SCHEMA } from "../attempts/result.ts";
import { attemptDir as attemptDirectory, receiptPath, resultPath } from "../attempts/state.ts";
import { fakeSessions, resolverOf } from "../attempts/test-fixtures.ts";
import { noteUnpushed, readUnpushed } from "../beads-push/record.ts";
import { updatePointer } from "../dispatch/pointers.ts";
import { dispatched, pushAnswer } from "../dispatch/test-fixtures.ts";
import { answers, followed, NOTHING_UNPUSHED, status, waiting } from "../hosts/request-fixtures.ts";
import type { HostRequest } from "../hosts/request.ts";
import type { BeadsSync, PushResult } from "../label-triage/trackers/beads-sync.ts";
import { task, trackers } from "../label-triage/test-fixtures.ts";
import { hasUnpushed, setUnpushed } from "../label-triage/unpushed.ts";
import { NOW } from "../quota-gate/test-fixtures.ts";
import type { RunReport } from "../report.ts";
import { main } from "../run.ts";
import {
    holdPrerequisites,
    locatedReader,
    selectWorkspace,
    workTask,
    type SelectWorkspace,
} from "../select/test-fixtures.ts";
import type { SelectData } from "../select/types.ts";
import { STAGES } from "../stages/registry.ts";
import { writeCopy } from "../update/fixtures/fake-cache.ts";
import { LAUNCHED, loopEdges, loopFile, noAttempts, type Edges } from "./dispatch-fixtures.ts";

let machine: SelectWorkspace;
let copyDirectory: string;

beforeEach(async () => {
    machine = selectWorkspace();
    copyDirectory = await writeCopy(machine.state, "3.9.0");
    holdPrerequisites();
    for (const stage of STAGES.values()) {
        vi.spyOn(stage, "prompt").mockReturnValue("the prompt");
    }
});

afterEach(async () => {
    vi.restoreAllMocks();
    await machine.remove();
});

// The labels of each open task.
type Database = Record<string, string[]>;

const at = (stage: string): string[] => ["personal", "AFK", stage];
const REFUSED = { ok: false, behind: false, error: "authentication failed" } as const;
const CANNOT = "this machine cannot push Beads: authentication failed";
const UNPUSHED = { state: "in step", unpushed: true } as const;

const launchedOn = (id: string, stage: string): object => ({
    ...LAUNCHED,
    attempt: { ...LAUNCHED.attempt, id: `beads:${id}:${stage}:1` },
});
const waits = (waited: string, reason: string): object => ({
    ...answers,
    ...NOTHING_UNPUSHED,
    op: "launch",
    outcome: "waits",
    waited,
    reason,
});

interface World {
    here: Database; // this machine's copy
    remote: Database;
    events: string[]; // each `bd dolt` call of this machine and each request, in order
}

// What a test's hosts answer; nothing for a `status` of hosts with no attempt.
interface Options extends Pick<Edges, "hosts" | "iterations" | "spent"> {
    here: Database;
    remote?: Database; // absent, in step with this machine's copy
    answering?: (request: HostRequest, world: World) => object | undefined;
    pushing?: (iteration: number) => PushResult;
    pulling?: (iteration: number) => Awaited<ReturnType<BeadsSync["pull"]>>;
    between?: (run: (...argv: string[]) => Promise<number>, world: World) => Promise<void>;
}

const loop = async (
    options: Options,
): Promise<
    World & {
        reports: RunReport[];
        created: string[];
        details: string[][]; // the detail lines of each iteration
        requests: { label: string; request: HostRequest }[];
    }
> => {
    const { here, remote = here, answering, pushing, pulling, between } = options;
    const world: World = { here, remote, events: [] };
    const unsent = new Set(Object.keys(here).filter((id) => here[id] !== remote[id]));
    const sent = (): Database =>
        Object.fromEntries(Object.entries(world.here).filter(([id]) => unsent.has(id)));
    const write = (id: string, change: (labels: string[]) => string[]): void => {
        world.here = { ...world.here, [id]: change(world.here[id] ?? []) };
        unsent.add(id);
    };
    let iteration = 1;
    const edges = loopEdges(machine, copyDirectory, {
        hosts: options.hosts ?? ["studio"],
        iterations: options.iterations ?? 1,
        ...(options.spent !== undefined && { spent: options.spent }),
        tasks: () => [],
        answering: (label, request) => {
            world.events.push(`${label} ${request.op}`);
            return answering?.(request, world) ?? noAttempts(request as never);
        },
    });
    const beads = (): ReturnType<typeof trackers>["beads"] => {
        const listed = Object.entries(world.here).map(([id, labels]) => task("beads", id, labels));
        const fake = trackers([], { beads: listed }).beads;
        return {
            ...fake,
            addLabel: async (id, label): ReturnType<typeof fake.addLabel> => {
                write(id, (labels) => [...labels, label]);
                return fake.addLabel(id, label);
            },
            removeLabel: async (id, label): ReturnType<typeof fake.removeLabel> => {
                write(id, (labels) => labels.filter((each) => each !== label));
                return fake.removeLabel(id, label);
            },
        };
    };
    const sync: BeadsSync = {
        remotes: async () => Promise.resolve({ ok: true, value: true }),
        pull: async () => {
            world.events.push("pull");
            const pulled = pulling?.(iteration) ?? { ok: true };
            if (pulled.ok) {
                world.here = { ...world.remote, ...sent() };
            }
            return Promise.resolve(pulled);
        },
        push: async () => {
            world.events.push("push");
            const pushed = pushing?.(iteration) ?? { ok: true };
            if (pushed.ok) {
                world.remote = { ...world.remote, ...sent() };
                unsent.clear();
            }
            return Promise.resolve(pushed);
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
        placement: async () => Promise.resolve({ ok: true, value: "Repo" }),
        create: async ({ attempt }) => {
            edges.created.push(attempt);
            return Promise.resolve({ ok: true, value: { id: "session-here", group: "Repo" } });
        },
        start: async () => Promise.resolve({ ok: true, value: undefined }),
        observe: async () => Promise.resolve({ ok: true, value: gone }),
    });
    const dependencies: typeof edges.deps = {
        ...edges.deps,
        sessions: () => resolverOf(sessions),
        trackers: () => ({ ...trackers([], {}), beads: beads() }),
        work: () => [
            locatedReader(
                "beads",
                Object.entries(world.here).map(([id, labels]) => workTask("beads", id, labels)),
                [],
            ),
        ],
        beadsSync: () => sync,
        wait: async (...given) => {
            iteration += 1;
            await between?.(async (...argv) => main(argv, dependencies), world);
            return edges.deps.wait(...given);
        },
    };
    expect(await main(["--loop", "--apply", "--json"], dependencies)).toBe(0);
    const reports = loopFile(machine, "loop.log")
        .split("\n")
        .filter((line) => line.includes('"autonomous.run.v2"'))
        .map((line) => JSON.parse(line) as RunReport);
    const details: string[][] = [];
    for (const line of loopFile(machine, "loop.notices").split("\n")) {
        if (line.includes(" · next ")) {
            details.push([]);
        } else if (line.startsWith("  ")) {
            details.at(-1)?.push(line);
        }
    }
    const { created, requests } = edges;
    return { ...world, reports, created, details, requests };
};

const stepOf = (report: RunReport | undefined, name: string): RunReport["steps"][number] => {
    const step = report?.steps.find((each) => each.step === name);
    if (step === undefined) {
        throw new Error(`no ${name} step`);
    }
    return step;
};

const excludedIn = (report: RunReport | undefined): SelectData["excluded"] =>
    (stepOf(report, "select").data as SelectData).excluded;

const isAlwaysSpent = (): boolean => true;

describe("The loop's machine pushes before a Beads launch elsewhere", () => {
    it("Labels written by the label triage: the push carries them before studio reads the task", async () => {
        const { events, reports } = await loop({
            here: { "X-20": at("implement") },
            remote: {},
            spent: isAlwaysSpent,
            answering: ({ op }, { remote }) => {
                const isThere = remote["X-20"]?.includes("implement") === true;
                const answer = isThere
                    ? launchedOn("X-20", "implement")
                    : waits("not-open", "beads:X-20 is not an open task");
                return op === "launch" ? answer : undefined;
            },
        });

        expect(events).toEqual(["studio status", "pull", "push", "studio launch"]);
        expect(stepOf(reports[0], "launch").outcome).toBe("advance");
    });

    it("Push fails: nothing is launched, and until one works the task can go to this machine", async () => {
        const { events, reports, created, details } = await loop({
            here: { "X-20": at("implement") },
            iterations: 3,
            spent: (iteration) => iteration < 3,
            pushing: () => REFUSED,
        });

        const again = ["studio status", "push", "pull"];
        expect(events).toEqual(["studio status", "pull", "push", ...again, ...again]);
        expect(stepOf(reports[0], "launch")).toMatchObject({ outcome: "wait", reasons: [CANNOT] });
        // In every report: in `launch` when it fails first, in `reconcile` when it is made again.
        for (const report of reports.slice(1)) {
            expect(stepOf(report, "reconcile").reasons).toContain(CANNOT);
            expect(stepOf(report, "reconcile").outcome).toBe("advance");
        }
        expect(excludedIn(reports[1])).toMatchObject([
            { reason: "no-host", stuck: false, detail: expect.stringContaining(CANNOT) as string },
        ]);
        expect(created).toEqual(["beads:X-20:implement:1"]);
        expect(details).toEqual([[`  ⚠ ${CANNOT} · Beads tasks stay on it`], [], []]);
    });

    it("The loop's machine cannot push, and then can: the task goes to studio again", async () => {
        const { events, details, reports } = await loop({
            here: { "X-20": at("implement") },
            iterations: 2,
            spent: isAlwaysSpent,
            pushing: (iteration) => (iteration === 1 ? REFUSED : { ok: true }),
            answering: ({ op }) => (op === "launch" ? launchedOn("X-20", "implement") : undefined),
        });

        // One made again beside the status call, then the one that comes before every launch there.
        expect(events.slice(3)).toEqual(["studio status", "push", "pull", "push", "studio launch"]);
        expect(stepOf(reports[1], "launch").outcome).toBe("advance");
        expect(details).toEqual([
            [`  ⚠ ${CANNOT} · Beads tasks stay on it`],
            ["  ⌂ this machine pushes Beads again"],
        ]);
    });

    it("stops making a failed push again once no host is listed, with an attempt still open there", async () => {
        await dispatched(machine.state);
        const file = path.join(machine.state, "config.json");
        const { events } = await loop({
            here: { "X-20": at("implement") },
            iterations: 2,
            spent: isAlwaysSpent,
            pushing: () => REFUSED,
            answering: ({ op }) =>
                op === "status"
                    ? status({ launches: [followed({ state: "started" })] })
                    : undefined,
            between: async () => {
                const settings = JSON.parse(await readFile(file, "utf8")) as object;
                await writeFile(file, JSON.stringify({ ...settings, hosts: [] }));
            },
        });

        expect(events).toEqual(["studio status", "pull", "push", "studio status"]);
    });

    it("Push rejected before a launch on another host: the launch step pulls once and pushes again", async () => {
        let pushes = 0;
        const { events, reports } = await loop({
            here: { "X-20": at("implement") },
            spent: isAlwaysSpent,
            pushing: () => {
                pushes += 1;
                return pushes === 1
                    ? { ok: false, behind: true, error: "the remote is ahead" }
                    : { ok: true };
            },
            answering: ({ op }) => (op === "launch" ? launchedOn("X-20", "implement") : undefined),
        });

        const again = ["pull", "push"];
        expect(events).toEqual(["studio status", "pull", "push", ...again, "studio launch"]);
        expect(stepOf(reports[0], "launch").outcome).toBe("advance");
        expect(reports[0]?.steps.filter(({ step }) => step === "beads-pull")).toHaveLength(1);
    });

    it("Push before a launch on another host: the record of unpushed triage answers stays", async () => {
        await setUnpushed(machine.state, NOW);
        const { events } = await loop({
            here: { "X-20": at("implement") },
            spent: isAlwaysSpent,
            answering: ({ op }) => (op === "launch" ? launchedOn("X-20", "implement") : undefined),
        });

        expect(events).toEqual(["studio status", "pull", "push", "studio launch"]);
        expect(await hasUnpushed(machine.state)).toBe(true);
    });

    it("Push repeated before the quota gate: an iteration that waits there pushes again and pulls nothing", async () => {
        const reason = "5-hour window at 97%";
        let asked = 0;
        const { events, reports } = await loop({
            here: { "X-20": at("implement") },
            iterations: 2,
            spent: isAlwaysSpent,
            pushing: () => REFUSED,
            answering: ({ op }) => {
                asked += op === "status" ? 1 : 0;
                return op === "status" && asked === 2
                    ? status({ launches: [], quota: { outcome: "wait", reason } })
                    : undefined;
            },
        });

        expect(events).toEqual(["studio status", "pull", "push", "studio status", "push"]);
        expect(stepOf(reports[1], "quota-gate")).toMatchObject({
            outcome: "wait",
            reasons: expect.arrayContaining([`studio: ${reason}`]) as string[],
        });
        expect(reports[1]?.steps.map(({ step }) => step)).not.toContain("beads-pull");
    });

    // The two copies start in step, and only the loop's own label triage writes. Studio answers from
    // the remote, which it pulls in each status call: `select` there leaves out a task that carries
    // triage-me or lacks a group.
    it.each([
        {
            write: "the removal of triage-me",
            scope: "personal" as const,
            before: [...at("verify"), "triage-me"],
            reason: "unmarked 1 task triage-me",
            isTold: (labels: string[]): boolean => !labels.includes("triage-me"),
        },
        {
            write: "the scope it derived",
            scope: "work" as const,
            before: ["nazaries", "AFK", "verify"],
            reason: "applied 1 label",
            isTold: (labels: string[]): boolean => labels.includes("work"),
        },
    ])(
        "Labels written by the label triage to a task held by studio: $write reaches studio, and the task goes on there",
        async ({ scope, before, reason, isTold }) => {
            const held = { source: "beads", id: "X-12", title: "Dispatch" } as const;
            const { launch } = await dispatched(machine.state, {
                task: held,
                attempt: "beads:X-12:implement:1",
                state: "completed",
            });
            await updatePointer(machine.state, launch, { open: false });
            const { requests, reports, events } = await loop({
                here: { "X-12": before },
                iterations: 4,
                answering: ({ op }, { remote }) => {
                    if (op === "launch") {
                        return launchedOn("X-12", "verify");
                    }
                    const told = waiting({ kind: "clear" }, { task: held, scope, stage: "verify" });
                    const tasks = isTold(remote["X-12"] ?? []) ? [told] : [];
                    return op === "status" ? status({ launches: [], tasks }) : undefined;
                },
            });

            expect(stepOf(reports[0], "label-triage").reasons).toContain(reason);
            const sent = requests.map(({ request }) => request).find(({ op }) => op === "launch");
            const seen = { events, last: excludedIn(reports.at(-1)) };
            expect(sent, JSON.stringify(seen)).toMatchObject({
                task: { id: "X-12" },
                stage: "verify",
            });
        },
    );

    it("Launch on the loop's machine: no push is made", async () => {
        const { events, created } = await loop({ here: { "X-20": at("implement") } });

        expect(created).toEqual(["beads:X-20:implement:1"]);
        expect(events).toEqual(["studio status", "pull"]);
    });
});

const heldByStudio = async (isOpen = false): Promise<void> => {
    const { launch } = await dispatched(machine.state, {
        task: { source: "beads", id: "X-12", title: "Dispatch" },
        attempt: "beads:X-12:implement:1",
        state: "completed",
    });
    if (!isOpen) {
        await updatePointer(machine.state, launch, { open: false });
    }
};

describe("The loop's machine pushes what it wrote to a task another host holds", () => {
    const MARKED = { "X-12": [...at("verify"), "triage-me"] };
    const quiet = ["studio status", "pull"];
    const pushing = ["studio status", "push", "pull"];

    it("once, in the iteration after the write", async () => {
        await heldByStudio();
        const { events, remote } = await loop({ here: MARKED, iterations: 4 });

        expect(events).toEqual([...quiet, ...pushing, ...quiet, ...quiet]);
        expect(remote["X-12"]).toEqual(at("verify"));
    });

    it("Loop restarted before the push: the first iteration of the new one makes it", async () => {
        await heldByStudio();
        const { events, here, remote } = await loop({ here: MARKED });
        expect(events).toEqual(quiet);

        const restarted = await loop({ here, remote, iterations: 2 });

        expect(restarted.events).toEqual([...pushing, ...quiet]);
        expect(await readUnpushed(machine.state)).toBeNull();
    });

    it("and once more before a Beads launch there in the same iteration", async () => {
        await noteUnpushed(machine.state, NOW);
        const { events } = await loop({
            here: { "X-20": at("implement") },
            spent: isAlwaysSpent,
            answering: ({ op }) => (op === "launch" ? launchedOn("X-20", "implement") : undefined),
        });

        expect(events).toEqual([...pushing, "push", "studio launch"]);
        expect(await readUnpushed(machine.state)).toBeNull();
    });

    it("in each iteration while that fails, told once, and no more once it worked", async () => {
        await heldByStudio();
        const { events, details, reports } = await loop({
            here: MARKED,
            iterations: 5,
            pushing: (iteration) => (iteration < 4 ? REFUSED : { ok: true }),
        });

        expect(events).toEqual([...quiet, ...pushing, ...pushing, ...pushing, ...quiet]);
        expect(
            reports.map((report) => stepOf(report, "reconcile").reasons.includes(CANNOT)),
        ).toEqual([false, true, true, false, false]);
        expect(details).toEqual([
            [],
            [`  ⚠ ${CANNOT} · Beads tasks stay on it`],
            [],
            ["  ⌂ this machine pushes Beads again"],
            [],
        ]);
    });

    it("not for a task that no other host holds: the push before its launch carries the write", async () => {
        const { events, here } = await loop({
            here: { "X-30": ["nazaries", "AFK", "verify"] },
            iterations: 2,
            answering: ({ op }) => (op === "launch" ? launchedOn("X-30", "verify") : undefined),
        });

        expect(here["X-30"]).toContain("work");
        expect(events).toEqual([...quiet, ...quiet, "push", "studio launch"]);
        expect(existsSync(path.join(machine.state, "beads-unpushed.json"))).toBe(false);
    });

    it.each([
        ["holds an attempt", true, quiet],
        ["holds none", false, ["pull"]],
    ])("not with no host listed, when the one it dispatched to %s", async (_, isOpen, each) => {
        await heldByStudio(isOpen);
        const { events } = await loop({
            hosts: [],
            here: MARKED,
            iterations: 2,
            answering: () => ({ kind: "unreachable", reason: "studio: no Rex server" }),
        });

        expect(events).toEqual([...each, ...each]);
        expect(await readUnpushed(machine.state)).not.toBeNull();
    });
});

describe("A Beads task the host reads differently", () => {
    it.each([
        ["Another database on the host", "not-open", "beads:X-20 is not an open task"],
        ["Another stage there", "stage-moved", "beads:X-20 is no longer in implement: it is in qa"],
    ])(
        "%s: not sent there again, not stuck, and another candidate goes",
        async (_, waited, reason) => {
            const { requests, reports, details } = await loop({
                here: { "X-20": at("implement"), "X-21": at("proposal") },
                iterations: 2,
                spent: isAlwaysSpent,
                answering: (request) => {
                    if (request.op !== "launch") {
                        return undefined;
                    }
                    return request.task.id === "X-20"
                        ? waits(waited, reason)
                        : launchedOn("X-21", "proposal");
                },
            });

            const asked = requests
                .map(({ request }) => request)
                .filter((request) => request.op === "launch")
                .map((request) => request.task.id);
            expect(asked).toEqual(["X-20", "X-21"]);
            expect(excludedIn(reports[1])).toMatchObject([
                {
                    id: "X-20",
                    reason: "no-host",
                    stuck: false,
                    detail: expect.stringContaining(`studio: ${reason}`) as string,
                },
            ]);
            expect(details).toEqual([[], []]);
        },
    );

    it("a pull that fails there is remembered nowhere: the task is sent again", async () => {
        const { requests } = await loop({
            here: { "X-20": at("implement") },
            iterations: 2,
            spent: isAlwaysSpent,
            answering: ({ op }) =>
                op === "launch" ? waits("beads-pull", "the pull failed: timed out") : undefined,
        });

        expect(requests.map(({ request }) => request.op)).toEqual([
            "status",
            "launch",
            "status",
            "launch",
        ]);
    });
});

describe("The pushes of a host", () => {
    it("Next stage in the same iteration: brought by the pull, without taken, and launched", async () => {
        await dispatched(machine.state, {
            task: { source: "beads", id: "X-12", title: "Dispatch" },
            attempt: "beads:X-12:implement:1",
        });
        const ended = followed({
            id: "beads:X-12:implement:1",
            state: "completed",
            action: "finalised",
            marker: { ok: true },
            session: null,
            stageNow: "verify",
        });
        const next = waiting(
            { kind: "clear" },
            {
                task: { source: "beads", id: "X-12", title: "Dispatch" },
                scope: "personal",
                stage: "verify",
            },
        );
        const { events, requests, details } = await loop({
            here: { "X-12": [...at("implement"), "taken"] },
            answering: ({ op }, world) => {
                if (op === "push") {
                    world.remote = { "X-12": at("verify") };
                    return pushAnswer({ outcome: "pushed" });
                }
                return op === "launch"
                    ? launchedOn("X-12", "verify")
                    : status({ launches: [ended], tasks: [next], beads: UNPUSHED });
            },
        });

        expect(events).toEqual(["studio status", "studio push", "pull", "push", "studio launch"]);
        expect(requests.at(-1)?.request).toMatchObject({ task: { id: "X-12" }, stage: "verify" });
        expect(details).toEqual([["  ✔ beads:X-12 implement → verify on studio"]]);
    });

    it("Three failures in a row: one line for the first and one for the fourth", async () => {
        let pushes = 0;
        const { reports, details } = await loop({
            here: {},
            iterations: 5,
            answering: ({ op }) => {
                if (op === "push") {
                    pushes += 1;
                    return pushAnswer(
                        pushes < 4
                            ? { outcome: "failed", reason: "authentication failed" }
                            : { outcome: "pushed" },
                    );
                }
                return status({ launches: [], beads: { ...UNPUSHED, unpushed: pushes < 4 } });
            },
        });

        const reason = "studio cannot push Beads: authentication failed";
        expect(
            reports.map((report) => stepOf(report, "reconcile").reasons.includes(reason)),
        ).toEqual([true, true, true, false, false]);
        expect(details).toEqual([
            [`  ⚠ ${reason} · the loop does not see its changes yet`],
            [],
            [],
            ["  ⌂ studio pushes Beads again"],
            [],
        ]);
    });

    it("works again when a command there pushed, and keeps quiet about one that did not answer", async () => {
        let asked = 0;
        const { details } = await loop({
            here: {},
            iterations: 3,
            answering: ({ op }) => {
                if (op === "push") {
                    return pushAnswer({ outcome: "failed", reason: "timed out" });
                }
                asked += 1;
                return asked === 2
                    ? { kind: "unreachable", reason: "studio: no Rex server" }
                    : status({ launches: [], beads: { ...UNPUSHED, unpushed: asked === 1 } });
            },
        });

        expect(details).toEqual([
            ["  ⚠ studio cannot push Beads: timed out · the loop does not see its changes yet"],
            [],
            ["  ⌂ studio pushes Beads again"],
        ]);
    });

    it("Host updated between its status answer and the push: no later request of this process goes to it", async () => {
        const { requests } = await loop({
            here: {},
            iterations: 3,
            answering: ({ op }) =>
                op === "push"
                    ? { ...pushAnswer({ outcome: "pushed" }), schema: "autonomous.host-answer.v3" }
                    : status({ launches: [], beads: UNPUSHED }),
        });

        expect(requests.map(({ request }) => request.op)).toEqual(["status", "push"]);
    });

    it("Host updated between its status answer and the push: no task goes to it in that iteration either", async () => {
        const { requests, reports, details } = await loop({
            here: { "X-20": at("implement") },
            spent: isAlwaysSpent,
            answering: ({ op }) =>
                op === "push"
                    ? { ...pushAnswer({ outcome: "pushed" }), schema: "autonomous.host-answer.v3" }
                    : status({ launches: [], beads: UNPUSHED }),
        });

        const reason =
            "studio answers with autonomous.host-answer.v3, which this loop does not read";
        expect(requests.map(({ request }) => request.op)).toEqual(["status", "push"]);
        expect(excludedIn(reports[0])).toMatchObject([
            {
                id: "X-20",
                detail: expect.stringContaining(`version unreadable: ${reason}`) as string,
            },
        ]);
        expect(stepOf(reports[0], "reconcile").reasons).toContain(
            `studio cannot push Beads: ${reason}`,
        );
        expect(details[0]?.[0]).toContain("⚠ studio cannot push Beads: studio answers with");
    });

    it("its line comes before the one of the Beads pull", async () => {
        const { details } = await loop({
            here: {},
            pulling: () => ({ ok: false, kind: "pull", error: "no network" }),
            answering: ({ op }) =>
                op === "push"
                    ? pushAnswer({ outcome: "failed", reason: "no network" })
                    : status({ launches: [], beads: UNPUSHED }),
        });

        expect(details).toEqual([
            [
                expect.stringMatching(/^ {2}⚠ studio cannot push Beads/),
                expect.stringMatching(/^ {2}⚠ Beads: the pull failed/),
            ],
        ]);
    });
});

describe("No hosts, no change", () => {
    it("Single machine: launching, finalising and moving Beads tasks only pulls once an iteration", async () => {
        const first = "beads:X-12:proposal:1";
        const { events, created, details } = await loop({
            hosts: [],
            here: { "X-12": at("proposal") },
            iterations: 3,
            between: async (run) => {
                const directory = attemptDirectory(machine.state, first);
                if (existsSync(receiptPath(directory))) {
                    return;
                }
                await writeFile(receiptPath(directory), "{}");
                await writeFile(
                    resultPath(directory),
                    JSON.stringify({
                        schema: RESULT_SCHEMA,
                        attempt: first,
                        outcome: "completed",
                        summary: "done",
                        artifacts: [],
                        finishedAt: "2026-11-14T09:00:00.000Z",
                    }),
                );
                expect(await run("--apply", "--transition", "beads:X-12")).toBe(0);
            },
        });

        expect(created).toContain(first);
        expect(details.flat()).toContain("  ✔ beads:X-12 proposal → implement");
        expect(events).toEqual(["pull", "pull", "pull"]);
        expect(existsSync(path.join(machine.state, "beads-unpushed.json"))).toBe(false);
    });
});
