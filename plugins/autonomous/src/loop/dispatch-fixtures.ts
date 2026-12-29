import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { fakeSessions, fakeWorkspace, resolverOf } from "../attempts/test-fixtures.ts";
import { ATTEMPT, noneOf } from "../dispatch/test-fixtures.ts";
import type { HostContract, HostRunResult } from "../hosts/contract.ts";
import { answers, status } from "../hosts/request-fixtures.ts";
import {
    parseHostRequest,
    type HostRequest,
    type StatusAnswer,
    type StatusRequest,
} from "../hosts/request.ts";
import { config, trackers } from "../label-triage/test-fixtures.ts";
import type { PullRequests } from "../pull-request/port.ts";
import { fakeForges } from "../pull-request/test-fixtures.ts";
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
import type { MainDeps as MainDependencies } from "../run.ts";
import type { Step } from "../runner.ts";
import { fakeChezmoi, locatedReader, type SelectWorkspace } from "../select/test-fixtures.ts";
import type { WorkTask } from "../select/types.ts";

export const RUNNER = "/opt/autonomous/src/run.ts";

const HOST_STATUS = {
    schema: "autonomous.host-status.v1",
    version: "3.9.0",
    login: { ok: true, email: "person@example.com" },
    scope: { ok: true, scope: "personal" },
    quota: { outcome: "advance", reason: "" },
};

export const LAUNCHED = {
    ...answers,
    op: "launch",
    outcome: "launched",
    attempt: { id: ATTEMPT, state: "started", session: "session-1" },
    warnings: [],
};

export const noAttempts = ({ launches }: StatusRequest): StatusAnswer =>
    status({ launches: noneOf(launches) });

const succeed = async <T>(value: T) => Promise.resolve({ ok: true as const, value });
const refused = async () => Promise.resolve({ ok: false as const, error: "unused" });

const printed = (value: object): HostRunResult => ({
    kind: "succeeded",
    stdout: JSON.stringify(value),
    stderr: "",
});

export type Answering = (label: string, request: HostRequest) => object | HostRunResult;

// Hosts that the inventory finds in, and that answer each request with what `answering` gives.
function fakeHosts(answering: Answering) {
    const requests: { label: string; request: HostRequest }[] = [];
    const none = async () => Promise.resolve({ kind: "error" as const, reason: "unused" });
    const answer = (label: string, text: string): HostRunResult => {
        const parsed = parseHostRequest(text);
        if (parsed.kind !== "request") {
            throw new Error(`not a request: ${text}`);
        }
        requests.push({ label, request: parsed.request });
        const reply = answering(label, parsed.request);
        return "kind" in reply ? reply : printed(reply);
    };
    const contract: HostContract = {
        run: async (label, argv) =>
            Promise.resolve(
                argv.some((word) => word.includes("--host-request"))
                    ? answer(label, argv.at(-1)!)
                    : printed(HOST_STATUS),
            ),
        copyTo: none,
        copyFrom: none,
    };
    return { contract, requests };
}

export interface Edges {
    answering: Answering;
    tasks: () => WorkTask[]; // read again by each step
    hosts?: string[];
    iterations?: number;
    steps?: Step[]; // absent, those of a run
    spent?: (iteration: number) => boolean; // whether this machine has no quota, from 1
}

// `main`'s dependencies with only the machine's edges faked: a `personal` machine that can launch.
export function loopEdges(machine: SelectWorkspace, copyDir: string, edges: Edges) {
    const { answering, tasks, hosts = ["studio"], iterations = 1, steps, spent } = edges;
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
    const { contract, requests } = fakeHosts(answering);
    const created: string[] = [];
    const sessions = fakeSessions({
        placement: async () => succeed("Repo"),
        create: async ({ attempt }) => {
            created.push(attempt);
            return succeed({ id: "session-here", group: "Repo" });
        },
        start: async () => succeed(undefined),
    });
    const workspace = fakeWorkspace({
        prepare: async () => succeed({ path: join(machine.root, "wt"), created: true }),
    });
    let waited = 0;
    const out: string[] = [];
    const dependencies: MainDependencies = {
        now: () => NOW,
        env: {
            AUTONOMOUS_CONFIG: file,
            AUTONOMOUS_STATE: machine.state,
            AUTONOMOUS_HOST_RUNNER: RUNNER,
            HOME: join(machine.state, "absent-home"),
        },
        quota: openUsageSource(async (args) => {
            const used = spent?.(waited + 1) === true ? 100 : 30;
            const claude = provider({ session: session(20), weekly: weekly(used) });
            return fakeExec(limits({ claude }))(args);
        }),
        login: fakeLogin(ANA),
        advice: refused,
        trackers: () => trackers([], { linear: tasks() }),
        judgement: refused,
        chezmoi: fakeChezmoi({ machineType: "personal" }, []),
        work: () => [locatedReader("linear", tasks(), [])],
        selection: refused,
        sessions: () => resolverOf(sessions),
        workspace: () => workspace,
        naming: refused,
        // Built before the mocked prerequisites, which read nothing.
        forges: () => fakeForges(() => ({}) as PullRequests),
        context: () => ({}) as ReturnType<MainDependencies["context"]>,
        openspec: refused,
        openspecIn: () => refused,
        git: refused,
        plannotatorIn: () => refused,
        stdout: (text) => out.push(text),
        stderr: (text) => out.push(text),
        wait: async () => {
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
        ...(steps !== undefined && { steps }),
    };
    return { deps: dependencies, requests, created, workspace, out };
}

export function loopFile(machine: SelectWorkspace, name: "loop.log" | "loop.notices"): string {
    return readFileSync(join(machine.state, name), "utf8");
}
