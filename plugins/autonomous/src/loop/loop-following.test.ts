import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { acquireLock } from "../attempts/lock.ts";
import { reconcileStep, type ReconcileData } from "../attempts/reconcile.ts";
import { LOCK_POLL_MS, lockClock } from "../attempts/test-fixtures.ts";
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
import { fakeForges } from "../pull-request/test-fixtures.ts";
import type { RunReport } from "../report.ts";
import { main, type MainDeps as MainDependencies } from "../run.ts";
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
const refused = async () => Promise.resolve({ ok: false as const, error: "unused" });

const UNREACHABLE: HostRunResult = { kind: "unreachable", reason: "studio: no Rex server" };

type Tell = (iteration: number, launches: string[]) => StatusAnswer | HostRunResult;

// A run of the plugin with `studio` listed, whose loop is stopped in the wait after `iterations`.
async function run(
    argv: string[],
    tell: Tell,
    iterations = 1,
    polled?: (elapsedMs: number, stop: () => void) => void,
) {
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
    const stop = () => {
        controller.abort("received SIGTERM");
    };
    const clock = lockClock(NOW, (elapsed) => polled?.(elapsed, stop));
    let waits = 0;
    const dependencies: MainDependencies = {
        now: clock.now,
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
        forges: () => fakeForges(unused),
        context: unused,
        openspec: refused,
        openspecIn: () => refused,
        git: refused,
        plannotatorIn: () => refused,
        stdout: (text) => out.push(text),
        stderr: () => undefined,
        wait: async (ms) => {
            if (ms === LOCK_POLL_MS) {
                return clock.wait(ms);
            }
            waits += 1;
            if (waits >= iterations) {
                stop();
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
    await main([...argv, "--json"], dependencies);
    return { asked: requests, out };
}

function reports(): RunReport[] {
    return readFileSync(join(state, "loop.log"), "utf8")
        .split("\n")
        .filter((line) => line.startsWith('{"schema"'))
        .map((line) => JSON.parse(line) as RunReport);
}

// The detail lines of each iteration, in order.
function details(): string[][] {
    const told: string[][] = [];
    for (const line of readFileSync(join(state, "loop.notices"), "utf8").split("\n")) {
        if (line.includes(" · next ")) {
            told.push([]);
        } else if (line.startsWith("  ")) {
            told.at(-1)?.push(line);
        }
    }
    return told;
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
});

describe("An iteration that finds the run lock held", () => {
    const LOOP = ["--loop", "--apply"];

    async function holdLock(): Promise<() => Promise<void>> {
        const lock = await acquireLock(state);
        if (!lock.ok) {
            throw new Error(lock.error);
        }
        return lock.release;
    }
    const notices = () => readFileSync(join(state, "loop.notices"), "utf8");

    it("asks no host and tells nothing of one when its wait runs out", async () => {
        await dispatched(state);
        const release = await holdLock();
        const { asked } = await run(LOOP, () => UNREACHABLE);
        await release();
        expect(asked).toEqual([]);
        expect(reports()).toMatchObject([{ lock: {}, steps: [] }]);
        expect(notices()).not.toContain("studio unreachable");
    });

    it.each([
        ["the loop", LOOP],
        ["a task loop", [...LOOP, "--task", "linear:DOT-9"]],
    ])("asks no host and tells nothing of one when a stop ends the wait of %s", async (_, argv) => {
        const pointer = await dispatched(state);
        const release = await holdLock();
        const { asked, out } = await run(
            argv,
            () => UNREACHABLE,
            1,
            (elapsed, stop) => {
                if (elapsed === 120_000) {
                    stop();
                }
            },
        );
        await release();
        expect(asked).toEqual([]);
        expect(out.at(-1)).toContain("■ loop stopped");
        expect(out.join("\n")).not.toMatch(/studio unreachable| · next /);
        expect(await pointersOf(state)).toEqual([pointer]);
    });

    it("asks the hosts once it has the lock, which it holds as the loop", async () => {
        await dispatched(state);
        const release = await holdLock();
        let freed: Promise<void> | undefined;
        const holders: unknown[] = [];
        const { asked } = await run(
            LOOP,
            () => {
                holders.push(JSON.parse(readFileSync(join(state, "run.lock"), "utf8")));
                return UNREACHABLE;
            },
            1,
            (elapsed) => {
                if (elapsed === 120_000) {
                    freed = release();
                }
            },
        );
        await freed;
        expect(asked).toHaveLength(1);
        expect(holders).toMatchObject([{ holder: "the loop" }]);
        const lines = notices().split("\n");
        const at = (text: string) => lines.findIndex((line) => line.includes(text));
        expect(at("⋯ busy: run lock held by another run")).toBeGreaterThan(0);
        expect(at("⌂ studio unreachable")).toBeGreaterThan(at("⋯ busy"));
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

describe("A host that keeps failing to reconcile an attempt", () => {
    const failing = (error: string) => {
        const launch = { ...followed({}), error };
        return status({ launches: [launch] });
    };
    const NO_REX = failing("rex: no server");
    const FINE = status({ launches: [followed({})] });
    const TOLD = `  ⚠ cannot reconcile ${ATTEMPT} on studio: rex: no server · it keeps its slot`;

    it("tells it once, in the second iteration in a row that fails, and again after one that does not", async () => {
        await dispatched(state);
        const answers = [NO_REX, FINE, NO_REX, NO_REX, NO_REX, FINE, NO_REX, NO_REX];
        await run(["--loop", "--apply"], (iteration) => answers[iteration - 1]!, answers.length);
        expect(details()).toEqual([[], [], [], [TOLD], [], [], [], [TOLD]]);
    });

    const completed = { before: "completed", state: "completed" } as const;
    const owed = (detail: string) => {
        const launch = followed({ ...completed, action: "cleanup-pending", detail }, true);
        return status({ launches: [launch] });
    };
    const toldOf = (cause: string) => TOLD.replace("rex: no server", cause);
    const warnings = () => details().map((lines) => lines.filter((line) => line.includes("⚠")));

    it("tells a session it keeps failing to remove, not counting what it answers from its records", async () => {
        await dispatched(state);
        const locked = status({ launches: [followed(completed, true)], tasks: null });
        const busy = owed("rex: busy");
        const answers = [busy, locked, busy, busy];
        await run(["--loop", "--apply"], (iteration) => answers[iteration - 1]!, answers.length);
        expect(warnings()).toEqual([[], [], [toldOf("rex: busy")], []]);
    });

    it("counts a `taken` it cannot remove in the same row as an error", async () => {
        await dispatched(state);
        const limited = owed("linear: rate limited");
        const answers = [NO_REX, limited, limited];
        await run(["--loop", "--apply"], (iteration) => answers[iteration - 1]!, answers.length);
        expect(warnings()).toEqual([[], [toldOf("linear: rate limited")], []]);
    });

    it("counts neither way an iteration in which the host's run lock was held", async () => {
        await dispatched(state);
        const locked = status({ launches: [followed({})], tasks: null });
        const answers = [NO_REX, locked, NO_REX, locked, NO_REX, NO_REX];
        await run(["--loop", "--apply"], (iteration) => answers[iteration - 1]!, answers.length);
        expect(details()).toEqual([[], [], [TOLD], [], [], []]);
    });

    it("does not tell it again for another error, nor after an iteration the host did not answer", async () => {
        await dispatched(state);
        const answers = [NO_REX, NO_REX, failing("rex: timed out"), UNREACHABLE, NO_REX, NO_REX];
        await run(["--loop", "--apply"], (iteration) => answers[iteration - 1]!, answers.length);
        expect(details().map((lines) => lines.filter((line) => line.includes("⚠")))).toEqual([
            [],
            [TOLD],
            [],
            [],
            [],
            [],
        ]);
    });
});
