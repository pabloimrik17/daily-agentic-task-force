// Where the waits of external-review and wrap-up find the pull request (spec review-bots), with real
// clones: the branch is only on GitHub, and `here` has not fetched it.

import { rmSync } from "node:fs";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AttemptRecord } from "../attempts/record.ts";
import { writeRecord } from "../attempts/state.ts";
import { record, tempState } from "../attempts/test-fixtures.ts";
import type { Exec } from "../exec.ts";
import { config } from "../label-triage/test-fixtures.ts";
import { renderMarker } from "../publish/markers.ts";
import type { PullRequestsFactory } from "../pull-request/port.ts";
import { ALL_PASSED, comment, thread } from "../review-bots/test-fixtures.ts";
import { gitSync, isolatedGit, temporaryDirectories } from "../stages/test-fixtures.ts";
import { type Clones, copiedClones } from "../workspace/clone-fixtures.ts";
import { selectCandidates } from "./candidates.ts";
import { selectStep, stageWaitChecks } from "./step.ts";
import {
    fakePullRequests,
    fakeSelection,
    holdPrerequisites,
    locatedReader,
    type PullRequestFacts,
    REPOSITORY,
    selectContext,
    workTask,
} from "./test-fixtures.ts";
import type { WorkTask } from "./types.ts";

const BRANCH = "feature/DOT-9-old-title";
const IN_REVIEW = ["personal", "AFK", "external-review"];
const WRAPPING = ["personal", "AFK", "wrap-up"];
const TASK = workTask("linear", "DOT-9", IN_REVIEW, { title: "Old title" });
const NOWHERE = workTask("linear", "DOT-1", IN_REVIEW, { title: "Never pushed" });

const dirs = temporaryDirectories("step-wait-branch");
const setUp = copiedClones(dirs, { name: REPOSITORY, branch: BRANCH, change: "add-x" });

beforeEach(() => holdPrerequisites());

afterEach(async () => {
    vi.restoreAllMocks();
    await dirs.removeAll();
});

interface Run {
    records?: AttemptRecord[];
    facts?: PullRequestFacts;
}

// `fetches` counts the git processes that fetch; `lookups` holds the directory of each pull request
// port and each branch looked up.
async function context({ root }: Clones, tasks: WorkTask[], run: Run = {}) {
    const state = dirs.track(tempState());
    for (const each of run.records ?? []) {
        await writeRecord(state, each);
    }
    const calls: string[] = [];
    const git = vi.fn<Exec>(isolatedGit);
    const port = fakePullRequests(calls, { checkRuns: ALL_PASSED, ...run.facts });
    const pullRequests: PullRequestsFactory = (directory) => {
        calls.push(`pr in ${directory}`);
        return port(directory);
    };
    const ctx = selectContext({
        workspace: { root, state, remove: () => Promise.resolve() },
        calls,
        readers: [locatedReader("linear", tasks, calls)],
        pullRequests,
        selection: fakeSelection(() => ({ ok: false, error: "one candidate at a time" })),
    });
    return {
        ctx: { ...ctx, io: { ...ctx.io, git } },
        fetches: () => git.mock.calls.filter(([args]) => args.includes("fetch")).length,
        lookups: () => calls.filter((call) => /^pr (?:in|find) /.test(call)),
    };
}

async function select(clones: Clones, tasks: WorkTask[], run: Run = {}) {
    const { ctx, ...counted } = await context(clones, tasks, run);
    const { data } = await selectStep.run(ctx);
    const waits = data.excluded.map(({ id, reason, detail, wait }) => ({
        id,
        reason,
        why: wait?.reasons ?? detail,
    }));
    return { data, waits, fetches: counted.fetches(), lookups: counted.lookups() };
}

const waitingFor = (id: string, ...why: unknown[]) => ({
    id,
    reason: "waiting-for-review-bots",
    why,
});

const pushAs = ({ elsewhere }: Clones, name: string) =>
    gitSync(["-C", elsewhere, "push", "origin", `${BRANCH}:refs/heads/${name}`]);

const recordOf = (overrides: Partial<AttemptRecord["workspace"]>) =>
    record({
        id: "linear:DOT-9:qa:1",
        task: { source: "linear", id: "DOT-9", title: "Old title" },
        stage: "qa",
        state: "completed",
        workspace: { ...record().workspace, ...overrides },
    });

describe("The pull request of a task in external-review or wrap-up", () => {
    it("No attempt record: the settled pull request of its branch makes the task a candidate, and the chosen task's reading reuses the fetch", async () => {
        const clones = setUp();
        const { data, waits, fetches, lookups } = await select(clones, [TASK]);

        expect(waits).toEqual([]);
        expect(data.selected).toMatchObject({ id: "DOT-9", stage: "external-review" });
        expect(lookups).toEqual([
            `pr in ${clones.here}`,
            `pr find ${BRANCH}`,
            `pr in ${clones.here}`,
        ]);
        expect(fetches).toBe(1);
    });

    it("No attempt record and an edited title: finds the branch by the task's id", async () => {
        const { data, lookups } = await select(setUp(), [{ ...TASK, title: "New title" }]);

        expect(data.selected).toMatchObject({ id: "DOT-9" });
        expect(lookups).toContain(`pr find ${BRANCH}`);
    });

    it("Several branches and no record: waits, with a reason that names both", async () => {
        const clones = setUp();
        pushAs(clones, "feature/DOT-9-other");
        const { waits, lookups } = await select(clones, [{ ...TASK, title: "New title" }]);

        expect(waits).toEqual([
            waitingFor(
                "DOT-9",
                `several branches match DOT-9: ${BRANCH}, feature/DOT-9-other; delete or rename the ones that are not the task's`,
            ),
        ]);
        expect(lookups).toEqual([]);
    });

    it("Workspace removed: the record's branch is looked up in its repository, with no fetch in the waits", async () => {
        const clones = setUp();
        const path = dirs.make("worktree");
        rmSync(path, { recursive: true });
        const records = [recordOf({ repository: clones.here, branch: "feature/recorded", path })];
        const { waits, fetches, lookups } = await select(clones, [TASK], {
            records,
            facts: { checkRuns: [] },
        });

        expect(waits).toMatchObject([{ id: "DOT-9", reason: "waiting-for-review-bots" }]);
        expect(lookups).toEqual([`pr in ${clones.here}`, "pr find feature/recorded"]);
        expect(fetches).toBe(0);
    });

    it("reads the branch of the latest record by its creation, whatever its attempt number", async () => {
        const clones = setUp();
        const at = (day: number) => [
            { state: "completed" as const, at: `2026-01-0${day}T00:00:00.000Z` },
        ];
        const repository = clones.here;
        const early = recordOf({ repository, branch: "feature/early" });
        const late = recordOf({ repository, branch: "feature/late" });
        const { lookups } = await select(clones, [TASK], {
            records: [
                { ...early, id: "linear:DOT-9:qa:2", attempt: 2, history: at(1) },
                { ...late, history: at(2) },
            ],
            facts: { checkRuns: [] },
        });

        expect(lookups).toContain("pr find feature/late");
        expect(lookups).not.toContain("pr find feature/early");
    });

    it("a branch that exists nowhere: waits, and says so without looking for a pull request", async () => {
        const { waits, lookups } = await select(setUp(), [NOWHERE]);

        expect(waits).toEqual([
            waitingFor(
                "DOT-1",
                "the branch feature/DOT-1-never-pushed exists neither on this machine nor on GitHub; push it from the machine that has it, or move the task back to an earlier stage",
            ),
        ]);
        expect(lookups).toEqual([]);
    });

    it("a branch with no open pull request: waits, and names the branch", async () => {
        const { waits } = await select(setUp(), [TASK], { facts: { found: null } });

        expect(waits).toEqual([
            waitingFor("DOT-9", `the branch ${BRANCH} has no open pull request`),
        ]);
    });
});

describe("A task in wrap-up with no attempt record", () => {
    const task = { ...TASK, labels: WRAPPING };

    it("waits for replies in the decision threads of its branch's pull request", async () => {
        const marker = renderMarker({
            kind: "decision",
            attempt: "linear:DOT-9:wrap-up:1",
            finding: "f1",
        });
        const asked = thread([comment("octocat", `Fix or defer?\n${marker}`, undefined, "OWNER")]);
        const { waits, fetches } = await select(setUp(), [task], { facts: { threads: [asked] } });

        expect(waits).toEqual([
            {
                id: "DOT-9",
                reason: "waiting-for-replies",
                why: "waiting for your replies in 1 decision thread",
            },
        ]);
        expect(fetches).toBe(1);
    });

    it("is selected once nothing is waited for, with one fetch for both waits and the reading", async () => {
        const { data, fetches } = await select(setUp(), [task]);

        expect(data.selected).toMatchObject({ id: "DOT-9", stage: "wrap-up" });
        expect(fetches).toBe(1);
    });
});

describe("One fetch per repository in a step", () => {
    const fetching = expect.stringContaining("fetching the branches of") as string;

    it("two tasks with no record cost one fetch", async () => {
        const { data, waits, fetches } = await select(setUp(), [NOWHERE, TASK]);

        expect(waits).toMatchObject([{ id: "DOT-1" }]);
        expect(data.selected).toMatchObject({ id: "DOT-9" });
        expect(fetches).toBe(1);
    });

    it("a fetch that failed is not made again for the second task", async () => {
        const clones = setUp();
        gitSync(["-C", clones.here, "remote", "set-url", "origin", "/nowhere"]);
        const { waits, fetches } = await select(clones, [NOWHERE, TASK]);

        expect(waits).toEqual([waitingFor("DOT-1", fetching), waitingFor("DOT-9", fetching)]);
        expect(fetches).toBe(2); // one failed fetch is tried once more
    });

    it("another step fetches again", async () => {
        const { ctx, fetches } = await context(setUp(), [TASK]);
        await selectStep.run(ctx);
        await selectStep.run(ctx);

        expect(fetches()).toBe(2);
    });

    it.each(["implement", "qa", "ready-to-merge"])(
        "a task in %s costs the waits none",
        async (stage) => {
            const task = { ...TASK, labels: ["personal", "AFK", stage] };
            const { ctx, fetches } = await context(setUp(), [task]);
            const found = await selectCandidates([task], {
                config: config(),
                details: (listed) => Promise.resolve({ ok: true, value: [...listed] }),
                ...stageWaitChecks(ctx, config(), []),
            });

            expect(found).toMatchObject({ ok: true, value: { candidates: [{ stage }] } });
            expect(fetches()).toBe(0);
        },
    );
});

describe("stageWaitChecks with nothing known, as a task loop's launch calls it", () => {
    async function checks(clones: Clones) {
        const { ctx, fetches } = await context(clones, []);
        const settings = { ...config(), workspace: { root: clones.root } };
        return { ...stageWaitChecks(ctx, settings, []), fetches };
    }
    const located = { ...TASK, project: REPOSITORY };

    it("lists the repositories itself, and shares one fetch between waits made at the same time", async () => {
        const { wait, wrapUp, fetches } = await checks(setUp());

        expect(await Promise.all([wait(located), wrapUp(located)])).toEqual([null, null]);
        expect(fetches()).toBe(1);
    });

    it("a workspace root that cannot be read, or a task with no repository there: waits, with the reason", async () => {
        const clones = setUp();
        const gone = await checks({ ...clones, root: `${clones.root}/gone` });
        const { wait, fetches } = await checks(clones);

        expect((await gone.wait(located))?.reasons).toEqual([
            expect.stringContaining("cannot be read"),
        ]);
        expect((await wait({ ...TASK, project: "lost" }))?.reasons).toEqual([
            "no repository under the workspace root matches linear signals [lost]",
        ]);
        expect(fetches()).toBe(0);
    });
});
