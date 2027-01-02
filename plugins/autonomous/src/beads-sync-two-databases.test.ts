// The Beads sync around dispatched work with real databases: the trackers, the pulls and the pushes
// run `bd`, and only a push and a pull carry a change from one machine to the other. Rex, Claude, the
// quota and GitHub are fakes.

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { RESULT_SCHEMA } from "./attempts/result.ts";
import {
    attemptDir as attemptDirectory,
    listRecords,
    receiptPath,
    resultPath,
} from "./attempts/state.ts";
import { fakeSessions, resolverOf } from "./attempts/test-fixtures.ts";
import { readUnpushed } from "./beads-push/record.ts";
import type { AutonomousConfig } from "./config.ts";
import { pointersOf } from "./dispatch/test-fixtures.ts";
import type { HostContract } from "./hosts/contract.ts";
import { cliBeadsSync } from "./label-triage/trackers/beads-sync.ts";
import { cliTrackers } from "./label-triage/trackers/cli.ts";
import { trackers } from "./label-triage/test-fixtures.ts";
import { loopEdges, loopFile, type Edges } from "./loop/dispatch-fixtures.ts";
import { installedBd, realBeads, type RealBeads } from "./real-beads-fixtures.ts";
import type { RunReport } from "./report.ts";
import { main, type MainDeps as MainDependencies } from "./run.ts";
import { cliWork } from "./select/readers/cli.ts";
import {
    holdPrerequisites,
    REPOSITORY,
    selectWorkspace,
    type SelectWorkspace,
} from "./select/test-fixtures.ts";
import type { SelectData } from "./select/types.ts";
import { STAGES } from "./stages/registry.ts";
import { writeCopy } from "./update/fixtures/fake-cache.ts";

const SETUP_MS = 60_000;
const TEST_MS = 60_000;

const LISTING = "dolt remote list --json";
const PULL = [LISTING, "dolt pull", "conflicts list --json"];
const PUSH = [LISTING, "dolt push --no-adopt"];

const on = (name: string, calls: string[]): string[] => calls.map((call) => `${name} ${call}`);

const isSync = (event: string): boolean => / (?:dolt|conflicts|request) /.test(event);

const isOn = (event: string, machines: readonly string[]): boolean =>
    machines.some((name) => event.startsWith(`${name} `));

const PROPOSAL = "beads:x-12:proposal:1";
const IMPLEMENT = "beads:x-12:implement:1";

interface Ran {
    code: number;
    out: string;
    err: string[];
}

interface Machine {
    workspace: SelectWorkspace;
    created: string[]; // the attempt of each session made here
    dependencies: MainDependencies;
    run: (...argv: string[]) => Promise<Ran>;
}

let beads: RealBeads;
const workspaces: SelectWorkspace[] = [];

const readingFrom = (workspace: SelectWorkspace, directory: string): void => {
    const file = path.join(workspace.state, "config.json");
    const settings = JSON.parse(readFileSync(file, "utf8")) as AutonomousConfig;
    const { sources } = settings;
    const own = {
        beads: { ...sources.beads, directory },
        github: { ...sources.github, enabled: false },
        linear: { ...sources.linear, enabled: false },
    };
    writeFileSync(file, JSON.stringify({ ...settings, sources: own }));
};

// A machine with the database `name`, whose sessions are gone once they are looked at.
const machineWith = async (name: string, edges: Partial<Edges>): Promise<Machine> => {
    const workspace = selectWorkspace();
    workspaces.push(workspace);
    const copyDirectory = await writeCopy(workspace.state, "3.9.0");
    const { deps: base } = loopEdges(workspace, copyDirectory, {
        hosts: [],
        tasks: () => [],
        answering: () => ({ kind: "error", reason: "unused" }),
        ...edges,
    });
    readingFrom(workspace, beads.directoryOf(name));
    const created: string[] = [];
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
            created.push(attempt);
            return Promise.resolve({ ok: true, value: { id: `on-${name}`, group: "Repo" } });
        },
        start: async () => Promise.resolve({ ok: true, value: undefined }),
        observe: async () => Promise.resolve({ ok: true, value: gone }),
    });
    const dependencies: MainDependencies = {
        ...base,
        sessions: () => resolverOf(sessions),
        trackers: (config) => ({ ...trackers([], {}), beads: cliTrackers(config).beads }),
        work: cliWork,
        beadsSync: cliBeadsSync,
    };
    const run = async (...argv: string[]): Promise<Ran> => {
        const out: string[] = [];
        const err: string[] = [];
        const code = await main(argv, {
            ...dependencies,
            stdout: (text) => {
                out.push(text);
            },
            stderr: (text) => {
                err.push(text);
            },
        });
        return { code, out: out.join("\n"), err };
    };
    return { workspace, created, dependencies, run };
};

// Rex, with each call run as the host's own command.
const reaching = (host: Machine): HostContract => {
    const unused = async (): ReturnType<HostContract["copyTo"]> =>
        Promise.resolve({ kind: "error", reason: "no copies here" });
    return {
        run: async (label, argv): ReturnType<HostContract["run"]> => {
            const isRequest = argv.some((word) => word.includes("--host-request"));
            const given = argv.at(-1) ?? "";
            if (isRequest) {
                beads.note(`${label} request ${(JSON.parse(given) as { op: string }).op}`);
            }
            const { code, out, err } = await host.run(
                ...(isRequest ? ["--host-request", given] : ["--host-status"]),
            );
            return code === 0
                ? { kind: "succeeded", stdout: out, stderr: err.join("\n") }
                : { kind: "failed", code, stdout: out, stderr: err.join("\n") };
        },
        copyTo: unused,
        copyFrom: unused,
    };
};

// What the session of the proposal does last: its stage is done, and it moves the task on.
const endProposal = async ({ workspace, run }: Machine): Promise<Ran> => {
    const directory = attemptDirectory(workspace.state, PROPOSAL);
    writeFileSync(receiptPath(directory), "{}");
    writeFileSync(
        resultPath(directory),
        JSON.stringify({
            schema: RESULT_SCHEMA,
            attempt: PROPOSAL,
            outcome: "completed",
            summary: "done",
            artifacts: [],
            finishedAt: "2026-11-14T09:00:00.000Z",
        }),
    );
    return run("--apply", "--transition", "beads:x-12");
};

interface Iteration {
    events: string[]; // the syncs of its machines and the requests, in order
    report: RunReport;
}

interface Looping {
    machines: string[]; // whose events count: the other test runs at the same time
    contract?: HostContract;
    between: () => Promise<Ran>; // once, after the first iteration
}

const loop = async (
    machine: Machine,
    { machines, contract, between }: Looping,
): Promise<{ iterations: Iteration[]; ended: Ran | undefined; endEvents: string[] }> => {
    const marks = [beads.events().length];
    const mark = (): void => {
        marks.push(beads.events().length);
    };
    let ended: Ran | undefined;
    const told: string[] = [];
    const code = await main(["--loop", "--apply", "--json"], {
        ...machine.dependencies,
        ...(contract !== undefined && { hostContract: contract }),
        stderr: (text) => {
            told.push(text);
        },
        wait: async (...given) => {
            mark();
            if (ended === undefined) {
                ended = await between();
                mark();
            }
            return machine.dependencies.wait(...given);
        },
    });
    expect(code, told.join("\n")).toBe(0);
    const reports = loopFile(machine.workspace, "loop.log")
        .split("\n")
        .filter((line) => line.includes('"autonomous.run.v2"'))
        .map((line) => JSON.parse(line) as RunReport);
    const [first = [], endEvents = [], second = []] = marks.map((start, index) =>
        beads
            .events()
            .slice(start, marks[index + 1])
            .filter((event) => isSync(event) && isOn(event, machines)),
    );
    const iterations = [first, second].map((events, index) => ({
        events,
        report: reports[index]!,
    }));
    return { iterations, ended, endEvents };
};

const stepOf = ({ steps }: RunReport, name: string): RunReport["steps"][number] | undefined =>
    steps.find(({ step }) => step === name);

const selectedIn = (report: RunReport): SelectData["selected"] | undefined =>
    (stepOf(report, "select")?.data as SelectData | undefined)?.selected;

const isUnpushed = async ({ workspace }: Machine): Promise<boolean> =>
    (await readUnpushed(workspace.state)) !== null;

const createTask = (name: string): void => {
    const labels = ["personal", "AFK", "proposal", REPOSITORY].join(",");
    beads.run(name, "create", "Dispatch", "--id", "x-12", "--labels", labels);
};

const AT_PROPOSAL = ["AFK", "personal", "proposal", "repo"];
const AT_IMPLEMENT = ["AFK", "by-autonomous", "implement", "personal", "repo"];

describe.skipIf(installedBd === undefined)("Beads with real databases (needs bd)", () => {
    beforeAll(() => {
        beads = realBeads(installedBd!);
        vi.stubEnv("PATH", beads.searchPath);
        beads.init("laptop");
        beads.copy("laptop", "alone");
        beads.share("laptop", "shared");
        beads.clone("studio", "shared");
        beads.share("alone", "own");
        holdPrerequisites();
        for (const stage of STAGES.values()) {
            vi.spyOn(stage, "prompt").mockReturnValue("the prompt");
        }
    }, SETUP_MS);

    afterAll(async () => {
        vi.restoreAllMocks();
        vi.unstubAllEnvs();
        await Promise.all(workspaces.map(async ({ remove }) => remove()));
        beads.remove();
    });

    it.concurrent(
        "a task labelled here is launched on studio, finalised there and read back with its new stage and without taken",
        async () => {
            createTask("laptop");
            expect(beads.labels("studio")).toEqual({});
            const studio = await machineWith("studio", {});
            const laptop = await machineWith("laptop", {
                hosts: ["studio"],
                iterations: 2,
                spent: () => true,
            });
            let launched: Record<string, string[]> = {};

            const { iterations, ended, endEvents } = await loop(laptop, {
                machines: ["laptop", "studio"],
                contract: reaching(studio),
                between: async () => {
                    expect(studio.created, "launched on studio").toEqual([PROPOSAL]);
                    launched = beads.labels("studio");
                    return endProposal(studio);
                },
            });
            const [first, second] = iterations;

            expect(first?.events).toEqual([
                "studio request status",
                ...on("studio", PULL),
                ...on("laptop", PULL),
                ...on("laptop", PUSH),
                "studio request launch",
                ...on("studio", PULL),
                "studio request push",
                ...on("studio", PUSH),
            ]);
            expect(launched).toEqual({
                "x-12": [...AT_PROPOSAL, "by-autonomous", "taken"].toSorted(),
            });

            expect(ended).toMatchObject({ code: 0, err: ["Beads: pushed from this machine"] });
            expect(endEvents).toEqual(on("studio", PUSH));

            expect(second?.events).toEqual([
                "studio request status",
                ...on("studio", PULL),
                "studio request push",
                ...on("studio", PUSH),
                ...on("laptop", PULL),
                ...on("laptop", PUSH),
                "studio request launch",
                ...on("studio", PULL),
                "studio request push",
                ...on("studio", PUSH),
            ]);
            expect(loopFile(laptop.workspace, "loop.notices")).toContain(
                "✔ beads:x-12 proposal → implement on studio",
            );
            expect(selectedIn(second!.report)).toMatchObject({ id: "x-12", stage: "implement" });
            // As the second iteration's pull left it: the launch that followed is only on studio.
            expect(beads.labels("laptop")).toEqual({ "x-12": AT_IMPLEMENT });
            expect(beads.labels("studio")).toEqual({
                "x-12": [...AT_IMPLEMENT, "taken"].toSorted(),
            });

            expect(studio.created).toEqual([PROPOSAL, IMPLEMENT]);
            expect(laptop.created).toEqual([]);
            const records = await listRecords(studio.workspace.state);
            expect(Object.fromEntries(records.map(({ id, state }) => [id, state]))).toEqual({
                [PROPOSAL]: "completed",
                [IMPLEMENT]: "started",
            });
            const pointers = await pointersOf(laptop.workspace.state);
            expect(
                Object.fromEntries(pointers.map(({ attempt, open }) => [attempt, open])),
            ).toEqual({ [PROPOSAL]: false, [IMPLEMENT]: true });
            expect(await isUnpushed(studio)).toBe(false);
        },
        TEST_MS,
    );

    it.concurrent(
        "No hosts, no change: launching, moving and finalising a task only pulls, once an iteration",
        async () => {
            createTask("alone");
            const alone = await machineWith("alone", { iterations: 2 });

            const { iterations, ended, endEvents } = await loop(alone, {
                machines: ["alone"],
                between: async () => endProposal(alone),
            });

            expect(iterations.map(({ events }) => events)).toEqual([
                on("alone", PULL),
                on("alone", PULL),
            ]);
            expect(ended).toMatchObject({ code: 0, err: [] });
            expect(endEvents).toEqual([]);
            expect(alone.created).toEqual([PROPOSAL, IMPLEMENT]);
            expect(beads.labels("alone")).toEqual({
                "x-12": [...AT_IMPLEMENT, "taken"].toSorted(),
            });
            expect(existsSync(path.join(alone.workspace.state, "beads-unpushed.json"))).toBe(false);
        },
        TEST_MS,
    );
});
