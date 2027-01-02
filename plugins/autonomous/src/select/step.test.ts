import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";

import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { writeRecord } from "../attempts/state.ts";
import { beadsPull } from "../beads-pull/test-fixtures.ts";
import { record } from "../attempts/test-fixtures.ts";
import type { Exec } from "../exec.ts";
import { config } from "../label-triage/test-fixtures.ts";
import { appendStuck, UNREAD_ONCE } from "../loop/files.ts";
import { exitCodeFor } from "../report.ts";
import { ALL_PASSED } from "../review-bots/test-fixtures.ts";
import type { StepResult } from "../runner.ts";
import { externalReviewStage } from "../stages/external-review/stage.ts";
import { grillMeStage } from "../stages/grill-me/stage.ts";
import { implementStage } from "../stages/implement/stage.ts";
import { proposalStage } from "../stages/proposal/stage.ts";
import type { Stage } from "../stages/stage.ts";
import { NOW } from "../quota-gate/test-fixtures.ts";
import { fakeLabels, stateWithWorkspace } from "../transition/test-fixtures.ts";
import blockedByCut from "./readers/fixtures/github-blockedby-cut.json";
import { githubWorkReader } from "./readers/github.ts";
import { selectStep } from "./step.ts";
import {
    closingTrackers,
    failedPull,
    fakeChezmoi,
    fakePullRequests,
    fakeReader,
    fakeSelection,
    holdPrerequisites,
    locatedReader,
    readyToMergeState,
    REPOSITORY,
    selectContext,
    selectWorkspace,
    workTask,
    type PullRequestFacts,
    type SelectWorkspace,
} from "./test-fixtures.ts";

let workspace: SelectWorkspace;

beforeEach(() => {
    workspace = selectWorkspace();
    holdPrerequisites();
});

afterEach(async () => {
    vi.restoreAllMocks();
    await workspace.remove();
});
import type { SelectData, StageName } from "./types.ts";

// Every declared stage is supported, so a test of a stage this
// build does not support names it here, for that test alone.
const unsupported = vi.hoisted(() => new Set<string>());

vi.mock("./stage.ts", async (importOriginal) => {
    const actual = await importOriginal<typeof import("./stage.ts")>();
    return {
        ...actual,
        isSupported: (stage: StageName) => !unsupported.has(stage) && actual.isSupported(stage),
    };
});

function notSupported(stage: StageName): void {
    unsupported.add(stage);
    onTestFinished(() => {
        unsupported.delete(stage);
    });
}

const EMPTY: SelectData = {
    machineScope: null,
    selected: null,
    candidates: [],
    setAside: [],
    excluded: [],
    readyToClose: [],
    comparison: null,
    unreadable: null,
    skipped: [],
};

// Two in-scope grill-me candidates, one per source; the LLM picks DOT-120.
function twoCandidates(calls: string[]) {
    return [
        locatedReader("beads", [workTask("beads", "B-7", ["personal", "grill-me"])], calls),
        locatedReader(
            "linear",
            [workTask("linear", "DOT-120", ["personal", "HITL", "grill-me"])],
            calls,
        ),
    ];
}

const pickDot120 = () =>
    fakeSelection(() => ({
        ok: true,
        answer: {
            source: "linear",
            id: "DOT-120",
            explanation: "It unblocks two tasks.",
        },
    }));

describe("select: the machine scope", () => {
    it("reads a personal machine scope before any reader and carries it in the data", async () => {
        const calls: string[] = [];
        const result = await selectStep.run(
            selectContext({
                workspace,
                calls,
                readers: [locatedReader("linear", [workTask("linear", "DOT-1")], calls)],
            }),
        );
        expect(result.data.machineScope).toBe("personal");
        expect(calls.slice(0, 2)).toEqual(["chezmoi data --format json", "work"]);
    });

    it("is not evaluable naming chezmoi data and machineType when the value is missing", async () => {
        const calls: string[] = [];
        const result = await selectStep.run(
            selectContext({
                workspace,
                calls,
                chezmoi: fakeChezmoi({ name: "me" }, calls),
                readers: [locatedReader("linear", [workTask("linear", "DOT-1")], calls)],
            }),
        );
        expect(result).toEqual({
            step: "select",
            tier: "code",
            outcome: "not-evaluable",
            reasons: ["chezmoi data: output.machineType is missing"],
            data: EMPTY,
        });
    });

    it("calls no reader when the machine scope fails", async () => {
        const calls: string[] = [];
        const result = await selectStep.run(
            selectContext({
                workspace,
                calls,
                chezmoi: fakeChezmoi("chezmoi CLI not found on PATH", calls),
                readers: [locatedReader("linear", [workTask("linear", "DOT-1")], calls)],
            }),
        );
        expect(result.outcome).toBe("not-evaluable");
        expect(result.reasons).toEqual(["chezmoi data: chezmoi CLI not found on PATH"]);
        expect(calls).toEqual(["chezmoi data --format json"]);
    });

    it("is not evaluable with the configuration error, reading nothing", async () => {
        const calls: string[] = [];
        const result = await selectStep.run(
            selectContext({
                workspace,
                calls,
                config: { ok: false, path: "/home/me/config.json", error: "no configuration" },
                readers: [],
            }),
        );
        expect(result).toEqual({
            step: "select",
            tier: "code",
            outcome: "not-evaluable",
            reasons: ["no configuration"],
            data: EMPTY,
        });
        expect(calls).toEqual([]);
    });
});

describe("select: reading the tasks itself", () => {
    it("is not evaluable naming Linear and the command when linear issue view fails", async () => {
        const calls: string[] = [];
        const result = await selectStep.run(
            selectContext({
                workspace,
                calls,
                readers: [
                    locatedReader("linear", [workTask("linear", "DOT-1")], calls, {
                        detailErrors: { "DOT-1": "linear issue view DOT-1: linear failed: boom" },
                    }),
                ],
            }),
        );
        expect(result).toEqual({
            step: "select",
            tier: "code",
            outcome: "not-evaluable",
            reasons: ["linear: linear issue view DOT-1: linear failed: boom"],
            data: { ...EMPTY, machineScope: "personal", noLoop: [] },
        });
    });

    it("is not evaluable naming the source and the command when a listing fails, listing no later source", async () => {
        const calls: string[] = [];
        const result = await selectStep.run(
            selectContext({
                workspace,
                calls,
                readers: [
                    locatedReader("beads", "bd list --json: bd CLI not found on PATH", calls),
                    locatedReader("linear", [workTask("linear", "DOT-1")], calls),
                ],
            }),
        );
        expect(result.outcome).toBe("not-evaluable");
        expect(result.reasons).toEqual(["beads: bd list --json: bd CLI not found on PATH"]);
        expect(calls).not.toContain("linear:list");
    });

    it("is not evaluable naming the task when a GitHub blockedBy list is cut short", async () => {
        const calls: string[] = [];
        const exec = vi.fn<Exec>().mockResolvedValue({
            ok: true,
            stdout: JSON.stringify(blockedByCut),
        });
        const result = await selectStep.run(
            selectContext({
                calls,
                readers: [githubWorkReader(exec, { enabled: true, repos: ["demo/one"] })],
            }),
        );
        expect(result.outcome).toBe("not-evaluable");
        expect(result.reasons).toEqual([
            expect.stringContaining("demo/one#7 blockedBy has totalCount 51 but 50 nodes"),
        ]);
        expect(result.data.selected).toBeNull();
    });

    it("details each surviving task through the reader of its own source", async () => {
        const calls: string[] = [];
        await selectStep.run(
            selectContext({
                workspace,
                calls,
                readers: twoCandidates(calls),
                selection: pickDot120(),
            }),
        );
        expect(calls.filter((call) => call.includes(":detail:"))).toEqual([
            "beads:detail:B-7",
            "linear:detail:DOT-120",
        ]);
    });

    it("makes one detail call per source with a task to detail, without the excluded ones", async () => {
        const calls: string[] = [];
        const taken = ["personal", "grill-me", "taken"];
        const result = await selectStep.run(
            selectContext({
                workspace,
                calls,
                readers: [
                    locatedReader(
                        "beads",
                        [
                            workTask("beads", "B-1"),
                            workTask("beads", "B-2", taken),
                            workTask("beads", "B-3"),
                        ],
                        calls,
                        { details: { "B-1": { children: ["B-9"] } } },
                    ),
                    locatedReader("github", [workTask("github", "o/r#1", taken)], calls),
                    locatedReader(
                        "linear",
                        [workTask("linear", "DOT-1"), workTask("linear", "DOT-2")],
                        calls,
                        { details: { "DOT-2": { children: ["DOT-9"] } } },
                    ),
                ],
                selection: fakeSelection(() => ({
                    ok: true,
                    answer: {
                        source: "linear",
                        id: "DOT-1",
                        explanation: "first",
                    },
                })),
            }),
        );

        expect(calls.filter((call) => call.includes(":detail:"))).toEqual([
            "beads:detail:B-1,B-3",
            "linear:detail:DOT-1,DOT-2",
        ]);
        expect(result.data.candidates.map(({ id }) => id)).toEqual(["B-3", "DOT-1"]);
        expect(result.data.excluded.map(({ id, reason }) => [id, reason])).toEqual([
            ["B-1", "split"],
            ["B-2", "taken"],
            ["o/r#1", "taken"],
            ["DOT-2", "split"],
        ]);
    });
});

describe("select: outcome", () => {
    it("waits with exit 2 and a count per reason when three are unsupported and one is taken", async () => {
        notSupported("wrap-up");
        const calls: string[] = [];
        const result = await selectStep.run(
            selectContext({
                workspace,
                calls,
                readers: [
                    locatedReader(
                        "beads",
                        ["B-1", "B-2", "B-3"].map((id) =>
                            workTask("beads", id, ["personal", "AFK", "wrap-up"]),
                        ),
                        calls,
                    ),
                    locatedReader(
                        "linear",
                        [workTask("linear", "DOT-4", ["personal", "grill-me", "taken"])],
                        calls,
                    ),
                ],
            }),
        );
        expect(result.outcome).toBe("wait");
        expect(result.tier).toBe("code");
        expect(result.reasons).toEqual(["1 taken", "3 unsupported stage"]);
        expect(exitCodeFor(result.outcome)).toBe(2);
        expect(calls.filter((call) => call.includes(":detail:"))).toEqual([]);
    });

    it("waits when no source has an open task", async () => {
        const calls: string[] = [];
        const result = await selectStep.run(
            selectContext({ workspace, calls, readers: [locatedReader("beads", [], calls)] }),
        );
        expect(result.outcome).toBe("wait");
        expect(result.reasons).toEqual(["no open task"]);
    });

    it("advances on a single candidate by code, calling no LLM", async () => {
        const calls: string[] = [];
        const selection = fakeSelection(() => ({ ok: false, error: "not expected" }));
        const result = await selectStep.run(
            selectContext({
                workspace,
                calls,
                readers: [locatedReader("linear", [workTask("linear", "DOT-1")], calls)],
                selection,
            }),
        );
        expect(result.outcome).toBe("advance");
        expect(result.tier).toBe("code");
        expect(result.reasons).toEqual(["selected linear → DOT-1 for grill-me, from 1 candidate"]);
        expect(result.data.selected).toMatchObject({
            id: "DOT-1",
            explanation: "It was the only candidate.",
        });
        expect(result.data.comparison).toBeNull();
        expect(selection.requests).toEqual([]);
    });

    it("advances on two candidates through one LLM call with the configured model and effort", async () => {
        const calls: string[] = [];
        const selection = pickDot120();
        const result = await selectStep.run(
            selectContext({ workspace, calls, readers: twoCandidates(calls), selection }),
        );
        expect(result.outcome).toBe("advance");
        expect(result.tier).toBe("llm");
        expect(selection.requests).toHaveLength(1);
        expect(selection.requests[0]).toMatchObject({
            model: "sonnet",
            effort: "high",
            machineScope: "personal",
        });
        expect(result.data.comparison).toEqual({ model: "sonnet", effort: "high" });
        expect(result.data.selected).toEqual({
            source: "linear",
            id: "DOT-120",
            title: "Task DOT-120",
            stage: "grill-me",
            autonomy: "HITL",
            scope: "personal",
            explanation: "It unblocks two tasks.",
        });
    });

    it.each([
        ["the LLM fails", { ok: false as const, error: "claude timed out after 300 s" }],
        [
            "its answer is not a candidate",
            {
                ok: true as const,
                answer: {
                    source: "linear" as const,
                    id: "DOT-999",
                    explanation: "Made up.",
                },
            },
        ],
    ])("is not evaluable with no fallback when %s", async (_, answer) => {
        const calls: string[] = [];
        const result = await selectStep.run(
            selectContext({
                workspace,
                calls,
                readers: twoCandidates(calls),
                selection: fakeSelection(() => answer),
            }),
        );
        expect(result.outcome).toBe("not-evaluable");
        expect(result.tier).toBe("llm");
        expect(result.reasons).toHaveLength(1);
        expect(result.data.selected).toBeNull();
        expect(result.data.comparison).toEqual({ model: "sonnet", effort: "high" });
    });

    it("writes nothing and returns no questions when run with --apply", async () => {
        const calls: string[] = [];
        const result = await selectStep.run(
            selectContext({
                workspace,
                calls,
                readers: twoCandidates(calls),
                selection: pickDot120(),
                args: { apply: true },
            }),
        );
        expect(result.outcome).toBe("advance");
        expect(result).not.toHaveProperty("questions");
        // No tracker is touched: only chezmoi and the read-only work readers.
        expect(calls).toEqual([
            "chezmoi data --format json",
            "work",
            "beads:list",
            "linear:list",
            "beads:detail:B-7",
            "linear:detail:DOT-120",
        ]);
    });
});

describe("select: waiting for review bots", () => {
    const kept: string[] = [];

    afterEach(() => {
        for (const directory of kept.splice(0)) {
            rmSync(directory, { recursive: true, force: true });
        }
    });

    // DOT-7 in external-review, whose workspace this machine holds, beside `others`.
    async function runWith(
        calls: string[],
        facts: PullRequestFacts,
        shouldApply: boolean,
        others: ReturnType<typeof workTask>[] = [],
    ) {
        const { state, workspace: path } = await stateWithWorkspace({
            source: "linear",
            id: "DOT-7",
        });
        kept.push(state, path);
        const tasks = [
            workTask("linear", "DOT-7", ["personal", "AFK", "external-review"]),
            ...others,
        ];
        return selectStep.run(
            selectContext({
                workspace,
                calls,
                readers: [locatedReader("linear", tasks, calls)],
                pullRequests: fakePullRequests(calls, facts),
                state,
                args: { apply: shouldApply },
            }),
        );
    }

    const waitingTen = ["coderabbit", "greptile", "pullfrog"].map((bot) => ({
        bot,
        state: { kind: "waiting", minutesLeft: 10 },
    }));

    it("Task left in external-review by an earlier version: marks the draft ready with --apply, reports it and waits", async () => {
        const calls: string[] = [];
        const result = await runWith(calls, { draft: true }, true);

        expect(calls.filter((call) => call.startsWith("pr ready"))).toEqual(["pr ready 12"]);
        expect(result.outcome).toBe("wait");
        expect(result.reasons).toEqual(["1 waiting for review bots"]);
        expect(result.data.excluded).toEqual([
            {
                source: "linear",
                id: "DOT-7",
                title: "Task DOT-7",
                reason: "waiting-for-review-bots",
                detail: null,
                stuck: false,
                scope: "personal",
                wait: {
                    pullRequest: { number: 12, url: "https://example.test/pull/12" },
                    draft: "marked-ready",
                    bots: waitingTen,
                    running: [],
                    reasons: [
                        "coderabbit is waiting, 10 minutes left",
                        "greptile is waiting, 10 minutes left",
                        "pullfrog is waiting, 10 minutes left",
                    ],
                },
            },
        ]);
    });

    it("Without apply: leaves the draft and names it in the report", async () => {
        const calls: string[] = [];
        const result = await runWith(calls, { draft: true }, false);

        expect(calls.filter((call) => call.startsWith("pr ready"))).toEqual([]);
        expect(result.data.excluded[0]?.wait).toMatchObject({
            draft: "left-draft",
            reasons: expect.arrayContaining(["the pull request is a draft"]) as unknown,
        });
        expect(selectStep.render(result)).toContain(
            "pull request #12: the pull request is a draft",
        );
    });

    it("keeps the draft task waiting with the error when marking it ready fails", async () => {
        const calls: string[] = [];
        const facts = { draft: true, readyError: "gh: forbidden", checkRuns: ALL_PASSED };
        const result = await runWith(calls, facts, true);

        expect(result.data.excluded[0]?.wait).toMatchObject({
            draft: "left-draft",
            reasons: [
                "cannot mark pull request #12 ready: gh: forbidden",
                "the pull request is a draft",
            ],
        });
    });

    it("Waiting task does not hold the others back: selects the implement candidate", async () => {
        const calls: string[] = [];
        const implement = workTask("linear", "DOT-9", ["personal", "AFK", "implement"]);
        const result = await runWith(calls, {}, false, [implement]);

        expect(result.outcome).toBe("advance");
        expect(result.data.selected).toMatchObject({ id: "DOT-9", stage: "implement" });
        expect(result.data.setAside).toEqual([]);
        expect(result.data.excluded.map((task) => task.reason)).toEqual([
            "waiting-for-review-bots",
        ]);
    });
});

describe("select: JSON data", () => {
    it("lists every excluded task with its source, id, title and reason, and the GitHub note", async () => {
        const calls: string[] = [];
        const result = await selectStep.run(
            selectContext({
                workspace,
                calls,
                readers: [
                    locatedReader(
                        "beads",
                        [
                            workTask("beads", "B-1", ["grill-me"]),
                            workTask("beads", "B-2", ["work", "grill-me"], { blockedBy: ["B-9"] }),
                        ],
                        calls,
                    ),
                    locatedReader(
                        "linear",
                        [
                            workTask("linear", "DOT-3", ["personal", "grill-me"]),
                            workTask("linear", "DOT-4", ["personal", "grill-me"]),
                        ],
                        calls,
                        { details: { "DOT-4": { children: ["DOT-5"] } } },
                    ),
                ],
                args: { json: true },
            }),
        );
        const data = JSON.parse(JSON.stringify(result.data)) as SelectData;
        expect(data).toEqual({
            machineScope: "personal",
            selected: {
                source: "linear",
                id: "DOT-3",
                title: "Task DOT-3",
                stage: "grill-me",
                autonomy: null,
                scope: "personal",
                explanation: "It was the only candidate.",
            },
            candidates: [
                {
                    source: "linear",
                    id: "DOT-3",
                    title: "Task DOT-3",
                    scope: "personal",
                    stage: "grill-me",
                },
            ],
            setAside: [],
            excluded: [
                {
                    source: "beads",
                    id: "B-1",
                    title: "Task B-1",
                    reason: "classification",
                    detail: "scope",
                    stuck: false,
                    scope: null,
                },
                {
                    source: "beads",
                    id: "B-2",
                    title: "Task B-2",
                    reason: "blocked",
                    detail: "B-9",
                    stuck: false,
                    scope: "work",
                },
                {
                    source: "linear",
                    id: "DOT-4",
                    title: "Task DOT-4",
                    reason: "split",
                    detail: "linear:DOT-5",
                    stuck: false,
                    scope: "personal",
                },
            ],
            readyToClose: [],
            noLoop: [],
            comparison: null,
            unreadable: null,
            skipped: [],
        });
    });

    it("carries each split parent whose subtasks are all closed, and writes nothing for it", async () => {
        const calls: string[] = [];
        const result = await selectStep.run(
            selectContext({
                workspace,
                calls,
                readers: [
                    locatedReader(
                        "linear",
                        [
                            workTask("linear", "DOT-8", ["personal", "AFK", "proposal"]),
                            workTask("linear", "DOT-9", ["personal", "AFK", "proposal"]),
                        ],
                        calls,
                        {
                            details: {
                                "DOT-8": { children: [], childCount: 2 },
                                "DOT-9": { children: ["DOT-10"], childCount: 2 },
                            },
                        },
                    ),
                ],
                args: { json: true },
            }),
        );
        const data = JSON.parse(JSON.stringify(result.data)) as SelectData;
        expect(data.readyToClose).toEqual([{ source: "linear", id: "DOT-8", title: "Task DOT-8" }]);
        expect(data.excluded.map(({ id, reason }) => [id, reason])).toEqual([
            ["DOT-8", "split"],
            ["DOT-9", "split"],
        ]);
        expect(calls).toEqual([
            "chezmoi data --format json",
            "work",
            "linear:list",
            "linear:detail:DOT-8,DOT-9",
        ]);
    });

    it("carries a null autonomy for a selected task in grill-me without one", async () => {
        const calls: string[] = [];
        const result = await selectStep.run(
            selectContext({
                workspace,
                calls,
                readers: [
                    locatedReader(
                        "linear",
                        [workTask("linear", "DOT-1", ["personal", "grill-me"])],
                        calls,
                    ),
                ],
                args: { json: true },
            }),
        );
        const data = JSON.parse(JSON.stringify(result.data)) as SelectData;
        expect(result.outcome).toBe("advance");
        expect(data.selected).toMatchObject({ id: "DOT-1", stage: "grill-me", autonomy: null });
        expect(JSON.stringify(result.data)).toContain('"autonomy":null');
    });
});

const prerequisitesFailing = (stage: Stage, failing: readonly string[]) =>
    vi
        .spyOn(stage, "prerequisites")
        .mockImplementation(async ({ task }) =>
            Promise.resolve(
                failing.includes(task.id)
                    ? { ok: false, reason: `${task.id} lacks a skill` }
                    : { ok: true, context: {} },
            ),
        );

const UNREADABLE =
    "cannot read the plugin registry /home/me/.claude/plugins/installed_plugins.json";

const prerequisitesUnreadable = (ids: readonly string[]) =>
    vi
        .spyOn(grillMeStage, "prerequisites")
        .mockImplementation(async ({ task }) =>
            Promise.resolve(
                ids.includes(task.id)
                    ? { ok: false, reason: UNREADABLE, unreadable: true }
                    : { ok: true, context: {} },
            ),
        );

const UNREAD_DOT_120 = { source: "linear", id: "DOT-120", reason: UNREADABLE };

const prerequisitesExcluded = (source: "beads" | "linear", id: string) => ({
    source,
    id,
    title: `Task ${id}`,
    reason: "prerequisites",
    detail: `${id} lacks a skill`,
    stuck: true,
    scope: "personal",
});

describe("select: what launch would refuse", () => {
    it("Attempt records cannot be read: not evaluable with the read error, and no comparison", async () => {
        const brokenDir = join(workspace.state, "attempts", "beads", "broken", "implement", "1");
        mkdirSync(brokenDir, { recursive: true });
        writeFileSync(join(brokenDir, "record.json"), "{");
        const calls: string[] = [];
        const selection = pickDot120();
        const result = await selectStep.run(
            selectContext({ workspace, calls, readers: twoCandidates(calls), selection }),
        );

        expect(result.outcome).toBe("not-evaluable");
        expect(result.reasons).toEqual([expect.stringContaining("record.json") as string]);
        expect(selection.requests).toEqual([]);
    });

    it("excludes a task whose attempt is retained, read from the state directory", async () => {
        await writeRecord(
            workspace.state,
            record({
                id: "linear:DOT-120:grill-me:1",
                task: { source: "linear", id: "DOT-120", title: "Task DOT-120" },
                stage: "grill-me",
                state: "retained",
            }),
        );
        const calls: string[] = [];
        const result = await selectStep.run(
            selectContext({ workspace, calls, readers: twoCandidates(calls) }),
        );

        expect(result.data.selected).toMatchObject({ id: "B-7" });
        expect(result.data.excluded).toEqual([
            {
                source: "linear",
                id: "DOT-120",
                title: "Task DOT-120",
                reason: "open-attempt",
                detail: "attempt linear:DOT-120:grill-me:1 is retained",
                stuck: true,
                scope: "personal",
            },
        ]);
    });

    it("Workspace root cannot be read: not evaluable with that error", async () => {
        const calls: string[] = [];
        const missing = join(workspace.root, "missing");
        const result = await selectStep.run(
            selectContext({
                calls,
                config: { ...config(), workspace: { root: missing } },
                readers: twoCandidates(calls),
            }),
        );

        expect(result.outcome).toBe("not-evaluable");
        expect(result.reasons).toEqual([
            expect.stringMatching(
                new RegExp(`^workspace root ${missing} cannot be read: `),
            ) as string,
        ]);
    });

    it("No tracker write: three stuck tasks with --apply touch no tracker", async () => {
        const calls: string[] = [];
        const result = await selectStep.run(
            selectContext({
                calls,
                workspace,
                readers: [
                    fakeReader(
                        "beads",
                        ["B-1", "B-2", "B-3"].map((id) =>
                            workTask("beads", id, ["personal", "grill-me"]),
                        ),
                        calls,
                    ),
                ],
                args: { apply: true },
            }),
        );

        expect(result.outcome).toBe("wait");
        expect(result.data.excluded.map(({ reason, stuck }) => [reason, stuck])).toEqual([
            ["repository", true],
            ["repository", true],
            ["repository", true],
        ]);
        expect(result.reasons).toEqual(["3 repository"]);
        expect(calls.filter((call) => /addLabel|removeLabel/.test(call))).toEqual([]);
        expect(calls).toEqual([
            "chezmoi data --format json",
            "work",
            "beads:list",
            "beads:detail:B-1,B-2,B-3",
        ]);
    });
});

describe("select: the chosen task's prerequisites", () => {
    it("are checked as launch checks them: the task, its repository and the tool", async () => {
        const check = prerequisitesFailing(grillMeStage, []);
        const calls: string[] = [];
        await selectStep.run(
            selectContext({
                workspace,
                calls,
                readers: [locatedReader("linear", [workTask("linear", "DOT-1")], calls)],
            }),
        );

        expect(check).toHaveBeenCalledTimes(1);
        expect(check.mock.calls[0]![0]).toMatchObject({
            tool: "claude",
            task: { id: "DOT-1" },
            repository: join(workspace.root, REPOSITORY),
        });
    });

    it("give the external review's prerequisites review.external and the run's clock, as launch does", async () => {
        const check = prerequisitesFailing(externalReviewStage, []);
        const calls: string[] = [];
        const { state, workspace: path } = await stateWithWorkspace({
            source: "linear",
            id: "E-1",
        });
        const settings = config();
        const ctx = selectContext({
            workspace,
            calls,
            config: settings,
            readers: [
                locatedReader(
                    "linear",
                    [workTask("linear", "E-1", ["personal", "HITL", "external-review"])],
                    calls,
                ),
            ],
            pullRequests: fakePullRequests(calls, { checkRuns: ALL_PASSED }),
            state,
        });
        const result = await selectStep.run(ctx);
        rmSync(state, { recursive: true, force: true });
        rmSync(path, { recursive: true, force: true });

        expect(result.data.selected).toMatchObject({ id: "E-1", stage: "external-review" });
        expect(check.mock.calls[0]![0].externalReview).toEqual({
            config: settings.review.external,
            now: ctx.now,
        });
    });

    it("Second choice launches: the first is excluded as prerequisites and the second selected", async () => {
        prerequisitesFailing(grillMeStage, ["DOT-120"]);
        const calls: string[] = [];
        const selection = pickDot120();
        const result = await selectStep.run(
            selectContext({ workspace, calls, readers: twoCandidates(calls), selection }),
        );

        expect(result.outcome).toBe("advance");
        expect(result.tier).toBe("llm");
        expect(result.data.selected).toMatchObject({ source: "beads", id: "B-7" });
        expect(result.data.excluded).toEqual([prerequisitesExcluded("linear", "DOT-120")]);
        expect(selection.requests).toHaveLength(1);
        expect(result.data.comparison).toEqual({ model: "sonnet", effort: "high" });
    });

    it("Less advanced stage after a failure: the choice is made between the two proposal candidates", async () => {
        prerequisitesFailing(implementStage, ["I-1"]);
        const calls: string[] = [];
        const selection = fakeSelection(() => ({
            ok: true,
            answer: { source: "linear", id: "P-2", explanation: "Sooner." },
        }));
        const result = await selectStep.run(
            selectContext({
                workspace,
                calls,
                readers: [
                    locatedReader(
                        "linear",
                        [
                            workTask("linear", "P-1", ["personal", "AFK", "proposal"]),
                            workTask("linear", "I-1", ["personal", "AFK", "implement"]),
                            workTask("linear", "P-2", ["personal", "AFK", "proposal"]),
                        ],
                        calls,
                    ),
                ],
                selection,
            }),
        );

        expect(result.data.excluded).toEqual([prerequisitesExcluded("linear", "I-1")]);
        expect(selection.requests.map((r) => r.candidates.map((c) => c.task.id))).toEqual([
            ["P-1", "P-2"],
        ]);
        expect(result.data.selected).toMatchObject({ id: "P-2", stage: "proposal" });
    });

    it("Choices run out: four chosen tasks fail, no fifth choice, and the step waits", async () => {
        const ids = ["DOT-1", "DOT-2", "DOT-3", "DOT-4", "DOT-5"];
        prerequisitesFailing(grillMeStage, ids);
        const calls: string[] = [];
        const selection = fakeSelection(({ candidates }) => ({
            ok: true,
            answer: {
                source: "linear",
                id: candidates[0]!.task.id,
                explanation: "First.",
            },
        }));
        const result = await selectStep.run(
            selectContext({
                workspace,
                calls,
                readers: [
                    locatedReader(
                        "linear",
                        ids.map((id) => workTask("linear", id)),
                        calls,
                    ),
                ],
                selection,
            }),
        );

        expect(selection.requests).toHaveLength(4);
        expect(result.data.excluded).toEqual(
            ids.slice(0, 4).map((id) => prerequisitesExcluded("linear", id)),
        );
        expect(result.data.selected).toBeNull();
        expect(result.data.candidates.map((c) => c.id)).toEqual(["DOT-5"]);
    });

    it("Every choice failed its prerequisites: waits, saying so, with the counts per reason, at the llm tier", async () => {
        const ids = ["DOT-1", "DOT-2", "DOT-3", "DOT-4", "DOT-5"];
        prerequisitesFailing(grillMeStage, ids);
        const calls: string[] = [];
        const selection = fakeSelection(({ candidates }) => ({
            ok: true,
            answer: {
                source: "linear",
                id: candidates[0]!.task.id,
                explanation: "First.",
            },
        }));
        const result = await selectStep.run(
            selectContext({
                workspace,
                calls,
                readers: [
                    locatedReader(
                        "linear",
                        [
                            ...ids.map((id) => workTask("linear", id)),
                            workTask("linear", "T-1", ["personal", "grill-me", "taken"]),
                        ],
                        calls,
                    ),
                ],
                selection,
            }),
        );

        expect(result.outcome).toBe("wait");
        expect(result.tier).toBe("llm");
        expect(result.reasons).toEqual([
            "4 choices failed their prerequisites",
            "1 taken",
            "4 prerequisites",
        ]);
        expect(exitCodeFor(result.outcome)).toBe(2);
    });

    it("is not evaluable when a prerequisite cannot be read", async () => {
        vi.spyOn(grillMeStage, "prerequisites").mockRejectedValue(new Error("EACCES: home"));
        const calls: string[] = [];
        const result = await selectStep.run(
            selectContext({
                workspace,
                calls,
                readers: [locatedReader("linear", [workTask("linear", "DOT-1")], calls)],
            }),
        );

        expect(result.outcome).toBe("not-evaluable");
        expect(result.reasons).toEqual([
            "the grill-me prerequisites of linear:DOT-1 cannot be read: EACCES: home",
        ]);
        expect(result.data.selected).toBeNull();
    });

    it("Repository prerequisites cannot be read: not evaluable with the reason, nothing excluded", async () => {
        const reason = "the OpenSpec root /w/repo/openspec of /w/repo cannot be read: EIO";
        vi.spyOn(proposalStage, "repositoryPrerequisites").mockResolvedValue({
            ok: false,
            reason,
            unreadable: true,
        });
        const calls: string[] = [];
        const result = await selectStep.run(
            selectContext({
                workspace,
                calls,
                readers: [
                    locatedReader(
                        "linear",
                        [workTask("linear", "DOT-1", ["personal", "AFK", "proposal"])],
                        calls,
                    ),
                ],
            }),
        );

        expect(result.outcome).toBe("not-evaluable");
        expect(result.reasons).toEqual([reason]);
        expect(result.data.excluded).toEqual([]);
        expect(result.data.selected).toBeNull();
    });

    it("Prerequisites cannot be read: not evaluable with the reason, nothing excluded and no other choice", async () => {
        prerequisitesUnreadable(["DOT-120"]);
        const calls: string[] = [];
        const selection = pickDot120();
        const result = await selectStep.run(
            selectContext({ workspace, calls, readers: twoCandidates(calls), selection }),
        );

        expect(result.outcome).toBe("not-evaluable");
        expect(result.reasons).toEqual([UNREADABLE]);
        expect(result.data.excluded).toEqual([]);
        expect(result.data.selected).toBeNull();
        expect(result.data.unreadable).toEqual(UNREAD_DOT_120);
        expect(selection.requests).toHaveLength(1);
    });
});

describe("select: prerequisites that failed earlier in the loop", () => {
    const remember = async (id: string) =>
        appendStuck(workspace.state, {
            task: `linear:${id}`,
            exclusion: "prerequisites",
            detail: `${id} lacks a skill`,
        });

    it("Still failing: excluded before the comparison, which is not given it", async () => {
        await remember("DOT-120");
        prerequisitesFailing(grillMeStage, ["DOT-120"]);
        const calls: string[] = [];
        const selection = pickDot120();
        const result = await selectStep.run(
            selectContext({
                workspace,
                calls,
                readers: twoCandidates(calls),
                selection,
                args: { loop: true },
            }),
        );

        expect(selection.requests).toEqual([]);
        expect(result.data.excluded).toEqual([prerequisitesExcluded("linear", "DOT-120")]);
        expect(result.data.selected).toMatchObject({ id: "B-7" });
        expect(result.tier).toBe("code");
    });

    it("Fixed since: the task is a candidate", async () => {
        await remember("DOT-120");
        const calls: string[] = [];
        const selection = pickDot120();
        const result = await selectStep.run(
            selectContext({
                workspace,
                calls,
                readers: twoCandidates(calls),
                selection,
                args: { loop: true },
            }),
        );

        expect(selection.requests[0]?.candidates.map((c) => c.task.id)).toEqual(["B-7", "DOT-120"]);
        expect(result.data.selected).toMatchObject({ id: "DOT-120" });
    });

    it("Cannot be read now: not evaluable with the reason, and no comparison", async () => {
        await remember("DOT-120");
        prerequisitesUnreadable(["DOT-120"]);
        const calls: string[] = [];
        const selection = pickDot120();
        const result = await selectStep.run(
            selectContext({
                workspace,
                calls,
                readers: twoCandidates(calls),
                selection,
                args: { loop: true },
            }),
        );

        expect(result.outcome).toBe("not-evaluable");
        expect(result.reasons).toEqual([UNREADABLE]);
        expect(result.data.excluded).toEqual([]);
        expect(result.data.unreadable).toEqual(UNREAD_DOT_120);
        expect(selection.requests).toEqual([]);
    });

    it("Manual run: the task reaches the comparison", async () => {
        await remember("DOT-120");
        prerequisitesFailing(grillMeStage, ["DOT-120"]);
        const calls: string[] = [];
        const selection = fakeSelection(() => ({
            ok: true,
            answer: { source: "beads", id: "B-7", explanation: "Sooner." },
        }));
        await selectStep.run(
            selectContext({ workspace, calls, readers: twoCandidates(calls), selection }),
        );

        expect(selection.requests[0]?.candidates.map((c) => c.task.id)).toEqual(["B-7", "DOT-120"]);
    });
});

describe("select: prerequisites that could not be read earlier in the loop", () => {
    const remember = async (exclusion: string) =>
        appendStuck(workspace.state, { task: "linear:DOT-120", exclusion, detail: UNREADABLE });
    const looping = (calls: string[], selection = pickDot120()) =>
        selectContext({
            workspace,
            calls,
            readers: twoCandidates(calls),
            selection,
            args: { loop: true },
        });
    const setAside = {
        source: "linear",
        id: "DOT-120",
        title: "Task DOT-120",
        reason: "unreadable-prerequisites",
        detail: UNREADABLE,
        stuck: true,
        scope: "personal",
    };

    it("Unreadable again: excluded before the comparison, and another task is selected", async () => {
        await remember(UNREAD_ONCE);
        prerequisitesUnreadable(["DOT-120"]);
        const selection = pickDot120();
        const result = await selectStep.run(looping([], selection));

        expect(result.outcome).toBe("advance");
        expect(selection.requests).toEqual([]);
        expect(result.data.excluded).toEqual([setAside]);
        expect(result.data.selected).toMatchObject({ id: "B-7" });
        expect(result.data.unreadable).toBeNull();
    });

    it("Still unreadable in a later iteration: stays excluded", async () => {
        await remember("unreadable-prerequisites");
        prerequisitesUnreadable(["DOT-120"]);
        const result = await selectStep.run(looping([]));

        expect(result.data.excluded).toEqual([setAside]);
    });

    it("Readable again: the task is a candidate", async () => {
        await remember(UNREAD_ONCE);
        const result = await selectStep.run(looping([]));

        expect(result.data.excluded).toEqual([]);
        expect(result.data.selected).toMatchObject({ id: "DOT-120" });
    });

    it("Read and found failing: excluded as prerequisites", async () => {
        await remember(UNREAD_ONCE);
        prerequisitesFailing(grillMeStage, ["DOT-120"]);
        const result = await selectStep.run(looping([]));

        expect(result.data.excluded).toEqual([prerequisitesExcluded("linear", "DOT-120")]);
    });

    it("Another task unreadable for the first time: not evaluable, and the remembered one stays excluded", async () => {
        await remember(UNREAD_ONCE);
        prerequisitesUnreadable(["DOT-120", "B-7"]);
        const result = await selectStep.run(looping([]));

        expect(result.outcome).toBe("not-evaluable");
        expect(result.data.excluded).toEqual([setAside]);
        expect(result.data.unreadable).toEqual({ source: "beads", id: "B-7", reason: UNREADABLE });
    });

    const outage = async (ids: readonly string[]) => {
        for (const id of ids) {
            await appendStuck(workspace.state, {
                task: `linear:${id}`,
                exclusion: UNREAD_ONCE,
                detail: UNREADABLE,
            });
        }
        prerequisitesUnreadable(ids);
        const calls: string[] = [];
        const tasks = [...ids, "OK-1"].map((id) => workTask("linear", id));
        return selectStep.run(
            selectContext({
                workspace,
                calls,
                readers: [locatedReader("linear", tasks, calls)],
                args: { loop: true },
            }),
        );
    };

    it("Three at once: all three are excluded and another task is selected", async () => {
        const result = await outage(["DOT-1", "DOT-2", "DOT-3"]);

        expect(result.outcome).toBe("advance");
        expect(result.data.excluded.map(({ id, reason }) => [id, reason])).toEqual([
            ["DOT-1", "unreadable-prerequisites"],
            ["DOT-2", "unreadable-prerequisites"],
            ["DOT-3", "unreadable-prerequisites"],
        ]);
        expect(result.data.selected).toMatchObject({ id: "OK-1" });
    });

    it("A fourth at once: not evaluable, naming the fourth, and nothing is selected", async () => {
        const result = await outage(["DOT-1", "DOT-2", "DOT-3", "DOT-4"]);

        expect(result.outcome).toBe("not-evaluable");
        expect(result.reasons).toEqual([UNREADABLE]);
        expect(result.data.unreadable).toEqual({
            source: "linear",
            id: "DOT-4",
            reason: UNREADABLE,
        });
        expect(result.data.selected).toBeNull();
    });

    it("Manual run: not evaluable, as nothing is remembered outside the loop", async () => {
        await remember(UNREAD_ONCE);
        prerequisitesUnreadable(["DOT-120"]);
        const calls: string[] = [];
        const result = await selectStep.run(
            selectContext({
                workspace,
                calls,
                readers: twoCandidates(calls),
                selection: pickDot120(),
            }),
        );

        expect(result.outcome).toBe("not-evaluable");
        expect(result.data.excluded).toEqual([]);
    });
});

describe("select: stuck tasks", () => {
    it("Running attempt: a task excluded as open attempt with a started attempt is not stuck", async () => {
        await writeRecord(
            workspace.state,
            record({
                id: "linear:DOT-120:grill-me:1",
                task: { source: "linear", id: "DOT-120", title: "Task DOT-120" },
                stage: "grill-me",
            }),
        );
        const calls: string[] = [];
        const result = await selectStep.run(
            selectContext({ workspace, calls, readers: twoCandidates(calls) }),
        );

        expect(result.data.excluded).toMatchObject([
            { id: "DOT-120", reason: "open-attempt", stuck: false },
        ]);
    });

    it("No free slot: a task excluded as no free slot is not stuck", async () => {
        const kind = { occupied: 1, limit: 1, source: "default", attempts: [], full: true };
        const calls: string[] = [];
        const result = await selectStep.run(
            selectContext({
                workspace,
                calls,
                readers: [locatedReader("linear", [workTask("linear", "DOT-1")], calls)],
                results: [
                    {
                        step: "capacity",
                        tier: "code",
                        outcome: "advance",
                        reasons: [],
                        data: { grill: kind, work: kind, merge: { ...kind, full: false } },
                    },
                ],
                args: { loop: true },
            }),
        );

        expect(result.data.excluded).toMatchObject([
            { id: "DOT-1", reason: "no-free-slot", detail: null, stuck: false },
        ]);
    });

    it("Stuck task in JSON: an entry excluded as prerequisites carries the exclusion, the reason, that it is stuck and its scope", async () => {
        prerequisitesFailing(grillMeStage, ["DOT-120"]);
        const calls: string[] = [];
        const result = await selectStep.run(
            selectContext({
                workspace,
                calls,
                readers: twoCandidates(calls),
                selection: pickDot120(),
                args: { json: true },
            }),
        );
        const data = JSON.parse(JSON.stringify(result.data)) as SelectData;

        expect(data.excluded).toEqual([
            {
                source: "linear",
                id: "DOT-120",
                title: "Task DOT-120",
                reason: "prerequisites",
                detail: "DOT-120 lacks a skill",
                stuck: true,
                scope: "personal",
            },
        ]);
    });
});

describe("select: a ready-to-merge task", () => {
    const kept: string[] = [];
    const ago = (minutes: number) => new Date(NOW.getTime() - minutes * 60_000);
    const MERGED = {
        number: 12,
        url: "https://example.test/pull/12",
        title: "Build",
        state: "MERGED",
    } as const;
    const merging = () => workTask("linear", "DOT-7", ["personal", "AFK", "ready-to-merge"]);
    const implementing = () => workTask("linear", "DOT-8", ["personal", "AFK", "implement"]);

    afterEach(() => {
        for (const directory of kept.splice(0)) {
            rmSync(directory, { recursive: true, force: true });
        }
    });

    interface Options {
        laterAt?: Date;
        facts?: PullRequestFacts;
        args?: Parameters<typeof selectContext>[0]["args"];
        others?: ReturnType<typeof workTask>[];
        labels?: string[];
        config?: ReturnType<typeof config>;
        detailErrors?: Record<string, string>;
    }

    async function runWith(calls: string[], options: Options = {}) {
        const state = await readyToMergeState(
            { source: "linear", id: "DOT-7" },
            options.laterAt === undefined ? {} : { laterAt: options.laterAt },
        );
        kept.push(state);
        return selectStep.run(
            selectContext({
                workspace,
                calls,
                readers: [
                    locatedReader("linear", [merging(), ...(options.others ?? [])], calls, {
                        detailErrors: options.detailErrors ?? {},
                    }),
                ],
                pullRequests: fakePullRequests(calls, options.facts ?? { any: null }),
                trackers: closingTrackers(
                    calls,
                    "DOT-7",
                    options.labels ?? ["personal", "AFK", "ready-to-merge"],
                ),
                ...(options.config !== undefined && { config: options.config }),
                state,
                args: options.args ?? {},
                selection: fakeSelection((request) => ({
                    ok: true,
                    answer: {
                        source: "linear",
                        id: request.candidates[0]!.task.id,
                        explanation: "only one",
                    },
                })),
            }),
        );
    }

    it("Merged by hand: the aliases of the task's source count on its pull request", async () => {
        const labels = fakeLabels({ carries: ["ready-to-merge"] });
        const given = config();
        const linear = { ...given.sources.linear, aliases: { HITL: ["human"] } };
        await runWith([], {
            facts: { any: MERGED, labels },
            args: { apply: true },
            labels: ["personal", "human", "ready-to-merge"],
            config: { ...given, sources: { ...given.sources, linear } },
        });

        expect(labels.carries).toEqual(["HITL", "by-autonomous"]);
    });

    it("Within the wait: the report excludes it as asked later and gives when the wait ends", async () => {
        const result = await runWith([], { laterAt: ago(30) });

        expect(result.outcome).toBe("wait");
        expect(result.reasons).toEqual(["1 asked later"]);
        expect(result.data.excluded).toMatchObject([
            {
                id: "DOT-7",
                reason: "asked-later",
                stuck: false,
                until: new Date(NOW.getTime() + 70 * 60_000).toISOString(),
            },
        ]);
    });

    it("Wait over: the task is selected", async () => {
        const result = await runWith([], { laterAt: ago(100) });

        expect(result.data.selected).toMatchObject({ id: "DOT-7", stage: "ready-to-merge" });
    });

    it("Interval changed: the loop's interval of 5 minutes ends a wait begun 50 minutes ago", async () => {
        const result = await runWith([], { laterAt: ago(50), args: { loop: true, interval: 5 } });

        expect(result.data.selected).toMatchObject({ id: "DOT-7" });
    });

    it("Interval: outside a loop the interval of the configuration counts", async () => {
        const result = await runWith([], { laterAt: ago(95) });

        expect(result.data.excluded).toMatchObject([
            { id: "DOT-7", reason: "asked-later", until: ago(-5).toISOString() },
        ]);
    });

    it("Task asked later does not hold the others back: the implement task is selected", async () => {
        const result = await runWith([], { laterAt: ago(30), others: [implementing()] });

        expect(result.data.excluded).toMatchObject([{ id: "DOT-7", reason: "asked-later" }]);
        expect(result.data.selected).toMatchObject({ id: "DOT-8", stage: "implement" });
    });

    it("Merged by hand: with --apply the task is closed and loses ready-to-merge, and no session is chosen", async () => {
        const calls: string[] = [];
        const result = await runWith(calls, { facts: { any: MERGED }, args: { apply: true } });

        expect(result.data.excluded).toMatchObject([
            {
                id: "DOT-7",
                reason: "merged",
                stuck: false,
                detail: "pull request #12 is merged; the task is closed and no longer carries ready-to-merge",
            },
        ]);
        expect(result.data.selected).toBeNull();
        expect(calls).toContain("linear:closeTask:DOT-7");
        expect(calls).toContain("linear:removeLabel:DOT-7:ready-to-merge");
    });

    it("Failure before the merges by hand: a detail read that fails names the source, and nothing is written", async () => {
        const calls: string[] = [];
        const result = await runWith(calls, {
            facts: { any: MERGED },
            args: { apply: true },
            others: [implementing()],
            detailErrors: { "DOT-8": "linear issue view: DOT-8 not found" },
        });

        expect(result.outcome).toBe("not-evaluable");
        expect(result.reasons).toEqual(["linear: linear issue view: DOT-8 not found"]);
        expect(calls.filter((call) => /^(?:pr |linear:(?:close|add|remove))/.test(call))).toEqual(
            [],
        );
    });

    it("Dry run: the task is reported as merged and nothing is written", async () => {
        const calls: string[] = [];
        const result = await runWith(calls, { facts: { any: MERGED } });

        expect(result.reasons).toEqual(["1 merged"]);
        expect(result.data.excluded).toMatchObject([{ id: "DOT-7", reason: "merged" }]);
        expect(calls.filter((call) => call.startsWith("linear:close"))).toEqual([]);
        expect(calls.filter((call) => call.startsWith("linear:remove"))).toEqual([]);
    });

    it("Merged during the wait: the task is excluded as merged, not as asked later", async () => {
        const result = await runWith([], { laterAt: ago(30), facts: { any: MERGED } });

        expect(result.data.excluded).toMatchObject([{ id: "DOT-7", reason: "merged" }]);
    });

    it("Pull request merged by hand: no other task changes", async () => {
        const calls: string[] = [];
        await runWith(calls, {
            facts: { any: MERGED },
            args: { apply: true },
            others: [implementing()],
        });

        expect(
            calls.filter(
                (call) => call.includes("DOT-8") && /^linear:(?:close|add|remove)/.test(call),
            ),
        ).toEqual([]);
    });

    it("A lookup that fails makes the step not evaluable with the reason", async () => {
        const result = await runWith([], { facts: { any: "gh: rate limited" } });

        expect(result.outcome).toBe("not-evaluable");
        expect(result.reasons[0]).toContain("gh: rate limited");
    });
});

// Spec work-selection, "Tasks that carry no-loop in the step's data", "A merged no-loop task is
// finished" and the runner's side of "Who sets the no-loop label".
describe("select: a no-loop task", () => {
    const kept: string[] = [];
    const MERGED = {
        number: 12,
        url: "https://example.test/pull/12",
        title: "Build",
        state: "MERGED",
    } as const;
    const LABELS = ["personal", "HITL", "ready-to-merge", "no-loop"];

    afterEach(() => {
        for (const directory of kept.splice(0)) {
            rmSync(directory, { recursive: true, force: true });
        }
    });

    const choosing = () =>
        fakeSelection((request) => ({
            ok: true,
            answer: {
                source: "linear",
                id: request.candidates[0]!.task.id,
                explanation: "only one",
            },
        }));

    async function runMerging(
        calls: string[],
        options: {
            facts?: PullRequestFacts;
            apply?: boolean;
            blockedBy?: string[];
            others?: ReturnType<typeof workTask>[];
        } = {},
    ) {
        const state = await readyToMergeState({ source: "linear", id: "DOT-7" });
        kept.push(state);
        const merging = workTask("linear", "DOT-7", LABELS, { blockedBy: options.blockedBy ?? [] });
        return selectStep.run(
            selectContext({
                workspace,
                calls,
                readers: [locatedReader("linear", [merging, ...(options.others ?? [])], calls)],
                pullRequests: fakePullRequests(calls, options.facts ?? { any: null }),
                trackers: closingTrackers(calls, "DOT-7", LABELS),
                state,
                args: options.apply === true ? { apply: true } : {},
                selection: choosing(),
            }),
        );
    }

    it("Two tasks that carry no-loop: the data lists both, one excluded as no-loop, the other as taken", async () => {
        const calls: string[] = [];
        const result = await selectStep.run(
            selectContext({
                workspace,
                calls,
                readers: [
                    locatedReader(
                        "beads",
                        [
                            workTask("beads", "B-1", [
                                "personal",
                                "AFK",
                                "implement",
                                "taken",
                                "no-loop",
                            ]),
                        ],
                        calls,
                    ),
                    locatedReader(
                        "linear",
                        [
                            workTask("linear", "DOT-1", [
                                "personal",
                                "AFK",
                                "implement",
                                "no-loop",
                            ]),
                            workTask("linear", "DOT-2", ["personal", "AFK", "implement"]),
                        ],
                        calls,
                    ),
                ],
                selection: choosing(),
                args: { json: true },
            }),
        );
        const data = JSON.parse(JSON.stringify(result.data)) as SelectData;

        expect(data.noLoop).toEqual([
            { source: "beads", id: "B-1", title: "Task B-1" },
            { source: "linear", id: "DOT-1", title: "Task DOT-1" },
        ]);
        expect(data.excluded.map(({ id, reason }) => [id, reason])).toEqual([
            ["B-1", "taken"],
            ["DOT-1", "no-loop"],
        ]);
        expect(data.selected).toMatchObject({ id: "DOT-2" });
        expect(calls.filter((call) => call.includes(":detail:"))).toEqual(["linear:detail:DOT-2"]);
    });

    it("lists the tasks of every scope, a closed task not", async () => {
        const calls: string[] = [];
        const result = await selectStep.run(
            selectContext({
                workspace,
                calls,
                readers: [
                    locatedReader(
                        "linear",
                        [
                            workTask("linear", "DOT-1", ["work", "AFK", "implement", "no-loop"]),
                            workTask("linear", "DOT-2", [
                                "personal",
                                "HITL",
                                "proposal",
                                "no-loop",
                            ]),
                            workTask(
                                "linear",
                                "DOT-3",
                                ["personal", "HITL", "proposal", "no-loop"],
                                {
                                    closed: true,
                                },
                            ),
                        ],
                        calls,
                    ),
                ],
                selection: choosing(),
            }),
        );

        expect(result.data.noLoop?.map(({ id }) => id)).toEqual(["DOT-1", "DOT-2"]);
        expect(result.outcome).toBe("wait");
        expect(result.reasons).toEqual(["2 no-loop"]);
    });

    it("carries the tasks when a later read fails and the step is not evaluable", async () => {
        const calls: string[] = [];
        const result = await selectStep.run(
            selectContext({
                workspace,
                calls,
                readers: [
                    locatedReader(
                        "linear",
                        [
                            workTask("linear", "DOT-1", [
                                "personal",
                                "AFK",
                                "implement",
                                "no-loop",
                            ]),
                            workTask("linear", "DOT-2", ["personal", "AFK", "implement"]),
                        ],
                        calls,
                        { detailErrors: { "DOT-2": "linear issue view failed" } },
                    ),
                ],
                selection: choosing(),
            }),
        );

        expect(result.outcome).toBe("not-evaluable");
        expect(result.data.noLoop).toEqual([
            { source: "linear", id: "DOT-1", title: "Task DOT-1" },
        ]);
    });

    it("is empty when no task carries the label", async () => {
        const calls: string[] = [];
        const result = await selectStep.run(
            selectContext({
                workspace,
                calls,
                readers: [
                    locatedReader(
                        "linear",
                        [workTask("linear", "DOT-1", ["personal", "AFK", "implement"])],
                        calls,
                    ),
                ],
                selection: choosing(),
            }),
        );

        expect(result.data.noLoop).toEqual([]);
    });

    it("Merged by hand while it carries no-loop: with --apply it is closed and loses ready-to-merge, and no-loop stays", async () => {
        const calls: string[] = [];
        const result = await runMerging(calls, { facts: { any: MERGED }, apply: true });

        expect(result.data.excluded).toMatchObject([{ id: "DOT-7", reason: "merged" }]);
        expect(result.data.noLoop).toEqual([
            { source: "linear", id: "DOT-7", title: "Task DOT-7" },
        ]);
        expect(result.data.selected).toBeNull();
        expect(calls).toContain("linear:closeTask:DOT-7");
        expect(calls).toContain("linear:removeLabel:DOT-7:ready-to-merge");
        expect(calls.filter((call) => call.includes("no-loop"))).toEqual([]);
    });

    it("Merged by hand, run without apply: it is excluded as merged and nothing is written", async () => {
        const calls: string[] = [];
        const result = await runMerging(calls, { facts: { any: MERGED } });

        expect(result.reasons).toEqual(["1 merged"]);
        expect(result.data.excluded).toMatchObject([{ id: "DOT-7", reason: "merged" }]);
        expect(calls.filter((call) => /^linear:(?:close|add|remove)/.test(call))).toEqual([]);
    });

    it("Merged by hand while blocked: it is excluded as no-loop and not finished", async () => {
        const calls: string[] = [];
        const result = await runMerging(calls, {
            facts: { any: MERGED },
            apply: true,
            blockedBy: ["DOT-1"],
        });

        expect(result.data.excluded).toMatchObject([{ id: "DOT-7", reason: "no-loop" }]);
        expect(calls.filter((call) => /^linear:(?:close|add|remove)/.test(call))).toEqual([]);
        expect(calls.filter((call) => call.startsWith("pr "))).toEqual([]);
    });

    it("Not merged while it carries no-loop: it is excluded as no-loop and nothing is written", async () => {
        const calls: string[] = [];
        const result = await runMerging(calls, { apply: true });

        expect(result.data.excluded).toMatchObject([{ id: "DOT-7", reason: "no-loop" }]);
        expect(result.data.selected).toBeNull();
        expect(calls.filter((call) => /^linear:(?:close|add|remove)/.test(call))).toEqual([]);
    });

    it("Merged by hand while it carries no-loop: its detail comes in the source's one call", async () => {
        const calls: string[] = [];
        const result = await runMerging(calls, {
            facts: { any: MERGED },
            others: [workTask("linear", "DOT-8", ["personal", "AFK", "implement"])],
        });

        expect(calls.filter((call) => call.includes(":detail:"))).toEqual([
            "linear:detail:DOT-7,DOT-8",
        ]);
        expect(result.data.excluded).toMatchObject([{ id: "DOT-7", reason: "merged" }]);
    });

    it("A lookup that fails for a no-loop task in ready-to-merge makes the step not evaluable", async () => {
        const result = await runMerging([], { facts: { any: "gh: rate limited" } });

        expect(result.outcome).toBe("not-evaluable");
        expect(result.reasons[0]).toContain("gh: rate limited");
    });

    it("No-loop task in external-review: it is excluded as no-loop and its pull request is not read", async () => {
        const calls: string[] = [];
        const result = await selectStep.run(
            selectContext({
                workspace,
                calls,
                readers: [
                    locatedReader(
                        "linear",
                        [
                            workTask("linear", "DOT-9", [
                                "personal",
                                "AFK",
                                "external-review",
                                "no-loop",
                            ]),
                        ],
                        calls,
                    ),
                ],
                pullRequests: fakePullRequests(calls, {}),
                selection: choosing(),
            }),
        );

        expect(result.data.excluded).toMatchObject([{ id: "DOT-9", reason: "no-loop" }]);
        expect(calls.filter((call) => call.startsWith("pr "))).toEqual([]);
    });
});

const beadsCalls = (calls: string[]): string[] => calls.filter((call) => call.startsWith("beads:"));

describe("select: after a failed Beads pull", () => {
    const REASON = "the pull failed: bd dolt pull: timed out";
    const SKIPPED = [{ source: "beads", reason: REASON }];
    const UNREAD = "bd list --json: must not be read";

    it.each([
        ["pull", REASON],
        ["conflict", "a conflict is unresolved: bd dolt pull: timed out"],
        ["unchecked", "a conflict is unresolved: bd dolt pull: timed out"],
    ] as const)(
        "never calls the Beads reader after a %s failure, selects the Linear candidate and names Beads as skipped",
        async (kind, reason) => {
            const calls: string[] = [];
            const result = await selectStep.run(
                selectContext({
                    workspace,
                    calls,
                    readers: [
                        locatedReader("beads", UNREAD, calls),
                        locatedReader("linear", [workTask("linear", "DOT-120")], calls),
                    ],
                    results: [failedPull(kind)],
                }),
            );

            expect(result.outcome).toBe("advance");
            expect(result.data.selected).toMatchObject({ source: "linear", id: "DOT-120" });
            expect(result.data.skipped).toEqual([{ source: "beads", reason }]);
            expect(beadsCalls(calls)).toEqual([]);
        },
    );

    it.each([{ result: "pulled" }, { result: "no-remote" }] as const)(
        "reads Beads and skips nothing when the pull's result is $result",
        async (data) => {
            const calls: string[] = [];
            const result = await selectStep.run(
                selectContext({
                    workspace,
                    calls,
                    readers: [locatedReader("beads", [workTask("beads", "B-7")], calls)],
                    results: [beadsPull(data)],
                }),
            );

            expect(result.data.selected).toMatchObject({ source: "beads", id: "B-7" });
            expect(result.data.skipped).toEqual([]);
        },
    );

    it("waits with the counts per exclusion first and then the skip", async () => {
        const calls: string[] = [];
        const result = await selectStep.run(
            selectContext({
                workspace,
                calls,
                readers: [
                    locatedReader("beads", [workTask("beads", "B-7")], calls),
                    locatedReader(
                        "linear",
                        [workTask("linear", "DOT-4", ["personal", "grill-me", "taken"])],
                        calls,
                    ),
                ],
                results: [failedPull()],
            }),
        );

        expect(result.outcome).toBe("wait");
        expect(result.reasons).toEqual(["1 taken", `beads skipped: ${REASON}`]);
        expect(result.data.skipped).toEqual(SKIPPED);
    });

    it("waits with the skip as its only reason, not with no open task, when only Beads has tasks", async () => {
        const calls: string[] = [];
        const result = await selectStep.run(
            selectContext({
                workspace,
                calls,
                readers: [
                    locatedReader("beads", [workTask("beads", "B-7")], calls),
                    locatedReader("linear", [], calls),
                ],
                results: [failedPull()],
            }),
        );

        expect(result.outcome).toBe("wait");
        expect(result.reasons).toEqual([`beads skipped: ${REASON}`]);
    });

    it("keeps the skip after the choices that failed their prerequisites", async () => {
        vi.spyOn(grillMeStage, "prerequisites").mockResolvedValue({
            ok: false,
            reason: "no skill",
        });
        const calls: string[] = [];
        const result = await selectStep.run(
            selectContext({
                workspace,
                calls,
                readers: [locatedReader("linear", [workTask("linear", "DOT-1")], calls)],
                results: [failedPull()],
            }),
        );

        expect(result.reasons).toEqual([
            "1 choice failed its prerequisites",
            "1 prerequisites",
            `beads skipped: ${REASON}`,
        ]);
    });

    // Without the pull's failure the Beads task would be stuck for its repository.
    it("has no Beads task in excluded, so none is stuck", async () => {
        const calls: string[] = [];
        const result = await selectStep.run(
            selectContext({
                workspace,
                calls,
                readers: [fakeReader("beads", [workTask("beads", "B-7")], calls)],
                results: [failedPull()],
                args: { loop: true },
            }),
        );

        expect(result.data.excluded).toEqual([]);
        expect(beadsCalls(calls)).toEqual([]);
    });

    it.each([
        [
            "the configuration",
            { config: { ok: false, path: "/c.json", error: "no configuration" } },
        ],
        ["the machine scope", { chezmoi: fakeChezmoi("chezmoi CLI not found on PATH", []) }],
        ["a Linear listing", { linear: "linear issue list: boom" }],
        ["a Linear detail", { detailErrors: { "DOT-1": "linear issue view DOT-1: boom" } }],
    ] as const)(
        "still names Beads as skipped when %s makes the step not evaluable",
        async (_cause, broken) => {
            const calls: string[] = [];
            const result = await selectStep.run(
                selectContext({
                    workspace,
                    calls,
                    ...("config" in broken && { config: broken.config }),
                    ...("chezmoi" in broken && { chezmoi: broken.chezmoi }),
                    readers: [
                        locatedReader("beads", UNREAD, calls),
                        locatedReader(
                            "linear",
                            "linear" in broken ? broken.linear : [workTask("linear", "DOT-1")],
                            calls,
                            "detailErrors" in broken ? { detailErrors: broken.detailErrors } : {},
                        ),
                    ],
                    results: [failedPull()],
                }),
            );

            expect(result.outcome).toBe("not-evaluable");
            expect(result.data.skipped).toEqual(SKIPPED);
        },
    );

    describe("merged by hand", () => {
        const LABELS = ["personal", "AFK", "ready-to-merge"];
        const MERGED = {
            number: 12,
            url: "https://example.test/pull/12",
            title: "Build",
            state: "MERGED",
        } as const;
        let state: string;

        beforeEach(async () => {
            state = await readyToMergeState({ source: "beads", id: "B-7" });
        });

        afterEach(() => {
            rmSync(state, { recursive: true, force: true });
        });

        const runAfter = async (
            calls: string[],
            pull: StepResult,
            isClosed = false,
        ): Promise<Awaited<ReturnType<typeof selectStep.run>>> =>
            selectStep.run(
                selectContext({
                    workspace,
                    calls,
                    readers: [
                        locatedReader(
                            "beads",
                            [workTask("beads", "B-7", LABELS, { closed: isClosed })],
                            calls,
                        ),
                    ],
                    pullRequests: fakePullRequests(calls, { any: MERGED }),
                    trackers: closingTrackers(calls, "B-7", LABELS, "beads"),
                    state,
                    args: { apply: true },
                    results: [pull],
                }),
            );

        it.each([
            ["an open", false],
            ["a closed", true],
        ])("leaves %s Beads task as it is while the pull fails", async (_kind, isClosed) => {
            const calls: string[] = [];
            const result = await runAfter(calls, failedPull(), isClosed);

            expect(beadsCalls(calls)).toEqual([]);
            expect(calls.filter((call) => call.startsWith("pr "))).toEqual([]);
            expect(result.data.excluded).toEqual([]);
        });

        it("finishes it once the pull works", async () => {
            const calls: string[] = [];
            const result = await runAfter(calls, beadsPull({ result: "pulled" }));

            expect(calls).toContain("beads:closeTask:B-7");
            expect(calls).toContain("beads:removeLabel:B-7:ready-to-merge");
            expect(result.data.excluded).toMatchObject([{ source: "beads", reason: "merged" }]);
        });
    });
});
