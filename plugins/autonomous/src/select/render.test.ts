import { rmSync } from "node:fs";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { beadsPull } from "../beads-pull/test-fixtures.ts";
import { timeFormatter } from "../loop/time.ts";
import { NOW } from "../quota-gate/test-fixtures.ts";
import { buildReport, renderJson } from "../report.ts";
import { run } from "../review-bots/test-fixtures.ts";
import { stateWithWorkspace } from "../transition/test-fixtures.ts";

import { selectStep } from "./step.ts";
import {
    failedPull,
    fakeChezmoi,
    fakePullRequests,
    fakeReader,
    fakeSelection,
    holdPrerequisites,
    locatedReader,
    selectContext,
    selectWorkspace,
    workTask,
    type SelectWorkspace,
} from "./test-fixtures.ts";
import type { ReviewBotsWait, SelectData, SelectionAnswer, StageName } from "./types.ts";

// Every declared stage is supported, so this file's tasks in
// `wrap-up` stand for tasks in a stage this build does not support.
const unsupported = vi.hoisted(() => new Set<string>(["wrap-up"]));

vi.mock("./stage.ts", async (importOriginal) => {
    const actual = await importOriginal<typeof import("./stage.ts")>();
    return {
        ...actual,
        isSupported: (stage: StageName) => !unsupported.has(stage) && actual.isSupported(stage),
    };
});

let workspace: SelectWorkspace;

beforeEach(() => {
    workspace = selectWorkspace();
    holdPrerequisites();
});

afterEach(async () => {
    vi.restoreAllMocks();
    await workspace.remove();
});

function readers(calls: string[]) {
    return [
        locatedReader(
            "beads",
            [
                workTask("beads", "B-7", ["personal", "grill-me"], {
                    title: "Rotate the API keys",
                }),
                workTask("beads", "B-1", ["grill-me"], { title: "Untriaged idea" }),
                workTask("beads", "B-9", ["work", "AFK", "implement"], {
                    title: "Ship the release",
                }),
            ],
            calls,
        ),
        locatedReader(
            "linear",
            [
                workTask("linear", "DOT-120", ["personal", "HITL", "grill-me"], {
                    title: "Select the next work unit",
                }),
                workTask("linear", "DOT-4", ["personal", "grill-me", "taken"], {
                    title: "Being worked on",
                }),
                workTask("linear", "DOT-5", ["personal", "AFK", "wrap-up"], {
                    title: "Build the feature",
                }),
            ],
            calls,
        ),
    ];
}

async function renderWith(answer: SelectionAnswer): Promise<string> {
    const calls: string[] = [];
    const selection = fakeSelection(() => ({ ok: true, answer }));
    const result = await selectStep.run(
        selectContext({ workspace, calls, readers: readers(calls), selection }),
    );
    return selectStep.render(result);
}

const OTHER_SECTIONS = [
    "  candidates: 2 tasks",
    "    beads → B-7 → Rotate the API keys (personal, grill-me)",
    "    linear → DOT-120 → Select the next work unit (personal, grill-me)",
    "  excluded: 4 tasks",
    "    classification: 1",
    "      beads → B-1 → Untriaged idea",
    "    taken: 1",
    "      linear → DOT-4 → Being worked on",
    "    unsupported stage: 1",
    "      linear → DOT-5 → Build the feature",
    "    scope not accepted on this machine: 1",
    "      beads → B-9 → Ship the release",
    "  comparison: sonnet (high)",
];

describe("renderSelect", () => {
    it("names the selected unit's source, id, title, stage, autonomy, scope and explanation, then every section in order", async () => {
        const text = await renderWith({
            source: "linear",
            id: "DOT-120",
            explanation: "It unblocks two tasks.",
        });
        expect(text).toBe(
            [
                "[select] advance (llm)",
                "  machine scope  personal",
                "  selected  linear → DOT-120 → Select the next work unit",
                "    stage        grill-me",
                "    autonomy     HITL",
                "    scope        personal",
                "    explanation  It unblocks two tasks.",
                ...OTHER_SECTIONS,
                "  reasons:",
                "    - selected linear → DOT-120 for grill-me, from 2 candidates",
            ].join("\n"),
        );
    });

    it("has no not-evaluated line with GitHub enabled, and lists its task as a candidate", async () => {
        const calls: string[] = [];
        const result = await selectStep.run(
            selectContext({
                workspace,
                calls,
                readers: [locatedReader("github", [workTask("github", "owner/repo#1")], calls)],
            }),
        );
        const lines = selectStep.render(result).split("\n");
        expect(lines.join("\n")).not.toContain("not evaluated:");
        expect(lines).toContain(
            "    github → owner/repo#1 → Task owner/repo#1 (personal, grill-me)",
        );
        expect(lines.join("\n")).not.toMatch(/blocked|children/);
    });

    it("gives the autonomy of a selected grill task without one as none", async () => {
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
            }),
        );
        expect(selectStep.render(result)).toBe(
            [
                "[select] advance (code)",
                "  machine scope  personal",
                "  selected  linear → DOT-1 → Task DOT-1",
                "    stage        grill-me",
                "    autonomy     none",
                "    scope        personal",
                "    explanation  It was the only candidate.",
                "  candidates: 1 task",
                "    linear → DOT-1 → Task DOT-1 (personal, grill-me)",
                "  reasons:",
                "    - selected linear → DOT-1 for grill-me, from 1 candidate",
            ].join("\n"),
        );
    });

    it("Personal task selected on a work machine: gives its scope as personal and no exception line", async () => {
        const calls: string[] = [];
        const result = await selectStep.run(
            selectContext({
                workspace,
                calls,
                chezmoi: fakeChezmoi({ machineType: "work" }, calls),
                readers: [
                    locatedReader(
                        "linear",
                        [
                            workTask("linear", "DOT-1", ["personal", "grill-me"]),
                            workTask("linear", "DOT-2", ["work", "grill-me", "taken"]),
                        ],
                        calls,
                    ),
                ],
            }),
        );
        const text = selectStep.render(result);
        expect(text).toBe(
            [
                "[select] advance (code)",
                "  machine scope  work",
                "  selected  linear → DOT-1 → Task DOT-1",
                "    stage        grill-me",
                "    autonomy     none",
                "    scope        personal",
                "    explanation  It was the only candidate.",
                "  candidates: 1 task",
                "    linear → DOT-1 → Task DOT-1 (personal, grill-me)",
                "  excluded: 1 task",
                "    taken: 1",
                "      linear → DOT-2 → Task DOT-2",
                "  reasons:",
                "    - selected linear → DOT-1 for grill-me, from 1 candidate",
            ].join("\n"),
        );
        expect(text).not.toContain("exception");
    });

    it("Personal task behind a work task: lists it as set aside with the reason lower scope tier", async () => {
        const calls: string[] = [];
        const result = await selectStep.run(
            selectContext({
                workspace,
                calls,
                chezmoi: fakeChezmoi({ machineType: "work" }, calls),
                readers: [
                    locatedReader(
                        "linear",
                        [
                            workTask("linear", "P-1", ["personal", "AFK", "implement"]),
                            workTask("linear", "W-1", ["work", "grill-me"]),
                        ],
                        calls,
                    ),
                ],
            }),
        );
        const lines = selectStep.render(result).split("\n");
        expect(lines).toContain("  selected  linear → W-1 → Task W-1");
        const heading = lines.indexOf("  set aside: 1 task");
        expect(lines.slice(heading, heading + 2)).toEqual([
            "  set aside: 1 task",
            "    linear → P-1 → Task P-1 (personal, implement, lower scope tier)",
        ]);
    });

    it("lists one line per task excluded as scope not accepted on this machine", async () => {
        const calls: string[] = [];
        const result = await selectStep.run(
            selectContext({
                workspace,
                calls,
                readers: [
                    locatedReader(
                        "linear",
                        [
                            workTask("linear", "W-1", ["work", "grill-me"]),
                            workTask("linear", "W-2", ["work", "AFK", "implement"]),
                        ],
                        calls,
                    ),
                ],
            }),
        );
        expect(selectStep.render(result)).toBe(
            [
                "[select] wait (code)",
                "  machine scope  personal",
                "  excluded: 2 tasks",
                "    scope not accepted on this machine: 2",
                "      linear → W-1 → Task W-1",
                "      linear → W-2 → Task W-2",
                "  reasons:",
                "    - 2 scope not accepted on this machine",
            ].join("\n"),
        );
    });

    it("groups the exclusions by reason with a count when nothing is selectable", async () => {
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
        expect(selectStep.render(result)).toBe(
            [
                "[select] wait (code)",
                "  machine scope  personal",
                "  excluded: 4 tasks",
                "    taken: 1",
                "      linear → DOT-4 → Task DOT-4",
                "    unsupported stage: 3",
                "      beads → B-1 → Task B-1",
                "      beads → B-2 → Task B-2",
                "      beads → B-3 → Task B-3",
                "  reasons:",
                "    - 1 taken",
                "    - 3 unsupported stage",
            ].join("\n"),
        );
    });

    it("lists a split parent whose subtasks are all closed as ready to close, under its own heading", async () => {
        const calls: string[] = [];
        const result = await selectStep.run(
            selectContext({
                workspace,
                calls,
                readers: [
                    locatedReader(
                        "linear",
                        [
                            workTask("linear", "DOT-8", ["personal", "AFK", "proposal"], {
                                title: "Parent of finished work",
                            }),
                            workTask("linear", "DOT-9", ["personal", "AFK", "proposal"], {
                                title: "Parent with work left",
                            }),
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
            }),
        );
        expect(selectStep.render(result)).toBe(
            [
                "[select] wait (code)",
                "  machine scope  personal",
                "  excluded: 2 tasks",
                "    split: 2",
                "      linear → DOT-8 → Parent of finished work",
                "      linear → DOT-9 → Parent with work left",
                "  ready to close: 1 task",
                "    linear → DOT-8 → Parent of finished work",
                "  reasons:",
                "    - 2 split",
            ].join("\n"),
        );
    });

    it("shows only the header and the reason when the machine scope cannot be read", async () => {
        const calls: string[] = [];
        const result = await selectStep.run(
            selectContext({
                workspace,
                calls,
                chezmoi: fakeChezmoi("chezmoi CLI not found on PATH", calls),
                readers: readers(calls),
            }),
        );
        expect(selectStep.render(result)).toBe(
            [
                "[select] not-evaluable (code)",
                "  reasons:",
                "    - chezmoi data: chezmoi CLI not found on PATH",
            ].join("\n"),
        );
    });
});

describe("renderSelect: candidates set aside", () => {
    const data: SelectData = {
        machineScope: "personal",
        selected: null,
        candidates: [
            {
                source: "linear",
                id: "P-1",
                title: "Write it",
                scope: "personal",
                stage: "proposal",
            },
        ],
        setAside: [
            {
                source: "beads",
                id: "G-1",
                title: "Think it",
                scope: "personal",
                stage: "grill-me",
                reason: "less-advanced-stage",
            },
        ],
        excluded: [
            {
                source: "linear",
                id: "T-1",
                title: "Busy",
                reason: "taken",
                detail: null,
                stuck: false,
                scope: "personal",
            },
        ],
        readyToClose: [],
        noLoop: [],
        comparison: null,
        unreadable: null,
        skipped: [],
    };

    it("lists a set-aside candidate with its stage and reason, apart from the excluded tasks", () => {
        const lines = selectStep
            .render({ step: "select", tier: "code", outcome: "advance", reasons: [], data })
            .split("\n");

        const heading = lines.findIndex((line) => line.includes("set aside"));
        expect(lines.slice(heading, heading + 2)).toEqual([
            "  set aside: 1 task",
            "    beads → G-1 → Think it (personal, grill-me, less advanced stage)",
        ]);
        expect(heading).toBeGreaterThan(lines.indexOf("  candidates: 1 task"));
        expect(heading).toBeLessThan(lines.indexOf("  excluded: 1 task"));
        expect(lines.slice(lines.indexOf("  excluded: 1 task"))).not.toContain(
            "      beads → G-1 → Think it",
        );
    });

    it("leaves the heading out when nothing is set aside", () => {
        const text = selectStep.render({
            step: "select",
            tier: "code",
            outcome: "advance",
            reasons: [],
            data: { ...data, setAside: [] },
        });

        expect(text).not.toContain("set aside");
    });

    it("names the triage-me exclusion after taken", () => {
        const text = selectStep.render({
            step: "select",
            tier: "code",
            outcome: "advance",
            reasons: [],
            data: {
                ...data,
                excluded: [
                    {
                        source: "linear",
                        id: "M-1",
                        title: "Doubtful",
                        reason: "triage-me",
                        detail: null,
                        stuck: false,
                        scope: "personal",
                    },
                    {
                        source: "linear",
                        id: "T-1",
                        title: "Busy",
                        reason: "taken",
                        detail: null,
                        stuck: false,
                        scope: "personal",
                    },
                    {
                        source: "linear",
                        id: "L-1",
                        title: "Done now",
                        reason: "unsupported-stage",
                        detail: null,
                        stuck: false,
                        scope: "personal",
                    },
                ],
            },
        });

        expect(text).toContain("    triage-me: 1\n      linear → M-1 → Doubtful");
        expect(text.indexOf("triage-me: 1")).toBeGreaterThan(text.indexOf("taken: 1"));
        expect(text.indexOf("triage-me: 1")).toBeLessThan(text.indexOf("unsupported stage: 1"));
    });

    // Spec work-selection, "No-loop task in the report".
    it("names the no-loop exclusion after triage-me, among the excluded tasks and not the stuck ones", () => {
        const excluded = (
            id: string,
            title: string,
            reason: "triage-me" | "no-loop" | "unsupported-stage",
        ) => ({
            source: "linear" as const,
            id,
            title,
            reason,
            detail: null,
            stuck: false,
            scope: "personal" as const,
        });
        const text = selectStep.render({
            step: "select",
            tier: "code",
            outcome: "wait",
            reasons: [],
            data: {
                ...data,
                excluded: [
                    excluded("L-1", "Done now", "unsupported-stage"),
                    excluded("DOT-142", "Keep the loop off", "no-loop"),
                    excluded("M-1", "Doubtful", "triage-me"),
                ],
            },
        });

        expect(text).toContain("    no-loop: 1\n      linear → DOT-142 → Keep the loop off");
        expect(text).not.toContain("stuck");
        expect(text.indexOf("no-loop: 1")).toBeGreaterThan(text.indexOf("triage-me: 1"));
        expect(text.indexOf("no-loop: 1")).toBeLessThan(text.indexOf("unsupported stage: 1"));
    });

    it("names the no-free-slot exclusion last", () => {
        const text = selectStep.render({
            step: "select",
            tier: "code",
            outcome: "wait",
            reasons: [],
            data: {
                ...data,
                excluded: [
                    {
                        source: "linear",
                        id: "N-1",
                        title: "Full",
                        reason: "no-free-slot",
                        detail: null,
                        stuck: false,
                        scope: "personal",
                    },
                    {
                        source: "linear",
                        id: "T-1",
                        title: "Busy",
                        reason: "taken",
                        detail: null,
                        stuck: false,
                        scope: "personal",
                    },
                ],
            },
        });

        expect(text.indexOf("no free slot: 1")).toBeGreaterThan(text.indexOf("taken: 1"));
    });
});

describe("renderSelect: waiting for review bots", () => {
    const kept: string[] = [];

    afterEach(() => {
        for (const directory of kept.splice(0)) {
            rmSync(directory, { recursive: true, force: true });
        }
    });

    // Greptile has no check run 8 minutes after the head commit, and main is running.
    async function waiting(
        checkRuns = [
            run("CodeRabbit"),
            run("pullfrog", { conclusion: "cancelled", title: "Review was cancelled" }),
            run("main", { status: "in_progress", conclusion: null, completedAt: null }),
        ],
    ) {
        const calls: string[] = [];
        const { state, workspace: path } = await stateWithWorkspace({
            source: "linear",
            id: "DOT-7",
        });
        kept.push(state, path);
        return selectStep.run(
            selectContext({
                workspace,
                calls,
                readers: [
                    locatedReader(
                        "linear",
                        [workTask("linear", "DOT-7", ["personal", "AFK", "external-review"])],
                        calls,
                    ),
                ],
                pullRequests: fakePullRequests(calls, { checkRuns }),
                state,
            }),
        );
    }

    it("Waiting task in the text report: names the pull request, each bot's state with the minutes left, and main", async () => {
        expect(selectStep.render(await waiting())).toBe(
            [
                "[select] wait (code)",
                "  machine scope  personal",
                "  excluded: 1 task",
                "    waiting for review bots: 1",
                "      linear → DOT-7 → Task DOT-7 → pull request #12: checks still running: main; greptile is waiting, 2 minutes left; coderabbit: reported; pullfrog: not reviewing: Review was cancelled",
                "  reasons:",
                "    - 1 waiting for review bots",
            ].join("\n"),
        );
    });

    it("holds the same wait in the JSON report", async () => {
        const result = await waiting();
        const report = JSON.parse(
            renderJson(
                buildReport(
                    new Date(0),
                    { results: [result], questions: [], outcome: "wait" },
                    { apply: false, noHandoff: false },
                ),
            ),
        ) as { steps: { data: SelectData }[] };

        expect(report.steps[0]?.data.excluded[0]?.wait).toEqual({
            pullRequest: { number: 12, url: "https://example.test/pull/12" },
            draft: null,
            bots: [
                { bot: "coderabbit", state: { kind: "reported" } },
                { bot: "greptile", state: { kind: "waiting", minutesLeft: 2 } },
                {
                    bot: "pullfrog",
                    state: { kind: "not-reviewing", reason: "Review was cancelled" },
                },
            ],
            running: ["main"],
            reasons: ["checks still running: main", "greptile is waiting, 2 minutes left"],
        });
    });

    // CodeRabbit's check run started 12 minutes ago, with the shipped cap of 30.
    async function reviewing() {
        const startedAt = new Date(NOW.getTime() - 12 * 60_000).toISOString();
        return waiting([
            run("CodeRabbit", {
                status: "in_progress",
                conclusion: null,
                startedAt,
                completedAt: null,
            }),
            run("Greptile Review"),
            run("pullfrog"),
        ]);
    }

    it("Reviewing bot in the text report: names CodeRabbit as reviewing with 18 minutes left", async () => {
        expect(selectStep.render(await reviewing())).toContain(
            "pull request #12: coderabbit is reviewing, 18 minutes left; greptile: reported; pullfrog: reported",
        );
    });

    it("Reviewing bot in the JSON report: holds the same minutes", async () => {
        const report = JSON.parse(
            renderJson(
                buildReport(
                    new Date(0),
                    { results: [await reviewing()], questions: [], outcome: "wait" },
                    { apply: false, noHandoff: false },
                ),
            ),
        ) as { steps: { data: SelectData }[] };

        expect(report.steps[0]?.data.excluded[0]?.wait?.bots[0]).toEqual({
            bot: "coderabbit",
            state: { kind: "reviewing", minutesLeft: 18 },
        });
    });

    function renderWaiting(title: string, wait: ReviewBotsWait): string {
        return selectStep.render({
            step: "select",
            tier: "code",
            outcome: "wait",
            reasons: [],
            data: {
                ...EMPTY_DATA,
                machineScope: null,
                excluded: [
                    {
                        source: "linear",
                        id: "DOT-7",
                        title,
                        reason: "waiting-for-review-bots",
                        detail: null,
                        stuck: false,
                        scope: "personal",
                        wait,
                    },
                ],
            },
        });
    }

    it.each([
        [
            "waiting-for-replies",
            "waiting for your replies",
            "waiting for your replies in 2 decision threads",
        ],
        ["waiting-for-review", "waiting for a review", "waiting for a new review from octocat"],
    ] as const)("names a task %s with its wait", (reason, name, detail) => {
        const text = selectStep.render({
            step: "select",
            tier: "code",
            outcome: "wait",
            reasons: [],
            data: {
                ...EMPTY_DATA,
                excluded: [
                    {
                        source: "linear",
                        id: "DOT-7",
                        title: "Away",
                        reason,
                        detail,
                        stuck: false,
                        scope: "personal",
                    },
                ],
            },
        });

        expect(text).toContain(`    ${name}: 1\n      linear → DOT-7 → Away → ${detail}`);
        expect(text).not.toContain("stuck");
    });

    it("names the reason a pull request cannot be read, with no pull request to name", () => {
        const text = renderWaiting("Away", {
            pullRequest: null,
            draft: null,
            bots: [],
            running: [],
            reasons: ["there is no workspace to check: the task has no attempt"],
        });

        expect(text).toContain(
            "      linear → DOT-7 → Away → there is no workspace to check: the task has no attempt",
        );
    });

    it("says a draft was marked ready", () => {
        const text = renderWaiting("Draft", {
            pullRequest: { number: 12, url: "https://example.test/pull/12" },
            draft: "marked-ready",
            bots: [],
            running: [],
            reasons: [],
        });

        expect(text).toContain(
            "      linear → DOT-7 → Draft → pull request #12: marked ready for review",
        );
    });
});

describe("renderSelect: stuck tasks", () => {
    it("Stuck task in the text report: Beads X-12 excluded as repository is listed under the stuck tasks with its signals", async () => {
        const calls: string[] = [];
        const result = await selectStep.run(
            selectContext({
                workspace,
                calls,
                readers: [
                    fakeReader(
                        "beads",
                        [
                            workTask("beads", "X-12", ["personal", "grill-me", "datf"], {
                                title: "Sync the dotfiles",
                            }),
                            workTask("beads", "X-13", ["personal", "grill-me", "taken"]),
                        ],
                        calls,
                    ),
                ],
            }),
        );

        expect(selectStep.render(result)).toBe(
            [
                "[select] wait (code)",
                "  machine scope  personal",
                "  stuck: 1 task",
                "    beads → X-12 → Sync the dotfiles (personal, repository)",
                "      no repository under the workspace root matches beads signals [datf]",
                "  excluded: 1 task",
                "    taken: 1",
                "      beads → X-13 → Task X-13",
                "  reasons:",
                "    - 1 taken",
                "    - 1 repository",
            ].join("\n"),
        );
    });

    it("names a retained attempt's id and state as the reason of a stuck task", () => {
        const text = selectStep.render({
            step: "select",
            tier: "code",
            outcome: "wait",
            reasons: [],
            data: {
                ...EMPTY_DATA,
                excluded: [
                    {
                        source: "github",
                        id: "o/r#228",
                        title: "Fix it",
                        reason: "open-attempt",
                        detail: "attempt github:o/r#228:proposal:1 is retained",
                        stuck: true,
                        scope: "work",
                    },
                ],
            },
        });

        expect(text).toContain(
            [
                "  stuck: 1 task",
                "    github → o/r#228 → Fix it (work, open attempt)",
                "      attempt github:o/r#228:proposal:1 is retained",
            ].join("\n"),
        );
        expect(text).not.toContain("excluded:");
    });
});

const EMPTY_DATA: SelectData = {
    machineScope: "personal",
    selected: null,
    candidates: [],
    setAside: [],
    excluded: [],
    readyToClose: [],
    noLoop: [],
    comparison: null,
    unreadable: null,
    skipped: [],
};

describe("renderSelect: a ready-to-merge task", () => {
    const UNTIL = "2026-09-23T13:10:00.000Z";

    function renderExcluded(excluded: Partial<SelectData["excluded"][number]>): string {
        return selectStep.render({
            step: "select",
            tier: "code",
            outcome: "wait",
            reasons: [`1 ${excluded.reason === "merged" ? "merged" : "asked later"}`],
            data: {
                ...EMPTY_DATA,
                excluded: [
                    {
                        source: "linear",
                        id: "DOT-7",
                        title: "Merge it",
                        reason: "asked-later",
                        detail: null,
                        stuck: false,
                        scope: "personal",
                        ...excluded,
                    },
                ],
            },
        });
    }

    it("Within the wait: the report names the end of the wait in the machine's time zone", () => {
        const text = renderExcluded({ until: UNTIL });

        expect(text).toContain("    asked later: 1");
        expect(text).toContain(
            `      linear → DOT-7 → Merge it → waits until ${timeFormatter()(new Date(UNTIL))}`,
        );
        expect(text).toContain("    - 1 asked later");
    });

    it("The end of the wait follows the time zone of the machine", () => {
        const zone = process.env.TZ;
        const until = new Date(UNTIL);
        const lines: string[] = [];
        try {
            for (const machineZone of ["Asia/Tokyo", "America/New_York"]) {
                process.env.TZ = machineZone;
                const line = `waits until ${timeFormatter()(until)}`;
                expect(renderExcluded({ until: UNTIL })).toContain(line);
                lines.push(line);
            }
        } finally {
            if (zone === undefined) {
                delete process.env.TZ;
            } else {
                process.env.TZ = zone;
            }
        }

        expect(lines[0]).not.toBe(lines[1]);
    });

    it("Merged by hand: the report says how the task was finished", () => {
        const text = renderExcluded({
            reason: "merged",
            detail: "pull request #12 was merged by hand; the task is closed",
        });

        expect(text).toContain("    merged: 1");
        expect(text).toContain(
            "      linear → DOT-7 → Merge it → pull request #12 was merged by hand; the task is closed",
        );
    });

    it("Merged by hand: a failure to finish is reported with its reason", () => {
        const text = renderExcluded({
            reason: "merged",
            detail: "pull request #12 was merged by hand; cannot finish the task: offline; the next run tries again",
        });

        expect(text).toContain("cannot finish the task: offline; the next run tries again");
    });
});

describe("renderSelect: a source left out", () => {
    const SKIPPED = "  skipped: beads: the pull failed: bd dolt pull: timed out";

    it("names Beads as skipped and why, after the machine scope", async () => {
        const calls: string[] = [];
        const result = await selectStep.run(
            selectContext({
                workspace,
                calls,
                readers: [locatedReader("beads", [workTask("beads", "B-7")], calls)],
                results: [failedPull()],
            }),
        );

        expect(selectStep.render(result)).toBe(
            [
                "[select] wait (code)",
                "  machine scope  personal",
                SKIPPED,
                "  reasons:",
                "    - beads skipped: the pull failed: bd dolt pull: timed out",
            ].join("\n"),
        );
    });

    it("names it too when the step ends before it knows the machine scope", async () => {
        const calls: string[] = [];
        const result = await selectStep.run(
            selectContext({
                workspace,
                calls,
                chezmoi: fakeChezmoi("chezmoi CLI not found on PATH", calls),
                readers: [],
                results: [failedPull()],
            }),
        );

        expect(selectStep.render(result).split("\n")).toContain(SKIPPED);
    });

    it("keeps an error of several lines on one line, also among the reasons", async () => {
        const calls: string[] = [];
        const error = "bd dolt pull: exit 1\n  hint: check the remote";
        const result = await selectStep.run(
            selectContext({
                workspace,
                calls,
                readers: [],
                results: [beadsPull({ result: "failed", kind: "pull", error })],
            }),
        );
        const reason = "the pull failed: bd dolt pull: exit 1 hint: check the remote";

        expect(selectStep.render(result).split("\n")).toEqual(
            expect.arrayContaining([
                `  skipped: beads: ${reason}`,
                `    - beads skipped: ${reason}`,
            ]),
        );
    });
});
