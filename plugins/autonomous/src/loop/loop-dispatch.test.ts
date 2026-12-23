import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { launchStep } from "../attempts/launch.ts";
import { reconcileStep } from "../attempts/reconcile.ts";
import { listRecords } from "../attempts/state.ts";
import { fakeSessions, fakeWorkspace, resolverOf } from "../attempts/test-fixtures.ts";
import { capacityStep } from "../capacity/step.ts";
import { eligibleHosts } from "../dispatch/eligible.ts";
import { type DispatchData, dispatchStep } from "../dispatch/step.ts";
import { selecting } from "../dispatch/launch-fixtures.ts";
import { ATTEMPT, dispatched, pointersOf } from "../dispatch/test-fixtures.ts";
import type { HostContract, HostRunResult } from "../hosts/contract.ts";
import { answers, status } from "../hosts/request-fixtures.ts";
import { type HostRequest, parseHostRequest } from "../hosts/request.ts";
import { config, trackers } from "../label-triage/test-fixtures.ts";
import { openUsageSource } from "../quota-gate/openusage.ts";
import {
    ANA,
    fakeExec,
    fakeLogin,
    limits,
    NOW,
    provider,
    session,
    weekly,
} from "../quota-gate/test-fixtures.ts";
import type { RunReport } from "../report.ts";
import { main, type MainDeps } from "../run.ts";
import type { RunContext, Step } from "../runner.ts";
import {
    fakeChezmoi,
    holdPrerequisites,
    locatedReader,
    type SelectWorkspace,
    selectWorkspace,
    workTask,
} from "../select/test-fixtures.ts";
import { STAGES } from "../stages/registry.ts";
import { writeCopy } from "../update/fixtures/fake-cache.ts";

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

const succeed = <T>(value: T) => Promise.resolve({ ok: true as const, value });
const refused = () => Promise.resolve({ ok: false as const, error: "unused" });

const HOST_STATUS = JSON.stringify({
    schema: "autonomous.host-status.v1",
    version: "3.9.0",
    login: { ok: true, email: "person@example.com" },
    scope: { ok: true, scope: "personal" },
    quota: { outcome: "advance", reason: "" },
});

type LaunchReply = object | HostRunResult;

const LAUNCHED = {
    ...answers,
    op: "launch",
    outcome: "launched",
    attempt: { id: ATTEMPT, state: "started", session: "session-1" },
};

const printed = (value: object): HostRunResult => ({
    kind: "succeeded",
    stdout: JSON.stringify(value),
    stderr: "",
});

// Hosts that are in and answer `launch` with what `launching` gives; no launch reached one unless
// its answer says so.
function fakeHosts(launching: (label: string) => LaunchReply) {
    const requests: { label: string; request: HostRequest }[] = [];
    const none = () => Promise.resolve({ kind: "error" as const, reason: "unused" });
    const answer = (label: string, text: string): HostRunResult => {
        const parsed = parseHostRequest(text);
        if (parsed.kind !== "request") {
            throw new Error(`not a request: ${text}`);
        }
        const { request } = parsed;
        requests.push({ label, request });
        if (request.op === "status") {
            const launches = request.launches.map((launch) => ({ launch, kind: "none" }) as const);
            return printed(status({ launches }));
        }
        const reply = launching(label);
        return "kind" in reply ? reply : printed(reply);
    };
    const contract: HostContract = {
        run: (label, argv) =>
            Promise.resolve(
                argv.some((word) => word.includes("--host-request"))
                    ? answer(label, argv.at(-1)!)
                    : { kind: "succeeded", stdout: HOST_STATUS, stderr: "" },
            ),
        copyTo: none,
        copyFrom: none,
    };
    return { contract, requests };
}

const task = workTask("linear", "DOT-9", ["personal", "AFK", "implement"], { project: "repo" });

// Selects DOT-9 with its placement, from this iteration's hosts, this machine out of quota.
const select: Step = {
    id: "select",
    run: async (ctx: RunContext) => {
        const local = {
            host: { kind: "local" } as const,
            inventory: { state: "in" } as const,
            status: null,
            waits: [],
        };
        const others = await Promise.all(
            (ctx.hosts ?? []).map(async ({ label, inventory, status: reply, waits = [] }) => {
                const read = await reply;
                return {
                    host: { kind: "host", label } as const,
                    inventory: inventory ?? ({ state: "out", reason: "no longer listed" } as const),
                    status: read?.kind === "answered" ? read.answer : null,
                    waits,
                };
            }),
        );
        return selecting(eligibleHosts(task, "implement", null, [local, ...others]));
    },
    render: () => "[select]",
};

interface Options {
    hosts?: string[];
    iterations?: number;
    steps?: Step[];
    launching?: (label: string) => LaunchReply;
}

function setUp(options: Options) {
    const { hosts = ["studio"], iterations = 1, launching = () => LAUNCHED } = options;
    const base = config();
    const settings = {
        ...base,
        hosts: hosts.map((label) => ({ label })),
        workspace: { root: machine.root },
        runner: { ...base.runner, updateCheckMinutes: 0 },
    };
    const file = join(machine.state, "config.json");
    writeFileSync(file, JSON.stringify(settings));
    const controller = new AbortController();
    const { contract, requests } = fakeHosts(launching);
    const created: string[] = [];
    const sessions = fakeSessions({
        placement: () => succeed("Repo"),
        create: ({ attempt }) => {
            created.push(attempt);
            return succeed({ id: "session-here", group: "Repo" });
        },
        start: () => succeed(undefined),
    });
    const workspace = fakeWorkspace({
        prepare: () => succeed({ path: join(machine.root, "wt"), created: true }),
    });
    let waited = 0;
    const out: string[] = [];
    const deps: MainDeps = {
        now: () => NOW,
        env: {
            AUTONOMOUS_CONFIG: file,
            AUTONOMOUS_STATE: machine.state,
            AUTONOMOUS_HOST_RUNNER: "/opt/autonomous/src/run.ts",
            HOME: join(machine.state, "absent-home"),
        },
        quota: openUsageSource(
            fakeExec(limits({ claude: provider({ session: session(20), weekly: weekly(30) }) })),
        ),
        login: fakeLogin(ANA),
        advice: refused,
        trackers: () => trackers([], { linear: [task] }),
        judgement: refused,
        chezmoi: fakeChezmoi({ machineType: "personal" }, []),
        work: () => [locatedReader("linear", [task], [])],
        selection: refused,
        sessions: () => resolverOf(sessions),
        workspace: () => workspace,
        naming: refused,
        // Built before the mocked prerequisites, which read nothing.
        pullRequests: () => ({}) as ReturnType<MainDeps["pullRequests"]>,
        context: () => ({}) as ReturnType<MainDeps["context"]>,
        openspec: refused,
        openspecIn: () => refused,
        git: refused,
        plannotatorIn: () => refused,
        stdout: (text) => out.push(text),
        stderr: () => undefined,
        wait: () => {
            waited += 1;
            if (waited === iterations) {
                controller.abort("received SIGTERM");
            }
            return Promise.resolve();
        },
        stopSignal: () => controller.signal,
        signalLoop: () => {},
        claude: refused,
        copyDir,
        hostContract: contract,
        ...("steps" in options ? { steps: options.steps } : { steps: STEPS }),
    };
    return { deps, requests, created, out };
}

// One run that is no loop, or a dry iteration of one.
async function once(argv: string[], options: Options = {}) {
    const { deps, requests, created, out } = setUp(options);
    await main(argv, deps);
    return { requests, created, text: out.join("\n") };
}

// Runs the loop with --json and gives each iteration's report and the notices.
async function loop(options: Options = {}) {
    const { deps, requests, created } = setUp(options);
    expect(await main(["--loop", "--apply", "--json"], deps)).toBe(0);
    const log = readFileSync(join(machine.state, "loop.log"), "utf8");
    const reports = log
        .split("\n")
        .filter((line) => line.includes('"autonomous.run.v2"'))
        .map((line) => JSON.parse(line) as RunReport);
    const notices = readFileSync(join(machine.state, "loop.notices"), "utf8").split("\n");
    return {
        log,
        notices,
        reports,
        created,
        launches: requests
            .filter(({ request }) => request.op === "launch")
            .map(({ label }) => label),
        stepLines: notices.flatMap((line) => / ⋯ (\S+)/.exec(line)?.[1] ?? []),
        ran: reports.map(({ steps }) => steps.map(({ step }) => step)),
        last: reports.map(({ steps }) => steps.at(-1)!),
    };
}

const STEPS: Step[] = [reconcileStep, capacityStep, select, dispatchStep, launchStep];

describe("An iteration", () => {
    it("Steps with hosts listed", async () => {
        const { ran, stepLines, launches, created } = await loop();
        const order = ["reconcile", "capacity", "select", "dispatch", "launch"];
        expect(ran).toEqual([order]);
        expect(stepLines).toEqual(order);
        expect([launches, created]).toEqual([["studio"], []]);
        expect(await listRecords(machine.state)).toEqual([]);
        expect(await pointersOf(machine.state)).toMatchObject([{ attempt: ATTEMPT, open: true }]);
    });

    it("First iteration with hosts listed: the launch's lines name the host", async () => {
        const { notices, log } = await loop();
        const told = notices.filter((line) => line.includes("DOT-9"));
        expect(told).toEqual([
            expect.stringMatching(/ ⋯ launch \S+ implement linear:DOT-9 on studio$/),
            expect.stringMatching(/ ▶ launched \S+ implement linear:DOT-9 on studio · next /),
        ]);
        // The inventory's own lines say where the hosts run from.
        const after = (text: string, mark: string) => text.slice(text.indexOf(mark));
        expect(after(notices.join("\n"), "⋯ reconcile")).not.toContain("/opt/autonomous");
        expect(after(log, '"step-started"')).not.toContain("/opt/autonomous");
    });

    it("Several hosts with free capacity: launches one session, on one host", async () => {
        const { launches, created } = await loop({ hosts: ["studio", "laptop"] });
        expect([launches, created]).toEqual([["studio"], []]);
    });
});

describe("Ordered steps stop at the first non-advance", () => {
    // The steps a run has when the test gives none.
    it("Iteration with hosts listed", async () => {
        const { ran, created } = await loop({ steps: undefined });
        expect(ran[0]?.slice(3)).toEqual(["label-triage", "select", "dispatch", "launch"]);
        expect(created).toEqual([ATTEMPT]);
    });

    it("tells no path of a host's runner in the report", async () => {
        const { reports } = await loop();
        expect(JSON.stringify(reports)).not.toContain("/opt/autonomous");
    });

    it("does not launch when dispatch does not advance", async () => {
        const failing: Step = { ...select, run: () => Promise.resolve(selecting(undefined)) };
        const steps = [reconcileStep, capacityStep, failing, dispatchStep, launchStep];
        const { ran, launches, created } = await loop({ steps });
        expect(ran[0]?.at(-1)).toBe("dispatch");
        expect([launches, created]).toEqual([[], []]);
    });
});

describe("The dispatch step", () => {
    it("No host listed: the same steps and lines as before, launching here", async () => {
        const { ran, stepLines, log, created } = await loop({ hosts: [], steps: undefined });
        const order = ["reconcile", "capacity", "quota-gate", "label-triage", "select", "launch"];
        expect(ran).toEqual([order]);
        expect(stepLines).toEqual(order);
        expect(log).not.toContain("dispatch");
        expect(created).toEqual([ATTEMPT]);
    });

    it("No host listed, with an attempt still open on one taken off the list: launches here", async () => {
        const other = { source: "linear", id: "DOT-7", title: "Other" } as const;
        await dispatched(machine.state, { task: other, attempt: null });
        const { ran, log, created, launches } = await loop({ hosts: [], steps: undefined });
        expect(ran[0]?.slice(-2)).toEqual(["select", "launch"]);
        expect(log).not.toContain('"dispatch"');
        expect([launches, created]).toEqual([[], [ATTEMPT]]);
    });

    it("A dry iteration with hosts listed: says that no host was asked, then plans for this machine", async () => {
        const { text, requests, created } = await once(["--loop"], { steps: undefined });
        expect(text).toContain("[dispatch] advance (code)");
        expect(text).toContain(
            "- the other hosts are asked only with --apply, so a dry iteration cannot say where linear:DOT-9 would go",
        );
        expect(text).toContain("- would launch implement for linear:DOT-9");
        expect(text).toContain("- for this machine: the other hosts are asked only with --apply");
        expect([requests, created]).toEqual([[], []]);
        expect(await pointersOf(machine.state)).toEqual([]);
    });

    it.each([
        ["a dry run outside the loop", []],
        ["a run outside the loop", ["--apply"]],
    ])("does not run in %s", async (_, argv) => {
        const { text, requests } = await once(argv, { steps: undefined });
        expect(text).toContain("[launch] advance");
        expect(text).not.toContain("[dispatch]");
        expect(text).not.toContain("the other hosts");
        expect(requests).toEqual([]);
    });
});

describe("The loop's memory of the hosts", () => {
    const placed = ({ reports }: Awaited<ReturnType<typeof loop>>) =>
        reports.map(({ steps }) => steps.find(({ step }) => step === "dispatch")?.reasons);

    it("Worktree cannot be prepared: the host is out in the next iteration, and the task goes elsewhere", async () => {
        const failed = { ...answers, ok: false, op: "launch", reason: "wt: no space left" };
        const run = await loop({
            hosts: ["studio", "laptop"],
            iterations: 2,
            launching: (label) => (label === "studio" ? failed : LAUNCHED),
        });
        expect(run.last.map(({ outcome, reasons }) => [outcome, reasons[0]])).toEqual([
            ["not-evaluable", "studio: wt: no space left"],
            ["advance", `launched ${ATTEMPT} on laptop`],
        ]);
        expect(run.launches).toEqual(["studio", "laptop"]);
        const told = run.reports[1]?.steps.find(({ step }) => step === "dispatch")?.data;
        expect((told as DispatchData).others.map(({ why }) => why).join()).toMatch(
            /studio.*launch failed.*wt: no space left/,
        );
        expect(await pointersOf(machine.state)).toMatchObject([
            expect.anything(),
            expect.anything(),
        ]);
    });

    it("Prerequisite missing on one host: the next iteration sends the task to another", async () => {
        const waits = {
            ...answers,
            op: "launch",
            outcome: "waits",
            waited: "prerequisites",
            reason: "no proposal",
        };
        const run = await loop({
            hosts: ["studio", "laptop"],
            iterations: 2,
            launching: (label) => (label === "studio" ? waits : LAUNCHED),
        });
        expect(run.last.map(({ outcome }) => outcome)).toEqual(["wait", "advance"]);
        expect(run.launches).toEqual(["studio", "laptop"]);
    });

    it("Host updated before the loop restarts: a host whose schema is not read is asked for no other launch", async () => {
        const run = await loop({
            iterations: 2,
            launching: () => ({ ...LAUNCHED, schema: "autonomous.host-answer.v2" }),
        });
        expect(run.launches).toEqual(["studio"]);
        expect(placed(run)[1]?.[0]).toBe("no host can take linear:DOT-9");
        expect(placed(run)[1]?.join()).toMatch(/studio.*version unreadable/);
    });
});
