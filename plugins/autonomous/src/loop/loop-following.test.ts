import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { acquireLock } from "../attempts/lock.ts";
import { reconcileStep, type ReconcileData } from "../attempts/reconcile.ts";
import { capacityStep } from "../capacity/step.ts";
import {
    answeringHosts,
    ATTEMPT,
    dispatched,
    noneOf,
    pointersOf,
} from "../dispatch/test-fixtures.ts";
import type { HostRunResult } from "../hosts/contract.ts";
import { followed, status } from "../hosts/request-fixtures.ts";
import type { StatusAnswer } from "../hosts/request.ts";
import { config, trackers } from "../label-triage/test-fixtures.ts";
import type { RunReport } from "../report.ts";
import { main, type MainDeps } from "../run.ts";
import { copyPath, writeCopy } from "../update/fixtures/fake-cache.ts";
import { NOW } from "./test-fixtures.ts";

let dir: string;
let state: string;

beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "autonomous-loop-following-"));
    state = join(dir, "state");
});

afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
});

const unused = (): never => {
    throw new Error("unused");
};
const refused = () => Promise.resolve({ ok: false as const, error: "unused" });

const UNREACHABLE: HostRunResult = { kind: "unreachable", reason: "studio: no Rex server" };

type Tell = (iteration: number, launches: string[]) => StatusAnswer | HostRunResult;

// A run of the plugin with `studio` listed, whose loop is stopped in the wait after `iterations`.
async function run(argv: string[], tell: Tell, iterations = 1) {
    await writeCopy(dir, "3.9.0");
    const configPath = join(dir, "config.json");
    const base = config();
    const runner = { ...base.runner, updateCheckMinutes: 0 };
    const file = { ...base, hosts: [{ label: "studio" }], workspace: { root: dir }, runner };
    writeFileSync(configPath, JSON.stringify(file));
    const { contract, requests } = answeringHosts((_label, launches) =>
        tell(requests.length, launches),
    );
    const controller = new AbortController();
    const out: string[] = [];
    let waits = 0;
    const deps: MainDeps = {
        now: () => NOW,
        env: {
            AUTONOMOUS_CONFIG: configPath,
            AUTONOMOUS_STATE: state,
            AUTONOMOUS_HOST_RUNNER: "~/autonomous/src/run.ts",
            HOME: join(dir, "home"),
        },
        quota: { read: refused },
        login: refused,
        advice: refused,
        trackers: () => trackers([], {}),
        judgement: refused,
        chezmoi: refused,
        work: unused,
        selection: refused,
        sessions: unused,
        workspace: unused,
        naming: refused,
        pullRequests: () => unused(),
        context: unused,
        openspec: refused,
        openspecIn: () => refused,
        git: refused,
        plannotatorIn: () => refused,
        stdout: (text) => out.push(text),
        stderr: () => undefined,
        wait: () => {
            waits += 1;
            if (waits >= iterations) {
                controller.abort("received SIGTERM");
            }
            return Promise.resolve();
        },
        stopSignal: () => controller.signal,
        signalLoop: () => {},
        claude: refused,
        copyDir: copyPath(dir, "3.9.0"),
        hostContract: contract,
        steps: [reconcileStep, capacityStep],
    };
    await main([...argv, "--json"], deps);
    return { asked: requests, out };
}

function reports(): RunReport[] {
    return readFileSync(join(state, "loop.log"), "utf8")
        .split("\n")
        .filter((line) => line.startsWith('{"schema"'))
        .map((line) => JSON.parse(line) as RunReport);
}

const reconciled = (report: RunReport | undefined) => report?.steps[0]?.data as ReconcileData;

describe("The loop's pointer to a dispatched attempt", () => {
    it("Loop restarted", async () => {
        await dispatched(state);
        const { asked } = await run(["--loop", "--apply"], () =>
            status({ launches: [followed({})] }),
        );
        expect(asked).toMatchObject([
            { label: "studio", request: { op: "status", launches: ["launch-1"] } },
        ]);
        expect(reconciled(reports()[0]).attempts).toMatchObject([{ id: ATTEMPT, host: "studio" }]);
    });
});

describe("Which runs call hosts", () => {
    it.each([
        ["Dry iteration", ["--loop"]],
        ["a run outside the loop", ["--apply"]],
        ["a run with a task", ["--apply", "--task", "linear:DOT-120"]],
    ])("%s", async (_name, argv) => {
        const pointer = await dispatched(state);
        const { asked, out } = await run(argv, () => UNREACHABLE);
        expect(asked).toEqual([]);
        const report = JSON.parse(out.join("\n")) as RunReport;
        expect(report.steps[0]?.reasons).toContainEqual(
            expect.stringMatching(`^studio was not asked, still open there: ${ATTEMPT} `),
        );
        expect(report.steps[1]?.data).toMatchObject({
            work: { occupied: 1, dispatched: [{ attempt: ATTEMPT, host: "studio" }] },
        });
        expect(await pointersOf(state)).toEqual([pointer]);
    });

    it("a task loop", async () => {
        await dispatched(state);
        const argv = ["--loop", "--apply", "--task", "linear:DOT-120"];
        expect((await run(argv, () => UNREACHABLE)).asked).toEqual([]);
    });

    it("asks nothing before the iteration holds the run lock", async () => {
        await dispatched(state);
        const lock = await acquireLock(state);
        if (!lock.ok) {
            throw new Error(lock.error);
        }
        const { asked } = await run(["--loop", "--apply"], () => UNREACHABLE);
        await lock.release();
        expect(asked).toEqual([]);
        expect(reports()[0]?.lock).toBeDefined();
    });
});

describe("A host that does not answer keeps its attempts", () => {
    it("Host asleep for three iterations", async () => {
        const second = "launch-2";
        const task = { source: "linear", id: "DOT-10", title: "Another" } as const;
        const attempt = "linear:DOT-10:implement:1";
        await dispatched(state);
        await dispatched(state, { launch: second, task, attempt });
        const { asked } = await run(
            ["--loop", "--apply"],
            (iteration, launches) =>
                iteration < 4 ? UNREACHABLE : status({ launches: noneOf(launches) }),
            4,
        );
        expect(asked).toHaveLength(4);
        const [first, next, third, fourth] = reports();
        for (const report of [first, next, third]) {
            expect(report?.steps[0]?.reasons).toContainEqual(
                expect.stringMatching(
                    `^studio is unreachable, still open there: ${ATTEMPT}, ${attempt} `,
                ),
            );
            expect(report?.steps[1]?.data).toMatchObject({ work: { occupied: 2 } });
        }
        expect(reconciled(fourth).hosts).toMatchObject([{ unanswered: null, open: [] }]);
        expect(fourth?.steps[1]?.data).toMatchObject({ work: { occupied: 0 } });
    });
});
