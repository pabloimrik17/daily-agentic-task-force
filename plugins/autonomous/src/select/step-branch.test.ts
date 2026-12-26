// The branch of the chosen task in the step (spec task-branch), with real clones.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { tempState } from "../attempts/test-fixtures.ts";
import type { IterationHost } from "../dispatch/iteration-hosts.ts";
import { answered, iterationHost } from "../dispatch/test-fixtures.ts";
import type { Exec } from "../exec.ts";
import { appendStuck, UNREAD_ONCE } from "../loop/files.ts";
import type { StepResult } from "../runner.ts";
import { gitSync, isolatedGit, temporaryDirectories } from "../stages/test-fixtures.ts";
import {
    type Clones,
    commitFiles,
    copiedClones,
    pushFiles,
    takeBranch,
} from "../workspace/clone-fixtures.ts";
import { selectStep } from "./step.ts";
import {
    fakeSelection,
    holdPrerequisites,
    locatedReader,
    REPOSITORY,
    selectContext,
    workTask,
} from "./test-fixtures.ts";
import type { WorkTask } from "./types.ts";

const BRANCH = "feature/DOT-9-old-title";
const TASK = workTask("linear", "DOT-9", ["personal", "AFK", "implement"], { title: "Old title" });
const OTHER = workTask("linear", "DOT-1", ["personal", "grill-me"]);

const dirs = temporaryDirectories("step-branch");
const setUp = copiedClones(dirs, { name: REPOSITORY, branch: BRANCH, change: "add-x" });

beforeEach(() => holdPrerequisites());

afterEach(async () => {
    vi.restoreAllMocks();
    await dirs.removeAll();
});

interface Run {
    state?: string;
    git?: Exec;
    hosts?: IterationHost[];
}

function select({ root }: Clones, tasks: WorkTask[], run: Run = {}) {
    const { state = dirs.track(tempState()), git = isolatedGit, hosts } = run;
    const calls: string[] = [];
    const quota: StepResult = {
        step: "quota-gate",
        tier: "code",
        outcome: "advance",
        reasons: [],
        data: { local: "advance" },
    };
    const ctx = selectContext({
        workspace: { root, state, remove: () => Promise.resolve() },
        calls,
        readers: [locatedReader("linear", tasks, calls)],
        results: [quota],
        selection: fakeSelection(() => ({ ok: false, error: "one candidate at a time" })),
        args: { loop: true },
    });
    return selectStep.run({
        ...ctx,
        io: { ...ctx.io, git },
        ...(hosts === undefined ? {} : { hosts }),
    });
}

describe("A refusal excludes only its task", () => {
    it("Next candidate in the same iteration: a diverged branch is excluded with its reason, and the second task is selected", async () => {
        const clones = setUp();
        takeBranch(clones, BRANCH);
        gitSync(["-C", clones.here, "checkout", BRANCH]);
        commitFiles(clones.here, ["src/here.ts"]);
        gitSync(["-C", clones.here, "checkout", "main"]);
        pushFiles(clones, ["src/elsewhere.ts"]);

        const result = await select(clones, [TASK, OTHER]);

        expect(result.outcome).toBe("advance");
        expect(result.data.excluded).toMatchObject([
            {
                id: "DOT-9",
                reason: "prerequisites",
                detail: `the branch ${BRANCH} has diverged: 1 commit only on this machine and 1 only on GitHub; merge or rebase the two by hand, then push`,
                stuck: true,
            },
        ]);
        expect(result.data.selected).toMatchObject({ id: "DOT-1" });
    });

    it("a task whose branch is only on GitHub is selected", async () => {
        const result = await select(setUp(), [TASK, OTHER]);

        expect(result.data.excluded).toEqual([]);
        expect(result.data.selected).toMatchObject({ id: "DOT-9" });
    });
});

describe("A failed read of the branch", () => {
    function unreachable(): Clones {
        const clones = setUp();
        gitSync(["-C", clones.here, "remote", "set-url", "origin", "/nowhere"]);
        return clones;
    }
    const fetching = expect.stringContaining("fetching the branches of") as string;

    it("is not evaluable the first time, and excludes nothing", async () => {
        const result = await select(unreachable(), [TASK, OTHER]);

        expect(result.outcome).toBe("not-evaluable");
        expect(result.reasons).toEqual([fetching]);
        expect(result.data.excluded).toEqual([]);
        expect(result.data.unreadable).toEqual({ source: "linear", id: "DOT-9", reason: fetching });
    });

    it("excludes a remembered task as unreadable, and goes on to the next one", async () => {
        const state = dirs.track(tempState());
        for (const task of ["linear:DOT-9", "linear:DOT-1"]) {
            await appendStuck(state, { task, exclusion: UNREAD_ONCE, detail: "the fetch failed" });
        }

        const result = await select(unreachable(), [TASK, OTHER], { state });

        expect(
            result.data.excluded.map(({ id, reason, detail }) => ({ id, reason, detail })),
        ).toEqual(
            ["DOT-9", "DOT-1"].map((id) => ({
                id,
                reason: "unreadable-prerequisites",
                detail: fetching,
            })),
        );
        expect(result.data.selected).toBeNull();
    });
});

describe("Task launched on another host", () => {
    const studio = iterationHost("studio", [], answered({ launches: [] }));

    // The git calls of a select whose only task has `scope`; only `studio` accepts work tasks.
    async function gitCallsOf(scope: "work" | "personal") {
        const commands: (string | undefined)[] = [];
        const git: Exec = (args, input) => {
            commands.push(args[2]);
            return isolatedGit(args, input);
        };
        const task = { ...TASK, labels: [scope, "AFK", "implement"] };
        const result = await select(setUp(), [task], { git, hosts: [studio] });
        expect(result.data.selected).toMatchObject({ id: "DOT-9" });
        return { commands, able: result.data.hostEligibility?.able };
    }

    it("the loop's machine does not read the branch of a task that studio launches", async () => {
        const { commands, able } = await gitCallsOf("work");

        expect(able).toMatchObject([{ kind: "host", label: "studio" }]);
        expect(commands).toEqual([]);
    });

    it("it reads the branch of a task that it launches itself", async () => {
        const { commands } = await gitCallsOf("personal");

        expect(commands).toContain("fetch");
    });
});
