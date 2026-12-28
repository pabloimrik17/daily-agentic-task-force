// Spec work-selection, "Tasks set aside for a forge failure", "Every forge read of the step follows
// the rule", "Forge failures earlier in the loop" and "Forge failures in the report".

import { rmSync } from "node:fs";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AttemptRecord } from "../attempts/record.ts";
import { writeRecord } from "../attempts/state.ts";
import { record, tempState as temporaryState } from "../attempts/test-fixtures.ts";
import type { Exec, ExecResult } from "../exec.ts";
import { config } from "../label-triage/test-fixtures.ts";
import { appendStuck, readStuck, UNREAD_ONCE } from "../loop/files.ts";
import { stuckNotices } from "../loop/notices.ts";
import { report } from "../loop/test-fixtures.ts";
import { refusedByTwg } from "../pull-request/test-fixtures.ts";
import type { StepResult } from "../runner.ts";
import { grillMeStage } from "../stages/grill-me/stage.ts";
import {
    EMPTY_LIST,
    forgeWorkspace,
    ghFailed,
    lostOnceReady,
    NOT_FOUND,
    OFFLINE,
    onForges,
    ORIGINS,
    readsForge,
    taskIn,
    type ForgeAnswers,
    type ForgeWorkspace,
} from "./forge-fixtures.ts";
import { selectStep } from "./step.ts";
import { fakeReader, fakeSelection, holdPrerequisites, selectContext } from "./test-fixtures.ts";
import type { SelectData, WorkTask } from "./types.ts";

const LOST: Record<string, string> = Object.fromEntries(
    ["r1", "r2", "r3", "r4", "r5"].map((name) => [name, `git@github.com:acme/${name}.git`]),
);

let workspace: ForgeWorkspace;
let state: string;

beforeEach(() => {
    workspace = forgeWorkspace({ ...ORIGINS, ...LOST });
    state = temporaryState();
    holdPrerequisites();
    vi.spyOn(grillMeStage, "prerequisites").mockImplementation(readsForge);
});

afterEach(async () => {
    vi.restoreAllMocks();
    rmSync(state, { recursive: true, force: true });
    await workspace.remove();
});

const NO_LOGIN = (): ExecResult =>
    refusedByTwg("No Bitbucket credentials are configured.", "AUTH_REQUIRED", 77);

interface Run {
    result: StepResult<SelectData>;
    gh: string[];
    twg: string[];
    calls: string[]; // of the readers and the trackers
    compared: string[][]; // the ids each comparison was given
}

// One run, with forges of its own. The comparison takes the first candidate it is given.
const run = async (
    tasks: WorkTask[],
    answers: ForgeAnswers,
    args: Parameters<typeof selectContext>[0]["args"] = {},
): Promise<Run> => {
    const { forges, gh, twg } = workspace.forges(answers);
    const calls: string[] = [];
    const selection = fakeSelection(({ candidates }) => ({
        ok: true,
        answer: { source: "beads", id: candidates[0]!.task.id, explanation: "First." },
    }));
    const base = selectContext({
        calls,
        readers: [fakeReader("beads", tasks, calls)],
        config: { ...config(), workspace: { root: workspace.root } },
        selection,
        state,
        args,
        git: async () => Promise.resolve({ ok: true, stdout: "" }),
    });
    const result = await selectStep.run(onForges(base, forges));
    const compared = selection.requests.map(({ candidates }) =>
        candidates.map(({ task }) => task.id),
    );
    return { result, gh, twg, calls, compared };
};

const reasons = ({ result }: Run): [string, string][] =>
    result.data.excluded.map(({ id, reason }): [string, string] => [id, reason]);

const ids = (count: number, prefix: string): string[] =>
    Array.from({ length: count }, (_, index) => `${prefix}-${index + 1}`);

const LOGIN_REASON = /^twg bitbucket pull-requests query .*run `twg setup bitbucket`$/;

describe("select: a forge failure met by the chosen task", () => {
    it("Empty lookup in a mixed selection: the grill on Bitbucket is selected and nothing is excluded", async () => {
        const done = await run([taskIn("scratch", "B-1"), taskIn("widgets", "G-1")], {});

        expect(done.result.outcome).toBe("advance");
        expect(done.result.data.selected).toMatchObject({ id: "B-1", stage: "grill-me" });
        expect(done.result.data.excluded).toEqual([]);
        expect(done.result.data.candidates.map(({ id }) => id)).toEqual(["B-1", "G-1"]);
        expect(done.result.data).not.toHaveProperty("forgeFailures");
        expect(new Set(done.twg)).toEqual(new Set(["scratch: pull-requests query"]));
        expect(done.gh).toEqual([]);
    });

    it("Forge that cannot be used: 22 tasks of Bitbucket are excluded after one read, and GitHub's are chosen from", async () => {
        const bitbucket = ids(22, "B").map((id, index) =>
            taskIn(index % 2 === 0 ? "scratch" : "sketch", id),
        );
        const github = [taskIn("widgets", "G-1"), taskIn("gadgets", "G-2")];
        const done = await run([...bitbucket, ...github], { twg: NO_LOGIN });

        expect(done.twg).toEqual(["scratch: pull-requests query"]);
        expect(done.gh).toEqual(["widgets: pr list"]);
        expect(done.compared.map((given) => given.length)).toEqual([24, 2]);
        expect(done.result).toMatchObject({
            outcome: "advance",
            data: { selected: { id: "G-1" } },
        });
        expect(reasons(done)).toEqual(ids(22, "B").map((id) => [id, "forge-failure"]));
        expect(done.result.data.forgeFailures).toEqual([
            {
                forge: "bitbucket",
                repository: null,
                cause: "login",
                reason: expect.stringMatching(LOGIN_REASON) as string,
                count: 22,
            },
        ]);
        const { reason } = done.result.data.forgeFailures![0]!;
        expect(done.result.data.excluded[1]).toEqual({
            source: "beads",
            id: "B-2",
            title: "Task B-2",
            reason: "forge-failure",
            detail: reason,
            stuck: false,
            scope: "personal",
            failure: { forge: "bitbucket", repository: null, cause: "login", read: false },
        });

        const text = selectStep.render(done.result);
        expect(text.split(reason)).toHaveLength(2);
        expect(text).toContain("    forge failure: 22\n      beads → B-1 → Task B-1\n");
        expect(text).toContain(
            `  forge failures: 1\n    bitbucket → ${reason} → 22 tasks set aside\n`,
        );
    });

    it("One repository: only its tasks are excluded, and the other GitHub repositories stay candidates", async () => {
        const tasks = [
            taskIn("widgets", "W-1"),
            taskIn("gadgets", "G-1"),
            taskIn("widgets", "W-2"),
            taskIn("gadgets", "G-2"),
        ];
        const done = await run(tasks, {
            gh: (repository) => (repository === "widgets" ? NOT_FOUND : EMPTY_LIST),
        });

        expect(done.gh).toEqual(["widgets: pr list", "gadgets: pr list"]);
        expect(done.compared).toEqual([
            ["W-1", "G-1", "W-2", "G-2"],
            ["G-1", "G-2"],
        ]);
        expect(reasons(done)).toEqual([
            ["W-1", "forge-failure"],
            ["W-2", "forge-failure"],
        ]);
        expect(done.result.data.selected).toMatchObject({ id: "G-1" });
        expect(done.result.data.forgeFailures).toMatchObject([
            { forge: "github", repository: "acme/widgets", cause: "repository", count: 2 },
        ]);
        expect(selectStep.render(done.result)).toContain("    github acme/widgets → gh pr list");
    });

    it("Forge failures use no choice: five failing repositories, then a sixth choice", async () => {
        const lost = Object.keys(LOST).map((repository, index) =>
            taskIn(repository, `L-${index + 1}`),
        );
        const good = [taskIn("widgets", "G-1"), taskIn("widgets", "G-2")];
        const done = await run([...lost, ...good], {
            gh: (repository) => (Object.hasOwn(LOST, repository) ? NOT_FOUND : EMPTY_LIST),
        });

        expect(done.compared).toHaveLength(6);
        expect(done.compared.at(-1)).toEqual(["G-1", "G-2"]);
        expect(done.result).toMatchObject({
            outcome: "advance",
            data: { selected: { id: "G-1" } },
        });
        expect(
            done.result.data.forgeFailures?.map(({ repository, count }) => [repository, count]),
        ).toEqual(Object.keys(LOST).map((name) => [`acme/${name}`, 1]));
    });

    it("still makes at most four choices that fail their prerequisites", async () => {
        const missing = ids(5, "M").map((id) => taskIn("widgets", id));
        vi.spyOn(grillMeStage, "prerequisites").mockImplementation(async (env) =>
            env.task.id.startsWith("M")
                ? Promise.resolve({ ok: false, reason: "no skill" })
                : readsForge(env),
        );
        const done = await run([taskIn("r1", "L-1"), ...missing], { gh: () => NOT_FOUND });

        expect(done.compared).toHaveLength(5);
        expect(done.result.outcome).toBe("wait");
        expect(done.result.reasons).toEqual([
            "4 choices failed their prerequisites",
            "1 forge failure",
            "4 prerequisites",
        ]);
        expect(done.result.data.candidates.map(({ id }) => id)).toEqual(["M-5"]);
    });

    it("Every task set aside: waits with the count, outside the loop too", async () => {
        const done = await run([taskIn("widgets", "G-1"), taskIn("gadgets", "G-2")], {
            gh: () => OFFLINE,
        });

        expect(done.gh).toEqual(["widgets: pr list"]);
        expect(done.result.outcome).toBe("wait");
        expect(done.result.reasons).toEqual(["2 forge failure"]);
        expect(done.result.data.unreadable).toBeNull();
        expect(done.result.data.selected).toBeNull();
    });

    it("counts a repository's failure and a later one of the whole forge apart", async () => {
        const tasks = [
            taskIn("widgets", "W-1"),
            taskIn("widgets", "W-2"),
            taskIn("gadgets", "G-1"),
            taskIn("r1", "R-1"),
            taskIn("scratch", "B-1"),
        ];
        const done = await run(tasks, {
            gh: (repository) => (repository === "widgets" ? NOT_FOUND : OFFLINE),
        });

        expect(done.gh).toEqual(["widgets: pr list", "gadgets: pr list"]);
        expect(
            done.result.data.forgeFailures?.map(({ repository, count }) => [repository, count]),
        ).toEqual([
            ["acme/widgets", 2],
            [null, 2],
        ]);
        expect(done.result.data.selected).toMatchObject({ id: "B-1" });
    });

    it("counts a check that throws after a failed forge read as that failure", async () => {
        vi.spyOn(grillMeStage, "prerequisites").mockImplementation(async (env) => {
            await readsForge(env);
            throw new Error("EACCES: home");
        });
        const done = await run([taskIn("widgets", "G-1")], { gh: () => OFFLINE });

        expect(reasons(done)).toEqual([["G-1", "forge-failure"]]);
    });

    it("A failed fetch from origin is a failure of that repository", async () => {
        // The branch of the task exists, so its lagging label check fetches the default branch.
        const git: Exec = async (args) =>
            Promise.resolve(
                args[2] === "fetch"
                    ? { ok: false, error: "git failed: no access" }
                    : { ok: true, stdout: `${args.at(-1)}\n` },
            );
        const { forges } = workspace.forges({
            git,
            gh: () => ({ ok: true, stdout: '{"defaultBranchRef":{"name":"main"}}' }),
        });
        const calls: string[] = [];
        const base = selectContext({
            calls,
            readers: [fakeReader("beads", [taskIn("widgets", "G-1")], calls)],
            config: { ...config(), workspace: { root: workspace.root } },
            state,
            git,
        });
        const result = await selectStep.run(onForges(base, forges));

        expect(result.outcome).toBe("wait");
        expect(result.data.excluded).toMatchObject([{ id: "G-1", reason: "forge-failure" }]);
        expect(result.data.forgeFailures).toMatchObject([
            {
                repository: "acme/widgets",
                reason: expect.stringMatching(/^git fetch origin \S*main/) as string,
            },
        ]);
    });
});

describe("select: a forge failure met while the candidates are found", () => {
    const EXTERNAL = ["personal", "AFK", "external-review"];
    const MERGING = ["personal", "AFK", "ready-to-merge"];
    const BRANCH = "feature/x";

    // The task's last attempt, which names the repository and the branch a wait reads.
    const attempted = async (
        id: string,
        repository: string,
        stage: AttemptRecord["stage"],
    ): Promise<void> =>
        writeRecord(
            state,
            record({
                id: `beads:${id}:${stage}:1`,
                task: { source: "beads", id, title: `Task ${id}` },
                stage,
                state: "completed",
                workspace: {
                    manager: "worktrunk",
                    repository: workspace.path(repository),
                    inferredFrom: repository,
                    branch: BRANCH,
                    path: workspace.path(repository),
                },
            }),
        );

    it.each(["external-review", "wrap-up"])(
        "Pull request of a task in %s cannot be read: excluded as forge failure, not as a wait, and no other is read",
        async (stage) => {
            const labels = ["personal", "AFK", stage];
            await attempted("E-1", "widgets", "qa");
            await attempted("E-2", "gadgets", "qa");
            const tasks = [
                taskIn("widgets", "G-1"),
                taskIn("widgets", "E-1", labels),
                taskIn("gadgets", "E-2", labels),
                taskIn("scratch", "B-1"),
            ];
            const done = await run(tasks, { gh: () => ghFailed("HTTP 502: Bad Gateway") });

            expect(done.gh).toEqual(["widgets: pr list"]);
            expect(reasons(done)).toEqual([
                ["E-1", "forge-failure"],
                ["E-2", "forge-failure"],
                ["G-1", "forge-failure"],
            ]);
            expect(done.compared).toEqual([]);
            expect(done.result.data.selected).toMatchObject({ id: "B-1" });
            expect(done.result.data.forgeFailures).toMatchObject([
                { forge: "github", repository: null, cause: "server", count: 3 },
            ]);
        },
    );

    it("Review threads of a pull request that was found cannot be read: excluded as forge failure", async () => {
        await attempted("E-1", "widgets", "qa");
        const pullRequest = {
            number: 7,
            url: "https://github.com/acme/widgets/pull/7",
            title: "T",
            isCrossRepository: false,
        };
        const labels = ["personal", "AFK", "wrap-up"];
        const done = await run([taskIn("widgets", "E-1", labels)], {
            gh: (_, args) =>
                args[0] === "pr"
                    ? { ok: true, stdout: JSON.stringify([pullRequest]) }
                    : ghFailed("HTTP 502: Bad Gateway"),
        });

        expect(done.gh).toEqual(["widgets: pr list", "widgets: api graphql"]);
        expect(reasons(done)).toEqual([["E-1", "forge-failure"]]);
    });

    it("Draft marked ready before the forge fails: excluded as forge failure, and the report says it was marked", async () => {
        await attempted("E-1", "widgets", "qa");
        const tasks = [taskIn("widgets", "E-1", EXTERNAL)];
        const done = await run(tasks, lostOnceReady(), { apply: true });

        expect(done.gh.filter((call) => call.endsWith("pr ready"))).toHaveLength(1);
        expect(reasons(done)).toEqual([["E-1", "forge-failure"]]);
        expect(done.result.data.forgeFailures).toMatchObject([{ cause: "server", count: 1 }]);
        expect(selectStep.render(done.result)).toMatch(/marked ready/);
        expect(JSON.stringify(done.result.data)).toMatch(/marked[ -]ready/);
    });

    it("Review bots of a pull request that was found cannot be read: excluded as forge failure, not as a wait, and no other is read", async () => {
        await attempted("E-1", "widgets", "qa");
        await attempted("E-2", "gadgets", "qa");
        const found = {
            number: 7,
            url: "https://github.com/acme/widgets/pull/7",
            title: "T",
            isCrossRepository: false,
        };
        const tasks = [taskIn("widgets", "E-1", EXTERNAL), taskIn("gadgets", "E-2", EXTERNAL)];
        const done = await run(tasks, {
            gh: (_, args) =>
                args[0] === "pr" && args[1] === "list"
                    ? { ok: true, stdout: JSON.stringify([found]) }
                    : ghFailed("HTTP 502: Bad Gateway"),
        });

        expect(done.gh[0]).toBe("widgets: pr list");
        expect(done.gh.length).toBeGreaterThan(1);
        expect(done.gh.filter((call) => call.startsWith("gadgets"))).toEqual([]);
        expect(reasons(done)).toEqual([
            ["E-1", "forge-failure"],
            ["E-2", "forge-failure"],
        ]);
    });

    it("No open pull request: keeps the wait for review bots, as nothing failed", async () => {
        await attempted("E-1", "widgets", "qa");
        const done = await run([taskIn("widgets", "E-1", EXTERNAL)], {});

        expect(reasons(done)).toEqual([["E-1", "waiting-for-review-bots"]]);
        expect(done.result.data).not.toHaveProperty("forgeFailures");
    });

    it("Merged by hand cannot be looked up: excluded as forge failure, nothing written, and the step goes on", async () => {
        await attempted("M-1", "widgets", "ready-to-merge");
        const done = await run(
            [taskIn("widgets", "M-1", MERGING), taskIn("scratch", "B-1")],
            { gh: () => OFFLINE },
            { apply: true },
        );

        expect(done.gh).toEqual(["widgets: pr list"]);
        expect(reasons(done)).toEqual([["M-1", "forge-failure"]]);
        expect(done.result.data.selected).toMatchObject({ id: "B-1" });
        expect(done.calls.filter((call) => /^beads:(?:close|add|remove)/.test(call))).toEqual([]);
    });

    it("No-loop task: excluded as no-loop, and the failure is still reported", async () => {
        await attempted("M-1", "widgets", "ready-to-merge");
        const done = await run([taskIn("widgets", "M-1", [...MERGING, "no-loop"])], {
            gh: () => OFFLINE,
        });

        expect(done.result.outcome).toBe("wait");
        expect(reasons(done)).toEqual([["M-1", "no-loop"]]);
        expect(done.result.data.forgeFailures).toMatchObject([{ cause: "network", count: 0 }]);
    });

    it("Closed task whose lookup fails: left out, and the next run looks again", async () => {
        await attempted("M-1", "widgets", "ready-to-merge");
        const closed = { ...taskIn("widgets", "M-1", MERGING), closed: true };
        const tasks = [closed, taskIn("scratch", "B-1")];

        for (const _ of [1, 2]) {
            const done = await run(tasks, { gh: () => OFFLINE });
            expect(done.gh).toEqual(["widgets: pr list"]);
            expect(done.result.data.excluded).toEqual([]);
            expect(done.result.data.selected).toMatchObject({ id: "B-1" });
        }
    });

    it.each([
        ["with no known forge", "elsewhere"],
        ["on Bitbucket, which does not support the merge yet", "scratch"],
    ])(
        "Closed task of a repository %s: left out with no lookup, and it does not end the step",
        async (_, repository) => {
            await attempted("M-1", repository, "ready-to-merge");
            const closed = { ...taskIn(repository, "M-1", MERGING), closed: true };
            const done = await run([closed, taskIn("widgets", "G-1")], {});

            expect(done.twg).toEqual([]);
            expect(done.gh).toEqual(["widgets: pr list"]);
            expect(done.result.data.excluded).toEqual([]);
            expect(done.result.data).not.toHaveProperty("forgeFailures");
            expect(done.result.data.selected).toMatchObject({ id: "G-1" });
        },
    );

    it("A task excluded for a reason that comes first keeps it", async () => {
        const tasks = [
            taskIn("widgets", "T-1", ["personal", "grill-me", "taken"]),
            taskIn("elsewhere", "U-1"),
            taskIn("widgets", "G-1"),
        ];
        const done = await run(tasks, { gh: () => OFFLINE });

        expect(reasons(done)).toEqual([
            ["T-1", "taken"],
            ["U-1", "repository-prerequisites"],
            ["G-1", "forge-failure"],
        ]);
    });
});

describe("select: the other failed reads beside a forge failure", () => {
    const LOCAL = "cannot read the plugin registry";
    const remember = async (id: string, exclusion: string): Promise<void> =>
        appendStuck(state, { task: `beads:${id}`, exclusion, detail: LOCAL });

    // The tasks named U-n cannot read a local file; the others read the forge.
    beforeEach(() => {
        vi.spyOn(grillMeStage, "prerequisites").mockImplementation(async (env) =>
            env.task.id.startsWith("U")
                ? Promise.resolve({ ok: false, reason: LOCAL, unreadable: true })
                : readsForge(env),
        );
    });

    const LOOP = { loop: true };

    it("Forge failures beside them: three unreadable and ten set aside, and a candidate is selected", async () => {
        const unread = ids(3, "U").map((id) => taskIn("scratch", id));
        for (const { id } of unread) {
            await remember(id, UNREAD_ONCE);
        }
        const lost = ids(10, "G").map((id) => taskIn("widgets", id));
        const done = await run(
            [...unread, ...lost, taskIn("sketch", "B-1")],
            {
                gh: () => OFFLINE,
            },
            LOOP,
        );

        expect(done.result.outcome).toBe("advance");
        expect(done.result.data.selected).toMatchObject({ id: "B-1" });
        expect(
            reasons(done).filter(([, reason]) => reason === "unreadable-prerequisites"),
        ).toHaveLength(3);
        expect(reasons(done).filter(([, reason]) => reason === "forge-failure")).toHaveLength(10);
    });

    it("A fourth unreadable beside ten set aside: not evaluable with its reason, and the failure is still reported", async () => {
        const unread = ids(4, "U").map((id) => taskIn("scratch", id));
        for (const { id } of unread) {
            await remember(id, UNREAD_ONCE);
        }
        await remember("G-1", "forge-unread");
        const lost = ids(10, "G").map((id) => taskIn("widgets", id));
        const done = await run([...lost, ...unread], { gh: () => OFFLINE }, LOOP);

        expect(done.result.outcome).toBe("not-evaluable");
        expect(done.result.reasons).toEqual([LOCAL]);
        expect(done.result.data.unreadable).toMatchObject({ id: "U-4" });
        expect(done.result.data.forgeFailures).toMatchObject([{ cause: "network", count: 10 }]);
    });

    it("A local read that fails for the first time ends the step, also for a task remembered for its forge", async () => {
        await remember("U-1", "forge-unread");
        const done = await run([taskIn("widgets", "U-1"), taskIn("scratch", "B-1")], {}, LOOP);

        expect(done.result.outcome).toBe("not-evaluable");
        expect(done.result.data.unreadable).toMatchObject({ id: "U-1", reason: LOCAL });
    });

    it("A local read that fails in a repository the failure already reached: set aside with its forge", async () => {
        await remember("G-1", "forge-unread");
        await remember("U-1", UNREAD_ONCE);
        const done = await run(
            [taskIn("widgets", "G-1"), taskIn("widgets", "U-1"), taskIn("scratch", "B-1")],
            { gh: () => OFFLINE },
            LOOP,
        );

        expect(reasons(done)).toEqual([
            ["G-1", "forge-failure"],
            ["U-1", "forge-failure"],
        ]);
        expect(done.result.data.selected).toMatchObject({ id: "B-1" });
    });

    it("A prerequisite read and found missing stays prerequisites, though its forge fails", async () => {
        vi.spyOn(grillMeStage, "prerequisites").mockImplementation(async (env) =>
            env.task.id === "M-1"
                ? Promise.resolve({ ok: false, reason: "no skill" })
                : readsForge(env),
        );
        await remember("M-1", "prerequisites");
        const done = await run(
            [taskIn("widgets", "M-1"), taskIn("widgets", "G-1")],
            {
                gh: () => OFFLINE,
            },
            LOOP,
        );

        expect(done.result.data.excluded).toMatchObject([
            { id: "M-1", reason: "prerequisites", detail: "no skill", stuck: true },
            { id: "G-1", reason: "forge-failure", stuck: false },
        ]);
    });
});

describe("select: a forge failure earlier in the loop", () => {
    const TASKS = [
        taskIn("scratch", "B-1"),
        taskIn("sketch", "B-2"),
        taskIn("widgets", "G-1"),
        taskIn("gadgets", "G-2"),
    ];

    // One iteration, after which the loop writes its memory.
    const iteration = async (answers: ForgeAnswers): Promise<Run> => {
        const done = await run(TASKS, answers, { loop: true });
        const told = stuckNotices(report("wait", [done.result]), await readStuck(state));
        expect(told.notices).toEqual([]);
        for (const entry of told.entries) {
            await appendStuck(state, entry);
        }
        return done;
    };

    it("Still failing: one read, no comparison given its tasks, and one entry however its text varies", async () => {
        let request = 0;
        const answers = {
            twg: (): ExecResult => {
                request += 1;
                return refusedByTwg(`HTTP 502 (request ${request})`);
            },
        };
        const first = await iteration(answers);
        const second = await iteration(answers);
        const third = await iteration(answers);

        expect(first.compared).toEqual([
            ["B-1", "B-2", "G-1", "G-2"],
            ["G-1", "G-2"],
        ]);
        for (const later of [second, third]) {
            expect(later.twg).toEqual(["scratch: pull-requests query"]);
            expect(later.compared).toEqual([["G-1", "G-2"]]);
            expect(reasons(later)).toEqual([
                ["B-1", "forge-failure"],
                ["B-2", "forge-failure"],
            ]);
        }
        expect(await readStuck(state)).toEqual([
            { task: "beads:B-1", exclusion: "forge-unread", detail: "bitbucket server" },
        ]);
    });

    it("Working again: the task and the others of its forge are candidates", async () => {
        await iteration({ twg: NO_LOGIN });
        const done = await iteration({});

        expect(done.compared).toEqual([["B-1", "B-2", "G-1", "G-2"]]);
        expect(done.result.data.excluded).toEqual([]);
        expect(done.result.data.selected).toMatchObject({ id: "B-1" });
    });

    it("Outside an iteration nothing is remembered: the comparison is given every task", async () => {
        await iteration({ twg: NO_LOGIN });
        const done = await run(TASKS, { twg: NO_LOGIN });

        expect(done.compared[0]).toEqual(["B-1", "B-2", "G-1", "G-2"]);
    });
});
