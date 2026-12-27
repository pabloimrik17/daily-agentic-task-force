// What a host changed while it answered an iteration that ended before `select`: the next iteration
// whose `select` runs tells it. Only the edges of the machine are faked.

import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { attemptDir, recordPath } from "../attempts/state.ts";
import { capacityStep } from "../capacity/step.ts";
import * as pointers from "../dispatch/pointers.ts";
import { ATTEMPT, dispatched } from "../dispatch/test-fixtures.ts";
import { excluded, followed, waiting } from "../hosts/request-fixtures.ts";
import type { HostTask } from "../hosts/request-host-task.ts";
import type { StatusAnswer, StatusRequest } from "../hosts/request.ts";
import type { RunReport } from "../report.ts";
import { main, type MainDeps } from "../run.ts";
import {
    fakePullRequests,
    holdPrerequisites,
    type SelectWorkspace,
    selectWorkspace,
    workTask,
} from "../select/test-fixtures.ts";
import type { SelectData, WorkTask } from "../select/types.ts";
import { writeCopy } from "../update/fixtures/fake-cache.ts";
import { loopEdges, loopFile, noAttempts } from "./dispatch-fixtures.ts";

let machine: SelectWorkspace;
let copyDir: string;

beforeEach(async () => {
    machine = selectWorkspace();
    copyDir = await writeCopy(machine.state, "3.9.0");
    holdPrerequisites();
});

afterEach(async () => {
    vi.restoreAllMocks();
    await machine.remove();
});

const DONE = "pull request #12 is merged; the task is closed and no longer carries ready-to-merge";
const FAILED = "pull request #12 is merged; the task could not be closed: gh failed";

const merged = excluded({ reason: "merged", detail: DONE });
const failed = excluded({ reason: "merged", detail: FAILED, retry: true });
const inReview = (draft: "marked-ready" | null, minutes: number) =>
    excluded({
        reason: "waiting-for-review-bots",
        wait: {
            pullRequest: { number: 12, url: "https://example.test/pull/12" },
            draft,
            bots: [],
            running: [],
            reasons: [`coderabbit is waiting, ${minutes} minutes left`],
        },
    });
const marked = inReview("marked-ready", 10);
const clear = waiting({ kind: "clear" });
const unread = waiting({ kind: "unreadable", error: "gh failed" }, { scope: null, stage: null });
const dot7 = (told: HostTask): HostTask => ({ ...told, task: { ...told.task, id: "DOT-7" } });

const NO_QUOTA = { outcome: "wait", reason: "weekly window exhausted" } as const;

interface Iteration {
    quota: boolean; // here and on studio
    tasks: HostTask[] | "asleep"; // what studio answers of the tasks it holds
}

const spent = (...tasks: HostTask[]): Iteration => ({ quota: false, tasks });
const ready = (...tasks: HostTask[]): Iteration => ({ quota: true, tasks });

interface Extra {
    listed?: WorkTask[]; // by the loop's own tracker
    answer?: (request: StatusRequest) => Partial<StatusAnswer>;
    arrange?: (deps: MainDeps) => void;
}

async function run(iterations: Iteration[], { listed = [], answer, arrange }: Extra = {}) {
    let asked = 0;
    const { deps } = loopEdges(machine, copyDir, {
        tasks: () => listed,
        iterations: iterations.length,
        spent: (iteration) => iterations[iteration - 1]?.quota === false,
        answering: (_label, request) => {
            const now = iterations[asked];
            if (request.op !== "status" || now === undefined) {
                throw new Error(`unexpected ${request.op}`);
            }
            asked += 1;
            return now.tasks === "asleep"
                ? { kind: "unreachable", reason: "studio: no Rex server" }
                : {
                      ...noAttempts(request),
                      tasks: now.tasks,
                      ...(now.quota ? {} : { quota: NO_QUOTA }),
                      ...answer?.(request),
                  };
        },
    });
    arrange?.(deps);
    expect(await main(["--loop", "--apply", "--json"], deps)).toBe(0);
    const reports = loopFile(machine, "loop.log")
        .split("\n")
        .filter((line) => line.includes('"autonomous.run.v2"'))
        .map((line) => JSON.parse(line) as RunReport);
    const selections = reports.map(
        ({ steps }) => steps.find(({ step }) => step === "select")?.data as SelectData | undefined,
    );
    return {
        // Null for an iteration without `select`.
        told: selections.map(
            (data) => data?.excluded.map(({ id, detail }) => `${id}: ${detail}`) ?? null,
        ),
        selections,
        summaries: loopFile(machine, "loop.notices")
            .split("\n")
            .filter((line) => line.includes(" · next ")),
    };
}

const TOLD = `DOT-9: studio: ${DONE}`;

describe("An iteration that ends before select, with a host's answer", () => {
    const malformed = () => {
        const file = recordPath(attemptDir(machine.state, "linear:DOT-1:implement:1"));
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, "{");
        return file;
    };

    it.each<[string, string, () => Promise<Extra> | Extra]>([
        [
            "reconcile cannot read an attempt of this machine",
            "reconcile",
            () => {
                const file = malformed();
                return {
                    arrange: (deps) => {
                        const { wait } = deps;
                        deps.wait = (...args) => {
                            rmSync(file, { force: true });
                            return wait(...args);
                        };
                    },
                };
            },
        ],
        [
            "a pointer cannot be saved",
            "reconcile",
            async () => {
                await dispatched(machine.state);
                vi.spyOn(pointers, "updatePointer").mockRejectedValueOnce(new Error("disk full"));
                const ended = followed({ id: ATTEMPT, state: "completed", action: "finalised" });
                return {
                    answer: ({ launches }) => ({ launches: launches.length > 0 ? [ended] : [] }),
                };
            },
        ],
        [
            "every kind of slot is full",
            "capacity",
            () => {
                const full = { step: "capacity", tier: "code", outcome: "wait" } as const;
                vi.spyOn(capacityStep, "run").mockResolvedValueOnce({
                    ...full,
                    reasons: ["every kind of slot is full"],
                    data: null,
                });
                return {};
            },
        ],
        [
            "the quota here cannot be read and no host has any",
            "quota-gate: openusage failed",
            () => ({
                arrange: (deps) => {
                    const { quota } = deps;
                    const read = vi.fn(() => quota.read());
                    read.mockResolvedValueOnce({ ok: false, error: "openusage failed" });
                    deps.quota = { ...quota, read };
                },
            }),
        ],
        ["nobody has quota", "quota-gate", () => ({})],
    ])("%s: the next one tells the merge, counted", async (name, step, setUp) => {
        const first = name.includes("quota") ? spent(merged) : ready(merged);
        const { told, summaries } = await run([first, ready(), ready()], await setUp());
        expect(summaries[0]).toContain(`: ${step}`);
        expect(told).toEqual([null, [TOLD], []]);
        expect(summaries[1]).toContain("⏸ nothing to launch: select: 1 merged");
        expect(summaries[2]).toContain("⏸ nothing to launch: select: no open task");
    });
});

describe("What the loop kept of its hosts' changes", () => {
    it("adds up over several iterations, with those of the one that tells them", async () => {
        const other = dot7(merged);
        const { told, summaries } = await run([
            spent(merged),
            spent(other),
            ready({ ...merged, task: { ...merged.task, id: "DOT-5" } }),
        ]);
        expect(told.slice(0, 2)).toEqual([null, null]);
        expect(told[2]?.toSorted()).toEqual(
            ["DOT-5", "DOT-7", "DOT-9"].map((id) => `${id}: studio: ${DONE}`),
        );
        expect(summaries[2]).toContain("select: 3 merged");
    });

    it.each<[string, Iteration[], string]>([
        ["the host still answers it", [spent(merged), ready(merged)], TOLD],
        ["the close failed, then succeeded", [spent(failed), spent(merged), ready()], TOLD],
        [
            "the close failed and fails again",
            [spent(failed), ready(failed)],
            `DOT-9: studio: ${FAILED}`,
        ],
        [
            "the close failed and the host is silent",
            [spent(failed), { quota: true, tasks: "asleep" }],
            `DOT-9: studio: ${FAILED}`,
        ],
        [
            "the host cannot read its tracker any more",
            [spent(merged), spent(unread), ready(unread)],
            TOLD,
        ],
        ["the draft it marked was merged since", [spent(marked), spent(merged), ready()], TOLD],
    ])("told once, with the latest word: %s", async (_name, iterations, line) => {
        const { told } = await run(iterations);
        expect(told.at(-1)).toEqual([line]);
    });

    it("forgets a merge whose task the host holds open again", async () => {
        const { told } = await run([spent(merged), ready(clear)]);
        expect(told).toEqual([null, []]);
    });

    it("keeps a merge that a select which could not evaluate did not tell", async () => {
        const { told } = await run([ready(merged), ready()], {
            arrange: (deps) => {
                const { chezmoi } = deps;
                deps.chezmoi = vi
                    .fn(chezmoi)
                    .mockResolvedValueOnce({ ok: false, error: "no chezmoi" });
            },
        });
        expect(told).toEqual([[], [TOLD]]);
    });

    it.each<[string, HostTask[], string[]]>([
        [
            "still waits, with what the host says now",
            [inReview(null, 3)],
            ["coderabbit is waiting, 3 minutes left"],
        ],
        ["waits for nothing more there", [clear], []],
        ["is not in the answer", [], []],
    ])("a marked draft of a task the loop does not list, which %s", async (_name, now, reasons) => {
        const { selections } = await run([spent(marked), ready(...now), ready(...now)]);
        expect(selections[1]?.excluded).toMatchObject([
            {
                id: "DOT-9",
                reason: "waiting-for-review-bots",
                host: "studio",
                wait: { pullRequest: { number: 12 }, draft: "marked-ready", reasons },
            },
        ]);
        expect(selections[2]?.excluded).toEqual([]);
    });

    it("a marked draft of a task the loop lists: told on its line, once", async () => {
        const listed = [workTask("linear", "DOT-9", ["personal", "AFK", "external-review"])];
        const now = ready(inReview(null, 3));
        const { selections } = await run([spent(marked), now, now], {
            listed,
            arrange: (deps) => {
                deps.pullRequests = fakePullRequests([], { found: null });
            },
        });
        const markedReady = { host: "studio", pullRequest: { number: 12 } };
        expect(selections[1]?.excluded).toMatchObject([{ id: "DOT-9", markedReady }]);
        expect(selections[2]?.excluded).toHaveLength(1);
        expect(selections[2]?.excluded[0]).not.toHaveProperty("markedReady");
    });
});
