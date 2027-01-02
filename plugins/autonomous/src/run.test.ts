import {
    copyFileSync,
    existsSync,
    mkdirSync,
    mkdtempSync,
    readdirSync,
    readFileSync,
    rmSync,
    writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import type { Answer } from "./args.ts";
import {
    fakeSessions,
    fakeWorkspace,
    LOCK_POLL_MS,
    lockClock,
    record,
    resolverOf,
    tempState as temporaryState,
} from "./attempts/test-fixtures.ts";
import {
    attemptDir,
    logbookEntryPath,
    logbookReceiptPath,
    receiptPath,
    recordPath,
    writeJsonAtomic,
    writeRecord,
} from "./attempts/state.ts";
import { capacityStep } from "./capacity/step.ts";
import { CONFIG_SCHEMA, EXAMPLE_PATH, type AutonomousConfig } from "./config.ts";
import type { ContextReader } from "./context/types.ts";
import { COLOURS, LABELS, STAGE_ORDER } from "./label-contract/contract.ts";
import { grillMeStage } from "./stages/grill-me/stage.ts";
import type { TriageQuestionsReport } from "./label-triage/questions-mode.ts";
import type {
    BeadsSyncFactory,
    PullResult,
    PushResult,
} from "./label-triage/trackers/beads-sync.ts";
import {
    config,
    fakeJudgement,
    inertDocumentMethods,
    inertStateMethods,
    task,
    trackers,
} from "./label-triage/test-fixtures.ts";
import { fakeBeadsSync } from "./label-triage/sync-fixtures.ts";
import type {
    Tracker,
    TrackerLabel,
    TrackerResult,
    Trackers,
    TrackerState,
    TrackerTask,
} from "./label-triage/trackers/tracker.ts";
import { mappingId, stateDigest } from "./state-mapping/scope.ts";
import {
    fakeDocuments,
    startAttempt,
    trackersWith,
    type AttemptOptions,
    type DocumentScript,
} from "./persist/test-fixtures.ts";
import type { Exec, ExecResult } from "./exec.ts";
import type { TeammatesIo } from "./stages/stage.ts";
import type { PullRequests, ReviewThread } from "./pull-request/port.ts";
import { FINDINGS_FILE, PUBLISH_RECEIPT_FILE } from "./publish/receipt.ts";
import { QA_RECEIPT_FILE } from "./qa-comment/receipt.ts";
import {
    conversationComment,
    fakeQaPort,
    pushedGit,
    PR_URL as QA_PR_URL,
    THREE,
    THREE_FILES,
    writeQaFiles,
} from "./qa-comment/test-fixtures.ts";
import { carried, DIFF, finding, recordText, REVIEWED_CHANGE } from "./publish/test-fixtures.ts";
import { openUsageSource } from "./quota-gate/openusage.ts";
import {
    ANA,
    fakeExec,
    fakeLogin,
    limits,
    NOW,
    provider,
    session,
    weekly,
} from "./quota-gate/test-fixtures.ts";
import { localeFromEnv, timeFormatter } from "./loop/time.ts";
import { main, type MainDeps as MainDependencies } from "./run.ts";
import type {
    AnswerContext,
    AnswerRecord,
    AnswerStatus,
    HandoffQuestion,
    RunContext,
    Step,
    StepOutcome,
    StepResult,
} from "./runner.ts";
import { fakeChezmoi, fakeReader, fakeSelection, workTask } from "./select/test-fixtures.ts";
import type { SelectData } from "./select/types.ts";
import { fakeLabels, labelOperations } from "./transition/test-fixtures.ts";
import { ACCEPTED_FILE } from "./update/holds.ts";
import {
    applyAnswers,
    copyPath,
    dryAnswers,
    fakeClaude,
    MARKETPLACE_UPDATE,
    PLUGIN_UPDATE,
    resultLine,
    stdout,
    writeCopy,
    writeMarketplace,
} from "./update/fixtures/fake-cache.ts";

function fakeStep(outcome: StepOutcome): Step<{ value: number }> {
    return {
        id: "fake",
        run: async () =>
            Promise.resolve({
                step: "fake",
                tier: "code",
                outcome,
                reasons: ["because"],
                data: { value: 42 },
            }),
        render: (result) => `[fake] ${result.outcome} value=${result.data.value}`,
    };
}

const STATES: string[] = [];
afterAll(() => {
    for (const dir of STATES) {
        rmSync(dir, { recursive: true, force: true });
    }
});

function state(): string {
    const dir = temporaryState();
    STATES.push(dir);
    return dir;
}

const inertContext: ContextReader = {
    source: "linear",
    read: async () => Promise.resolve({ ok: false, error: "unused" }),
};

const inertPullRequests = new Proxy({} as PullRequests, {
    get: () => async () => Promise.resolve({ ok: false, error: "unused" }),
});

// The run lock (design D12) of every run whose env does not name its own state.
const STATE = state();

// A state directory whose lock this live process holds, as another run would.
function heldLock(): { dir: string; error: string } {
    const dir = state();
    const startedAt = "2026-10-17T08:59:00.000Z";
    writeFileSync(join(dir, "run.lock"), JSON.stringify({ pid: process.pid, startedAt }));
    const error = `another run holds ${join(dir, "run.lock")} (pid ${process.pid}, started ${startedAt})`;
    return { dir, error };
}

const MINUTE_MS = 60_000;

const ticking = (onPoll?: (elapsedMs: number) => void) => lockClock(NOW, onPoll);

const holderOf = (dir: string) =>
    (JSON.parse(readFileSync(join(dir, "run.lock"), "utf8")) as { holder?: string }).holder;

// The copy every run checks unless the override names its own: an installed 2.7.0 that the
// marketplace still offers, so a start check finds it current and the text report shows no line.
const CACHE = state();
const CURRENT_COPY = copyPath(CACHE, "2.7.0");
let currentAnswers: Record<string, ExecResult | ExecResult[]> = {};
beforeAll(async () => {
    await writeCopy(CACHE, "2.7.0");
    await writeMarketplace(CACHE, "2.7.0");
    currentAnswers = {
        ...(await dryAnswers(CACHE, "2.7.0")),
        [PLUGIN_UPDATE]: stdout(await resultLine("plugin-update.json", CACHE)),
    };
});
const currentClaude: Exec = async (args) => fakeClaude(currentAnswers).exec(args);

const ABSENT_CONFIG = join(tmpdir(), "autonomous-run-absent", "config.json");
const ABSENT_HOME = join(tmpdir(), "autonomous-run-absent", "home");

// `steps` undefined runs the real STEPS. Unless the override names them, the
// env points AUTONOMOUS_CONFIG at a missing file, AUTONOMOUS_STATE at a
// temporary directory and HOME at a missing directory, so no test reads the
// user's own configuration, state or installed plugins.
function dependencies(
    steps: readonly Step[] | undefined,
    overrides: Partial<MainDependencies> = {},
) {
    const out: string[] = [];
    const err: string[] = [];
    const d: MainDependencies = {
        now: () => NOW,
        env: {},
        quota: { read: async () => Promise.resolve({ ok: false, error: "unused" }) },
        login: async () => Promise.resolve({ ok: false, error: "unused" }),
        trackers: () => {
            throw new Error("unused");
        },
        judgement: async () => Promise.resolve({ ok: false, error: "unused" }),
        chezmoi: async () => Promise.resolve({ ok: false, error: "unused" }),
        work: () => {
            throw new Error("unused");
        },
        selection: async () => Promise.resolve({ ok: false, error: "unused" }),
        sessions: () => {
            throw new Error("unused");
        },
        workspace: () => {
            throw new Error("unused");
        },
        naming: async () => Promise.resolve({ ok: false, error: "unused" }),
        advice: async () => Promise.resolve({ ok: false, error: "unused" }),
        // Launch builds the stage's readers before its prerequisites, so these are inert.
        pullRequests: () => inertPullRequests,
        context: () => ({ beads: inertContext, github: inertContext, linear: inertContext }),
        openspec: async () => Promise.resolve({ ok: false, error: "unused" }),
        openspecIn: () => async () => Promise.resolve({ ok: false, error: "unused" }),
        git: async () => Promise.resolve({ ok: false, error: "unused" }),
        plannotatorIn: () => async () => Promise.resolve({ ok: false, error: "unused" }),
        stdout: (t) => out.push(t),
        stderr: (t) => err.push(t),
        wait: async () => Promise.reject(new Error("wait was not expected")),
        stopSignal: () => new AbortController().signal,
        signalLoop: () => {
            throw new Error("no signal was expected");
        },
        claude: currentClaude,
        copyDir: CURRENT_COPY,
        ...(steps !== undefined && { steps }),
        ...overrides,
    };
    d.env = {
        AUTONOMOUS_CONFIG: ABSENT_CONFIG,
        AUTONOMOUS_STATE: STATE,
        HOME: ABSENT_HOME,
        ...d.env,
    };
    return { d, out, err };
}

const CAPACITY = limits({ claude: provider({ session: session(20), weekly: weekly(30) }) });

// One Claude account with capacity, and Claude Code logged in as it.
const capacity = (openUsage = fakeExec(CAPACITY)) => ({
    quota: openUsageSource(openUsage),
    login: fakeLogin(ANA),
});

describe("main", () => {
    it.each<[StepOutcome, number]>([
        ["advance", 0],
        ["wait", 2],
        ["not-evaluable", 3],
    ])("exits for %s with %i", async (outcome, code) => {
        const { d } = dependencies([fakeStep(outcome)]);
        expect(await main([], d)).toBe(code);
    });

    it("prints one autonomous.run.v2 JSON document with --json", async () => {
        const { d, out } = dependencies([fakeStep("wait")]);
        await main(["--json"], d);
        expect(out).toHaveLength(1);
        expect(JSON.parse(out[0]!)).toEqual({
            schema: "autonomous.run.v2",
            startedAt: NOW.toISOString(),
            steps: [
                {
                    step: "fake",
                    tier: "code",
                    outcome: "wait",
                    reasons: ["because"],
                    data: { value: 42 },
                },
            ],
            outcome: "wait",
            update: {
                outcome: "current",
                running: "2.7.0",
                installed: "2.7.0",
                holds: [],
                line: "autonomous 2.7.0 is current",
            },
        });
    });

    it("renders text through each step's renderer", async () => {
        const { d, out } = dependencies([fakeStep("advance")]);
        await main([], d);
        expect(out[0]).toBe(
            `autonomous run — started ${NOW.toISOString()}\noutcome: advance\n\n[fake] advance value=42`,
        );
    });

    it("prints usage and exits 1 on an unknown flag", async () => {
        const { d, out, err } = dependencies([fakeStep("advance")]);
        expect(await main(["--nope"], d)).toBe(1);
        expect(out).toEqual([]);
        expect(err.join("\n")).toContain("Usage: /autonomous:run");
    });

    it.each([
        ["a run", ["--account", "ana@example.com"]],
        ["the loop", ["--loop", "--apply", "--account", "claude@1a2b3c4d"]],
    ])("runs no step and exits 1 when --account is given to %s", async (_, argv) => {
        const { d, out, err } = dependencies([fakeStep("advance")]);
        expect(await main(argv, d)).toBe(1);
        expect(out).toEqual([]);
        expect(err.join("\n")).toContain(
            "the run evaluates the account Claude Code is logged in as",
        );
    });

    it("exits 1 when the runner itself fails", async () => {
        const broken: Step = {
            id: "broken",
            run: async () => Promise.reject(new Error("boom")),
            render: () => "",
        };
        const { d, err } = dependencies([broken]);
        expect(await main([], d)).toBe(1);
        expect(err).toEqual(["autonomous run failed: boom"]);
    });
});

describe("main handoff", () => {
    const question = (n: number): HandoffQuestion => ({
        id: `asking:${n}`,
        step: "asking",
        header: `Q${n}`,
        question: `Question ${n}?\nWith a second line`,
        options: [
            { label: "Yes", value: "yes", description: "Say yes" },
            { label: "Later", value: null, description: "Leave it" },
        ],
        multiSelect: false,
    });

    const asking: Step = {
        id: "asking",
        run: async () =>
            Promise.resolve({
                step: "asking",
                tier: "code",
                outcome: "advance",
                reasons: ["six questions"],
                data: null,
                questions: [1, 2, 3, 4, 5, 6].map(question),
            }),
        render: (result) => `[asking] ${result.outcome}`,
    };

    it("carries the first 4 questions and 2 remaining with --apply", async () => {
        const { d, out } = dependencies([asking]);
        expect(await main(["--apply", "--json"], d)).toBe(0);
        const report = JSON.parse(out[0]!) as Record<string, unknown>;
        expect(report.handoff).toEqual({ questions: [1, 2, 3, 4].map(question), remaining: 2 });
        expect(report.steps).toEqual([
            {
                step: "asking",
                tier: "code",
                outcome: "advance",
                reasons: ["six questions"],
                data: null,
            },
        ]);
    });

    it.each([[[]], [["--apply", "--no-handoff"]]])("carries no handoff with %j", async (flags) => {
        const json = dependencies([asking]);
        await main([...flags, "--json"], json.d);
        expect(JSON.parse(json.out[0]!)).not.toHaveProperty("handoff");

        const text = dependencies([asking]);
        await main(flags, text.d);
        expect(text.out[0]).not.toContain("handoff:");
    });

    it("ends the text report with the handoff as one line of JSON", async () => {
        const { d, out } = dependencies([asking]);
        expect(await main(["--apply"], d)).toBe(0);
        const lines = out[0]!.split("\n");
        const last = lines.at(-1)!;
        expect(last.startsWith("handoff: ")).toBe(true);
        expect(JSON.parse(last.slice("handoff: ".length))).toEqual({
            questions: [1, 2, 3, 4].map(question),
            remaining: 2,
        });
        expect(out[0]).toBe(
            `autonomous run — started ${NOW.toISOString()}\noutcome: advance\n\n[asking] advance\n\n${last}`,
        );
    });
});

describe("main --bootstrap-labels", () => {
    const dir = mkdtempSync(join(tmpdir(), "autonomous-run-"));
    const configPath = join(dir, "config.json");
    writeFileSync(
        configPath,
        JSON.stringify({
            schema: CONFIG_SCHEMA,
            sources: {
                linear: { enabled: true },
                beads: { enabled: false, directory: "/repo" },
                github: { enabled: false, repos: [] },
            },
            judgement: {
                model: "claude-sonnet-5",
                effort: "medium",
                threshold: 0.95,
                cap: 25,
                batch: 20,
            },
            selection: { model: "sonnet", effort: "high" },
        }),
    );
    afterAll(() => {
        rmSync(dir, { recursive: true, force: true });
    });

    const everyLabel = (differing: Record<string, string> = {}): TrackerLabel[] =>
        LABELS.map((name) => ({
            scope: "workspace",
            name,
            colour: differing[name] ?? COLOURS[name],
            id: `label-${name}`,
        }));

    function linear(
        labels: TrackerLabel[] | string,
        outcomes: { create?: TrackerResult<void>; recolour?: TrackerResult<void> } = {},
    ): Tracker {
        const unused = async () => Promise.reject(new Error("unused"));
        return {
            source: "linear",
            labelScopes: ["workspace"],
            createsLabels: true,
            listTasks: unused,
            readTask: unused,
            addLabel: unused,
            removeLabel: unused,
            ...inertDocumentMethods,
            ...inertStateMethods,
            listLabels: async () =>
                Promise.resolve(
                    typeof labels === "string"
                        ? { ok: false, error: labels }
                        : { ok: true, value: labels },
                ),
            createLabel: async () =>
                Promise.resolve(outcomes.create ?? { ok: true, value: undefined }),
            recolourLabel: async () =>
                Promise.resolve(outcomes.recolour ?? { ok: true, value: undefined }),
        };
    }

    function bootstrapDependencies(
        tracker: Tracker,
        env: Record<string, string> = { AUTONOMOUS_CONFIG: configPath },
    ) {
        const calls = { steps: 0, quota: 0 };
        const step: Step = {
            id: "counted",
            run: async () => {
                calls.steps++;
                return Promise.reject(new Error("a step ran"));
            },
            render: () => "",
        };
        const result = dependencies([step], {
            env,
            quota: {
                read: async () => {
                    calls.quota++;
                    return Promise.resolve({ ok: false, error: "unused" });
                },
            },
            // Beads and GitHub are disabled in the configuration, so only Linear is reached.
            trackers: (): Trackers => ({ beads: tracker, github: tracker, linear: tracker }),
        });
        return { ...result, calls };
    }

    it("runs only the bootstrap and prints its report", async () => {
        const { d, out, err, calls } = bootstrapDependencies(linear([]));
        expect(await main(["--bootstrap-labels"], d)).toBe(0);
        expect(calls).toEqual({ steps: 0, quota: 0 });
        expect(err).toEqual([]);
        expect(out).toEqual([
            [
                `label bootstrap — started ${NOW.toISOString()}`,
                "outcome: advance",
                "  linear    workspace: created work, personal, AFK, HITL, grill-me, proposal, implement, verify, code-review, qa, external-review, wrap-up, ready-to-merge, taken, triage-me, no-loop, bug, by-autonomous",
            ].join("\n"),
        ]);
    });

    it("prints one autonomous.bootstrap.v1 JSON document with --json", async () => {
        const { d, out } = bootstrapDependencies(linear([]));
        expect(await main(["--bootstrap-labels", "--json"], d)).toBe(0);
        expect(out).toHaveLength(1);
        expect(JSON.parse(out[0]!)).toMatchObject({
            schema: "autonomous.bootstrap.v1",
            startedAt: NOW.toISOString(),
            outcome: "advance",
            sources: [{ source: "linear", evaluable: true }],
        });
    });

    it("exits 3 when a source is not evaluable", async () => {
        const { d, out, calls } = bootstrapDependencies(
            linear("linear label list --all --json: Linear CLI is not authenticated"),
        );
        expect(await main(["--bootstrap-labels"], d)).toBe(3);
        expect(calls.steps).toBe(0);
        expect(out[0]).toContain("outcome: not-evaluable");
    });

    it("States unreadable: exits 3 naming the command", async () => {
        const error = "linear api teams --variable key=MON: Linear CLI is not authenticated";
        const tracker: Tracker = {
            ...linear(everyLabel()),
            listStateScopes: async () => Promise.resolve({ ok: true, value: ["MON"] }),
            readStates: async () => Promise.resolve({ ok: false, error }),
        };
        const { d, out, calls } = bootstrapDependencies(tracker);
        expect(await main(["--bootstrap-labels"], d)).toBe(3);
        expect(calls.steps).toBe(0);
        expect(out[0]).toContain(`  linear    not evaluable — ${error}`);
    });

    it("exits 3 and reports the label as failed when a label cannot be created", async () => {
        const missing = everyLabel().filter((label) => label.name !== "proposal");
        const error = "linear label create -n proposal -c #bb87fc: linear failed: rate limited";
        const { d, out } = bootstrapDependencies(linear(missing, { create: { ok: false, error } }));
        expect(await main(["--bootstrap-labels"], d)).toBe(3);
        expect(out).toEqual([
            [
                `label bootstrap — started ${NOW.toISOString()}`,
                "outcome: not-evaluable",
                `  linear    workspace: present work, personal, AFK, HITL, grill-me, implement, verify, code-review, qa, external-review, wrap-up, ready-to-merge, taken, triage-me, no-loop, bug, by-autonomous; failed proposal (${error})`,
            ].join("\n"),
        ]);
    });

    it("exits 0 and reports the label as recoloured when only a colour differed", async () => {
        const { d, out, calls } = bootstrapDependencies(linear(everyLabel({ AFK: "#000000" })));
        expect(await main(["--bootstrap-labels"], d)).toBe(0);
        expect(calls.steps).toBe(0);
        expect(out).toEqual([
            [
                `label bootstrap — started ${NOW.toISOString()}`,
                "outcome: advance",
                "  linear    workspace: recoloured AFK (was #000000); present work, personal, HITL, grill-me, proposal, implement, verify, code-review, qa, external-review, wrap-up, ready-to-merge, taken, triage-me, no-loop, bug, by-autonomous",
            ].join("\n"),
        ]);
    });

    it("reports a recoloured label with status recoloured in the JSON document", async () => {
        const { d, out } = bootstrapDependencies(linear(everyLabel({ AFK: "#000000" })));
        expect(await main(["--bootstrap-labels", "--json"], d)).toBe(0);
        const report = JSON.parse(out[0]!) as {
            sources: { labels: { label: string; status: string; colour: string | null }[] }[];
        };
        expect(report.sources[0]?.labels.find((label) => label.label === "AFK")).toMatchObject({
            status: "recoloured",
            colour: "#5e6ad2",
            note: "was #000000",
        });
    });

    it("exits 3 and reports the label as failed when a recolour fails", async () => {
        const error =
            "linear api issueLabelUpdate --variable id=label-AFK: Linear did not report success";
        const { d, out } = bootstrapDependencies(
            linear(everyLabel({ AFK: "#000000" }), { recolour: { ok: false, error } }),
        );
        expect(await main(["--bootstrap-labels"], d)).toBe(3);
        expect(out).toEqual([
            [
                `label bootstrap — started ${NOW.toISOString()}`,
                "outcome: not-evaluable",
                `  linear    workspace: present work, personal, HITL, grill-me, proposal, implement, verify, code-review, qa, external-review, wrap-up, ready-to-merge, taken, triage-me, no-loop, bug, by-autonomous; failed AFK (${error})`,
            ].join("\n"),
        ]);
    });

    it("exits 3 naming the path when the configuration file is missing", async () => {
        const missing = join(dir, "absent.json");
        const { d, out, err, calls } = bootstrapDependencies(linear([]), {
            AUTONOMOUS_CONFIG: missing,
        });
        expect(await main(["--bootstrap-labels"], d)).toBe(3);
        expect(calls).toEqual({ steps: 0, quota: 0 });
        expect(out).toEqual([]);
        expect(err).toHaveLength(1);
        expect(err[0]).toContain(`configuration file not found at ${missing}`);
    });

    it("prints the missing configuration as one autonomous.bootstrap.v1 document with --json", async () => {
        const missing = join(dir, "absent.json");
        const { d, out, calls } = bootstrapDependencies(linear([]), { AUTONOMOUS_CONFIG: missing });
        expect(await main(["--bootstrap-labels", "--json"], d)).toBe(3);
        expect(calls).toEqual({ steps: 0, quota: 0 });
        expect(out).toHaveLength(1);
        expect(JSON.parse(out[0]!)).toEqual({
            schema: "autonomous.bootstrap.v1",
            startedAt: NOW.toISOString(),
            outcome: "not-evaluable",
            sources: [],
            config: {
                path: missing,
                error: `configuration file not found at ${missing}; create it from the example at ${EXAMPLE_PATH}`,
            },
        });
    });

    it("takes no run lock: a lock another run holds does not stop it", async () => {
        const { dir } = heldLock();
        const { d, calls } = bootstrapDependencies(linear([]), {
            AUTONOMOUS_CONFIG: configPath,
            AUTONOMOUS_STATE: dir,
        });
        expect(await main(["--bootstrap-labels"], d)).toBe(0);
        expect(calls).toEqual({ steps: 0, quota: 0 });
    });

    it("exits 1 when the bootstrap itself fails", async () => {
        const broken = { ...linear([]), listLabels: async () => Promise.reject(new Error("boom")) };
        const { d, err } = bootstrapDependencies(broken);
        expect(await main(["--bootstrap-labels"], d)).toBe(1);
        expect(err).toEqual(["autonomous run failed: boom"]);
    });
});

describe("main --triage-questions", () => {
    const dir = mkdtempSync(join(tmpdir(), "autonomous-triage-questions-"));
    const configPath = join(dir, "config.json");
    writeFileSync(
        configPath,
        JSON.stringify({
            schema: CONFIG_SCHEMA,
            sources: {
                linear: { enabled: true },
                beads: { enabled: false, directory: "/repo" },
                github: { enabled: false, repos: [] },
            },
            judgement: {
                model: "claude-sonnet-5",
                effort: "medium",
                threshold: 0.95,
                cap: 25,
                batch: 20,
            },
            selection: { model: "sonnet", effort: "high" },
        }),
    );
    afterAll(() => {
        rmSync(dir, { recursive: true, force: true });
    });

    // Six marked Linear tasks, each lacking the scope, and an unmarked one with a doubt.
    const sixMarked = [1, 2, 3, 4, 5, 6].map((n) =>
        task("linear", `DOT-${n}`, ["triage-me", "AFK", "proposal"]),
    );

    function questionsDependencies(
        listing: TrackerTask[] | string,
        env: Record<string, string> = { AUTONOMOUS_CONFIG: configPath },
    ) {
        const calls: string[] = [];
        const judged = fakeJudgement(() => ({ ok: false, error: "judgement was not expected" }));
        const counts = { steps: 0, quota: 0 };
        const step: Step = {
            id: "counted",
            run: async () => {
                counts.steps++;
                return Promise.reject(new Error("a step ran"));
            },
            render: () => "",
        };
        const result = dependencies([step], {
            env,
            quota: {
                read: async () => {
                    counts.quota++;
                    return Promise.resolve({ ok: false, error: "unused" });
                },
            },
            judgement: judged,
            trackers: () => trackers(calls, { linear: listing }),
        });
        return { ...result, calls, counts, judged };
    }

    it("Marked tasks waiting: runs no step, judges nothing, writes nothing and lists six questions", async () => {
        const { d, out, calls, counts, judged } = questionsDependencies([
            ...sixMarked,
            task("linear", "DOT-9", []),
        ]);
        expect(await main(["--triage-questions"], d)).toBe(0);
        expect(counts).toEqual({ steps: 0, quota: 0 });
        expect(judged.requests).toEqual([]);
        // Linear lists no description, so each marked task is read for its own; the unmarked
        // one is not, and nothing is written.
        expect(calls).toEqual([
            "linear:listTasks",
            ...sixMarked.map(({ id }) => `linear:readTask:${id}`),
        ]);
        expect(out[0]).toContain("marked: 6 tasks");
        expect(out[0]?.match(/^question /gm)).toHaveLength(6);
        expect(out[0]?.split("\n").at(-1)).toMatch(/^handoff: /);
    });

    it("Nothing marked: says there is no marked task and exits 0", async () => {
        const { d, out } = questionsDependencies([task("linear", "DOT-1", ["AFK", "proposal"])]);
        expect(await main(["--triage-questions"], d)).toBe(0);
        expect(out).toEqual([
            [
                `triage questions — started ${NOW.toISOString()}`,
                "outcome: advance",
                "no marked task",
            ].join("\n"),
        ]);
    });

    it("prints one autonomous.triage-questions.v1 document with --json and a handoff of 4 with remaining 2", async () => {
        const { d, out } = questionsDependencies(sixMarked);
        expect(await main(["--triage-questions", "--json"], d)).toBe(0);
        expect(out).toHaveLength(1);
        const report = JSON.parse(out[0] ?? "") as TriageQuestionsReport;
        expect(report).toMatchObject({
            schema: "autonomous.triage-questions.v1",
            outcome: "advance",
            marked: 6,
        });
        expect(report.questions).toHaveLength(6);
        expect(report.handoff?.questions).toHaveLength(4);
        expect(report.handoff?.remaining).toBe(2);
    });

    it("Source unreachable: the reason names Linear and the command, no question, exit 3", async () => {
        const { d, out } = questionsDependencies(
            "linear issue query --json: linear failed: unreachable",
        );
        expect(await main(["--triage-questions"], d)).toBe(3);
        expect(out[0]).toContain("outcome: not-evaluable");
        expect(out[0]).toContain("reason: linear: linear issue query --json");
        expect(out[0]).not.toContain("question ");
    });

    it("exits 3 with the error on stderr when the configuration cannot be loaded", async () => {
        const missing = join(dir, "absent.json");
        const { d, out, err, calls } = questionsDependencies([], { AUTONOMOUS_CONFIG: missing });
        expect(await main(["--triage-questions"], d)).toBe(3);
        expect(err).toHaveLength(1);
        expect(err[0]).toContain(missing);
        expect(out).toEqual([]);
        expect(calls).toEqual([]);
    });

    it("prints the missing configuration as one autonomous.triage-questions.v1 document with --json", async () => {
        const missing = join(dir, "absent.json");
        const { d, out } = questionsDependencies([], { AUTONOMOUS_CONFIG: missing });
        expect(await main(["--triage-questions", "--json"], d)).toBe(3);
        expect(JSON.parse(out[0] ?? "")).toMatchObject({
            schema: "autonomous.triage-questions.v1",
            outcome: "not-evaluable",
            questions: [],
        });
    });

    it("takes no lock: another run holding it does not stop the mode", async () => {
        const { dir: held } = heldLock();
        const { d } = questionsDependencies(sixMarked, {
            AUTONOMOUS_CONFIG: configPath,
            AUTONOMOUS_STATE: held,
        });
        expect(await main(["--triage-questions"], d)).toBe(0);
    });

    it("Combined with apply: prints a usage message and exits 1 without reading a tracker", async () => {
        const { d, err, calls } = questionsDependencies(sixMarked);
        expect(await main(["--triage-questions", "--apply"], d)).toBe(1);
        expect(err[0]).toContain("--triage-questions can only be combined with --json");
        expect(calls).toEqual([]);
    });

    it("exits 1 when the mode itself fails", async () => {
        const { d, err } = questionsDependencies([]);
        d.trackers = () => {
            throw new Error("boom");
        };
        expect(await main(["--triage-questions"], d)).toBe(1);
        expect(err).toEqual(["autonomous run failed: boom"]);
    });
});

const expectPulledFirst = (calls: string[]): void => {
    expect(calls.filter((call) => call === "beads-sync:pull")).toHaveLength(1);
    expect(calls).toContain("beads:list");
    expect(calls.indexOf("beads-sync:pull")).toBeLessThan(calls.indexOf("beads:list"));
};

const resultOf = <Result extends { step: string }>(
    report: { steps: Result[] },
    id: string,
): Result | undefined => report.steps.find(({ step }) => step === id);

describe("main with the real steps", () => {
    const dir = mkdtempSync(join(tmpdir(), "autonomous-steps-"));
    const configPath = join(dir, "config.json");
    copyFileSync(EXAMPLE_PATH, configPath);
    // The repositories of the tasks `selecting` lists: select and launch infer them before the
    // stage's prerequisites.
    mkdirSync(join(dir, "WebstormProjects", "dotfiles", ".git"), { recursive: true });
    mkdirSync(join(dir, "WebstormProjects", "monolab", ".git"), { recursive: true });
    afterAll(() => {
        rmSync(dir, { recursive: true, force: true });
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    // The HOME has no plugin registry, so the grill-me prerequisites fail. This makes them hold for
    // select's check of the chosen task only: launch's own check then fails, as when the registry
    // goes away between the two steps.
    const holdInSelectOnly = () =>
        vi.spyOn(grillMeStage, "prerequisites").mockResolvedValueOnce({ ok: true, context: {} });

    const REGISTRY_REASON = () =>
        `cannot read the plugin registry ${join(dir, ".claude", "plugins", "installed_plugins.json")}`;

    function empty(source: Tracker["source"]): Tracker {
        const unused = async () => Promise.reject(new Error("unused"));
        return {
            source,
            labelScopes: [],
            createsLabels: false,
            listTasks: async () => Promise.resolve({ ok: true, value: [] }),
            readTask: unused,
            addLabel: unused,
            removeLabel: unused,
            ...inertDocumentMethods,
            ...inertStateMethods,
            listLabels: unused,
            createLabel: unused,
            recolourLabel: unused,
        };
    }

    it("stops at reconcile without a configuration file, reporting the missing file", async () => {
        const missing = join(dir, "absent.json");
        const { d, out } = dependencies(undefined, {
            env: { AUTONOMOUS_CONFIG: missing },
            ...capacity(),
        });
        expect(await main(["--json"], d)).toBe(3);
        const report = JSON.parse(out[0]!) as {
            outcome: string;
            steps: { step: string; outcome: string; reasons: string[] }[];
        };
        expect(report.outcome).toBe("not-evaluable");
        expect(report.steps.map((s) => [s.step, s.outcome])).toEqual([
            ["reconcile", "not-evaluable"],
        ]);
        expect(report.steps[0]?.reasons).toEqual([
            `configuration file not found at ${missing}; create it from the example at ${EXAMPLE_PATH}`,
        ]);
    });

    // Two in-scope grill-me candidates for the select step; the LLM picks DOT-120.
    function selecting(calls: string[]) {
        const selection = fakeSelection(() => ({
            ok: true,
            answer: {
                source: "linear",
                id: "DOT-120",
                explanation: "It unblocks two tasks.",
            },
        }));
        return {
            chezmoi: fakeChezmoi({ machineType: "personal" }, calls),
            work: () => [
                fakeReader(
                    "beads",
                    [workTask("beads", "B-7", ["personal", "grill-me", "monolab"])],
                    calls,
                ),
                fakeReader(
                    "linear",
                    [
                        workTask("linear", "DOT-120", ["personal", "HITL", "grill-me"], {
                            project: "Dotfiles",
                        }),
                    ],
                    calls,
                ),
            ],
            selection,
        };
    }

    const emptyTrackers = (): Trackers => ({
        beads: empty("beads"),
        github: empty("github"),
        linear: empty("linear"),
    });

    it("runs the example configuration up to select, which is not evaluable when the prerequisites cannot be read", async () => {
        let judged = 0;
        const calls: string[] = [];
        const { d, out, err } = dependencies(undefined, {
            env: { AUTONOMOUS_CONFIG: configPath, HOME: dir },
            ...capacity(),
            trackers: emptyTrackers,
            judgement: async () => {
                judged++;
                return Promise.resolve({ ok: false, error: "unused" });
            },
            ...selecting(calls),
        });
        expect(await main(["--json"], d)).toBe(3);
        expect(err).toEqual([]);
        expect(judged).toBe(0);
        const report = JSON.parse(out[0]!) as {
            outcome: string;
            steps: StepResult<SelectData>[];
        };
        expect(report.outcome).toBe("not-evaluable");
        expect(report.steps.map((s) => [s.step, s.outcome])).toEqual([
            ["reconcile", "advance"],
            ["capacity", "advance"],
            ["quota-gate", "advance"],
            ["select", "not-evaluable"],
            ["label-triage", "advance"],
        ]);
        const select = report.steps.find((s) => s.step === "select")!;
        expect(select.tier).toBe("llm");
        expect(select.reasons).toEqual([expect.stringContaining(REGISTRY_REASON())]);
        expect(select.data.selected).toBeNull();
        expect(select.data.excluded).toEqual([]);
    });

    it("Launch never tries another task: launch waits on the stage when its prerequisites fail after select", async () => {
        holdInSelectOnly();
        const calls: string[] = [];
        const { d, out } = dependencies(undefined, {
            env: { AUTONOMOUS_CONFIG: configPath, HOME: dir },
            ...capacity(),
            trackers: emptyTrackers,
            ...selecting(calls),
        });
        expect(await main([], d)).toBe(2);
        const text = out[0]!;
        expect(text).toContain("outcome: wait");
        expect(text).toContain("[select] advance (llm)");
        expect(text).toContain("[launch] wait (code)");
        expect(text).toContain(REGISTRY_REASON());
        expect(calls.filter((call) => call.includes("detail:B-7"))).toEqual(["beads:detail:B-7"]);
    });

    it("runs reconcile, capacity, quota-gate, select, launch and label-triage, in that order", async () => {
        holdInSelectOnly();
        const { d, out } = dependencies(undefined, {
            env: { AUTONOMOUS_CONFIG: configPath, HOME: dir },
            ...capacity(),
            trackers: emptyTrackers,
            ...selecting([]),
        });
        await main(["--json"], d);
        const report = JSON.parse(out[0]!) as { steps: { step: string }[] };
        expect(report.steps.map((s) => s.step)).toEqual([
            "reconcile",
            "capacity",
            "quota-gate",
            "select",
            "launch",
            "label-triage",
        ]);
    });

    it("runs reconcile, capacity, quota-gate and launch with --task", async () => {
        const { d, out } = dependencies(undefined, {
            env: { AUTONOMOUS_CONFIG: configPath, HOME: dir },
            ...capacity(),
            trackers: emptyTrackers,
            ...selecting([]),
        });
        await main(["--json", "--task", "beads:B-7"], d);
        const report = JSON.parse(out[0]!) as { steps: { step: string }[] };
        expect(report.steps.map((s) => s.step)).toEqual([
            "reconcile",
            "capacity",
            "quota-gate",
            "launch",
        ]);
    });

    interface TriagedReport {
        outcome: string;
        steps: { step: string; outcome: string; reasons: string[]; data: unknown }[];
        handoff?: { questions: HandoffQuestion[] };
    }

    const outcomes = (report: TriagedReport) => report.steps.map((s) => [s.step, s.outcome]);

    // What a single run that launches says on stderr before its triage.
    const TOLD = "▶ launched 🙋🔥 grill-me linear:DOT-120 · label-triage follows";

    // The real steps over one Beads task that lacks its autonomy, for the triage to judge; the
    // reads and writes of the triage, the judgement and the sessions share `calls`.
    async function triaged(
        argv: string[],
        calls: string[],
        overrides: Partial<MainDependencies> = {},
        listing: TrackerTask[] | string = [task("beads", "T-1", ["personal"])],
    ) {
        const stateDir = state();
        const { d, out, err } = dependencies(undefined, {
            env: { AUTONOMOUS_CONFIG: configPath, AUTONOMOUS_STATE: stateDir, HOME: dir },
            ...capacity(),
            trackers: () =>
                trackers(calls, {
                    beads: listing,
                    linear: [task("linear", "DOT-120", ["personal", "HITL", "grill-me"])],
                }),
            judgement: async (request) => {
                calls.push("judgement");
                return Promise.resolve({
                    ok: true,
                    answers: request.tasks.map(({ id }) => ({
                        id,
                        autonomy: { labels: ["HITL"], confidence: 0.8, reason: "needs a decision" },
                    })),
                });
            },
            ...selecting(calls),
            ...overrides,
        });
        const exit = await main([...argv, "--json"], d);
        expect(err).toEqual(calls.some((call) => call.startsWith("start ")) ? [TOLD] : []);
        return { exit, report: JSON.parse(out[0]!) as TriagedReport, stateDir };
    }

    // What `launch` needs to start a session of the task `selecting` chooses.
    function launching(calls: string[]): Partial<MainDependencies> {
        vi.spyOn(grillMeStage, "prerequisites").mockResolvedValue({ ok: true, context: {} });
        vi.spyOn(grillMeStage, "prompt").mockReturnValue("the prompt");
        const sessions = fakeSessions({
            calls,
            placement: async () => Promise.resolve({ ok: true, value: "Dotfiles" }),
            create: async () =>
                Promise.resolve({ ok: true, value: { id: "5f0c1d2e3a4b5c6d", group: "Dotfiles" } }),
            start: async () => Promise.resolve({ ok: true, value: undefined }),
        });
        const prepared = { path: join(dir, "WebstormProjects", "dotfiles"), created: true };
        return {
            sessions: () => resolverOf(sessions),
            workspace: () =>
                fakeWorkspace({
                    prepare: async () => Promise.resolve({ ok: true, value: prepared }),
                }),
        };
    }

    const LAUNCHED = ["reconcile", "capacity", "quota-gate", "select", "launch"].map((id) => [
        id,
        "advance",
    ]);
    const STARTED = { attempt: { state: "started" }, task: { id: "DOT-120" } };

    it("Launch before the triage: starts the session before label-triage lists or judges a task", async () => {
        const calls: string[] = [];
        const { exit, report } = await triaged(["--apply"], calls, launching(calls));
        expect(outcomes(report)).toEqual([...LAUNCHED, ["label-triage", "advance"]]);
        expect(exit).toBe(0);
        const started = calls.indexOf("start 5f0c1d2e3a4b5c6d");
        expect(started).toBeGreaterThan(-1);
        expect(calls.indexOf("beads:listTasks")).toBeGreaterThan(started);
        expect(calls.indexOf("judgement")).toBeGreaterThan(started);
    });

    it("Questions after the launch: --apply hands off the triage's question with the launch in the report", async () => {
        const calls: string[] = [];
        const { report } = await triaged(["--apply"], calls, launching(calls));
        expect(report.steps.find((s) => s.step === "launch")?.data).toMatchObject(STARTED);
        expect(report.handoff?.questions.map((q) => q.id)).toEqual([
            "label-triage:beads:T-1:autonomy",
        ]);
    });

    const PULLED_AND_LAUNCHED = [
        ...LAUNCHED.slice(0, 3),
        ["beads-pull", "advance"],
        ...LAUNCHED.slice(3),
        ["label-triage", "advance"],
    ];

    it("One pull in a run that asks: pulls once, before the first Beads read", async () => {
        const calls: string[] = [];
        const { report } = await triaged(["--apply"], calls, {
            ...launching(calls),
            beadsSync: () => fakeBeadsSync(calls),
        });
        expect(outcomes(report)).toEqual(PULLED_AND_LAUNCHED);
        expect(calls).toContain("start 5f0c1d2e3a4b5c6d");
        expect(report.handoff?.questions.map(({ id }) => id)).toEqual([
            "label-triage:beads:T-1:autonomy",
        ]);
        expect(calls.filter((call) => call.startsWith("beads-sync:"))).toEqual([
            "beads-sync:remotes",
            "beads-sync:pull",
        ]);
        const firstRead = calls.findIndex((call) => call.startsWith("beads:"));
        expect(firstRead).toBeGreaterThan(-1);
        expect(calls.indexOf("beads-sync:pull")).toBeLessThan(firstRead);
    });

    it("Other trackers go on: a failed pull launches the Linear task, asks no Beads question and exits 0", async () => {
        const calls: string[] = [];
        const { exit, report } = await triaged(["--apply"], calls, {
            ...launching(calls),
            beadsSync: () =>
                fakeBeadsSync(calls, { pull: { ok: false, kind: "pull", error: "exit 1" } }),
        });
        expect(exit).toBe(0);
        expect(outcomes(report)).toEqual(PULLED_AND_LAUNCHED);
        expect(report.steps.find(({ step }) => step === "beads-pull")?.reasons).toEqual([
            "the pull failed: exit 1",
        ]);
        expect(report.steps.find(({ step }) => step === "launch")?.data).toMatchObject(STARTED);
        const firstRead = calls.findIndex((call) => call.startsWith("beads:"));
        expect(firstRead).toBeGreaterThan(calls.indexOf("start 5f0c1d2e3a4b5c6d"));
        expect(report.handoff).toBeUndefined();
        expect(report.steps.at(-1)?.reasons).toContain(
            "beads questions skipped: the pull failed: exit 1",
        );
    });

    it("Supplied Beads task with apply: pulls after quota-gate and before launch", async () => {
        const calls: string[] = [];
        const { report } = await triaged(["--apply", "--task", "beads:B-7"], calls, {
            beadsSync: () => fakeBeadsSync(calls),
        });
        expect(report.steps.map(({ step }) => step)).toEqual([
            "reconcile",
            "capacity",
            "quota-gate",
            "beads-pull",
            "launch",
        ]);
        expect(calls.filter((call) => call === "beads-sync:pull")).toHaveLength(1);
    });

    it("Beads pulled without a handoff: --no-handoff keeps the pull before select", async () => {
        const calls: string[] = [];
        const { report } = await triaged(["--apply", "--no-handoff"], calls, {
            ...launching(calls),
            beadsSync: () => fakeBeadsSync(calls),
        });
        expect(outcomes(report)).toEqual(PULLED_AND_LAUNCHED);
        expect(calls.filter((call) => call === "beads-sync:pull")).toHaveLength(1);
    });

    describe("Runs that do not pull Beads", () => {
        const withoutBeads = join(dir, "without-beads.json");
        const example = JSON.parse(readFileSync(EXAMPLE_PATH, "utf8")) as AutonomousConfig;
        const beads = { ...example.sources.beads, enabled: false };
        writeFileSync(
            withoutBeads,
            JSON.stringify({ ...example, sources: { ...example.sources, beads } }),
        );
        const spent = limits({ claude: provider({ session: session(100), weekly: weekly(30) }) });

        it.each<[string, string[], Partial<MainDependencies>, string]>([
            ["Dry run", [], {}, "label-triage"],
            ["Dry run of a Beads task", ["--task", "beads:B-7"], {}, "launch"],
            ["Task of another source", ["--apply", "--task", "linear:DOT-120"], {}, "launch"],
            [
                "Beads not enabled",
                ["--apply"],
                {
                    env: { AUTONOMOUS_CONFIG: withoutBeads, AUTONOMOUS_STATE: state(), HOME: dir },
                },
                "label-triage",
            ],
            ["Stopped by the quota", ["--apply"], capacity(fakeExec(spent)), "quota-gate"],
        ])("%s: no beads-pull step and no sync call", async (_name, argv, overrides, last) => {
            const calls: string[] = [];
            const { report } = await triaged(argv, calls, {
                beadsSync: () => fakeBeadsSync(calls),
                ...overrides,
            });
            const ran = report.steps.map(({ step }) => step);
            expect(ran).not.toContain("beads-pull");
            expect(ran.at(-1)).toBe(last);
            expect(calls.filter((call) => call.startsWith("beads-sync:"))).toEqual([]);
        });
    });

    describe("what a pull brings", () => {
        const FREE_LABELS = ["personal", "HITL", "grill-me", "monolab"];
        const FREE = workTask("beads", "B-7", FREE_LABELS);
        const TAKEN = workTask("beads", "B-7", [...FREE_LABELS, "taken"]);
        const NO_LOOP = workTask("beads", "B-7", [...FREE_LABELS, "no-loop"]);
        const CLOSED = workTask("beads", "B-7", FREE_LABELS, { closed: true });

        const pulling = async (
            flags: readonly string[],
            brought: typeof FREE,
            pull?: PullResult,
        ): Promise<{
            exit: number;
            report: TriagedReport;
            calls: string[];
            sessions: string[];
        }> => {
            const calls: string[] = [];
            const listed = [FREE];
            const stateDirectory = state();
            const controller = new AbortController();
            const { d, out, err } = dependencies(undefined, {
                env: { AUTONOMOUS_CONFIG: configPath, AUTONOMOUS_STATE: stateDirectory, HOME: dir },
                ...capacity(),
                trackers: () => trackers(calls, { beads: [task("beads", "B-7", FREE_LABELS)] }),
                ...selecting(calls),
                ...launching(calls),
                work: () => [fakeReader("beads", listed, calls)],
                beadsSync: () =>
                    fakeBeadsSync(calls, {
                        ...(pull !== undefined && { pull }),
                        onPull: () => {
                            listed[0] = brought;
                        },
                    }),
                wait: async () => {
                    controller.abort("received SIGTERM");
                    return Promise.resolve();
                },
                stopSignal: () => controller.signal,
            });
            const exit = await main([...flags, "--json"], d);
            const printed = flags.includes("--loop")
                ? readFileSync(join(stateDirectory, "loop.log"), "utf8")
                      .split("\n")
                      .find((line) => line.includes('"autonomous.run.v2"'))
                : out[0];
            expect(printed, err.join("\n")).toBeDefined();
            return {
                exit,
                report: JSON.parse(printed ?? "") as TriagedReport,
                calls,
                sessions: calls.filter((call) => /^(?:create|start)\b/.test(call)),
            };
        };

        describe.each([
            ["--apply", ["--apply"]],
            ["--apply --no-handoff", ["--apply", "--no-handoff"]],
            ["an iteration of --loop --apply", ["--loop", "--apply"]],
        ])("%s", (_name, flags) => {
            it.each([
                ["taken", TAKEN, "1 taken", [{ id: "B-7", reason: "taken" }]],
                ["no-loop", NO_LOOP, "1 no-loop", [{ id: "B-7", reason: "no-loop" }]],
                ["closed", CLOSED, "no open task", []],
            ])(
                "the only Beads candidate comes as %s: no session starts, for that reason",
                async (_state, brought, reason, excluded) => {
                    const { report, calls, sessions } = await pulling(flags, brought);
                    expect(sessions).toEqual([]);
                    expect(resultOf(report, "select")).toMatchObject({
                        outcome: "wait",
                        reasons: [reason],
                        data: { selected: null, excluded },
                    });
                    expect(resultOf(report, "launch")).toBeUndefined();
                    expectPulledFirst(calls);
                },
            );

            it("control: a pull that changes nothing leaves the candidate, and its session starts", async () => {
                const { report, calls, sessions } = await pulling(flags, FREE);
                expect(sessions).toContain("start 5f0c1d2e3a4b5c6d");
                expect(resultOf(report, "launch")?.data).toMatchObject({
                    attempt: { state: "started" },
                    task: { source: "beads", id: "B-7" },
                });
                expectPulledFirst(calls);
            });
        });

        describe("--apply --task beads:B-7", () => {
            const NAMED = ["--apply", "--task", "beads:B-7"];

            it.each([
                [
                    "Named task taken on another machine",
                    TAKEN,
                    "beads:B-7 is excluded: taken",
                    { waited: "excluded", excluded: { reason: "taken" } },
                ],
                [
                    "Named task closed on another machine",
                    CLOSED,
                    "beads:B-7 is not an open task",
                    { waited: "not-open" },
                ],
            ])("%s: launch waits and no session starts", async (_name, brought, reason, data) => {
                const { exit, report, calls, sessions } = await pulling(NAMED, brought);
                expect(sessions).toEqual([]);
                expect(exit).toBe(2);
                expect(resultOf(report, "launch")).toMatchObject({
                    outcome: "wait",
                    reasons: [reason],
                    data,
                });
                expectPulledFirst(calls);
            });

            it("Named task marked no-loop on another machine: it is launched", async () => {
                const { exit, report, calls, sessions } = await pulling(NAMED, NO_LOOP);
                expect(exit).toBe(0);
                expect(sessions).toContain("start 5f0c1d2e3a4b5c6d");
                expect(resultOf(report, "launch")?.outcome).toBe("advance");
                expectPulledFirst(calls);
            });

            it("Named task: a failed pull launches nothing, names the reason and exits 3", async () => {
                const { exit, report, calls, sessions } = await pulling(NAMED, FREE, {
                    ok: false,
                    kind: "pull",
                    error: "exit 1",
                });
                expect(sessions).toEqual([]);
                expect(exit).toBe(3);
                expect(report.outcome).toBe("not-evaluable");
                expect(report.steps.at(-1)).toMatchObject({
                    step: "beads-pull",
                    outcome: "not-evaluable",
                    reasons: ["the pull failed: exit 1"],
                });
                expect(calls).not.toContain("beads:list");
            });
        });
    });

    it("Triage not evaluable after a launch: exits 3 with the launch in the report and its attempt kept", async () => {
        const calls: string[] = [];
        const failure = "bd list --json: bd CLI not found on PATH";
        const { exit, report, stateDir } = await triaged(
            ["--apply"],
            calls,
            launching(calls),
            failure,
        );
        expect(exit).toBe(3);
        expect(report.outcome).toBe("not-evaluable");
        expect(outcomes(report)).toEqual([...LAUNCHED, ["label-triage", "not-evaluable"]]);
        expect(report.steps.find((s) => s.step === "launch")?.data).toMatchObject(STARTED);
        const path = recordPath(attemptDir(stateDir, "linear:DOT-120:grill-me:1"));
        expect(JSON.parse(readFileSync(path, "utf8"))).toMatchObject({ state: "started" });
        expect(calls.filter((call) => call.startsWith("remove "))).toEqual([]);
    });

    it("Triage that throws after a launch: exits 1 with the error and keeps the started attempt", async () => {
        const calls: string[] = [];
        const stateDir = state();
        const { d, err } = dependencies(undefined, {
            env: { AUTONOMOUS_CONFIG: configPath, AUTONOMOUS_STATE: stateDir, HOME: dir },
            ...capacity(),
            trackers: () =>
                trackers(calls, {
                    beads: [task("beads", "T-1", ["personal"])],
                    linear: [task("linear", "DOT-120", ["personal", "HITL", "grill-me"])],
                }),
            judgement: async () => Promise.reject(new Error("boom")),
            ...selecting(calls),
            ...launching(calls),
        });
        expect(await main(["--apply", "--json"], d)).toBe(1);
        expect(err).toEqual([TOLD, "autonomous run failed: boom"]);
        const path = recordPath(attemptDir(stateDir, "linear:DOT-120:grill-me:1"));
        expect(JSON.parse(readFileSync(path, "utf8"))).toMatchObject({ state: "started" });
    });

    it("Launch before the triage: has told which task it launched by the time label-triage starts", async () => {
        const calls: string[] = [];
        let toldBeforeTriage: string | undefined;
        const { d, out, err } = dependencies(undefined, {
            env: { AUTONOMOUS_CONFIG: configPath, AUTONOMOUS_STATE: state(), HOME: dir },
            ...capacity(),
            trackers: () => {
                const listed = trackers(calls, {
                    beads: [task("beads", "T-1", ["personal"])],
                    linear: [task("linear", "DOT-120", ["personal", "HITL", "grill-me"])],
                });
                const listTasks = async () => {
                    toldBeforeTriage ??= [...out, ...err].join("\n");
                    return listed.beads.listTasks();
                };
                return { ...listed, beads: { ...listed.beads, listTasks } };
            },
            ...selecting(calls),
            ...launching(calls),
        });
        expect(await main(["--apply"], d)).toBe(0);
        const started = calls.indexOf("start 5f0c1d2e3a4b5c6d");
        expect(started).toBeGreaterThan(-1);
        expect(calls.indexOf("beads:listTasks")).toBeGreaterThan(started);
        expect([...out, ...err].join("\n")).toContain("DOT-120");
        // A run cut during the triage prints nothing more.
        expect(toldBeforeTriage).toContain("DOT-120");
    });

    it.each([
        ["advances", undefined, "advance"],
        ["is not evaluable", "bd list --json: bd CLI not found on PATH", "not-evaluable"],
    ])(
        "Nothing to launch: a select that waits keeps its outcome when the triage after it %s",
        async (_, listing, triageOutcome) => {
            const calls: string[] = [];
            const { exit, report } = await triaged(
                [],
                calls,
                { work: () => [fakeReader("beads", [], []), fakeReader("linear", [], [])] },
                listing,
            );
            expect(exit).toBe(2);
            expect(report.outcome).toBe("wait");
            expect(outcomes(report).slice(3)).toEqual([
                ["select", "wait"],
                ["label-triage", triageOutcome],
            ]);
            expect(calls).toContain("beads:listTasks");
        },
    );

    it("Selection not evaluable: the triage judges and the run stays not evaluable", async () => {
        const calls: string[] = [];
        const { exit, report } = await triaged([], calls);
        expect(exit).toBe(3);
        expect(report.outcome).toBe("not-evaluable");
        expect(outcomes(report).slice(3)).toEqual([
            ["select", "not-evaluable"],
            ["label-triage", "advance"],
        ]);
        expect(calls).toContain("judgement");
    });

    it("Mark removed in this run: select excludes it, label-triage removes it, the next run does not", async () => {
        let labels = ["work", "HITL", "proposal", "triage-me"];
        const run = async () => {
            const marked = workTask("beads", "B-9", [...labels, "monolab"]);
            return triaged(["--apply"], [], { work: () => [fakeReader("beads", [marked], [])] }, [
                task("beads", "B-9", [...labels, "monolab"]),
            ]);
        };
        const excludedOf = (report: TriagedReport) =>
            (report.steps.find((s) => s.step === "select")!.data as SelectData).excluded.map(
                ({ id, reason }) => [id, reason],
            );

        const first = (await run()).report;
        expect(excludedOf(first)).toContainEqual(["B-9", "triage-me"]);
        expect(first.steps.find((s) => s.step === "label-triage")?.data).toMatchObject({
            unmarked: [{ taskId: "B-9", status: "applied" }],
        });

        labels = labels.filter((label) => label !== "triage-me");
        // Past the triage-me check, it stops at a later one: its repository has no openspec directory.
        expect(excludedOf((await run()).report)).toEqual([["B-9", "repository-prerequisites"]]);
    });

    it("Launch does not advance: the triage judges and the run still waits", async () => {
        holdInSelectOnly();
        const calls: string[] = [];
        const { exit, report } = await triaged([], calls);
        expect(exit).toBe(2);
        expect(report.outcome).toBe("wait");
        expect(outcomes(report).slice(3)).toEqual([
            ["select", "advance"],
            ["launch", "wait"],
            ["label-triage", "advance"],
        ]);
        expect(calls).toContain("judgement");
    });

    it("Gate does not advance: no triage runs", async () => {
        const calls: string[] = [];
        const spent = limits({ claude: provider({ session: session(100), weekly: weekly(30) }) });
        const { exit, report } = await triaged([], calls, capacity(fakeExec(spent)));
        expect(exit).toBe(2);
        expect(outcomes(report)).toEqual([
            ["reconcile", "advance"],
            ["capacity", "advance"],
            ["quota-gate", "wait"],
        ]);
        expect(calls).toEqual([]);
    });

    it("Full slots: no triage runs after a capacity that waits", async () => {
        const calls: string[] = [];
        const example = JSON.parse(readFileSync(EXAMPLE_PATH, "utf8")) as AutonomousConfig;
        const full = join(dir, "full-slots.json");
        const runner = { ...example.runner, grills: 0, parallel: 0, merges: 0 };
        writeFileSync(full, JSON.stringify({ ...example, runner }));
        // Only a loop's iteration is held back by full slots.
        const { exit, report } = await triaged(["--loop"], calls, {
            env: { AUTONOMOUS_CONFIG: full, AUTONOMOUS_STATE: state(), HOME: dir },
        });
        expect(exit).toBe(2);
        expect(outcomes(report)).toEqual([
            ["reconcile", "advance"],
            ["capacity", "wait"],
        ]);
        expect(calls).toEqual([]);
    });

    it("Supplied task: runs no triage", async () => {
        const calls: string[] = [];
        const { report } = await triaged(["--task", "beads:B-7"], calls);
        expect(report.steps.map((s) => s.step)).toEqual([
            "reconcile",
            "capacity",
            "quota-gate",
            "launch",
        ]);
        expect(calls).not.toContain("beads:listTasks");
        expect(calls).not.toContain("judgement");
    });

    it("writes nothing and carries no question from the select step with --apply", async () => {
        holdInSelectOnly();
        const calls: string[] = [];
        const { d, out } = dependencies(undefined, {
            env: { AUTONOMOUS_CONFIG: configPath, HOME: dir },
            ...capacity(),
            // Every listed task is complete, so label-triage has nothing to write or ask either.
            trackers: () =>
                trackers(calls, { beads: [task("beads", "B-7", ["personal", "grill-me"])] }),
            ...selecting(calls),
        });
        expect(await main(["--apply", "--json"], d)).toBe(2);
        const report = JSON.parse(out[0]!) as Record<string, unknown>;
        expect(report.outcome).toBe("wait");
        expect(report).not.toHaveProperty("handoff");
        expect(calls.filter((call) => call.includes(":addLabel:"))).toEqual([]);
    });

    it("carries the select step's data in the --json report", async () => {
        holdInSelectOnly();
        const calls: string[] = [];
        const { d, out } = dependencies(undefined, {
            env: { AUTONOMOUS_CONFIG: configPath, HOME: dir },
            ...capacity(),
            trackers: emptyTrackers,
            ...selecting(calls),
        });
        expect(await main(["--json"], d)).toBe(2);
        const report = JSON.parse(out[0]!) as {
            steps: { step: string; tier: string; outcome: string; data: unknown }[];
        };
        const select = report.steps.find((s) => s.step === "select");
        expect(select?.tier).toBe("llm");
        expect(select?.data).toEqual({
            machineScope: "personal",
            selected: {
                source: "linear",
                id: "DOT-120",
                title: "Task DOT-120",
                stage: "grill-me",
                autonomy: "HITL",
                scope: "personal",
                explanation: "It unblocks two tasks.",
            },
            candidates: [
                {
                    source: "beads",
                    id: "B-7",
                    title: "Task B-7",
                    scope: "personal",
                    stage: "grill-me",
                },
                {
                    source: "linear",
                    id: "DOT-120",
                    title: "Task DOT-120",
                    scope: "personal",
                    stage: "grill-me",
                },
            ],
            setAside: [],
            excluded: [],
            comparison: { model: "sonnet", effort: "high" },
            unreadable: null,
            readyToClose: [],
            noLoop: [],
            skipped: [],
        } satisfies SelectData);
    });

    it("prints an autonomous.run.v2 document that names no entry group with --json", async () => {
        holdInSelectOnly();
        const calls: string[] = [];
        const { d, out } = dependencies(undefined, {
            env: { AUTONOMOUS_CONFIG: configPath, HOME: dir },
            ...capacity(),
            trackers: emptyTrackers,
            ...selecting(calls),
        });
        expect(await main(["--json"], d)).toBe(2);
        expect(out).toHaveLength(1);
        expect(JSON.parse(out[0]!)).toMatchObject({ schema: "autonomous.run.v2" });
        expect(out[0]).not.toMatch(/"entry"/);
    });

    // Spec stage-sessions, "Time limit of a run started by hand that waited".
    describe("a run by hand that waited for the run lock", () => {
        // The lock that another run frees after `freedMs`, and the clock that the wait moves.
        function freedAt(freedMs: number) {
            const { dir: held } = heldLock();
            const time = ticking((elapsed) => {
                if (elapsed === freedMs) {
                    rmSync(join(held, "run.lock"));
                }
            });
            const env = {
                AUTONOMOUS_CONFIG: configPath,
                AUTONOMOUS_STATE: held,
                HOME: dir,
            };
            return { env, time };
        }

        const stepOf = (out: string[], id: string) =>
            (JSON.parse(out[0]!) as { steps: StepResult[] }).steps.find(({ step }) => step === id);

        it("gives a comparison that starts at minute 6 the 3 minutes left, and select is not evaluable when they run out", async () => {
            holdInSelectOnly();
            const { env, time } = freedAt(4 * MINUTE_MS);
            const limits: number[] = [];
            const { work, selection, ...reads } = selecting([]);
            const { d, out } = dependencies(undefined, {
                env,
                now: time.now,
                wait: time.wait,
                ...capacity(),
                ...reads,
                trackers: emptyTrackers,
                work: () => {
                    time.passTo(6 * MINUTE_MS);
                    return work();
                },
                selection,
                selectionWithin: (ms) => {
                    limits.push(ms);
                    return async () =>
                        Promise.resolve({ ok: false, error: `claude timed out after ${ms} ms` });
                },
            });

            expect(await main(["--json"], d)).toBe(3);

            expect(limits).toEqual([3 * MINUTE_MS]);
            expect(selection.requests).toEqual([]);
            expect(stepOf(out, "select")).toMatchObject({
                outcome: "not-evaluable",
                reasons: ["claude timed out after 180000 ms"],
            });
        });

        it("gives a judgement batch the time left, and starts none after the deadline", async () => {
            const oneByOne = join(dir, "one-by-one.json");
            const example = JSON.parse(readFileSync(EXAMPLE_PATH, "utf8")) as AutonomousConfig;
            writeFileSync(
                oneByOne,
                JSON.stringify({ ...example, judgement: { ...example.judgement, batch: 1 } }),
            );
            const { env, time } = freedAt(5 * MINUTE_MS);
            const limits: number[] = [];
            const { d, out } = dependencies(undefined, {
                env: { ...env, AUTONOMOUS_CONFIG: oneByOne },
                now: time.now,
                wait: time.wait,
                ...capacity(),
                ...selecting([]),
                trackers: () =>
                    trackers([], {
                        beads: ["B-1", "B-2", "B-3"].map((id) => task("beads", id, ["work"])),
                    }),
                judgementWithin: (ms) => {
                    limits.push(ms);
                    return async () => {
                        time.passTo(9 * MINUTE_MS);
                        return Promise.resolve({ ok: false, error: "claude timed out" });
                    };
                },
            });

            await main(["--json"], d);

            expect(limits).toEqual([4 * MINUTE_MS]);
            const late = "claude not run: the run's 9 minutes ran out";
            expect(stepOf(out, "label-triage")?.data).toMatchObject({
                notJudged: [
                    { taskId: "B-1", reason: "claude timed out" },
                    { taskId: "B-2", reason: late },
                    { taskId: "B-3", reason: late },
                ],
            });
        });

        it("launches nothing with less than 2 minutes left, and exits 2 with the reason once the triage has used the time left", async () => {
            vi.spyOn(grillMeStage, "prerequisites").mockResolvedValue({ ok: true, context: {} });
            vi.spyOn(grillMeStage, "prompt").mockReturnValue("THE PROMPT");
            const { env, time } = freedAt(5 * MINUTE_MS);
            const { selection, ...reads } = selecting([]);
            const sessions = fakeSessions({
                placement: async () => Promise.resolve({ ok: true, value: "Dotfiles" }),
            });
            const workspace = fakeWorkspace({});
            const limits: number[] = [];
            const { d, out } = dependencies(undefined, {
                env,
                now: time.now,
                wait: time.wait,
                ...capacity(),
                ...reads,
                trackers: () => trackers([], { beads: [task("beads", "B-1", ["work"])] }),
                judgementWithin: (ms) => {
                    limits.push(ms);
                    return async () => Promise.resolve({ ok: false, error: "claude timed out" });
                },
                sessions: () => resolverOf(sessions),
                workspace: () => workspace,
                selectionWithin: () => async (request) => {
                    time.passTo(7.5 * MINUTE_MS);
                    return selection(request);
                },
            });

            expect(await main(["--apply", "--json"], d)).toBe(2);

            expect(stepOf(out, "launch")).toMatchObject({
                outcome: "wait",
                reasons: [
                    "too little time left to launch: the run waited 5 min for the run lock; run it again",
                ],
                data: { waited: "no-time-left", workspace: null, attempt: null },
            });
            expect(workspace.calls).toEqual([]);
            expect(limits).toEqual([1.5 * MINUTE_MS]);
            expect(stepOf(out, "label-triage")?.data).toMatchObject({
                notJudged: [{ taskId: "B-1", reason: "claude timed out" }],
            });
        });

        it("leaves the naming and the advice of the launch unbounded", async () => {
            const { env, time } = freedAt(5 * MINUTE_MS);
            const seen: RunContext[] = [];
            const step = named("reconcile", "advance", []);
            const { d } = dependencies(
                [
                    {
                        ...step,
                        run: async (ctx) => {
                            seen.push(ctx);
                            return step.run(ctx);
                        },
                    },
                ],
                { env, now: time.now, wait: time.wait },
            );

            expect(await main([], d)).toBe(0);

            expect(seen[0]?.limit).toBeDefined();
            expect(seen[0]?.io.naming).toBe(d.naming);
            expect(seen[0]?.io.advice).toBe(d.advice);
        });

        it.each([
            ["with 30 s left", 30_000, true],
            ["with less than 30 s left", 29_999, false],
        ])("installs an update only with enough time: %s", async (_, leftMs, installs) => {
            const { env, time } = freedAt(4 * MINUTE_MS);
            const home = state();
            const copy = await writeCopy(home, "2.7.0");
            await writeCopy(home, "2.8.0");
            const claude = fakeClaude(await applyAnswers(home, "2.7.0", "2.8.0"));
            const timeouts: number[] = [];
            const log: string[] = [];
            const { d } = dependencies([named("reconcile", "advance", log)], {
                env,
                now: time.now,
                wait: time.wait,
                copyDir: copy,
                claude: async () => Promise.reject(new Error("an unbounded call")),
                claudeWithin: (ms) => async (args) => {
                    timeouts.push(ms);
                    time.passTo(9 * MINUTE_MS - leftMs);
                    return claude.exec(args);
                },
            });

            expect(await main(["--apply"], d)).toBe(0);

            expect(timeouts[0]).toBe(2 * MINUTE_MS);
            expect(timeouts.slice(1).every((ms) => ms === leftMs)).toBe(true);
            expect(claude.calls.includes(PLUGIN_UPDATE)).toBe(installs);
            expect(log).toEqual(["reconcile"]);
        });
    });

    it.each([
        ["a run by hand that got the lock at once", ["--apply"], false],
        ["an iteration of the loop that waited", ["--loop", "--apply"], true],
    ])("bounds nothing in %s", async (_, argv, waits) => {
        const stateDir = waits ? heldLock().dir : state();
        const time = ticking((elapsed) => {
            if (elapsed === 4 * MINUTE_MS) {
                rmSync(join(stateDir, "run.lock"));
            }
        });
        const controller = new AbortController();
        const seen: RunContext[] = [];
        const step = named("reconcile", "advance", []);
        const unexpected = () => {
            throw new Error("a bounded call");
        };
        const { d } = dependencies(
            [
                {
                    ...step,
                    run: async (ctx) => {
                        seen.push(ctx);
                        controller.abort("received SIGTERM");
                        return step.run(ctx);
                    },
                },
            ],
            {
                env: { AUTONOMOUS_STATE: stateDir },
                now: time.now,
                wait: time.wait,
                stopSignal: () => controller.signal,
                claudeWithin: unexpected,
                judgementWithin: unexpected,
                selectionWithin: unexpected,
            },
        );

        expect(await main(argv, d)).toBe(0);

        expect(seen).toHaveLength(1);
        expect(seen[0]?.limit).toBeUndefined();
        expect(seen[0]?.io.judgement).toBe(d.judgement);
        expect(seen[0]?.io.selection).toBe(d.selection);
    });
});

describe("main --answer", () => {
    const dir = mkdtempSync(join(tmpdir(), "autonomous-answers-"));
    const configPath = join(dir, "config.json");
    // The workspace holds the repository B-2 names, as launch infers it before the prerequisites.
    mkdirSync(join(dir, "dotfiles", ".git"), { recursive: true });
    // Only Beads is enabled, so the round at the end reads a single source.
    const settings: AutonomousConfig = {
        ...config(),
        workspace: { root: dir },
        sources: {
            linear: { enabled: false },
            beads: { enabled: true, directory: "/repo" },
            github: { enabled: false, repos: [] },
        },
    };
    writeFileSync(configPath, JSON.stringify(settings));
    afterAll(() => {
        rmSync(dir, { recursive: true, force: true });
    });

    const records = (answers: readonly Answer[], status: AnswerStatus): AnswerRecord[] =>
        answers.map((answer) => ({
            id: answer.id,
            labels: answer.values,
            status,
            detail: `${status} by the fake`,
        }));

    type Respond = NonNullable<Step["answer"]>;

    // A step that takes answers. Both of its entry points log to `log`, an
    // answer call in the `--answer` syntax.
    function answering(
        id: string,
        log: string[],
        respond: Respond = async (answers) => Promise.resolve(records(answers, "applied")),
    ): Step {
        return {
            id,
            run: async () => {
                log.push(`${id}:run`);
                return Promise.reject(new Error(`${id} ran`));
            },
            render: () => "",
            answer: async (answers, ctx) => {
                const given = answers.map((answer) => `${answer.id}=${answer.values.join(",")}`);
                log.push(`${id}:answer ${given.join(" ")}`);
                return respond(answers, ctx);
            },
        };
    }

    function silent(log: string[]): Step {
        return {
            id: "silent",
            run: async () => {
                log.push("silent:run");
                return Promise.reject(new Error("silent ran"));
            },
            render: () => "",
        };
    }

    function answerDependencies(
        log: string[],
        steps: readonly Step[],
        env: Record<string, string> = { AUTONOMOUS_CONFIG: configPath },
    ) {
        const fake = trackers([], {});
        const result = dependencies(steps, {
            env,
            quota: {
                read: async () => {
                    log.push("quota");
                    return Promise.resolve({ ok: false, error: "unused" });
                },
            },
            judgement: async () => {
                log.push("judgement");
                return Promise.resolve({ ok: false, error: "unused" });
            },
            trackers: () => {
                log.push("trackers");
                return fake;
            },
        });
        return { ...result, fake };
    }

    const answerArgs = (...answers: string[]) => answers.flatMap((a) => ["--answer", a]);

    const reportOf = (out: string[]) =>
        JSON.parse(out[0]!) as { outcome: string; answers: AnswerRecord[] };

    it("applies the answers through their step without running a step, OpenUsage or the judgement", async () => {
        const log: string[] = [];
        const seen: AnswerContext[] = [];
        const triage = answering("triage", log, async (answers, ctx) => {
            seen.push(ctx);
            return Promise.resolve(records(answers, "applied"));
        });
        const { d, out, err, fake } = answerDependencies(log, [triage, silent(log)]);
        expect(await main(["--apply", ...answerArgs("triage:B-1:autonomy=HITL")], d)).toBe(0);
        expect(log).toEqual(["trackers", "triage:answer triage:B-1:autonomy=HITL"]);
        expect(seen).toHaveLength(1);
        expect(seen[0]?.config).toEqual(settings);
        expect(seen[0]?.trackers).toBe(fake);
        expect(err).toEqual([]);
        expect(out).toHaveLength(1);
    });

    it("takes no run lock: a lock another run holds does not stop it", async () => {
        const log: string[] = [];
        const { dir } = heldLock();
        const { d } = answerDependencies(log, [answering("triage", log)], {
            AUTONOMOUS_CONFIG: configPath,
            AUTONOMOUS_STATE: dir,
        });
        expect(await main(["--apply", ...answerArgs("triage:B-1:autonomy=HITL")], d)).toBe(0);
        expect(log).toEqual(["trackers", "triage:answer triage:B-1:autonomy=HITL"]);
    });

    it("prints usage and exits 1 for an answer without --apply", async () => {
        const log: string[] = [];
        const { d, out, err } = answerDependencies(log, [answering("triage", log)]);
        expect(await main(answerArgs("triage:B-1:autonomy=HITL"), d)).toBe(1);
        expect(out).toEqual([]);
        expect(err.join("\n")).toContain("--answer requires --apply");
        expect(err.join("\n")).toContain("Usage: /autonomous:run");
        expect(log).toEqual([]);
    });

    it("rejects an answer to a step that takes none and still processes the others", async () => {
        const log: string[] = [];
        const { d, out } = answerDependencies(log, [answering("triage", log), silent(log)]);
        const argv = [
            "--apply",
            "--json",
            ...answerArgs("nope:1=HITL", "triage:2=AFK", "silent:3=HITL"),
        ];
        expect(await main(argv, d)).toBe(3);
        expect(log).toEqual(["trackers", "triage:answer triage:2=AFK"]);
        expect(reportOf(out)).toEqual({
            schema: "autonomous.answers.v1",
            startedAt: NOW.toISOString(),
            outcome: "not-evaluable",
            answers: [
                {
                    id: "nope:1",
                    labels: ["HITL"],
                    status: "rejected",
                    detail: "no step nope takes answers",
                },
                {
                    id: "triage:2",
                    labels: ["AFK"],
                    status: "applied",
                    detail: "applied by the fake",
                },
                {
                    id: "silent:3",
                    labels: ["HITL"],
                    status: "rejected",
                    detail: "no step silent takes answers",
                },
            ],
        });
    });

    it("calls each step once with its answers and reports them in input order", async () => {
        const log: string[] = [];
        // `first` hands its records back reversed: they are matched to the answers by id.
        const first = answering("first", log, async (answers) =>
            Promise.resolve(records(answers, "applied").reverse()),
        );
        const { d, out } = answerDependencies(log, [answering("second", log), first]);
        const argv = [
            "--apply",
            "--json",
            ...answerArgs("first:1=AFK", "second:2=HITL", "first:3=HITL"),
        ];
        expect(await main(argv, d)).toBe(0);
        expect(log).toEqual([
            "trackers",
            "first:answer first:1=AFK first:3=HITL",
            "second:answer second:2=HITL",
        ]);
        expect(reportOf(out).answers.map((record) => [record.id, record.labels])).toEqual([
            ["first:1", ["AFK"]],
            ["second:2", ["HITL"]],
            ["first:3", ["HITL"]],
        ]);
    });

    it.each<[AnswerStatus, number, string]>([
        ["applied", 0, "advance"],
        ["skipped", 0, "advance"],
        ["rejected", 3, "not-evaluable"],
        ["failed", 3, "not-evaluable"],
    ])("exits for an answer %s by its step with %i", async (status, code, outcome) => {
        const log: string[] = [];
        const triage = answering("triage", log, async (answers) =>
            Promise.resolve(records(answers, status)),
        );
        const { d, out } = answerDependencies(log, [triage]);
        expect(await main(["--apply", "--json", ...answerArgs("triage:1=HITL")], d)).toBe(code);
        expect(reportOf(out).outcome).toBe(outcome);
    });

    it("prints one autonomous.answers.v1 JSON document with --json and no handoff", async () => {
        const log: string[] = [];
        const { d, out, err } = answerDependencies(log, [answering("triage", log)]);
        expect(
            await main(["--apply", "--json", ...answerArgs("triage:B-1:autonomy=HITL")], d),
        ).toBe(0);
        expect(err).toEqual([]);
        expect(out).toHaveLength(1);
        const report = JSON.parse(out[0]!) as unknown;
        expect(report).toEqual({
            schema: "autonomous.answers.v1",
            startedAt: NOW.toISOString(),
            outcome: "advance",
            answers: [
                {
                    id: "triage:B-1:autonomy",
                    labels: ["HITL"],
                    status: "applied",
                    detail: "applied by the fake",
                },
            ],
        });
        expect(report).not.toHaveProperty("handoff");
    });

    it("renders one text line per answer, in input order", async () => {
        const log: string[] = [];
        const { d, out } = answerDependencies(log, [answering("triage", log)]);
        expect(
            await main(["--apply", ...answerArgs("nope:1=HITL", "triage:2=AFK,grill-me")], d),
        ).toBe(3);
        expect(out).toEqual([
            [
                `autonomous answers — started ${NOW.toISOString()}`,
                "outcome: not-evaluable",
                "  rejected  nope:1 → HITL → no step nope takes answers",
                "  applied   triage:2 → AFK, grill-me → applied by the fake",
            ].join("\n"),
        ]);
    });

    it("exits 3 naming the path when the configuration file is missing", async () => {
        const missing = join(dir, "absent.json");
        const log: string[] = [];
        const { d, out, err } = answerDependencies(log, [answering("triage", log)], {
            AUTONOMOUS_CONFIG: missing,
        });
        expect(await main(["--apply", ...answerArgs("triage:1=HITL")], d)).toBe(3);
        expect(log).toEqual([]);
        expect(out).toEqual([]);
        expect(err).toEqual([
            `configuration file not found at ${missing}; create it from the example at ${EXAMPLE_PATH}`,
        ]);
    });

    it("prints the missing configuration as one autonomous.answers.v1 document with --json", async () => {
        const missing = join(dir, "absent.json");
        const error = `configuration file not found at ${missing}; create it from the example at ${EXAMPLE_PATH}`;
        const log: string[] = [];
        const { d, out, err } = answerDependencies(log, [answering("triage", log)], {
            AUTONOMOUS_CONFIG: missing,
        });
        expect(await main(["--apply", "--json", ...answerArgs("triage:1=HITL")], d)).toBe(3);
        expect(log).toEqual([]);
        expect(err).toEqual([error]);
        expect(out).toHaveLength(1);
        expect(JSON.parse(out[0]!)).toEqual({
            schema: "autonomous.answers.v1",
            startedAt: NOW.toISOString(),
            outcome: "not-evaluable",
            answers: [],
            config: { path: missing, error },
        });
    });

    it("exits 1 when a step fails to answer", async () => {
        const log: string[] = [];
        const triage = answering("triage", log, async () => Promise.reject(new Error("boom")));
        const { d, out, err } = answerDependencies(log, [triage]);
        expect(await main(["--apply", ...answerArgs("triage:1=HITL")], d)).toBe(1);
        expect(out).toEqual([]);
        expect(err).toEqual(["autonomous run failed: boom"]);
    });

    it("exits 1 when a step leaves an answer without a record", async () => {
        const log: string[] = [];
        const triage = answering("triage", log, async () => Promise.resolve([]));
        const { d, out, err } = answerDependencies(log, [triage]);
        expect(await main(["--apply", ...answerArgs("triage:1=HITL")], d)).toBe(1);
        expect(out).toEqual([]);
        expect(err).toEqual(["autonomous run failed: no record for answer triage:1"]);
    });

    it("applies the answer to a question of the handoff the run before emitted", async () => {
        const calls: string[] = [];
        // One instance for both invocations, so the answer lands on what the run listed.
        const fake = trackers(calls, { beads: [task("beads", "B-1", ["work"])] });
        const judgement = fakeJudgement((request) => ({
            ok: true,
            answers: request.tasks.map((t) => ({
                id: t.id,
                autonomy: { labels: ["HITL"], confidence: 0.8, reason: "needs a decision" },
            })),
        }));
        const openUsage = fakeExec(CAPACITY);
        const shared = {
            env: { AUTONOMOUS_CONFIG: configPath, HOME: dir },
            ...capacity(openUsage),
            trackers: () => fake,
            judgement,
            // B-1 still lacks its autonomy group, so select advances on another, complete task.
            chezmoi: fakeChezmoi({ machineType: "personal" }, []),
            work: () => [
                fakeReader(
                    "beads",
                    [workTask("beads", "B-2", ["work", "grill-me", "dotfiles"])],
                    [],
                ),
            ],
        };

        // The grill-me prerequisites hold in select only: the home has no plugin registry, so launch
        // waits.
        vi.spyOn(grillMeStage, "prerequisites").mockResolvedValueOnce({ ok: true, context: {} });
        const run = dependencies(undefined, shared);
        const exit = await main(["--apply", "--json"], run.d);
        vi.restoreAllMocks();
        expect(exit).toBe(2);
        const { handoff } = JSON.parse(run.out[0]!) as {
            handoff?: { questions: HandoffQuestion[]; remaining: number };
        };
        expect(handoff?.remaining).toBe(0);
        expect(handoff?.questions.map((q) => q.id)).toEqual(["label-triage:beads:B-1:autonomy"]);
        const question = handoff?.questions[0];
        expect(question?.options.map((option) => option.value)).toContain("HITL");

        const listed = calls.length;
        const answer = dependencies(undefined, shared);
        const id = question?.id ?? "";
        expect(await main(["--apply", "--json", ...answerArgs(`${id}=HITL`)], answer.d)).toBe(0);
        expect(answer.err).toEqual([]);
        expect(JSON.parse(answer.out[0]!)).toMatchObject({
            schema: "autonomous.answers.v1",
            outcome: "advance",
            answers: [{ id, labels: ["HITL"], status: "applied" }],
        });
        expect(openUsage.calls).toHaveLength(1);
        expect(judgement.requests).toHaveLength(1);
        expect(calls.slice(listed)).not.toContain("beads:listTasks");
        expect(await fake.beads.readTask("B-1")).toMatchObject({
            ok: true,
            value: { labels: ["work", "HITL", "proposal"] },
        });
    });
});

describe("main --transition", () => {
    const dir = mkdtempSync(join(tmpdir(), "autonomous-transition-"));
    const configPath = join(dir, "config.json");
    // Only Beads is enabled; its trackers check no label before a write.
    const settings: AutonomousConfig = {
        ...config(),
        sources: {
            linear: { enabled: false },
            beads: { enabled: true, directory: "/repo" },
            github: { enabled: false, repos: [] },
        },
    };
    writeFileSync(configPath, JSON.stringify(settings));
    afterAll(() => {
        rmSync(dir, { recursive: true, force: true });
    });

    const missing = join(dir, "absent.json");
    const missingError = `configuration file not found at ${missing}; create it from the example at ${EXAMPLE_PATH}`;

    function transitionDependencies(
        labels: string[],
        env: Record<string, string> = { AUTONOMOUS_CONFIG: configPath },
    ) {
        const calls: string[] = [];
        const log: string[] = [];
        const fake = trackers(calls, { beads: [task("beads", "B-1", labels)] });
        const step: Step = {
            id: "fake",
            run: async () => {
                log.push("fake:run");
                return Promise.reject(new Error("fake ran"));
            },
            render: () => "",
        };
        const result = dependencies([step], {
            env,
            quota: {
                read: async () => {
                    log.push("quota");
                    return Promise.resolve({ ok: false, error: "unused" });
                },
            },
            trackers: () => {
                log.push("trackers");
                return fake;
            },
        });
        return { ...result, calls, log, fake };
    }

    const transitionArgs = (...extra: string[]) => [
        "--apply",
        "--transition",
        "beads:B-1",
        ...extra,
    ];

    interface TransitionDocument {
        schema: string;
        outcome: string;
        task: { source: string; id: string; labels: string[] } | null;
        reasons: string[];
        handoff?: { questions: HandoffQuestion[]; remaining: number };
        config?: { path: string; error: string };
    }

    const documentOf = (out: string[]) => JSON.parse(out[0]!) as TransitionDocument;

    const answersOf = (out: string[]) =>
        (JSON.parse(out[0]!) as { answers: AnswerRecord[] }).answers.map((record) => [
            record.id,
            record.status,
            record.detail,
        ]);

    it("Task in grill-me: exits 0, runs no step and ends the text report with the handoff", async () => {
        const { d, out, err, calls, log } = transitionDependencies(["personal", "grill-me"]);
        expect(await main(transitionArgs(), d)).toBe(0);
        expect(err).toEqual([]);
        expect(out).toHaveLength(1);
        const lines = out[0]!.split("\n");
        expect(lines[0]).toBe(`autonomous transition — started ${NOW.toISOString()}`);
        const last = lines.at(-1) ?? "";
        expect(last.startsWith("handoff: ")).toBe(true);
        const handoff = JSON.parse(last.slice("handoff: ".length)) as {
            questions: HandoffQuestion[];
            remaining: number;
        };
        expect(handoff.questions.map((question) => question.id)).toEqual(["transition:beads:B-1"]);
        expect(log).toEqual(["trackers"]);
        expect(calls).toEqual(["beads:readTask:B-1"]);
    });

    it("passes --from on: a task not in the stage named is refused with exit 3", async () => {
        const { d, out, calls } = transitionDependencies(["personal", "grill-me"]);
        expect(await main(transitionArgs("--from", "proposal", "--json"), d)).toBe(3);
        expect(documentOf(out).reasons).toEqual([
            "beads B-1 is in grill-me, not proposal (labels [personal, grill-me])",
        ]);
        expect(calls).toEqual(["beads:readTask:B-1"]);
    });

    it("takes no run lock: a lock another run holds does not stop it and is left as it was", async () => {
        const { dir: held } = heldLock();
        const lock = join(held, "run.lock");
        const before = readFileSync(lock, "utf8");
        const { d, log } = transitionDependencies(["personal", "grill-me"], {
            AUTONOMOUS_CONFIG: configPath,
            AUTONOMOUS_STATE: held,
        });
        expect(await main(transitionArgs(), d)).toBe(0);
        expect(readFileSync(lock, "utf8")).toBe(before);
        expect(log).toEqual(["trackers"]);
    });

    it("Transition JSON report: one autonomous.transition.v1 document with a handoff of one question", async () => {
        const { d, out, err } = transitionDependencies(["personal", "grill-me"]);
        expect(await main(transitionArgs("--json"), d)).toBe(0);
        expect(err).toEqual([]);
        expect(out).toHaveLength(1);
        const report = documentOf(out);
        expect(report).toMatchObject({
            schema: "autonomous.transition.v1",
            outcome: "advance",
            task: { source: "beads", id: "B-1", labels: ["personal", "grill-me"] },
            reasons: [],
        });
        expect(report.handoff?.questions.map((question) => question.id)).toEqual([
            "transition:beads:B-1",
        ]);
    });

    it("Task not in grill-me: exits 3 with the reason and no handoff", async () => {
        const { d, out, calls } = transitionDependencies(["personal", "AFK"]);
        expect(await main(transitionArgs("--json"), d)).toBe(3);
        const report = documentOf(out);
        expect(report.outcome).toBe("not-evaluable");
        expect(report.reasons).toEqual([
            "beads B-1 is in none of grill-me, proposal, implement, verify, code-review, qa, external-review, wrap-up and ready-to-merge (labels [personal, AFK])",
        ]);
        expect(report).not.toHaveProperty("handoff");
        expect(calls).toEqual(["beads:readTask:B-1"]);
    });

    it("AFK task in proposal: applies the transition, exits 0 and carries no handoff", async () => {
        const { d, out, fake } = transitionDependencies(["personal", "AFK", "proposal"], {
            AUTONOMOUS_CONFIG: configPath,
            AUTONOMOUS_STATE: dir,
        });
        expect(await main(transitionArgs("--json"), d)).toBe(0);
        const report = documentOf(out);
        expect(report).toMatchObject({ outcome: "advance", applied: true });
        expect(report).not.toHaveProperty("handoff");
        const read = await fake.beads.readTask("B-1");
        expect(read.ok ? [...read.value.labels].sort() : []).toEqual([
            "AFK",
            "implement",
            "personal",
        ]);
    });

    it("Transition without apply: prints usage and exits 1", async () => {
        const { d, out, err, log } = transitionDependencies(["personal", "grill-me"]);
        expect(await main(["--transition", "beads:B-1"], d)).toBe(1);
        expect(out).toEqual([]);
        expect(err.join("\n")).toContain("--transition requires --apply");
        expect(err.join("\n")).toContain("Usage: /autonomous:run");
        expect(log).toEqual([]);
    });

    it("exits 3 naming the path when the configuration file is missing", async () => {
        const { d, out, err, log } = transitionDependencies(["personal", "grill-me"], {
            AUTONOMOUS_CONFIG: missing,
        });
        expect(await main(transitionArgs(), d)).toBe(3);
        expect(out).toEqual([]);
        expect(err).toEqual([missingError]);
        expect(log).toEqual([]);
    });

    it("prints the missing configuration as one autonomous.transition.v1 document with --json", async () => {
        const { d, out, err, log } = transitionDependencies(["personal", "grill-me"], {
            AUTONOMOUS_CONFIG: missing,
        });
        expect(await main(transitionArgs("--json"), d)).toBe(3);
        expect(err).toEqual([missingError]);
        expect(out).toHaveLength(1);
        expect(JSON.parse(out[0]!)).toEqual({
            schema: "autonomous.transition.v1",
            startedAt: NOW.toISOString(),
            outcome: "not-evaluable",
            applied: false,
            task: null,
            reasons: [],
            config: { path: missing, error: missingError },
        });
        expect(log).toEqual([]);
    });

    it("Transition answer: the answer to the handoff's question applies the transition and exits 0", async () => {
        const asked = transitionDependencies(["work", "HITL", "grill-me"]);
        expect(await main(transitionArgs("--json"), asked.d)).toBe(0);
        const question = documentOf(asked.out).handoff?.questions[0];
        const id = question?.id ?? "";
        expect(id).toBe("transition:beads:B-1");
        expect(question?.options.map((option) => option.value)).toEqual(["AFK", "HITL", null]);

        // A second invocation over the same fake, as the command does with the answer.
        const answered = dependencies([], {
            env: { AUTONOMOUS_CONFIG: configPath },
            trackers: () => asked.fake,
        });
        expect(await main(["--apply", "--json", "--answer", `${id}=AFK`], answered.d)).toBe(0);
        expect(answered.err).toEqual([]);
        expect(JSON.parse(answered.out[0]!)).toMatchObject({
            schema: "autonomous.answers.v1",
            outcome: "advance",
            answers: [{ id, labels: ["AFK"], status: "applied" }],
        });
        const read = await asked.fake.beads.readTask("B-1");
        expect(read.ok ? [...read.value.labels].sort() : []).toEqual(["AFK", "proposal", "work"]);
    });

    it("still rejects an answer whose id names no step and not the transition", async () => {
        const { d, out } = transitionDependencies(["work", "grill-me"]);
        const argv = ["--apply", "--json", "--answer", "nope:1=AFK"];
        expect(await main([...argv, "--answer", "transition:beads:B-1=HITL"], d)).toBe(3);
        expect(answersOf(out)).toEqual([
            ["nope:1", "rejected", "no step nope takes answers"],
            [
                "transition:beads:B-1",
                "applied",
                "added HITL, proposal, removed grill-me on beads B-1, read back; warning: pull request labels: finding the pull request: no attempt record of the task on this machine",
            ],
        ]);
    });
});

describe("main --persist", () => {
    const dir = mkdtempSync(join(tmpdir(), "autonomous-persist-"));
    const configPath = join(dir, "config.json");
    writeFileSync(configPath, JSON.stringify(config()));
    afterAll(() => {
        rmSync(dir, { recursive: true, force: true });
    });

    const ATTEMPT = "linear:DOT-121:grill-me:1";

    const missing = join(dir, "absent.json");
    const missingError = `configuration file not found at ${missing}; create it from the example at ${EXAMPLE_PATH}`;

    // An attempt in a state directory of its own (or `stateDir`), a fake Linear tracker and a
    // step that fails if the mode runs it.
    async function persistDependencies(
        options: AttemptOptions = {},
        script: DocumentScript = {},
        env: Record<string, string> = {},
        stateDir: string = state(),
    ) {
        await startAttempt(stateDir, options);
        const fake = fakeDocuments("linear", script);
        const log: string[] = [];
        const step: Step = {
            id: "fake",
            run: async () => {
                log.push("fake:run");
                return Promise.reject(new Error("fake ran"));
            },
            render: () => "",
        };
        const result = dependencies([step], {
            env: { AUTONOMOUS_CONFIG: configPath, AUTONOMOUS_STATE: stateDir, ...env },
            quota: {
                read: async () => {
                    log.push("quota");
                    return Promise.resolve({ ok: false, error: "unused" });
                },
            },
            trackers: () => {
                log.push("trackers");
                return trackersWith(fake);
            },
        });
        return { ...result, fake, log, stateDir };
    }

    const persistArgs = (...extra: string[]) => ["--apply", "--persist", ATTEMPT, ...extra];

    interface PersistDocument {
        schema: string;
        outcome: string;
        attempt: string;
        task: { source: string; id: string } | null;
        written: { description: boolean; comment: string };
        readBack: { description: boolean; comment: boolean };
        notes: string[];
        reasons: string[];
        receipt: string | null;
        config?: { path: string; error: string };
    }

    const documentOf = (out: string[]) => JSON.parse(out[0]!) as PersistDocument;

    const receiptOf = (stateDir: string) => receiptPath(attemptDir(stateDir, ATTEMPT));

    it("Persisted: runs no step, writes the definition and the comment, writes the receipt and exits 0", async () => {
        const { d, out, err, log, fake, stateDir } = await persistDependencies();
        expect(await main(persistArgs(), d)).toBe(0);
        expect(err).toEqual([]);
        expect(log).toEqual(["trackers"]);
        expect(out).toHaveLength(1);
        const lines = out[0]!.split("\n");
        expect(lines[0]).toBe(`autonomous persist — started ${NOW.toISOString()}`);
        expect(lines[1]).toBe("outcome: advance");
        expect(fake.description()).toContain("\n---\n\n## Original description\n");
        expect(fake.comments()).toHaveLength(1);
        expect(existsSync(receiptOf(stateDir))).toBe(true);
        expect(existsSync(join(stateDir, "run.lock"))).toBe(false);
    });

    it("takes no run lock: a lock another run holds does not stop it and is left as it was", async () => {
        const { dir: held } = heldLock();
        const lock = join(held, "run.lock");
        const before = readFileSync(lock, "utf8");
        const { d, log, stateDir } = await persistDependencies({}, {}, {}, held);
        expect(await main(persistArgs(), d)).toBe(0);
        expect(readFileSync(lock, "utf8")).toBe(before);
        expect(log).toEqual(["trackers"]);
        expect(existsSync(receiptOf(stateDir))).toBe(true);
    });

    it("Persist JSON report: stdout holds exactly one autonomous.persist.v1 document", async () => {
        const { d, out, err, stateDir } = await persistDependencies();
        expect(await main(persistArgs("--json"), d)).toBe(0);
        expect(err).toEqual([]);
        expect(out).toHaveLength(1);
        expect(documentOf(out)).toEqual({
            schema: "autonomous.persist.v1",
            startedAt: NOW.toISOString(),
            outcome: "advance",
            attempt: ATTEMPT,
            task: { source: "linear", id: "DOT-121", title: "Fix the login" },
            written: { description: true, comment: "posted" },
            readBack: { description: true, comment: true },
            recommendation: null,
            notes: [],
            reasons: [],
            receipt: receiptOf(stateDir),
        });
    });

    it("Missing stage summary: writes nothing to the tracker, names the file and exits 3", async () => {
        const { d, out, fake, stateDir } = await persistDependencies({ summary: null });
        expect(await main(persistArgs("--json"), d)).toBe(3);
        const report = documentOf(out);
        expect(report.outcome).toBe("not-evaluable");
        expect(report.reasons).toEqual([
            `${join(attemptDir(stateDir, ATTEMPT), "stage-summary.md")} is missing`,
        ]);
        expect(report.receipt).toBeNull();
        expect(fake.calls).toEqual([]);
        expect(existsSync(receiptOf(stateDir))).toBe(false);
    });

    it("Attempt already completed: writes nothing and exits 3", async () => {
        const { d, out, fake } = await persistDependencies({ status: "completed" });
        expect(await main(persistArgs("--json"), d)).toBe(3);
        expect(documentOf(out).reasons).toEqual([`attempt ${ATTEMPT} is completed, not open`]);
        expect(fake.calls).toEqual([]);
    });

    it("an unknown attempt exits 3 and writes nothing", async () => {
        const { d, out, fake } = await persistDependencies();
        expect(await main(["--apply", "--persist", "linear:DOT-999:grill-me:1", "--json"], d)).toBe(
            3,
        );
        expect(documentOf(out).reasons[0]).toContain("unknown attempt linear:DOT-999:grill-me:1");
        expect(fake.calls).toEqual([]);
    });

    it("Comment write fails: exits 3 naming the command and leaves no receipt", async () => {
        const error = "linear issue comment add DOT-121 --body-file comment.md: boom";
        const { d, out, stateDir } = await persistDependencies(
            {},
            { failures: [{ method: "addComment", error }] },
        );
        expect(await main(persistArgs(), d)).toBe(3);
        expect(out).toHaveLength(1);
        expect(out[0]).toContain(`  - ${error}`);
        expect(existsSync(receiptOf(stateDir))).toBe(false);
    });

    it("Persist without apply: prints usage and exits 1", async () => {
        const { d, out, err, log } = await persistDependencies();
        expect(await main(["--persist", ATTEMPT], d)).toBe(1);
        expect(out).toEqual([]);
        expect(err.join("\n")).toContain("--persist requires --apply");
        expect(err.join("\n")).toContain("Usage: /autonomous:run");
        expect(log).toEqual([]);
    });

    it("exits 3 naming the path when the configuration file is missing", async () => {
        const { d, out, err, log } = await persistDependencies(
            {},
            {},
            { AUTONOMOUS_CONFIG: missing },
        );
        expect(await main(persistArgs(), d)).toBe(3);
        expect(out).toEqual([]);
        expect(err).toEqual([missingError]);
        expect(log).toEqual([]);
    });

    it("prints the missing configuration as one autonomous.persist.v1 document with --json", async () => {
        const { d, out, err, log } = await persistDependencies(
            {},
            {},
            { AUTONOMOUS_CONFIG: missing },
        );
        expect(await main(persistArgs("--json"), d)).toBe(3);
        expect(err).toEqual([missingError]);
        expect(out).toHaveLength(1);
        expect(documentOf(out)).toEqual({
            schema: "autonomous.persist.v1",
            startedAt: NOW.toISOString(),
            outcome: "not-evaluable",
            attempt: ATTEMPT,
            task: null,
            written: { description: false, comment: "none" },
            readBack: { description: false, comment: false },
            recommendation: null,
            notes: [],
            reasons: [],
            receipt: null,
            config: { path: missing, error: missingError },
        });
        expect(log).toEqual([]);
    });

    it("the transition that waited for the receipt asks its question once persist has run", async () => {
        const { d, stateDir, fake } = await persistDependencies();
        const waiting = dependencies([], {
            env: { AUTONOMOUS_CONFIG: configPath, AUTONOMOUS_STATE: stateDir },
            trackers: () => trackersWith(fake),
        });
        const transition = ["--apply", "--transition", "linear:DOT-121", "--json"];
        expect(await main(transition, waiting.d)).toBe(3);
        expect(await main(persistArgs(), d)).toBe(0);
        const again = dependencies([], {
            env: { AUTONOMOUS_CONFIG: configPath, AUTONOMOUS_STATE: stateDir },
            trackers: () => trackersWith(fake),
        });
        expect(await main(transition, again.d)).toBe(0);
    });
});

function named(id: string, outcome: StepOutcome, log: string[], data: unknown = null): Step {
    return {
        id,
        run: async () => {
            log.push(id);
            return Promise.resolve({ step: id, tier: "code", outcome, reasons: [id], data });
        },
        render: (result) => `[${id}] ${result.outcome}`,
    };
}

const FIVE = ["reconcile", "quota-gate", "select", "launch", "label-triage"];

function fakePullRequests(log: string[]): PullRequests {
    const ok = async <T>(name: string, value: T) => {
        log.push(name);
        return Promise.resolve({ ok: true as const, value });
    };
    return {
        defaultBranch: async () => ok("defaultBranch", "main"),
        find: async () => ok("find", null),
        findAny: async () => ok("findAny", null),
        ahead: async () => ok("ahead", 1),
        commitsSince: async () => ok("commitsSince", []),
        emptyCommit: async () => ok("emptyCommit", undefined),
        pullRequestLabels: async () => ok("pullRequestLabels", []),
        repositoryLabels: async () => ok("repositoryLabels", []),
        createLabel: async () => ok("createLabel", undefined),
        changeLabels: async () => ok("changeLabels", undefined),
        push: async () => ok("push", undefined),
        open: async ({ title }) =>
            ok("open", { number: 7, url: "https://github.com/o/r/pull/7", title }),
        edit: async () => ok("edit", undefined),
        comment: async () => ok("comment", undefined),
        commentAttached: async () => ok("commentAttached", undefined),
        checkAttach: async () => ok("checkAttach", undefined),
        commentRecords: async () => ok("commentRecords", []),
        ownerPlan: async () => ok("ownerPlan", { owner: "o", plan: null }),
        threads: async () => ok("threads", []),
        pendingReview: async () => ok("pendingReview", null),
        review: async () =>
            ok("review", { id: "R_1", url: "https://github.com/o/r/pull/7#pullrequestreview-1" }),
        reply: async () => ok("reply", undefined),
        resolve: async () => ok("resolve", undefined),
        unresolve: async () => ok("unresolve", undefined),
        state: async () =>
            ok("state", {
                state: "OPEN" as const,
                mergeStateStatus: "CLEAN",
                draft: false,
                mergeQueue: false,
                base: "main",
                head: { sha: "0ddba11", committedAt: "2026-11-25T09:00:00Z" },
                readyAt: null,
            }),
        ready: async () => ok("ready", undefined),
        merge: async () => ok("merge", undefined),
        checkRuns: async () => ok("checkRuns", []),
        checkSuites: async () => ok("checkSuites", []),
        reviews: async () => ok("reviews", []),
        dismiss: async () => ok("dismiss", undefined),
    };
}

describe("main --pull-request", () => {
    const dir = mkdtempSync(join(tmpdir(), "autonomous-pull-request-"));
    const configPath = join(dir, "config.json");
    writeFileSync(configPath, JSON.stringify(config()));
    afterAll(() => {
        rmSync(dir, { recursive: true, force: true });
    });

    const ATTEMPT = "linear:DOT-121:grill-me:1";
    const TITLE = "feat(autonomous): read GitHub blockers";

    async function pullRequestDependencies(
        options: AttemptOptions = {},
        env: Record<string, string> = {},
    ) {
        const stateDir = state();
        await startAttempt(stateDir, options);
        const log: string[] = [];
        const reader = fakeReader("linear", [workTask("linear", "DOT-121")], log);
        const result = dependencies([], {
            env: { AUTONOMOUS_CONFIG: configPath, AUTONOMOUS_STATE: stateDir, ...env },
            work: () => [reader],
            pullRequests: (directory) => {
                log.push(`port:${directory}`);
                return fakePullRequests(log);
            },
        });
        return { ...result, log };
    }

    it("Pull request opened: runs no step, opens the draft and exits 0", async () => {
        const { d, out, log } = await pullRequestDependencies();
        expect(
            await main(["--apply", "--pull-request", ATTEMPT, "--title", TITLE, "--json"], d),
        ).toBe(0);
        expect(out).toHaveLength(1);
        const report = JSON.parse(out[0]!) as {
            schema: string;
            pullRequest: { url: string; title: string; action: string } | null;
        };
        expect(report.schema).toBe("autonomous.pull-request.v1");
        expect(report.pullRequest).toMatchObject({
            url: "https://github.com/o/r/pull/7",
            title: `${TITLE} (DOT-121)`,
            action: "opened",
        });
        expect(log).toContain("push");
        expect(log).toContain("open");
    });

    it("Pull-request mode without apply: usage error, exit 1", async () => {
        const { d, out, err, log } = await pullRequestDependencies();
        expect(await main(["--pull-request", ATTEMPT], d)).toBe(1);
        expect(out).toEqual([]);
        expect(err.join("\n")).toContain("--pull-request requires --apply");
        expect(log).toEqual([]);
    });

    it("Title without the mode: usage error, exit 1", async () => {
        const { d, err } = await pullRequestDependencies();
        expect(await main(["--apply", "--title", "feat: x"], d)).toBe(1);
        expect(err.join("\n")).toContain("--title requires --pull-request");
    });

    it("Completed attempt: nothing is pushed or opened, exit 3", async () => {
        const { d, log } = await pullRequestDependencies({ status: "completed" });
        expect(await main(["--apply", "--pull-request", ATTEMPT, "--title", TITLE], d)).toBe(3);
        expect(log.filter((call) => call.startsWith("port:"))).toEqual([]);
    });

    it("prints a configuration that cannot be loaded as one autonomous.pull-request.v1 document", async () => {
        const { d, out, err } = await pullRequestDependencies(
            {},
            { AUTONOMOUS_CONFIG: join(dir, "absent.json") },
        );
        expect(await main(["--apply", "--pull-request", ATTEMPT, "--json"], d)).toBe(3);
        expect(err.join("\n")).toContain("configuration file not found");
        expect(out).toHaveLength(1);
        expect(JSON.parse(out[0]!)).toMatchObject({
            schema: "autonomous.pull-request.v1",
            outcome: "not-evaluable",
            pullRequest: null,
        });
    });
});

describe("main --log", () => {
    const dir = mkdtempSync(join(tmpdir(), "autonomous-log-"));
    const configPath = join(dir, "config.json");
    writeFileSync(configPath, JSON.stringify(config()));
    afterAll(() => {
        rmSync(dir, { recursive: true, force: true });
    });

    const ATTEMPT = "linear:DOT-121:grill-me:1";
    const BODY = [
        "### What I did",
        "Grilled the task.",
        "### Decisions",
        "none",
        "### Assumptions",
        "none",
        "### Next stage",
        "See the stage summary.",
    ].join("\n\n");

    function openPullRequest(log: string[]): PullRequests {
        const posted: string[] = [];
        return {
            ...fakePullRequests(log),
            find: async () => {
                log.push("find");
                return Promise.resolve({
                    ok: true,
                    value: { number: 7, url: "https://github.com/o/r/pull/7", title: "t" },
                });
            },
            comment: async (_number, file) => {
                log.push("comment");
                posted.push(readFileSync(file, "utf8"));
                return Promise.resolve({ ok: true, value: undefined });
            },
            commentRecords: async () =>
                Promise.resolve({
                    ok: true,
                    value: posted.map((body) => conversationComment(body)),
                }),
        };
    }

    async function logDependencies(body: string | null, env: Record<string, string> = {}) {
        const stateDir = state();
        const { dir: attempt } = await startAttempt(stateDir);
        if (body !== null) {
            writeFileSync(logbookEntryPath(attempt), body);
        }
        const log: string[] = [];
        const result = dependencies([], {
            env: { AUTONOMOUS_CONFIG: configPath, AUTONOMOUS_STATE: stateDir, ...env },
            trackers: () => trackersWith(fakeDocuments("linear")),
            pullRequests: () => openPullRequest(log),
        });
        return { ...result, log, attempt };
    }

    it("Entry logged: runs no step, publishes, reads back, writes the receipt and exits 0", async () => {
        const { d, out, log, attempt } = await logDependencies(BODY);
        expect(await main(["--apply", "--log", ATTEMPT, "--json"], d)).toBe(0);
        expect(out).toHaveLength(1);
        expect(JSON.parse(out[0]!)).toMatchObject({
            schema: "autonomous.log.v1",
            outcome: "advance",
            entry: "published",
            receipt: logbookReceiptPath(attempt),
        });
        expect(log.filter((call) => call === "comment")).toHaveLength(1);
        expect(existsSync(logbookReceiptPath(attempt))).toBe(true);
    });

    it("Log mode without apply: usage error, exit 1", async () => {
        const { d, out, err, log } = await logDependencies(BODY);
        expect(await main(["--log", ATTEMPT], d)).toBe(1);
        expect(out).toEqual([]);
        expect(err.join("\n")).toContain("--log requires --apply");
        expect(log).toEqual([]);
    });

    it("Body file missing: nothing is published, the report names the file, exit 3", async () => {
        const { d, out, log, attempt } = await logDependencies(null);
        expect(await main(["--apply", "--log", ATTEMPT, "--json"], d)).toBe(3);
        const report = JSON.parse(out[0]!) as { reasons: string[]; receipt: unknown };
        expect(report.reasons.join("\n")).toContain(logbookEntryPath(attempt));
        expect(report.receipt).toBeNull();
        expect(log).not.toContain("comment");
    });

    it("prints a configuration that cannot be loaded as one autonomous.log.v1 document", async () => {
        const { d, out } = await logDependencies(BODY, {
            AUTONOMOUS_CONFIG: join(dir, "absent.json"),
        });
        expect(await main(["--apply", "--log", ATTEMPT, "--json"], d)).toBe(3);
        expect(out).toHaveLength(1);
        expect(JSON.parse(out[0]!)).toMatchObject({
            schema: "autonomous.log.v1",
            outcome: "not-evaluable",
            receipt: null,
        });
    });
});

describe("main --publish", () => {
    const dir = mkdtempSync(join(tmpdir(), "autonomous-publish-"));
    const configPath = join(dir, "config.json");
    writeFileSync(configPath, JSON.stringify(config()));
    afterAll(() => {
        rmSync(dir, { recursive: true, force: true });
    });

    const ATTEMPT = "linear:DOT-121:code-review:1";
    const PR_URL = "https://github.com/o/r/pull/7";
    const BRANCH = "feature/DOT-109-stage-session-manager";

    function threadedPullRequest(log: string[], seeded: readonly ReviewThread[]): PullRequests {
        const threads: ReviewThread[] = structuredClone([...seeded]);
        const done = async <T>(name: string, value: T) => {
            log.push(name);
            return Promise.resolve({ ok: true as const, value });
        };
        return {
            ...fakePullRequests(log),
            find: async () => done("find", { number: 7, url: PR_URL, title: "t" }),
            threads: async () => done("threads", structuredClone(threads)),
            review: async (_number, _body, opened) => {
                for (const { anchor, body } of opened) {
                    const id = `T${threads.length + 1}`;
                    const isLineAnchor = anchor.kind === "line";
                    threads.push({
                        id,
                        path: anchor.path,
                        subjectType: isLineAnchor ? "LINE" : "FILE",
                        line: isLineAnchor ? anchor.line : null,
                        startLine: null,
                        side: isLineAnchor ? anchor.side : null,
                        resolved: false,
                        outdated: false,
                        comments: [
                            {
                                id: `${id}-c`,
                                body,
                                url: `${PR_URL}#${id}`,
                                author: "me",
                                association: "OWNER",
                                isOwn: false,
                                createdAt: "",
                            },
                        ],
                    });
                }
                return done("review", { id: "R1", url: `${PR_URL}#pullrequestreview-1` });
            },
            resolve: async (id) => {
                const found = threads.find((item) => item.id === id);
                if (found !== undefined) {
                    found.resolved = true;
                }
                return done("resolve", undefined);
            },
            reply: async (id, body) => {
                const found = threads.find((item) => item.id === id);
                const at = found?.comments.length ?? 0;
                found?.comments.push({
                    id: `${id}-c${at}`,
                    body,
                    url: "",
                    author: "me",
                    association: "OWNER",
                    isOwn: false,
                    createdAt: "",
                });
                return done("reply", undefined);
            },
        };
    }

    function workspaceGit(ahead: number) {
        return async (args: string[]): Promise<ExecResult> => {
            const listing = `openspec/changes/${REVIEWED_CHANGE}/proposal.md\n`;
            const answers: Record<string, string> = {
                fetch: "",
                "rev-parse": "0ddba11\n",
                "rev-list": `${ahead}\n`,
                log: "f00dfee\n",
                "merge-base": "5ca1ab1e\n",
                "ls-tree": "", // a wrap-up's change, read with no tasks.md
                diff: args.includes("--name-only") ? listing : DIFF,
            };
            const stdout = answers[args[2] ?? ""];
            return Promise.resolve(
                stdout === undefined
                    ? { ok: false, error: `git ${args[2]} was not expected` }
                    : { ok: true, stdout },
            );
        };
    }

    interface PublishSetup {
        stage?: "code-review" | "external-review" | "wrap-up" | "verify";
        record?: string | null;
        threads?: ReviewThread[]; // already on the pull request
        ahead?: number;
        env?: Record<string, string>;
        trackers?: Trackers;
    }

    async function publishDependencies(options: PublishSetup = {}) {
        const stateDir = state();
        const { dir: attempt } = await startAttempt(stateDir, {
            stage: options.stage ?? "code-review",
        });
        const findings = options.record === undefined ? recordText([finding()]) : options.record;
        if (findings !== null) {
            writeFileSync(join(attempt, FINDINGS_FILE), findings);
        }
        // A walkthrough draft, so the walkthrough stops at Plannotator.
        mkdirSync(join(attempt, "review"));
        writeFileSync(
            join(attempt, "review", "walkthrough.json"),
            JSON.stringify({ title: "Fix the login", intent: "Stop the loop.", sections: [] }),
        );
        const log: string[] = [];
        const result = dependencies([fakeStep("advance")], {
            env: { AUTONOMOUS_CONFIG: configPath, AUTONOMOUS_STATE: stateDir, ...options.env },
            trackers: () => options.trackers ?? trackers([], {}),
            pullRequests: () => threadedPullRequest(log, options.threads ?? []),
            git: workspaceGit(options.ahead ?? 0),
            plannotatorIn: () => async () =>
                Promise.resolve({ ok: false, error: "plannotator CLI not found on PATH" }),
        });
        return { ...result, log, attempt };
    }

    const posted = (log: readonly string[]) =>
        log.filter((call) => ["review", "reply", "resolve", "unresolve"].includes(call));

    it("Published: runs no step, posts and reads back the threads, writes the receipt and exits 0", async () => {
        const { d, out, log, attempt } = await publishDependencies();
        expect(await main(["--apply", "--publish", ATTEMPT], d)).toBe(0);
        expect(out).toHaveLength(1);
        expect(out[0]).toContain("autonomous publish");
        expect(out[0]).not.toContain("[fake]");
        expect(posted(log)).toEqual(["review", "resolve"]);
        expect(existsSync(join(attempt, PUBLISH_RECEIPT_FILE))).toBe(true);
    });

    const EXTERNAL = "linear:DOT-121:external-review:1";
    const WRAP_UP = "linear:DOT-121:wrap-up:1";

    it("Wrap-up decided in the session: publish mode reads the task's autonomy from the trackers and publishes", async () => {
        const entry = carried(
            { option: "dismiss", source: "session" },
            {
                id: "h1",
                thread: "H1",
                reporters: [{ reviewer: "human", ids: [] }],
                destination: "fix",
                refutation: { outcome: "refuted", reproduction: null },
                reason: "The reviewer agreed the loop is bounded.",
            },
        );
        const human: ReviewThread = {
            ...botThread,
            id: "H1",
            comments: botThread.comments.map((item) => ({
                ...item,
                author: "reviewer",
                isOwn: false,
                association: "MEMBER",
            })),
        };
        const { d, out } = await publishDependencies({
            stage: "wrap-up",
            record: recordText([entry], { attempt: WRAP_UP }),
            threads: [human],
            trackers: trackers([], { linear: [task("linear", "DOT-121", ["autonomous", "HITL"])] }),
        });
        const code = await main(["--apply", "--publish", WRAP_UP, "--json"], d);
        expect(code).toBe(0);
        expect(JSON.parse(out[0] ?? "{}")).toMatchObject({ outcome: "advance" });
    });

    // A CodeRabbit thread, its first comment the bot's as GraphQL names it.
    const botThread: ReviewThread = {
        id: "B1",
        path: "src/retry.ts",
        subjectType: "LINE",
        line: 12,
        startLine: null,
        side: "RIGHT",
        resolved: false,
        outdated: false,
        comments: [
            {
                id: "B1-c0",
                body: "The loop never stops.",
                url: `${PR_URL}#B1`,
                author: "coderabbitai",
                isOwn: false,
                createdAt: "",
            },
        ],
    };

    it("External review attempt published: runs no step, posts and reads back the replies, writes the receipt and exits 0", async () => {
        const entry = finding({ reporters: [{ reviewer: "coderabbit", ids: [] }], thread: "B1" });
        const { d, out, log, attempt } = await publishDependencies({
            stage: "external-review",
            record: recordText([entry], { attempt: EXTERNAL }),
            threads: [botThread],
        });
        expect(await main(["--apply", "--publish", EXTERNAL], d)).toBe(0);
        expect(out[0]).toContain("autonomous publish");
        expect(out[0]).not.toContain("[fake]");
        expect(posted(log)).toEqual(["reply"]);
        expect(existsSync(join(attempt, PUBLISH_RECEIPT_FILE))).toBe(true);
    });

    it("External review that links a stranger's thread: nothing is posted, the report names both, exit 3", async () => {
        const first = botThread.comments.map((item) => ({ ...item, author: "mallory" }));
        const entry = finding({ reporters: [{ reviewer: "human", ids: [] }], thread: "B1" });
        const { d, out, log } = await publishDependencies({
            stage: "external-review",
            record: recordText([entry], { attempt: EXTERNAL }),
            threads: [{ ...botThread, comments: first }],
        });
        expect(await main(["--apply", "--publish", EXTERNAL, "--json"], d)).toBe(3);
        const report = JSON.parse(out[0]!) as { reasons: string[] };
        expect(report.reasons.join("\n")).toContain(
            `$.entries[f1] links the thread ${PR_URL}#B1 of an author who is not trusted`,
        );
        expect(posted(log)).toEqual([]);
    });

    it("External review attempt: publish mode does not refuse it for its stage", async () => {
        const { d, out, attempt } = await publishDependencies({
            stage: "external-review",
            record: recordText([], { attempt: EXTERNAL }),
        });
        expect(await main(["--apply", "--publish", EXTERNAL, "--json"], d)).toBe(0);
        const report = JSON.parse(out[0]!) as { reasons: string[] };
        expect(report.reasons).toEqual([]);
        expect(existsSync(join(attempt, PUBLISH_RECEIPT_FILE))).toBe(true);
    });

    it("Publish without apply: prints usage and exits 1", async () => {
        const { d, out, err, log } = await publishDependencies();
        expect(await main(["--publish", ATTEMPT], d)).toBe(1);
        expect(out).toEqual([]);
        expect(err.join("\n")).toContain("--publish requires --apply");
        expect(log).toEqual([]);
    });

    it("Verification attempt: nothing is posted and the run exits 3", async () => {
        const { d, out, log } = await publishDependencies({ stage: "verify" });
        const id = "linear:DOT-121:verify:1";
        expect(await main(["--apply", "--publish", id, "--json"], d)).toBe(3);
        const report = JSON.parse(out[0]!) as { reasons: string[] };
        expect(report.reasons.join("\n")).toContain("belongs to the verify stage");
        expect(posted(log)).toEqual([]);
    });

    it("Record missing: nothing is posted, the report names the file, exit 3", async () => {
        const { d, out, log, attempt } = await publishDependencies({ record: null });
        expect(await main(["--apply", "--publish", ATTEMPT, "--json"], d)).toBe(3);
        const report = JSON.parse(out[0]!) as { reasons: string[] };
        expect(report.reasons).toEqual([`${join(attempt, FINDINGS_FILE)} is missing`]);
        expect(posted(log)).toEqual([]);
    });

    it("Fix not pushed: nothing is posted, the report names the unpushed commit, exit 3", async () => {
        const { d, out, log } = await publishDependencies({ ahead: 1 });
        expect(await main(["--apply", "--publish", ATTEMPT, "--json"], d)).toBe(3);
        const report = JSON.parse(out[0]!) as { reasons: string[] };
        expect(report.reasons).toEqual([
            `the branch ${BRANCH} has 1 commit origin/${BRANCH} lacks: f00dfee`,
        ]);
        expect(posted(log)).toEqual([]);
    });

    it("refuses an unknown attempt with exit 3", async () => {
        const { d, out, log } = await publishDependencies();
        const id = "linear:DOT-999:code-review:1";
        expect(await main(["--apply", "--publish", id, "--json"], d)).toBe(3);
        const report = JSON.parse(out[0]!) as { reasons: string[] };
        expect(report.reasons.join("\n")).toContain(`unknown attempt ${id}`);
        expect(log).toEqual([]);
    });

    it("Publish JSON report: one autonomous.publish.v1 document; the walkthrough says Plannotator is not available", async () => {
        const { d, out, attempt } = await publishDependencies();
        expect(await main(["--apply", "--publish", ATTEMPT, "--json"], d)).toBe(0);
        expect(out).toHaveLength(1);
        const report = JSON.parse(out[0]!) as {
            walkthrough: { outcome: string; reason: string };
        };
        expect(report).toMatchObject({
            schema: "autonomous.publish.v1",
            startedAt: NOW.toISOString(),
            outcome: "advance",
            attempt: ATTEMPT,
            task: { source: "linear", id: "DOT-121", title: "Fix the login" },
            pullRequest: { number: 7, url: PR_URL },
            threads: {
                opened: [{ finding: "f1", url: `${PR_URL}#T1` }],
                answered: [],
                resolved: [{ finding: "f1", url: `${PR_URL}#T1` }],
                unresolved: [],
            },
            matches: [],
            reviews: [{ round: 1, url: `${PR_URL}#pullrequestreview-1` }],
            reasons: [],
            receipt: join(attempt, PUBLISH_RECEIPT_FILE),
        });
        expect(report.walkthrough.outcome).toBe("none");
        expect(report.walkthrough.reason).toContain("Plannotator is not available");
    });

    it("prints a configuration that cannot be loaded as one autonomous.publish.v1 document", async () => {
        const { d, out } = await publishDependencies({
            env: { AUTONOMOUS_CONFIG: join(dir, "absent.json") },
        });
        expect(await main(["--apply", "--publish", ATTEMPT, "--json"], d)).toBe(3);
        expect(out).toHaveLength(1);
        expect(JSON.parse(out[0]!)).toMatchObject({
            schema: "autonomous.publish.v1",
            outcome: "not-evaluable",
            receipt: null,
        });
    });
});

describe("main --qa-comment", () => {
    const dir = mkdtempSync(join(tmpdir(), "autonomous-qa-comment-"));
    const configPath = join(dir, "config.json");
    writeFileSync(configPath, JSON.stringify(config()));
    afterAll(() => {
        rmSync(dir, { recursive: true, force: true });
    });

    const ATTEMPT = "linear:DOT-121:qa:1";

    async function qaDependencies(stage: "qa" | "verify" = "qa", env: Record<string, string> = {}) {
        const stateDir = state();
        const { dir: attempt } = await startAttempt(stateDir, { stage });
        writeQaFiles(attempt, THREE, THREE_FILES);
        const log: string[] = [];
        const port = fakeQaPort(log, {});
        const result = dependencies([fakeStep("advance")], {
            env: { AUTONOMOUS_CONFIG: configPath, AUTONOMOUS_STATE: stateDir, ...env },
            pullRequests: () => port,
            git: pushedGit([]),
        });
        return { ...result, log, attempt };
    }

    const posted = (log: readonly string[]) =>
        log.filter((call) => call.startsWith("commentAttached"));

    it("QA comment published: runs no step, publishes and reads back, writes the receipt and exits 0", async () => {
        const { d, out, log, attempt } = await qaDependencies();
        expect(await main(["--apply", "--qa-comment", ATTEMPT], d)).toBe(0);
        expect(out).toHaveLength(1);
        expect(out[0]).toContain("autonomous qa-comment");
        expect(out[0]).not.toContain("[fake]");
        expect(posted(log)).toEqual(["commentAttached 3"]);
        expect(existsSync(join(attempt, QA_RECEIPT_FILE))).toBe(true);
    });

    it("QA comment already published: posts nothing, the receipt is there and exits 0", async () => {
        const { d, log, attempt } = await qaDependencies();
        expect(await main(["--apply", "--qa-comment", ATTEMPT], d)).toBe(0);
        expect(await main(["--apply", "--qa-comment", ATTEMPT], d)).toBe(0);
        expect(posted(log)).toHaveLength(1);
        expect(existsSync(join(attempt, QA_RECEIPT_FILE))).toBe(true);
    });

    it("QA comment mode without apply: usage error, exit 1", async () => {
        const { d, out, err, log } = await qaDependencies();
        expect(await main(["--qa-comment", ATTEMPT], d)).toBe(1);
        expect(out).toEqual([]);
        expect(err.join("\n")).toContain("--qa-comment requires --apply");
        expect(log).toEqual([]);
    });

    it("Combined with another mode: usage error, exit 1", async () => {
        const { d, log } = await qaDependencies();
        const argv = ["--apply", "--qa-comment", ATTEMPT, "--publish", ATTEMPT];
        expect(await main(argv, d)).toBe(1);
        expect(log).toEqual([]);
    });

    it("Malformed attempt id: usage error, exit 1", async () => {
        const { d, err } = await qaDependencies();
        expect(await main(["--apply", "--qa-comment", "DOT-121"], d)).toBe(1);
        expect(err.join("\n")).toContain("--qa-comment DOT-121 must be an attempt id");
    });

    it("QA comment JSON report: one autonomous.qa-comment.v1 document with the comment, the commit and the receipt", async () => {
        const { d, out, attempt } = await qaDependencies();
        expect(await main(["--apply", "--qa-comment", ATTEMPT, "--json"], d)).toBe(0);
        expect(out).toHaveLength(1);
        expect(JSON.parse(out[0]!)).toMatchObject({
            schema: "autonomous.qa-comment.v1",
            outcome: "advance",
            attempt: ATTEMPT,
            task: { source: "linear", id: "DOT-121" },
            pullRequest: { number: 7, url: QA_PR_URL },
            comment: `${QA_PR_URL}#issuecomment-1`,
            write: "published",
            commit: "abc1234",
            attachments: Object.keys(THREE_FILES),
            receipt: join(attempt, QA_RECEIPT_FILE),
        });
    });

    it("Refused attempt: a verify attempt's JSON names the stage, a null comment and no receipt, exit 3", async () => {
        const { d, out, log } = await qaDependencies("verify");
        const id = "linear:DOT-121:verify:1";
        expect(await main(["--apply", "--qa-comment", id, "--json"], d)).toBe(3);
        const report = JSON.parse(out[0]!) as Record<string, unknown>;
        expect(report).toMatchObject({ schema: "autonomous.qa-comment.v1", comment: null });
        expect(report.receipt).toBeNull();
        expect(String(report.reasons)).toContain("belongs to the verify stage");
        expect(posted(log)).toEqual([]);
    });

    it("prints a configuration that cannot be loaded as one autonomous.qa-comment.v1 document", async () => {
        const { d, out } = await qaDependencies("qa", {
            AUTONOMOUS_CONFIG: join(dir, "absent.json"),
        });
        expect(await main(["--apply", "--qa-comment", ATTEMPT, "--json"], d)).toBe(3);
        expect(out).toHaveLength(1);
        expect(JSON.parse(out[0]!)).toMatchObject({
            schema: "autonomous.qa-comment.v1",
            outcome: "not-evaluable",
            receipt: null,
        });
    });
});

describe("main --return and --close", () => {
    const dir = mkdtempSync(join(tmpdir(), "autonomous-return-close-"));
    const configPath = join(dir, "config.json");
    writeFileSync(configPath, JSON.stringify(config()));
    afterAll(() => {
        rmSync(dir, { recursive: true, force: true });
    });

    const ATTEMPT = "linear:DOT-121:implement:1";
    const CLOSE = ["--close", ATTEMPT, "--as", "cancelled", "--reason", "no longer needed"];

    function modeDependencies(env: Record<string, string> = {}) {
        return dependencies([fakeStep("advance")], {
            env: { AUTONOMOUS_CONFIG: configPath, AUTONOMOUS_STATE: state(), ...env },
        });
    }

    const absent = { AUTONOMOUS_CONFIG: join(dir, "absent.json") };

    it("prints a configuration that cannot be loaded as one autonomous.return.v1 document", async () => {
        const { d, out } = modeDependencies(absent);
        expect(await main(["--apply", "--return", ATTEMPT, "--json"], d)).toBe(3);
        expect(out).toHaveLength(1);
        expect(JSON.parse(out[0]!)).toMatchObject({
            schema: "autonomous.return.v1",
            outcome: "not-evaluable",
        });
    });

    it("prints a configuration that cannot be loaded as one autonomous.close.v1 document", async () => {
        const { d, out } = modeDependencies(absent);
        expect(await main(["--apply", ...CLOSE, "--json"], d)).toBe(3);
        expect(out).toHaveLength(1);
        expect(JSON.parse(out[0]!)).toMatchObject({
            schema: "autonomous.close.v1",
            outcome: "not-evaluable",
        });
    });

    it("Returned to the grill: the open pull request shows grill-me and not proposal", async () => {
        const id = "linear:DOT-121:proposal:1";
        const stateDir = state();
        await writeRecord(
            stateDir,
            record({
                id,
                stage: "proposal",
                task: { source: "linear", id: "DOT-121", title: "Returned task" },
            }),
        );
        await writeJsonAtomic(receiptPath(attemptDir(stateDir, id)), { schema: "x" });
        const { d } = modeDependencies({ AUTONOMOUS_STATE: stateDir });
        const listed = task("linear", "DOT-121", ["personal", "AFK", "proposal"]);
        const fakes = trackers([], { linear: [listed] });
        const labels = fakeLabels({ carries: ["AFK", "proposal"] });
        d.trackers = (): typeof fakes => fakes;
        d.pullRequests = (): PullRequests => ({
            ...fakePullRequests([]),
            find: async (): ReturnType<PullRequests["find"]> =>
                Promise.resolve({
                    ok: true,
                    value: { number: 7, url: "https://github.com/o/r/pull/7", title: "t" },
                }),
            ...labelOperations(labels),
        });

        expect(await main(["--apply", "--return", id], d)).toBe(0);
        expect(labels.carries).toContain("grill-me");
        expect(labels.carries).not.toContain("proposal");
    });

    it("Return mode without apply: usage error, exit 1", async () => {
        const { d, out, err } = modeDependencies();
        expect(await main(["--return", ATTEMPT], d)).toBe(1);
        expect(out).toEqual([]);
        expect(err.join("\n")).toContain("--return requires --apply");
    });

    it("Close mode without --as: usage error, exit 1", async () => {
        const { d, out, err } = modeDependencies();
        const argv = ["--apply", "--close", ATTEMPT, "--reason", "no longer needed"];
        expect(await main(argv, d)).toBe(1);
        expect(out).toEqual([]);
        expect(err.join("\n")).toContain("--close requires --as done|cancelled");
    });
});

describe("main stage-session wiring", () => {
    it("runs reconcile before the quota gate and keeps its result when the gate waits", async () => {
        const log: string[] = [];
        const steps = [
            named("reconcile", "advance", log, { attempts: [] }),
            named("quota-gate", "wait", log),
            named("label-triage", "advance", log),
        ];
        const { d, out } = dependencies(steps);
        expect(await main(["--json"], d)).toBe(2);
        expect(log).toEqual(["reconcile", "quota-gate"]);
        const report = JSON.parse(out[0]!) as {
            outcome: string;
            steps: { step: string; outcome: string; data: unknown }[];
        };
        expect(report.outcome).toBe("wait");
        expect(report.steps.map((s) => [s.step, s.outcome, s.data])).toEqual([
            ["reconcile", "advance", { attempts: [] }],
            ["quota-gate", "wait", null],
        ]);
    });

    it("runs exactly reconcile, quota-gate and launch with --task", async () => {
        const log: string[] = [];
        const { d, out } = dependencies(FIVE.map((id) => named(id, "advance", log)));
        expect(await main(["--task", "linear:DOT-109", "--json"], d)).toBe(0);
        expect(log).toEqual(["reconcile", "quota-gate", "launch"]);
        const report = JSON.parse(out[0]!) as { steps: { step: string }[] };
        expect(report.steps.map((s) => s.step)).toEqual(["reconcile", "quota-gate", "launch"]);
    });

    it("runs every step without --task", async () => {
        const log: string[] = [];
        const { d } = dependencies(FIVE.map((id) => named(id, "advance", log)));
        expect(await main([], d)).toBe(0);
        expect(log).toEqual(FIVE);
    });

    it("carries both new steps' data in the --json report", async () => {
        const log: string[] = [];
        const reconciled = { attempts: [], retained: [], cleanups: [], needsHuman: [], errors: [] };
        const launched = { task: { source: "linear", id: "DOT-109", title: "T" }, stage: "test" };
        const steps = [
            named("reconcile", "advance", log, reconciled),
            named("launch", "advance", log, launched),
        ];
        const { d, out } = dependencies(steps);
        expect(await main(["--json"], d)).toBe(0);
        const report = JSON.parse(out[0]!) as { steps: { step: string; data: unknown }[] };
        expect(report.steps.map((s) => [s.step, s.data])).toEqual([
            ["reconcile", reconciled],
            ["launch", launched],
        ]);
    });

    it("is not-evaluable without running a step when another run holds the lock for 5 minutes", async () => {
        const log: string[] = [];
        const { dir, error } = heldLock();
        const time = ticking();
        const { d, out } = dependencies(
            FIVE.map((id) => named(id, "advance", log)),
            {
                env: { AUTONOMOUS_STATE: dir },
                ...time,
            },
        );
        expect(await main([], d)).toBe(3);
        expect(time.elapsed()).toBe(5 * MINUTE_MS);
        expect(log).toEqual([]);
        expect(out).toEqual([
            `autonomous run — started ${NOW.toISOString()}\noutcome: not-evaluable\n\nlock: ${error}`,
        ]);
        expect(existsSync(join(dir, "run.lock"))).toBe(true);
    });

    it("prints the held lock in one autonomous.run.v2 JSON document with --json", async () => {
        const log: string[] = [];
        const { dir, error } = heldLock();
        const { d, out } = dependencies([named("reconcile", "advance", log)], {
            env: { AUTONOMOUS_STATE: dir },
            ...ticking(),
        });
        expect(await main(["--json"], d)).toBe(3);
        expect(log).toEqual([]);
        expect(out).toHaveLength(1);
        expect(JSON.parse(out[0]!)).toEqual({
            schema: "autonomous.run.v2",
            startedAt: NOW.toISOString(),
            steps: [],
            outcome: "not-evaluable",
            lock: { error },
            update: null,
        });
    });

    it.each<[string, Step]>([
        ["after the steps ran", named("reconcile", "advance", [])],
        [
            "when a step throws",
            { id: "broken", run: async () => Promise.reject(new Error("boom")), render: () => "" },
        ],
    ])("releases the lock %s", async (_, step) => {
        const dir = state();
        const { d } = dependencies([step], { env: { AUTONOMOUS_STATE: dir } });
        await main([], d);
        expect(existsSync(join(dir, "run.lock"))).toBe(false);
    });
});

describe("main: the wait for the run lock", () => {
    // Runs `argv` against a lock that another run frees after `freedMs`, and collects who held the
    // lock at each step and each `claude` call, and the present each step saw. The step stops a loop.
    async function waited(argv: string[], freedMs: number) {
        const { dir } = heldLock();
        const controller = new AbortController();
        const holders = new Set<string | undefined>();
        const present: Date[] = [];
        const step: Step = {
            id: "reconcile",
            run: async (ctx) => {
                holders.add(holderOf(dir));
                present.push(ctx.now);
                controller.abort("received SIGTERM");
                return Promise.resolve({
                    step: "reconcile",
                    tier: "code",
                    outcome: "advance",
                    reasons: [],
                    data: null,
                });
            },
            render: () => "[reconcile]",
        };
        const time = ticking((elapsed) => {
            if (elapsed === freedMs) {
                rmSync(join(dir, "run.lock"));
            }
        });
        const { d, out } = dependencies([step], {
            env: { AUTONOMOUS_STATE: dir },
            ...time,
            stopSignal: () => controller.signal,
            claude: async (args) => {
                holders.add(holderOf(dir));
                return currentClaude(args);
            },
        });
        const code = await main(argv, d);
        return { code, out, holders, present, elapsed: time.elapsed() };
    }

    it.each([
        ["a dry run", [], "a run started by hand"],
        ["a run by hand", ["--apply"], "a run started by hand"],
        [
            "a run by hand of one task",
            ["--apply", "--task", "linear:DOT-120"],
            "a run started by hand",
        ],
        ["the dry iteration of the loop", ["--loop"], "a run started by hand"],
        ["an iteration of the loop", ["--loop", "--apply"], "the loop"],
        [
            "an iteration of a task loop",
            ["--loop", "--apply", "--task", "linear:DOT-120"],
            "the task loop of linear:DOT-120",
        ],
    ])("%s goes on once the lock is released, and names itself in it", async (_, argv, holder) => {
        const run = await waited(argv, 3 * MINUTE_MS);
        expect(run.code).toBe(0);
        expect(run.present).toHaveLength(1);
        expect(run.elapsed).toBe(3 * MINUTE_MS);
        expect([...run.holders]).toEqual([holder]);
    });

    it("the update check mode goes on once the lock is released, and names itself in it", async () => {
        const run = await waited(["--update-check", "--apply"], 7 * MINUTE_MS);
        expect(run.code).toBe(0);
        expect(run.elapsed).toBe(7 * MINUTE_MS);
        expect([...run.holders]).toEqual(["an update check"]);
    });

    it("reports the run's start, and gives the steps the time the lock was taken", async () => {
        const run = await waited(["--json"], 4 * MINUTE_MS);
        expect(JSON.parse(run.out[0]!)).toMatchObject({ startedAt: NOW.toISOString() });
        expect(run.present).toEqual([new Date(NOW.getTime() + 4 * MINUTE_MS)]);
    });

    it("reclaims the lock of a holder that dies during the wait", async () => {
        const { dir } = heldLock();
        const log: string[] = [];
        const time = ticking((elapsed) => {
            if (elapsed === 2 * MINUTE_MS) {
                vi.spyOn(process, "kill").mockImplementation(() => {
                    throw Object.assign(new Error("no such process"), { code: "ESRCH" });
                });
            }
        });
        const { d } = dependencies([named("reconcile", "advance", log)], {
            env: { AUTONOMOUS_STATE: dir },
            ...time,
        });
        try {
            expect(await main([], d)).toBe(0);
        } finally {
            vi.restoreAllMocks();
        }
        expect(log).toEqual(["reconcile"]);
        expect(time.elapsed()).toBe(2 * MINUTE_MS);
    });

    // The default `wait` rejects, so a wait would fail these runs.
    it.each([
        ["a run", ["--apply"], 3, "lock: "],
        ["the update check mode", ["--update-check", "--apply"], 0, "update check skipped: "],
    ])(
        "reports a state directory that cannot be written at once: %s",
        async (_, argv, code, told) => {
            const file = join(state(), "file");
            writeFileSync(file, "");
            const dir = join(file, "state");
            const log: string[] = [];
            const { d, out } = dependencies([named("reconcile", "advance", log)], {
                env: { AUTONOMOUS_STATE: dir },
            });
            expect(await main(argv, d)).toBe(code);
            expect(log).toEqual([]);
            expect(out[0]).toContain(`${told}cannot take ${join(dir, "run.lock")}: ENOTDIR`);
        },
    );
});

describe("main gives the steps the Codex teammates I/O", () => {
    function probe(seen: (TeammatesIo | undefined)[]): Step {
        return {
            id: "probe",
            run: async (ctx) => {
                seen.push(ctx.io.teammates);
                return Promise.resolve({
                    step: "probe",
                    tier: "code",
                    outcome: "advance",
                    reasons: [],
                    data: {},
                });
            },
            render: () => "",
        };
    }

    it("builds it over the openusage dependency and the run's environment", async () => {
        const seen: (TeammatesIo | undefined)[] = [];
        const openusage = fakeExec(CAPACITY);
        const { d } = dependencies([probe(seen)], { openusage, env: { PATH: "/probe/bin" } });
        expect(await main([], d)).toBe(0);
        expect(seen).toHaveLength(1);
        expect(seen[0]?.openusage).toBe(openusage);
        expect(seen[0]?.env["PATH"]).toBe("/probe/bin");
    });

    it("leaves it out without the openusage dependency", async () => {
        const seen: (TeammatesIo | undefined)[] = [];
        const { d } = dependencies([probe(seen)]);
        expect(await main([], d)).toBe(0);
        expect(seen).toEqual([undefined]);
    });
});

describe("main --discard", () => {
    const dir = mkdtempSync(join(tmpdir(), "autonomous-discard-"));
    const configPath = join(dir, "config.json");
    writeFileSync(configPath, JSON.stringify(config()));
    afterAll(() => {
        rmSync(dir, { recursive: true, force: true });
    });

    const ATTEMPT = "linear:DOT-109:test:1";
    const gone = {
        state: "gone",
        status: "not found",
        busy: false,
        needsHuman: false,
        agentSessionId: null,
    } as const;

    // A state directory holding the started attempt, and fakes that discard it:
    // its session is gone and DOT-109 carries `taken`.
    async function discardDependencies(
        env: Record<string, string> = {},
        overrides: Partial<MainDependencies> = {},
    ) {
        const log: string[] = [];
        const calls: string[] = [];
        const attempts = state();
        await writeRecord(attempts, record());
        const sessions = fakeSessions({
            observe: async () => Promise.resolve({ ok: true, value: gone }),
        });
        const result = dependencies(
            FIVE.map((id) => named(id, "advance", log)),
            {
                env: { AUTONOMOUS_CONFIG: configPath, AUTONOMOUS_STATE: attempts, ...env },
                sessions: () => resolverOf(sessions),
                workspace: () => fakeWorkspace({}),
                trackers: () =>
                    trackers(calls, { linear: [task("linear", "DOT-109", ["work", "taken"])] }),
                ...overrides,
            },
        );
        const stored = () => readFileSync(recordPath(attemptDir(attempts, ATTEMPT)), "utf8");
        return { ...result, log, calls, sessions, stored };
    }

    const argv = (...extra: string[]) => ["--apply", "--discard", ATTEMPT, ...extra];

    it("discards the attempt without running a step and exits 0", async () => {
        const { d, out, err, log, calls, stored } = await discardDependencies();
        expect(await main(argv(), d)).toBe(0);
        expect(log).toEqual([]);
        expect(err).toEqual([]);
        expect(calls).toContain("linear:removeLabel:DOT-109:taken");
        expect(JSON.parse(stored())).toMatchObject({ state: "discarded" });
        expect(out).toHaveLength(1);
        expect(out[0]).toContain(`autonomous discard — started ${NOW.toISOString()}`);
        expect(out[0]).toContain("outcome: advance");
    });

    it("prints one autonomous.discard.v1 JSON document with --json", async () => {
        const { d, out } = await discardDependencies();
        expect(await main(argv("--json"), d)).toBe(0);
        expect(out).toHaveLength(1);
        expect(JSON.parse(out[0]!)).toMatchObject({
            schema: "autonomous.discard.v1",
            startedAt: NOW.toISOString(),
            outcome: "advance",
            attempt: ATTEMPT,
            task: { source: "linear", id: "DOT-109" },
            removed: { session: false, taken: true, workspace: false },
        });
    });

    it("exits 3 when the attempt cannot be discarded", async () => {
        const { d, out, log } = await discardDependencies();
        expect(await main(["--apply", "--discard", "linear:DOT-109:test:2", "--json"], d)).toBe(3);
        expect(log).toEqual([]);
        expect(JSON.parse(out[0]!)).toMatchObject({
            schema: "autonomous.discard.v1",
            outcome: "not-evaluable",
            reasons: ["attempt linear:DOT-109:test:2 not found"],
        });
    });

    it("exits 3 and changes nothing when another run holds the lock for 5 minutes", async () => {
        const { dir: held, error } = heldLock();
        const time = ticking();
        const { d, out, log, calls, sessions } = await discardDependencies(
            { AUTONOMOUS_STATE: held },
            time,
        );
        expect(await main(argv("--json"), d)).toBe(3);
        expect(time.elapsed()).toBe(5 * MINUTE_MS);
        expect(log).toEqual([]);
        expect(calls).toEqual([]);
        expect(sessions.calls).toEqual([]);
        expect(JSON.parse(out[0]!)).toEqual({
            schema: "autonomous.discard.v1",
            startedAt: NOW.toISOString(),
            outcome: "not-evaluable",
            attempt: null,
            task: null,
            found: [],
            removed: { session: false, taken: false, workspace: false },
            reasons: [error],
            notes: [],
        });
    });

    it("leaves the record alone when the lock is held", async () => {
        const { dir: held } = heldLock();
        const { d, stored } = await discardDependencies({ AUTONOMOUS_STATE: held }, ticking());
        const before = stored();
        expect(await main(argv(), d)).toBe(3);
        expect(stored()).toBe(before);
    });

    it("discards once the lock is released within 5 minutes, and names itself in it", async () => {
        const { dir: held } = heldLock();
        await writeRecord(held, record());
        const holders: (string | undefined)[] = [];
        const sessions = fakeSessions({
            observe: async () => {
                holders.push(holderOf(held));
                return Promise.resolve({ ok: true, value: gone });
            },
        });
        const time = ticking((elapsed) => {
            if (elapsed === 3 * MINUTE_MS) {
                rmSync(join(held, "run.lock"));
            }
        });
        const { d, out } = await discardDependencies(
            { AUTONOMOUS_STATE: held },
            { ...time, sessions: () => resolverOf(sessions) },
        );
        expect(await main(argv("--json"), d)).toBe(0);
        expect(holders).toEqual(["a discard"]);
        expect(JSON.parse(out[0]!)).toMatchObject({
            startedAt: NOW.toISOString(),
            outcome: "advance",
        });
        const at = new Date(NOW.getTime() + 3 * MINUTE_MS).toISOString();
        const stored = readFileSync(recordPath(attemptDir(held, ATTEMPT)), "utf8");
        expect(JSON.parse(stored)).toMatchObject({ state: "discarded", taken: { removed: at } });
    });

    it("releases the lock once the discard is done", async () => {
        const { d } = await discardDependencies();
        await main(argv(), d);
        expect(existsSync(join(d.env.AUTONOMOUS_STATE ?? "", "run.lock"))).toBe(false);
    });

    it("prints the configuration error and one JSON document holding it", async () => {
        const missing = join(dir, "absent.json");
        const error = `configuration file not found at ${missing}; create it from the example at ${EXAMPLE_PATH}`;
        const { d, out, err, log } = await discardDependencies({ AUTONOMOUS_CONFIG: missing });
        expect(await main(argv("--json"), d)).toBe(3);
        expect(log).toEqual([]);
        expect(err).toEqual([error]);
        expect(out).toHaveLength(1);
        expect(JSON.parse(out[0]!)).toMatchObject({
            schema: "autonomous.discard.v1",
            outcome: "not-evaluable",
            config: { path: missing, error },
        });
    });

    it("shows the defaulted keys in the text and the JSON, and neither for a full config", async () => {
        const bare = join(dir, "bare.json");
        writeFileSync(
            bare,
            JSON.stringify({
                ...config(),
                sessions: undefined,
                workspace: undefined,
                naming: undefined,
                runner: undefined,
            }),
        );
        const defaulted = [
            "sessions.tool",
            "sessions.manager",
            "sessions.profile",
            "sessions.binary",
            "runner.grills",
            "runner.parallel",
            "runner.intervalMinutes",
        ];

        const text = await discardDependencies({ AUTONOMOUS_CONFIG: bare });
        await main(argv(), text.d);
        expect(text.out[0]!.split("\n").slice(0, 3)).toEqual([
            `autonomous discard — started ${NOW.toISOString()}`,
            "outcome: advance",
            expect.stringMatching(
                /^defaults: sessions\.tool, sessions\.manager, sessions\.profile, sessions\.binary/,
            ),
        ]);

        const json = await discardDependencies({ AUTONOMOUS_CONFIG: bare });
        await main(argv("--json"), json.d);
        expect(
            (JSON.parse(json.out[0]!) as { config: { defaulted: string[] } }).config.defaulted,
        ).toEqual(expect.arrayContaining(defaulted));

        const full = await discardDependencies();
        await main(argv("--json"), full.d);
        expect(JSON.parse(full.out[0]!)).not.toHaveProperty("config");
        const fullText = await discardDependencies();
        await main(argv(), fullText.d);
        expect(fullText.out[0]).not.toContain("defaults:");
    });
});

describe("main configuration defaults", () => {
    const dir = mkdtempSync(join(tmpdir(), "autonomous-defaults-"));
    afterAll(() => {
        rmSync(dir, { recursive: true, force: true });
    });

    function configFile(name: string, hasAllSections: boolean): string {
        const { sessions, workspace, naming, runner, ...required } = config();
        const path = join(dir, name);
        writeFileSync(
            path,
            JSON.stringify(
                hasAllSections ? { ...required, sessions, workspace, naming, runner } : required,
            ),
        );
        return path;
    }

    const DEFAULTED = [
        "sessions.tool",
        "sessions.manager",
        "sessions.profile",
        "sessions.binary",
        "workspace.root",
        "naming.model",
        "naming.effort",
        "runner.grills",
        "runner.parallel",
        "runner.merges",
        "runner.intervalMinutes",
        "runner.updateCheckMinutes",
    ];

    it("shows the defaulted keys in the text header and in the JSON", async () => {
        const env = { AUTONOMOUS_CONFIG: configFile("bare.json", false) };
        const text = dependencies([fakeStep("advance")], { env });
        await main([], text.d);
        expect(text.out[0]!.split("\n\n", 1)[0]).toBe(
            [
                `autonomous run — started ${NOW.toISOString()}`,
                "outcome: advance",
                `defaults: ${DEFAULTED.join(", ")}`,
            ].join("\n"),
        );

        const json = dependencies([fakeStep("advance")], { env });
        await main(["--json"], json.d);
        expect(JSON.parse(json.out[0]!)).toMatchObject({
            config: { defaulted: DEFAULTED },
        });
    });

    it("shows neither when the file sets every key", async () => {
        const env = { AUTONOMOUS_CONFIG: configFile("full.json", true) };
        const text = dependencies([fakeStep("advance")], { env });
        await main([], text.d);
        expect(text.out[0]).not.toContain("defaults:");

        const json = dependencies([fakeStep("advance")], { env });
        await main(["--json"], json.d);
        expect(JSON.parse(json.out[0]!)).not.toHaveProperty("config");
    });
});

describe("main --loop", () => {
    const dir = mkdtempSync(join(tmpdir(), "autonomous-loop-config-"));
    afterAll(() => {
        rmSync(dir, { recursive: true, force: true });
    });

    function configFile(runner: Partial<AutonomousConfig["runner"]>): string {
        const base = config();
        const path = join(dir, `config-${STATES.length}.json`);
        writeFileSync(path, JSON.stringify({ ...base, runner: { ...base.runner, ...runner } }));
        return path;
    }

    const RECONCILED = { attempts: [], retained: [], cleanups: [], needsHuman: [], errors: [] };

    // Stops the loop in the wait that follows its `iterations`-th iteration.
    function looped(iterations: number, onWait: (n: number) => Promise<void> = async () => {}) {
        const controller = new AbortController();
        const waits: number[] = [];
        return {
            waits,
            overrides: {
                wait: async (ms: number) => {
                    waits.push(ms);
                    await onWait(waits.length);
                    if (waits.length >= iterations) {
                        controller.abort("received SIGTERM");
                    }
                },
                stopSignal: () => controller.signal,
            },
        };
    }

    const read = (state: string, name: string) => readFileSync(join(state, name), "utf8");

    // The loop formats in the machine's zone, and the locale of the runtime when the test's
    // environment sets none, so the expectation is formatted the same way from NOW.
    const clock = (minutes: number) =>
        timeFormatter(localeFromEnv({}))(new Date(NOW.getTime() + minutes * 60_000));

    it("logs an iteration where every kind is full, and prints its start, step and summary lines", async () => {
        const log: string[] = [];
        const stateDir = state();
        const loop = looped(2);
        const { d, out, err } = dependencies(
            [
                named("reconcile", "advance", log, RECONCILED),
                capacityStep,
                named("launch", "advance", log),
            ],
            {
                ...loop.overrides,
                env: {
                    AUTONOMOUS_STATE: stateDir,
                    AUTONOMOUS_CONFIG: configFile({ grills: 0, parallel: 0, merges: 0 }),
                },
            },
        );
        expect(await main(["--loop", "--apply"], d)).toBe(0);
        expect(log).toEqual(["reconcile", "reconcile"]);
        expect(err).toEqual([]);
        const entries = read(stateDir, "loop.log").split(`autonomous run — started `).slice(1);
        expect(entries).toHaveLength(2);
        expect(entries[0]).toContain("outcome: wait");
        expect(entries[0]).toContain("every kind of slot is full: grill slots 0/0, work slots 0/0");
        expect(read(stateDir, "loop.log")).toMatch(
            /Z ▷ loop started\n.*Z ⋯ reconcile started · 0 open attempts\n.*Z ⋯ reconcile ended: advance in 0\.0s\n/,
        );
        const summary = `${clock(0)} ⏸ nothing to launch: capacity: every kind of slot is full: grill slots 0/0, work slots 0/0, merge slots 0/0 · next ${clock(10)}`;
        const start = `${clock(0)} ▷ loop started · first iteration running`;
        const steps = [`${clock(0)} ⋯ reconcile · 0 open attempts`, `${clock(0)} ⋯ capacity`];
        const stop = `${clock(0)} ■ loop stopped: received SIGTERM`;
        expect(read(stateDir, "loop.notices")).toBe(
            `${[start, ...steps, summary, summary, stop].join("\n")}\n`,
        );
        expect(out).toEqual([start, ...steps, summary, ...steps, summary, stop]);
        expect(existsSync(join(stateDir, "loop.lock"))).toBe(false);
    });

    it("keeps in loop.log why the triage failed after a select with nothing to launch", async () => {
        const calls: string[] = [];
        const stateDir = state();
        const loop = looped(1);
        // `select` reads the workspace root even with no candidate.
        mkdirSync(join(dir, "WebstormProjects"), { recursive: true });
        const { d, err } = dependencies(undefined, {
            ...loop.overrides,
            env: { AUTONOMOUS_STATE: stateDir, AUTONOMOUS_CONFIG: EXAMPLE_PATH, HOME: dir },
            ...capacity(),
            chezmoi: fakeChezmoi({ machineType: "personal" }, calls),
            work: () => [fakeReader("beads", [], []), fakeReader("linear", [], [])],
            trackers: () => trackers(calls, { beads: "bd list --json: bd CLI not found on PATH" }),
        });
        expect(await main(["--loop", "--apply"], d)).toBe(0);
        expect(err).toEqual([]);
        expect(read(stateDir, "loop.notices")).toContain("nothing to launch: select: no open task");
        expect(read(stateDir, "loop.log")).toContain("bd CLI not found on PATH");
    });

    it("writes one JSON line per iteration with --json, without a handoff", async () => {
        const stateDir = state();
        const loop = looped(2);
        const asking: Step = {
            id: "asking",
            run: async () =>
                Promise.resolve({
                    step: "asking",
                    tier: "code",
                    outcome: "advance",
                    reasons: [],
                    data: null,
                    questions: [
                        {
                            id: "asking:1",
                            step: "asking",
                            header: "Q1",
                            question: "Which scope?",
                            options: [
                                { label: "A", value: "a", description: "a" },
                                { label: "Later", value: null, description: "later" },
                            ],
                            multiSelect: false,
                        },
                    ],
                }),
            render: () => "[asking]",
        };
        const { d, out } = dependencies([asking], {
            ...loop.overrides,
            env: { AUTONOMOUS_STATE: stateDir },
        });
        expect(await main(["--loop", "--apply", "--json"], d)).toBe(0);
        expect(out).toEqual([
            `${clock(0)} ▷ loop started · first iteration running`,
            `${clock(0)} ⋯ asking`,
            `${clock(0)} ⏸ nothing to launch · next ${clock(10)}`,
            `${clock(0)} ⋯ asking`,
            `${clock(0)} ⏸ nothing to launch · next ${clock(10)}`,
            `${clock(0)} ■ loop stopped: received SIGTERM`,
        ]);
        const events = read(stateDir, "loop.log")
            .split("\n")
            .filter((line) => line.includes('"event"'))
            .map((line) => (JSON.parse(line) as { event: string }).event);
        expect(events).toEqual([
            "loop-started",
            "step-started",
            "step-ended",
            "step-started",
            "step-ended",
        ]);
        const lines = read(stateDir, "loop.log")
            .split("\n")
            .filter((line) => line.includes('"autonomous.run.v2"'));
        expect(lines).toHaveLength(2);
        for (const line of lines) {
            const report = JSON.parse(line) as Record<string, unknown>;
            expect(report).toMatchObject({ schema: "autonomous.run.v2", outcome: "advance" });
            expect(report).not.toHaveProperty("handoff");
            expect(report).not.toHaveProperty("update");
        }
    });

    it.each<[string, string[], Partial<AutonomousConfig["runner"]> | null, number]>([
        ["the shipped default", [], null, 10],
        ["the file", [], { intervalMinutes: 5 }, 5],
        ["the flag over the file", ["--interval", "30"], { intervalMinutes: 5 }, 30],
    ])("waits the interval from %s", async (_, flags, runner, minutes) => {
        const loop = looped(2);
        const env = {
            AUTONOMOUS_STATE: state(),
            ...(runner !== null && { AUTONOMOUS_CONFIG: configFile(runner) }),
        };
        const { d } = dependencies([fakeStep("advance")], { ...loop.overrides, env });
        expect(await main(["--loop", "--apply", ...flags], d)).toBe(0);
        expect(loop.waits).toEqual([minutes * 60_000, minutes * 60_000]);
    });

    it("goes on while a manual run holds the run lock", async () => {
        const log: string[] = [];
        const { dir: stateDir, error } = heldLock();
        const loop = looped(2);
        const time = ticking();
        const { d } = dependencies([named("reconcile", "advance", log)], {
            ...loop.overrides,
            now: time.now,
            wait: async (ms) => (ms === LOCK_POLL_MS ? time.wait(ms) : loop.overrides.wait(ms)),
            env: { AUTONOMOUS_STATE: stateDir },
        });
        expect(await main(["--loop", "--apply"], d)).toBe(0);
        expect(log).toEqual([]);
        expect(loop.waits).toEqual([10 * MINUTE_MS, 10 * MINUTE_MS]);
        const text = read(stateDir, "loop.log");
        expect(text.split("outcome: not-evaluable")).toHaveLength(3);
        expect(text).toContain(`lock: ${error}`);
    });

    it("lets a manual run execute while the loop waits", async () => {
        const stateDir = state();
        const manual: string[] = [];
        const codes: number[] = [];
        const loop = looped(1, async () => {
            const run = dependencies([named("reconcile", "advance", manual)], {
                env: { AUTONOMOUS_STATE: stateDir },
            });
            codes.push(await main(["--apply"], run.d));
        });
        const { d } = dependencies([fakeStep("advance")], {
            ...loop.overrides,
            env: { AUTONOMOUS_STATE: stateDir },
        });
        expect(await main(["--loop", "--apply"], d)).toBe(0);
        expect(codes).toEqual([0]);
        expect(manual).toEqual(["reconcile"]);
    });

    it("refuses a second loop with code 3, naming the first, and runs no iteration", async () => {
        const log: string[] = [];
        const stateDir = state();
        const startedAt = "2026-11-14T08:00:00.000Z";
        writeFileSync(join(stateDir, "loop.lock"), JSON.stringify({ pid: process.pid, startedAt }));
        const { d, out, err } = dependencies([named("reconcile", "advance", log)], {
            env: { AUTONOMOUS_STATE: stateDir },
        });
        expect(await main(["--loop", "--apply"], d)).toBe(3);
        expect(log).toEqual([]);
        expect(out).toEqual([]);
        expect(err).toEqual([
            `another loop holds ${join(stateDir, "loop.lock")} (pid ${process.pid}, started ${startedAt})`,
        ]);
    });

    it("stops with code 1 and the stop notice when the runner throws", async () => {
        const stateDir = state();
        const broken: Step = {
            id: "broken",
            run: async () => Promise.reject(new Error("boom")),
            render: () => "",
        };
        const { d, err } = dependencies([broken], { env: { AUTONOMOUS_STATE: stateDir } });
        expect(await main(["--loop", "--apply"], d)).toBe(1);
        expect(err).toEqual(["autonomous loop failed: boom"]);
        expect(read(stateDir, "loop.notices")).toBe(
            [
                `${clock(0)} ▷ loop started · first iteration running`,
                `${clock(0)} ⋯ broken`,
                `${clock(0)} ■ loop stopped: runner error: boom`,
                "",
            ].join("\n"),
        );
        expect(read(stateDir, "loop.log")).toMatch(/Z ⋯ broken ended: error in \d+\.\ds\n$/);
        expect(existsSync(join(stateDir, "loop.lock"))).toBe(false);
        expect(existsSync(join(stateDir, "run.lock"))).toBe(false);
    });

    it("runs one dry iteration without --apply, prints its report and writes nothing", async () => {
        const log: string[] = [];
        const stateDir = state();
        const { d, out, err } = dependencies(
            [
                named("reconcile", "advance", log, RECONCILED),
                capacityStep,
                named("launch", "advance", log),
            ],
            {
                env: { AUTONOMOUS_STATE: stateDir, AUTONOMOUS_CONFIG: configFile({}) },
                stopSignal: () => {
                    throw new Error("a dry iteration asks for no stop signal");
                },
            },
        );
        expect(await main(["--loop"], d)).toBe(0);
        expect(log).toEqual(["reconcile", "launch"]);
        expect(err).toEqual([]);
        expect(out).toHaveLength(1);
        expect(out[0]).toContain("[capacity] advance (code)");
        expect(out[0]).toContain("grill slots 0/1  limit from file");
        expect(out[0]).toContain("[launch] advance");
        expect(out[0]).not.toMatch(/[▷⋯]/);
        expect(readdirSync(stateDir)).toEqual([]);
    });

    it("exits a dry iteration with the code of its outcome", async () => {
        const stateDir = state();
        const { d } = dependencies([named("reconcile", "advance", [], RECONCILED), capacityStep], {
            env: {
                AUTONOMOUS_STATE: stateDir,
                AUTONOMOUS_CONFIG: configFile({ grills: 0, parallel: 0, merges: 0 }),
            },
        });
        expect(await main(["--loop"], d)).toBe(2);
        expect(readdirSync(stateDir)).toEqual([]);
    });
});

describe("main --notices", () => {
    // Polls without real time and counts them.
    function polled(stateDir: string) {
        const waits: number[] = [];
        const wait = async (ms: number) => {
            waits.push(ms);
            return Promise.resolve();
        };
        return { waits, ...dependencies(undefined, { env: { AUTONOMOUS_STATE: stateDir }, wait }) };
    }

    it("prints the new notices of the live loop and the next count", async () => {
        const stateDir = state();
        const startedAt = "2026-01-01T00:00:00.000Z";
        writeFileSync(join(stateDir, "loop.lock"), JSON.stringify({ pid: process.pid, startedAt }));
        writeFileSync(join(stateDir, "loop.notices"), "  ✔ linear:DOT-98 grill-me → proposal\n");
        const { d, out, waits } = polled(stateDir);
        expect(await main(["--notices", "0"], d)).toBe(0);
        expect(out).toEqual(["  ✔ linear:DOT-98 grill-me → proposal\nnext: 1"]);
        expect(waits).toEqual([]);
    });

    it("says the loop is not running, with code 2, when none appears within the grace", async () => {
        const { d, out, waits } = polled(state());
        expect(await main(["--notices", "3"], d)).toBe(2);
        expect(out).toEqual(["loop stopped: not running"]);
        expect(waits).toEqual([2000, 2000, 2000, 2000, 2000]);
    });
});

describe("main --stop-loop", () => {
    it("says the loop is not running, with code 2, reading no configuration", async () => {
        const stateDir = state();
        const config = join(state(), "config.json");
        writeFileSync(config, "{ not json");
        const { d, out, err } = dependencies(undefined, {
            env: { AUTONOMOUS_STATE: stateDir, AUTONOMOUS_CONFIG: config },
        });
        expect(await main(["--stop-loop"], d)).toBe(2);
        expect(out).toEqual(["loop stopped: not running"]);
        expect(err).toEqual([]);
        expect(readdirSync(stateDir)).toEqual([]);
    });
});

describe("main update check", () => {
    const QA = { id: "qa-stage", reason: "the QA stage needs its labels created first" };
    const dir = mkdtempSync(join(tmpdir(), "autonomous-update-config-"));
    afterAll(() => {
        rmSync(dir, { recursive: true, force: true });
    });
    const OFF_CONFIG = join(dir, "off.json");
    const ON_CONFIG = join(dir, "on.json");
    const base = config();
    writeFileSync(
        OFF_CONFIG,
        JSON.stringify({ ...base, runner: { ...base.runner, updateCheckMinutes: 0 } }),
    );
    writeFileSync(ON_CONFIG, JSON.stringify(base));

    const INSTALLED = (to: string, from: string) =>
        `autonomous ${to} installed (this session runs ${from}) · /reload-plugins to load it here`;

    // A plugin cache holding the running 2.7.0, and a fake `claude` answering from it.
    async function cached(
        answers: (home: string) => Promise<Record<string, ExecResult | ExecResult[]>> = async () =>
            Promise.resolve({}),
    ) {
        const home = state();
        const copy = await writeCopy(home, "2.7.0");
        const claude = fakeClaude(await answers(home));
        return { home, copy, claude };
    }

    function checking(
        claude: { exec: Exec },
        copy: string,
        steps: readonly Step[] | undefined,
        overrides: Partial<MainDependencies> = {},
    ) {
        return dependencies(steps, { claude: claude.exec, copyDir: copy, ...overrides });
    }

    const sections = (text: string | undefined) => (text ?? "").split("\n\n");

    describe("at the start of a run", () => {
        it("installs a new release with --apply, shows its line and runs the steps", async () => {
            const { copy, claude } = await cached(async (home) => {
                await writeCopy(home, "2.8.0");
                return applyAnswers(home, "2.7.0", "2.8.0");
            });
            const log: string[] = [];
            const { d, out } = checking(claude, copy, [named("reconcile", "advance", log)], {
                env: { AUTONOMOUS_STATE: state() },
            });

            expect(await main(["--apply"], d)).toBe(0);

            expect(claude.calls).toContain(PLUGIN_UPDATE);
            expect(log).toEqual(["reconcile"]);
            expect(sections(out[0]).slice(1)).toEqual([
                INSTALLED("2.8.0", "2.7.0"),
                "[reconcile] advance",
            ]);
        });

        it("installs nothing without --apply and shows the offered version", async () => {
            const { copy, claude } = await cached(async (home) => {
                await writeMarketplace(home, "2.8.0");
                return dryAnswers(home, "2.7.0");
            });
            const { d, out } = checking(claude, copy, [named("reconcile", "advance", [])]);

            expect(await main([], d)).toBe(0);

            expect(claude.calls).not.toContain(PLUGIN_UPDATE);
            expect(sections(out[0])[1]).toBe("update available: 2.7.0 → 2.8.0");
        });

        it("runs none in answer mode", async () => {
            const { copy, claude } = await cached();
            const { d } = checking(claude, copy, [], {
                env: { AUTONOMOUS_CONFIG: ON_CONFIG },
                trackers: () => ({}) as Trackers,
            });

            expect(await main(["--apply", "--answer", "fake:1=a"], d)).toBe(3);

            expect(claude.calls).toEqual([]);
        });

        it("runs none in the persist mode of a stage session", async () => {
            const { copy, claude } = await cached();
            const { d } = checking(claude, copy, [], {
                env: { AUTONOMOUS_CONFIG: ON_CONFIG, AUTONOMOUS_STATE: state() },
                trackers: () => ({}) as Trackers,
            });

            await main(["--apply", "--persist", "linear:DOT-999:grill-me:1"], d);

            expect(claude.calls).toEqual([]);
        });

        it("runs none in the loop's iterations: the loop runs its own between them", async () => {
            const { copy, claude } = await cached(async (home) =>
                applyAnswers(home, "2.7.0", "2.7.0"),
            );
            const stateDir = state();
            const controller = new AbortController();
            let waits = 0;
            const { d } = checking(claude, copy, [fakeStep("advance")], {
                env: { AUTONOMOUS_STATE: stateDir },
                wait: async () => {
                    waits += 1;
                    if (waits >= 2) {
                        controller.abort("received SIGTERM");
                    }
                    return Promise.resolve();
                },
                stopSignal: () => controller.signal,
            });

            expect(await main(["--loop", "--apply", "--json"], d)).toBe(0);

            const lines = readFileSync(join(stateDir, "loop.log"), "utf8")
                .split("\n")
                .filter(Boolean)
                .map((line) => JSON.parse(line) as Record<string, unknown>);
            const reports = lines.filter((line) => line.schema === "autonomous.run.v2");
            expect(reports).toHaveLength(2);
            for (const report of reports) {
                expect(report).not.toHaveProperty("update");
            }
            expect(lines.filter((line) => line.schema === "autonomous.update.v1")).toHaveLength(1);
            expect(claude.calls.filter((call) => call === PLUGIN_UPDATE)).toHaveLength(1);
        });
    });

    describe("in the run report", () => {
        it("carries a current version as update and shows no line", async () => {
            const { copy, claude } = await cached(async (home) =>
                applyAnswers(home, "2.7.0", "2.7.0"),
            );
            const json = checking(claude, copy, [fakeStep("advance")]);
            await main(["--apply", "--json"], json.d);
            const text = checking(claude, copy, [fakeStep("advance")]);
            await main(["--apply"], text.d);

            expect(JSON.parse(json.out[0]!)).toMatchObject({
                update: { outcome: "current", running: "2.7.0", installed: "2.7.0", holds: [] },
            });
            expect(sections(text.out[0])).toEqual([
                `autonomous run — started ${NOW.toISOString()}\noutcome: advance`,
                "[fake] advance value=42",
            ]);
        });

        it("shows a failed check and keeps the outcome and exit code", async () => {
            const { copy, claude } = await cached(async (home) => ({
                ...(await applyAnswers(home, "2.7.0", "2.8.0")),
                [MARKETPLACE_UPDATE]: { ok: false, error: "claude failed: network unreachable" },
            }));
            const { d, out } = checking(claude, copy, [fakeStep("advance")]);

            expect(await main(["--apply"], d)).toBe(0);

            expect(claude.calls).not.toContain(PLUGIN_UPDATE);
            expect(sections(out[0])[1]).toMatch(/^update check failed: .*network unreachable/);
            expect(sections(out[0])[0]).toContain("outcome: advance");
        });

        it("shows a pending hold's reason, asks nothing about it and runs the steps", async () => {
            const { copy, claude } = await cached(async (home) => {
                await writeCopy(home, "2.8.0", [QA]);
                return applyAnswers(home, "2.7.0", "2.8.0");
            });
            const log: string[] = [];
            const json = checking(claude, copy, [named("reconcile", "advance", log)]);
            expect(await main(["--apply", "--json"], json.d)).toBe(0);
            const text = checking(claude, copy, [named("reconcile", "advance", log)]);
            expect(await main(["--apply"], text.d)).toBe(0);

            const report = JSON.parse(json.out[0]!) as Record<string, unknown>;
            expect(report.update).toEqual({
                outcome: "held",
                running: "2.7.0",
                installed: "2.8.0",
                holds: [QA],
                line: `update 2.7.0 → 2.8.0 waits for you: ${QA.reason}`,
            });
            expect(report).not.toHaveProperty("handoff");
            expect(log).toEqual(["reconcile", "reconcile"]);
            expect(sections(text.out[0])[1]).toBe(
                `update 2.7.0 → 2.8.0 waits for you: ${QA.reason}`,
            );
            expect(text.out[0]).not.toContain("handoff:");
        });

        it("carries null and shows no line when checks are turned off", async () => {
            const { copy, claude } = await cached();
            const env = { AUTONOMOUS_CONFIG: OFF_CONFIG };
            const json = checking(claude, copy, [fakeStep("advance")], { env });
            await main(["--apply", "--json"], json.d);
            const text = checking(claude, copy, [fakeStep("advance")], { env });
            await main(["--apply"], text.d);

            expect(JSON.parse(json.out[0]!)).toMatchObject({ update: null });
            expect(text.out[0]).not.toContain("update check");
            expect(claude.calls).toEqual([]);
        });
    });

    describe("--update-check", () => {
        it("prints the install's line and the installed root, exiting 0", async () => {
            const { home, copy, claude } = await cached(async (home) => {
                await writeCopy(home, "2.8.0");
                return applyAnswers(home, "2.7.0", "2.8.0");
            });
            const { d, out, err } = checking(claude, copy, undefined, {
                env: { AUTONOMOUS_STATE: state() },
            });

            expect(await main(["--update-check", "--apply"], d)).toBe(0);

            expect(out).toEqual([
                `${INSTALLED("2.8.0", "2.7.0")}\nroot: ${copyPath(home, "2.8.0")}`,
            ]);
            expect(err).toEqual([]);
        });

        it("prints a failed check and the root it runs from, exiting 0", async () => {
            const { copy, claude } = await cached(async (home) => ({
                ...(await applyAnswers(home, "2.7.0", "2.8.0")),
                [MARKETPLACE_UPDATE]: { ok: false, error: "claude failed: network unreachable" },
            }));
            const { d, out } = checking(claude, copy, undefined);

            expect(await main(["--update-check", "--apply"], d)).toBe(0);

            expect(out).toHaveLength(1);
            expect(out[0]).toMatch(/^update check failed: .*network unreachable\nroot: /);
            expect(out[0]?.endsWith(`\nroot: ${copy}`)).toBe(true);
            expect(claude.calls).not.toContain(PLUGIN_UPDATE);
        });

        it("prints update check off when checks are turned off, installing nothing", async () => {
            const { copy, claude } = await cached();
            const { d, out } = checking(claude, copy, undefined, {
                env: { AUTONOMOUS_CONFIG: OFF_CONFIG },
            });

            expect(await main(["--update-check", "--apply"], d)).toBe(0);

            expect(out).toEqual([`update check off\nroot: ${copy}`]);
            expect(claude.calls).toEqual([]);
        });

        it.each([
            ["another flag", ["--update-check", "--loop"]],
            ["--accept-hold without --apply", ["--update-check", "--accept-hold", "qa-stage"]],
        ])("prints usage and exits 1 for %s", async (_, argv) => {
            const { copy, claude } = await cached();
            const { d, out, err } = checking(claude, copy, undefined);

            expect(await main(argv, d)).toBe(1);

            expect(out).toEqual([]);
            expect(err.join("\n")).toContain("Usage: /autonomous:run");
            expect(claude.calls).toEqual([]);
        });

        it("skips the check when another run still holds the run lock after 8 minutes", async () => {
            const { copy, claude } = await cached();
            const { dir: stateDir, error } = heldLock();
            const time = ticking();
            const { d, out } = checking(claude, copy, undefined, {
                env: { AUTONOMOUS_STATE: stateDir },
                now: time.now,
                wait: time.wait,
            });

            expect(await main(["--update-check", "--apply"], d)).toBe(0);

            expect(time.elapsed()).toBe(8 * MINUTE_MS);
            expect(out).toEqual([`update check skipped: ${error}\nroot: ${copy}`]);
            expect(claude.calls).toEqual([]);
        });

        it("prints one autonomous.update.v1 document with --json", async () => {
            const { home, copy, claude } = await cached(async (home) => {
                await writeCopy(home, "2.8.0");
                return applyAnswers(home, "2.7.0", "2.8.0");
            });
            const { d, out } = checking(claude, copy, undefined, {
                env: { AUTONOMOUS_STATE: state() },
            });

            expect(await main(["--update-check", "--apply", "--json"], d)).toBe(0);

            expect(out).toHaveLength(1);
            expect(JSON.parse(out[0]!)).toMatchObject({
                schema: "autonomous.update.v1",
                outcome: "installed",
                running: { version: "2.7.0", directory: copy },
                installed: { version: "2.8.0", directory: copyPath(home, "2.8.0") },
            });
        });

        it("records the hold --accept-hold names and reports no hold", async () => {
            const { copy, claude } = await cached(async (home) => {
                await writeCopy(home, "2.8.0", [QA]);
                return applyAnswers(home, "2.7.0", "2.8.0");
            });
            const stateDir = state();
            const { d, out } = checking(claude, copy, undefined, {
                env: { AUTONOMOUS_STATE: stateDir },
            });

            expect(
                await main(["--update-check", "--apply", "--accept-hold", QA.id, "--json"], d),
            ).toBe(0);

            expect(JSON.parse(out[0]!)).toMatchObject({ outcome: "installed", holds: [] });
            expect(JSON.parse(readFileSync(join(stateDir, ACCEPTED_FILE), "utf8"))).toEqual({
                accepted: [QA.id],
            });
        });
    });

    describe("--restart-loop", () => {
        it("runs no check when checks are turned off, then stops and prints the start line", async () => {
            const { copy, claude } = await cached();
            const stateDir = state();
            const lock = join(stateDir, "loop.lock");
            writeFileSync(lock, JSON.stringify({ pid: process.pid, startedAt: NOW.toISOString() }));
            const signals: number[] = [];
            const { d, out } = checking(claude, copy, undefined, {
                env: { AUTONOMOUS_CONFIG: OFF_CONFIG, AUTONOMOUS_STATE: stateDir },
                signalLoop: (pid) => {
                    signals.push(pid);
                    rmSync(lock);
                },
            });

            expect(await main(["--restart-loop"], d)).toBe(0);

            expect(out).toEqual([
                "update check off",
                "loop stopped",
                `start: bun '${join(copy, "src", "run.ts")}' --loop --apply`,
            ]);
            expect(signals).toEqual([process.pid]);
            expect(claude.calls).toEqual([]);
        });

        // The default `wait` rejects, so a check that waited for the lock would fail the restart.
        it("does not wait for a held run lock in either of its checks", async () => {
            const { copy, claude } = await cached();
            const { dir: stateDir, error } = heldLock();
            const lock = join(stateDir, "loop.lock");
            writeFileSync(lock, JSON.stringify({ pid: process.pid, startedAt: NOW.toISOString() }));
            const { d, out } = checking(claude, copy, undefined, {
                env: { AUTONOMOUS_STATE: stateDir },
                signalLoop: () => {
                    rmSync(lock);
                },
            });

            expect(await main(["--restart-loop"], d)).toBe(0);

            const skipped = out.filter((line) => line === `update check skipped: ${error}`);
            expect(skipped).toHaveLength(2);
            expect(claude.calls).toEqual([]);
        });
    });

    describe("the loop", () => {
        it("records a check that found the run lock held as not run, without waiting for it", async () => {
            const { copy, claude } = await cached();
            const { dir: stateDir, error } = heldLock();
            const controller = new AbortController();
            const time = ticking();
            const { d } = checking(claude, copy, [fakeStep("advance")], {
                env: { AUTONOMOUS_STATE: stateDir },
                now: time.now,
                wait: async (ms) => {
                    if (ms !== LOCK_POLL_MS) {
                        controller.abort("received SIGTERM");
                        return Promise.resolve();
                    }
                    return time.wait(ms);
                },
                stopSignal: () => controller.signal,
            });

            expect(await main(["--loop", "--apply", "--json"], d)).toBe(0);

            const lines = readFileSync(join(stateDir, "loop.log"), "utf8").split("\n");
            expect(lines).toContain(JSON.stringify({ ran: false, reason: error }));
            expect(claude.calls).toEqual([]);
            // The iteration's own wait, and nothing after it.
            expect(time.elapsed()).toBe(5 * MINUTE_MS);
        });

        it.each([
            ["the loop", []],
            ["the task loop of linear:DOT-120", ["--task", "linear:DOT-120"]],
        ])("holds the run lock for its own check as %s", async (holder, flags) => {
            const { copy, claude } = await cached(async (home) => {
                await writeCopy(home, "2.8.0");
                return applyAnswers(home, "2.7.0", "2.8.0");
            });
            const stateDir = state();
            const holders = new Set<string | undefined>();
            const controller = new AbortController();
            const { d } = checking(claude, copy, [named("reconcile", "advance", [])], {
                env: { AUTONOMOUS_STATE: stateDir },
                claude: async (args) => {
                    holders.add(holderOf(stateDir));
                    return claude.exec(args);
                },
                wait: async () => {
                    controller.abort("received SIGTERM");
                    return Promise.resolve();
                },
                stopSignal: () => controller.signal,
            });

            expect(await main(["--loop", "--apply", ...flags], d)).toBe(0);

            expect(claude.calls).toContain(PLUGIN_UPDATE);
            expect([...holders]).toEqual([holder]);
        });
    });
});

describe("main --state-mapping", () => {
    const dir = mkdtempSync(join(tmpdir(), "autonomous-state-mapping-"));
    afterAll(() => {
        rmSync(dir, { recursive: true, force: true });
    });

    const DOT_STATES: TrackerState[] = [
        { name: "Backlog", finished: false, phase: null },
        { name: "Todo", finished: false, phase: "unstarted" },
        { name: "In Progress", finished: false, phase: "started" },
        { name: "In Review", finished: false, phase: "started" },
        { name: "Done", finished: true, phase: null },
    ];
    const MON_STATES: TrackerState[] = [
        { name: "Todo", finished: false, phase: "unstarted" },
        { name: "Doing", finished: false, phase: "started" },
    ];
    const DOT_ID = mappingId("linear", "DOT", stateDigest(DOT_STATES));
    const MON_ID = mappingId("linear", "MON", stateDigest(MON_STATES));
    const reviewing = (state: string) => ({
        verify: state,
        "code-review": state,
        qa: state,
        "external-review": state,
        "wrap-up": state,
        "ready-to-merge": state,
    });
    const DOT_PROPOSAL = {
        "grill-me": "Todo",
        proposal: "Todo",
        implement: "In Progress",
        ...reviewing("In Review"),
    };
    const MON_PROPOSAL = {
        "grill-me": "Todo",
        proposal: "Todo",
        implement: "Doing",
        ...reviewing("Doing"),
    };

    let file = 0;
    function configFile(extra: { runner?: object; states?: object } = {}): string {
        const path = join(dir, `config-${++file}.json`);
        const content = {
            schema: CONFIG_SCHEMA,
            sources: {
                linear: { enabled: true, ...(extra.states && { states: extra.states }) },
                beads: { enabled: false, directory: "~/repo" },
                github: { enabled: false, repos: [] },
            },
            judgement: {
                model: "claude-sonnet-5",
                effort: "medium",
                threshold: 0.95,
                cap: 25,
                batch: 20,
            },
            selection: { model: "sonnet", effort: "high" },
            ...(extra.runner && { runner: extra.runner }),
        };
        writeFileSync(path, `${JSON.stringify(content, null, 4)}\n`);
        return path;
    }

    function mappingDependencies(
        path: string,
        states: Record<string, TrackerState[]>,
        readStates: Tracker["readStates"] = async (scope) =>
            Promise.resolve({ ok: true, value: states[scope] ?? [] }),
    ) {
        const unused = async () => Promise.reject(new Error("unused"));
        const linear: Tracker = {
            source: "linear",
            labelScopes: ["workspace"],
            createsLabels: true,
            listTasks: unused,
            readTask: unused,
            addLabel: unused,
            removeLabel: unused,
            listLabels: unused,
            createLabel: unused,
            recolourLabel: unused,
            ...inertDocumentMethods,
            ...inertStateMethods,
            readStates,
        };
        return dependencies([], {
            env: { AUTONOMOUS_CONFIG: path, HOME: dir },
            trackers: (): Trackers => ({ beads: linear, github: linear, linear }),
        });
    }

    const saved = (path: string) =>
        JSON.parse(readFileSync(path, "utf8")) as {
            sources: { linear: { states?: Record<string, object> } };
            runner?: object;
        };

    it("Answer saved", async () => {
        const path = configFile();
        const { d, out } = mappingDependencies(path, { DOT: DOT_STATES });
        expect(await main(["--apply", "--state-mapping", `${DOT_ID}=proposed`], d)).toBe(0);
        expect(saved(path).sources.linear.states).toEqual({ DOT: DOT_PROPOSAL });
        expect(out).toEqual([
            [
                `state mapping — started ${NOW.toISOString()}`,
                "outcome: advance",
                `  configuration file: ${path}`,
                "  saved     Linear team DOT: maps grill-me → Todo, proposal → Todo, implement → In Progress, verify → In Review, code-review → In Review, qa → In Review, external-review → In Review, wrap-up → In Review, ready-to-merge → In Review",
            ].join("\n"),
        ]);
    });

    it("saves a Beads mapping under sources.beads", async () => {
        const states: TrackerState[] = [
            { name: "open", finished: false, phase: "unstarted" },
            { name: "in_progress", finished: false, phase: "started" },
            { name: "closed", finished: true, phase: null },
        ];
        const path = configFile();
        const { d } = mappingDependencies(path, { beads: states });
        const id = mappingId("beads", "beads", stateDigest(states));
        expect(await main(["--apply", "--state-mapping", `${id}=proposed`], d)).toBe(0);
        const { sources } = JSON.parse(readFileSync(path, "utf8")) as {
            sources: { beads: object; linear: object };
        };
        expect(sources.beads).toEqual({
            enabled: false,
            directory: "~/repo",
            states: {
                "grill-me": "open",
                proposal: "open",
                implement: "in_progress",
                ...reviewing("in_progress"),
            },
        });
        expect(sources.linear).toEqual({ enabled: true });
    });

    it("saves an edit of the proposal typed through Other", async () => {
        const path = configFile();
        const { d } = mappingDependencies(path, { DOT: DOT_STATES });
        const argv = ["--apply", "--state-mapping", `${DOT_ID}=qa=none verify=in progress`];
        expect(await main(argv, d)).toBe(0);
        const { qa: _qa, ...rest } = DOT_PROPOSAL;
        expect(saved(path).sources.linear.states).toEqual({
            DOT: { ...rest, verify: "In Progress" },
        });
    });

    it("Customize leads to questions", async () => {
        const path = configFile();
        const before = readFileSync(path, "utf8");
        const { d, out } = mappingDependencies(path, { DOT: DOT_STATES });
        const argv = ["--apply", "--json", "--state-mapping", `${DOT_ID}=customize`];
        expect(await main(argv, d)).toBe(0);
        expect(readFileSync(path, "utf8")).toBe(before);
        const report = JSON.parse(out[0]!) as {
            outcome: string;
            answers: object[];
            mappingQuestions: { id: string; options: { value: string | null }[] }[];
        };
        expect(report.outcome).toBe("advance");
        expect(report.answers).toEqual([
            {
                id: DOT_ID,
                scope: "Linear team DOT",
                status: "asked",
                mapping: null,
                reason: "customize: 9 stage questions follow",
            },
        ]);
        expect(report.mappingQuestions.map((question) => question.id)).toEqual(
            STAGE_ORDER.map((stage) => `${DOT_ID}:${stage}`),
        );
        expect(report.mappingQuestions[2]?.options.map((option) => option.value)).toEqual([
            "In Progress",
            "Todo",
            "In Review",
            "none",
        ]);
    });

    it("prints the stage questions as the last line without --json", async () => {
        const path = configFile();
        const { d, out } = mappingDependencies(path, { DOT: DOT_STATES });
        expect(await main(["--apply", "--state-mapping", `${DOT_ID}=customize`], d)).toBe(0);
        const lines = out[0]!.split("\n");
        expect(lines[3]).toBe("  asked     Linear team DOT: customize: 9 stage questions follow");
        expect(lines[4]).toMatch(/^mapping questions: \[/);
        const questions = JSON.parse((lines[4] ?? "").slice("mapping questions: ".length)) as {
            id: string;
        }[];
        expect(questions).toHaveLength(9);
    });

    it("Stage answers saved", async () => {
        const path = configFile();
        const { d, out } = mappingDependencies(path, { DOT: DOT_STATES });
        const answers = [
            ["grill-me", "Backlog"],
            ["proposal", "Todo"],
            ["implement", "3"],
            ["verify", "none"],
            ["code-review", "In Review"],
            ["qa", "In Review"],
            ["external-review", "In Review"],
        ].flatMap(([stage, answer]) => ["--state-mapping", `${DOT_ID}:${stage}=${answer}`]);
        expect(await main(["--apply", "--json", ...answers], d)).toBe(0);
        const { verify: _verify, ...rest } = DOT_PROPOSAL;
        const mapping = { ...rest, "grill-me": "Backlog" };
        expect(saved(path).sources.linear.states).toEqual({ DOT: mapping });
        expect(JSON.parse(out[0]!)).toMatchObject({
            outcome: "advance",
            answers: [
                {
                    id: DOT_ID,
                    scope: "Linear team DOT",
                    status: "saved",
                    mapping,
                    reason: "unanswered, so as proposed: wrap-up, ready-to-merge",
                },
            ],
        });
    });

    it("Stage question after a state change", async () => {
        const path = configFile();
        const before = readFileSync(path, "utf8");
        const gained = [...DOT_STATES, { name: "Testing", finished: false, phase: null }];
        const { d, out } = mappingDependencies(path, { DOT: gained });
        const argv = ["--apply", "--state-mapping", `${DOT_ID}:implement=3`];
        expect(await main(argv, d)).toBe(3);
        expect(readFileSync(path, "utf8")).toBe(before);
        expect(out[0]).toContain("rejected  Linear team DOT: stale");
    });

    it("rejects an answer once a state changed phase since the question", async () => {
        const path = configFile();
        const before = readFileSync(path, "utf8");
        const moved = DOT_STATES.map((state) =>
            state.name === "In Review" ? { ...state, phase: null } : state,
        );
        const { d, out } = mappingDependencies(path, { DOT: moved });
        expect(await main(["--apply", "--state-mapping", `${DOT_ID}=proposed`], d)).toBe(3);
        expect(readFileSync(path, "utf8")).toBe(before);
        expect(out[0]).toContain("rejected  Linear team DOT: stale");
    });

    it("applies a scope's own answer and rejects its stage answers given beside it", async () => {
        const path = configFile();
        const { d, out } = mappingDependencies(path, { DOT: DOT_STATES });
        const argv = [
            "--apply",
            "--json",
            "--state-mapping",
            `${DOT_ID}:implement=Todo`,
            "--state-mapping",
            `${DOT_ID}=proposed`,
        ];
        expect(await main(argv, d)).toBe(3);
        expect(saved(path).sources.linear.states).toEqual({ DOT: DOT_PROPOSAL });
        expect(JSON.parse(out[0]!)).toMatchObject({
            outcome: "not-evaluable",
            answers: [
                {
                    id: DOT_ID,
                    status: "rejected",
                    reason: "stage answers given with an answer to the scope's own question; only that answer is applied",
                },
                { id: DOT_ID, status: "saved", mapping: DOT_PROPOSAL },
            ],
        });
    });

    it("asks no stage question of a scope that offers no state", async () => {
        const path = configFile();
        const { d, out } = mappingDependencies(path, { DOT: [] });
        const id = mappingId("linear", "DOT", stateDigest([]));
        const argv = ["--apply", "--json", "--state-mapping", `${id}=customize`];
        expect(await main(argv, d)).toBe(3);
        const report = JSON.parse(out[0]!) as { mappingQuestions?: object[] };
        expect(report.mappingQuestions).toBeUndefined();
        expect(out[0]).toContain("Linear team DOT offers no state to ask about");
    });

    it("rejects a scope's stage answers whole when one is wrong", async () => {
        const path = configFile();
        const before = readFileSync(path, "utf8");
        const { d, out } = mappingDependencies(path, { DOT: DOT_STATES });
        const argv = [
            "--apply",
            "--state-mapping",
            `${DOT_ID}:implement=3`,
            "--state-mapping",
            `${DOT_ID}:qa=9`,
        ];
        expect(await main(argv, d)).toBe(3);
        expect(readFileSync(path, "utf8")).toBe(before);
        expect(out[0]).toContain(
            "rejected  Linear team DOT: qa: 9 is not one of the numbered states (1 to 4)",
        );
    });

    it("States changed since the question", async () => {
        const path = configFile();
        const before = readFileSync(path, "utf8");
        const gained = [...DOT_STATES, { name: "Testing", finished: false, phase: null }];
        const { d, out } = mappingDependencies(path, { DOT: gained });
        expect(await main(["--apply", "--state-mapping", `${DOT_ID}=proposed`], d)).toBe(3);
        expect(readFileSync(path, "utf8")).toBe(before);
        expect(out[0]).toContain("rejected  Linear team DOT: stale");
    });

    it("Without apply", async () => {
        const path = configFile();
        const { d, err } = mappingDependencies(path, { DOT: DOT_STATES });
        expect(await main(["--state-mapping", `${DOT_ID}=proposed`], d)).toBe(1);
        expect(err[0]).toContain("--state-mapping requires --apply");
        expect(err[0]).toContain("Usage:");
    });

    it("Unknown number", async () => {
        const path = configFile();
        const before = readFileSync(path, "utf8");
        const { d } = mappingDependencies(path, { DOT: DOT_STATES });
        expect(await main(["--apply", "--state-mapping", `${DOT_ID}=implement=9`], d)).toBe(3);
        expect(readFileSync(path, "utf8")).toBe(before);
    });

    it("Other settings kept", async () => {
        const dot = { implement: "In Progress", "code-review": "In Review" };
        const path = configFile({
            runner: { parallel: 3 },
            states: { DOT: dot },
        });
        const { d } = mappingDependencies(path, { MON: MON_STATES });
        expect(await main(["--apply", "--state-mapping", `${MON_ID}=proposed`], d)).toBe(0);
        const after = saved(path);
        expect(after.runner).toEqual({ parallel: 3 });
        expect(after.sources.linear.states).toEqual({ DOT: dot, MON: MON_PROPOSAL });
        const text = readFileSync(path, "utf8");
        expect(Object.keys(JSON.parse(text) as object)).toEqual([
            "schema",
            "sources",
            "judgement",
            "selection",
            "runner",
        ]);
        expect(text).toContain('"directory": "~/repo"');
        expect(text).toMatch(/^ {4}"schema"/m);
        expect(readdirSync(dir).filter((name) => name.endsWith(".tmp"))).toEqual([]);
    });

    it("fails an answer whose scope's states cannot be read", async () => {
        const path = configFile();
        const before = readFileSync(path, "utf8");
        const { d, out } = mappingDependencies(path, {}, async () =>
            Promise.resolve({ ok: false, error: "linear: network down" }),
        );
        expect(await main(["--apply", "--state-mapping", `${DOT_ID}=proposed`], d)).toBe(3);
        expect(readFileSync(path, "utf8")).toBe(before);
        expect(out[0]).toContain("failed    Linear team DOT: linear: network down");
    });

    it("fails a save once a parallel edit leaves the file invalid", async () => {
        const path = configFile();
        const edited = readFileSync(path, "utf8").replace('"threshold": 0.95', '"threshold": 7');
        const { d, out } = mappingDependencies(path, {}, async () => {
            writeFileSync(path, edited);
            return Promise.resolve({ ok: true, value: DOT_STATES });
        });
        expect(await main(["--apply", "--state-mapping", `${DOT_ID}=proposed`], d)).toBe(3);
        expect(readFileSync(path, "utf8")).toBe(edited);
        expect(out[0]).toContain(`failed    Linear team DOT: ${path}: `);
    });

    it("saves the Leave unchanged value as a mapping of no stage", async () => {
        const path = configFile();
        const { d } = mappingDependencies(path, { DOT: DOT_STATES });
        expect(await main(["--apply", "--state-mapping", `${DOT_ID}=none`], d)).toBe(0);
        expect(saved(path).sources.linear.states).toEqual({ DOT: {} });
    });

    it("saves every answer it can and exits 3 when one is rejected", async () => {
        const path = configFile();
        const { d, out } = mappingDependencies(path, { DOT: DOT_STATES, MON: MON_STATES });
        const argv = [
            "--apply",
            "--json",
            "--state-mapping",
            `${DOT_ID}=implement=3`,
            "--state-mapping",
            `${MON_ID}=reviewing=1`,
        ];
        expect(await main(argv, d)).toBe(3);
        expect(saved(path).sources.linear.states).toEqual({ DOT: DOT_PROPOSAL });
        expect(JSON.parse(out[0]!)).toEqual({
            schema: "autonomous.state-mapping.v1",
            startedAt: NOW.toISOString(),
            outcome: "not-evaluable",
            file: path,
            answers: [
                {
                    id: DOT_ID,
                    scope: "Linear team DOT",
                    status: "saved",
                    mapping: DOT_PROPOSAL,
                    reason: null,
                },
                {
                    id: MON_ID,
                    scope: "Linear team MON",
                    status: "rejected",
                    mapping: null,
                    reason: "reviewing is not a stage label",
                },
            ],
        });
    });

    it("rejects an id that names no mapping scope", async () => {
        const path = configFile();
        const { d, out } = mappingDependencies(path, { DOT: DOT_STATES });
        const argv = ["--apply", "--state-mapping", "label-triage:linear:DOT-1:scope=work"];
        expect(await main(argv, d)).toBe(3);
        expect(out[0]).toContain(
            "rejected  label-triage:linear:DOT-1:scope: not a state mapping id",
        );
    });

    it("prints the configuration error as one JSON document with --json", async () => {
        const { d, out } = mappingDependencies(join(dir, "absent.json"), {});
        const argv = ["--apply", "--json", "--state-mapping", `${DOT_ID}=implement=3`];
        expect(await main(argv, d)).toBe(3);
        expect(JSON.parse(out[0]!)).toMatchObject({
            schema: "autonomous.state-mapping.v1",
            outcome: "not-evaluable",
            answers: [],
            config: { path: join(dir, "absent.json") },
        });
    });
});

describe("main --apply --triage-push", () => {
    const dir = mkdtempSync(join(tmpdir(), "autonomous-triage-push-"));
    afterAll(() => {
        rmSync(dir, { recursive: true, force: true });
    });

    function configAt(name: string, isBeadsEnabled: boolean): string {
        const path = join(dir, name);
        writeFileSync(
            path,
            JSON.stringify({
                schema: CONFIG_SCHEMA,
                sources: {
                    linear: { enabled: false },
                    beads: { enabled: isBeadsEnabled, directory: "/repo/.beads" },
                    github: { enabled: false, repos: [] },
                },
                judgement: {
                    model: "claude-sonnet-5",
                    effort: "medium",
                    threshold: 0.95,
                    cap: 25,
                    batch: 20,
                },
                selection: { model: "sonnet", effort: "high" },
            }),
        );
        return path;
    }
    const CONFIG = configAt("config.json", true);

    // The calls the fake sync saw, and the Beads directories it was built for.
    function pushDependencies(
        answers: { remotes?: boolean; pushes?: PushResult[]; recorded?: boolean },
        config = CONFIG,
    ) {
        const dirOfState = state();
        if (answers.recorded ?? true) {
            writeFileSync(join(dirOfState, "triage-unpushed.json"), "{}");
        }
        const calls: string[] = [];
        const built: string[] = [];
        const pushes = [...(answers.pushes ?? [])];
        const beadsSync: BeadsSyncFactory = (beads) => {
            built.push(beads.directory);
            return {
                remotes: async () => {
                    calls.push("remotes");
                    return Promise.resolve({ ok: true, value: answers.remotes ?? true });
                },
                pull: async () => {
                    calls.push("pull");
                    return Promise.resolve({ ok: true });
                },
                push: async () => {
                    calls.push("push");
                    return Promise.resolve(pushes.shift() ?? { ok: true });
                },
            };
        };
        const counts = { steps: 0, quota: 0, trackers: 0 };
        const step: Step = {
            id: "counted",
            run: async () => {
                counts.steps++;
                return Promise.reject(new Error("a step ran"));
            },
            render: () => "",
        };
        const result = dependencies([step], {
            env: { AUTONOMOUS_CONFIG: config, AUTONOMOUS_STATE: dirOfState },
            quota: {
                read: async () => {
                    counts.quota++;
                    return Promise.resolve({ ok: false, error: "unused" });
                },
            },
            trackers: () => {
                counts.trackers++;
                throw new Error("trackers were not expected");
            },
            beadsSync,
        });
        return { ...result, calls, built, counts, stateDir: dirOfState };
    }

    it("pushed: prints the text report, clears the record, runs no step, no quota and no tracker", async () => {
        const { d, out, calls, built, counts, stateDir } = pushDependencies({});
        expect(await main(["--apply", "--triage-push"], d)).toBe(0);
        expect(out[0]).toBe(
            [`triage push — started ${NOW.toISOString()}`, "outcome: pushed", "retried: no"].join(
                "\n",
            ),
        );
        expect(calls).toEqual(["remotes", "push"]);
        expect(built).toEqual(["/repo/.beads"]);
        expect(counts).toEqual({ steps: 0, quota: 0, trackers: 0 });
        expect(existsSync(join(stateDir, "triage-unpushed.json"))).toBe(false);
        expect(existsSync(join(stateDir, "run.lock"))).toBe(false);
    });

    it("nothing to push: prints one autonomous.triage-push.v1 document with --json and makes no bd call", async () => {
        const { d, out, calls, built } = pushDependencies({ recorded: false });
        expect(await main(["--apply", "--triage-push", "--json"], d)).toBe(0);
        expect(JSON.parse(out[0]!)).toEqual({
            schema: "autonomous.triage-push.v1",
            startedAt: NOW.toISOString(),
            outcome: "nothing to push",
            retried: false,
        });
        expect(calls).toEqual([]);
        expect(built).toEqual([]);
    });

    it("no remote: exits 0 without a push", async () => {
        const { d, out, calls } = pushDependencies({ remotes: false });
        expect(await main(["--apply", "--triage-push"], d)).toBe(0);
        expect(out[0]).toContain("outcome: no remote");
        expect(calls).toEqual(["remotes"]);
    });

    it("failed: exits 3 with the warning in the report", async () => {
        const { d, out } = pushDependencies({
            pushes: [{ ok: false, behind: false, error: "bd dolt push: unreachable" }],
        });
        expect(await main(["--apply", "--triage-push", "--json"], d)).toBe(3);
        const report = JSON.parse(out[0]!) as { warning: string };
        expect(report).toMatchObject({
            outcome: "failed",
            retried: false,
            reason: "bd dolt push: unreachable",
        });
        expect(report.warning).toContain("this machine only");
    });

    it("Beads not enabled: treated as no remote, with the record cleared", async () => {
        const { d, out, calls, built, stateDir } = pushDependencies(
            {},
            configAt("beads-off.json", false),
        );
        expect(await main(["--apply", "--triage-push"], d)).toBe(0);
        expect(out[0]).toContain("outcome: no remote");
        expect(calls).toEqual([]);
        expect(built).toEqual([]);
        expect(existsSync(join(stateDir, "triage-unpushed.json"))).toBe(false);
    });

    it("a configuration that cannot be loaded: failed, exit 3, record cleared", async () => {
        const { d, out, stateDir } = pushDependencies({}, join(dir, "absent.json"));
        expect(await main(["--apply", "--triage-push", "--json"], d)).toBe(3);
        expect(JSON.parse(out[0]!)).toMatchObject({ outcome: "failed" });
        expect(existsSync(join(stateDir, "triage-unpushed.json"))).toBe(false);
    });

    it("without --apply: prints the usage and exits 1, touching nothing", async () => {
        const { d, err, calls, stateDir } = pushDependencies({});
        expect(await main(["--triage-push"], d)).toBe(1);
        expect(err[0]).toContain("--triage-push requires --apply");
        expect(calls).toEqual([]);
        expect(existsSync(join(stateDir, "triage-unpushed.json"))).toBe(true);
    });
});

describe("main passes the Beads sync to its consumers", () => {
    const dir = mkdtempSync(join(tmpdir(), "autonomous-triage-pull-"));
    const configPath = join(dir, "config.json");
    writeFileSync(
        configPath,
        JSON.stringify({
            schema: CONFIG_SCHEMA,
            sources: {
                linear: { enabled: false },
                beads: { enabled: true, directory: "/repo/.beads" },
                github: { enabled: false, repos: [] },
            },
            judgement: {
                model: "claude-sonnet-5",
                effort: "medium",
                threshold: 0.95,
                cap: 25,
                batch: 20,
            },
            selection: { model: "sonnet", effort: "high" },
        }),
    );
    afterAll(() => {
        rmSync(dir, { recursive: true, force: true });
    });

    function syncDependencies(pull: PullResult, steps?: Step[]) {
        const calls: string[] = [];
        const built: string[] = [];
        const beadsSync: BeadsSyncFactory = (beads) => {
            built.push(beads.directory);
            return {
                remotes: async () => {
                    calls.push("remotes");
                    return Promise.resolve({ ok: true, value: true });
                },
                pull: async () => {
                    calls.push("pull");
                    return Promise.resolve(pull);
                },
                push: async () => {
                    calls.push("push");
                    return Promise.resolve({ ok: true });
                },
            };
        };
        const trackerCalls: string[] = [];
        const result = dependencies(steps, {
            env: { AUTONOMOUS_CONFIG: configPath, AUTONOMOUS_STATE: dir },
            trackers: () =>
                trackers(trackerCalls, {
                    beads: [task("beads", "bd-1", ["triage-me", "work", "proposal"])],
                }),
            beadsSync,
            ...capacity(),
        });
        return { ...result, calls, built, trackerCalls, beadsSync };
    }

    it("--triage-questions pulls through the sync built for the Beads directory", async () => {
        const { d, out, calls, built } = syncDependencies({ ok: true });
        expect(await main(["--triage-questions", "--json"], d)).toBe(0);
        expect(built).toEqual(["/repo/.beads"]);
        expect(calls).toEqual(["remotes", "pull"]);
        const report = JSON.parse(out[0] ?? "") as TriageQuestionsReport;
        expect(report.skipped).toEqual([]);
        expect(report.questions).toHaveLength(1);
    });

    it("--triage-questions names beads in `skipped` when the pull fails, and still exits 0", async () => {
        const { d, out, trackerCalls } = syncDependencies({
            ok: false,
            kind: "pull",
            error: "bd dolt pull: exit 1",
        });
        expect(await main(["--triage-questions", "--json"], d)).toBe(0);
        const report = JSON.parse(out[0] ?? "") as TriageQuestionsReport;
        expect(report.skipped).toEqual([
            { source: "beads", reason: "the pull failed: bd dolt pull: exit 1" },
        ]);
        expect(report.questions).toEqual([]);
        expect(trackerCalls).not.toContain("beads:listTasks");
    });

    // The agent's Bash preview shows only a command's first lines, and the JSON document fills
    // them, so a skipped source goes to stderr, ahead of the document.
    it("--triage-questions writes each skipped source to stderr before the report", async () => {
        const { d } = syncDependencies({ ok: false, kind: "pull", error: "bd dolt pull:\nexit 1" });
        const order: string[] = [];
        d.stdout = (text) => order.push(`stdout: ${text.slice(0, 1)}`);
        d.stderr = (text) => order.push(`stderr: ${text}`);
        expect(await main(["--triage-questions", "--json"], d)).toBe(0);
        expect(order).toEqual([
            "stderr: skipped: beads: the pull failed: bd dolt pull: exit 1",
            "stdout: {",
        ]);
    });

    it("--triage-questions writes nothing to stderr when no source is skipped", async () => {
        const { d, out, err } = syncDependencies({ ok: true });
        expect(await main(["--triage-questions", "--json"], d)).toBe(0);
        expect(err).toEqual([]);
        expect(out).toHaveLength(1);
    });

    // A step that only looks at what the run's context carries.
    function probe(seen: (string | undefined)[]): Step {
        return {
            id: "probe",
            run: async (ctx) => {
                seen.push(
                    ctx.io.beadsSync?.({ enabled: true, directory: "/probe" }) === undefined
                        ? undefined
                        : "sync",
                );
                return Promise.resolve({
                    step: "probe",
                    tier: "code",
                    outcome: "advance",
                    reasons: [],
                    data: {},
                });
            },
            render: () => "",
        };
    }

    it("a run's steps get the sync through the context", async () => {
        const seen: (string | undefined)[] = [];
        const { d, built, calls } = syncDependencies({ ok: true }, [probe(seen)]);
        expect(await main(["--apply"], d)).toBe(0);
        expect(seen).toEqual(["sync"]);
        expect(built).toEqual(["/probe"]);
        // The probe built the sync and did not use it: the run itself pulls nothing.
        expect(calls).toEqual([]);
    });
});

describe("main --host-request", () => {
    const STATUS = {
        schema: "autonomous.host-request.v1",
        op: "status",
        launches: [],
        askAgainMinutes: 100,
    };

    it("Status asked: prints one answer object for status and exits 0", async () => {
        const { d, out, err } = dependencies(undefined, { env: { AUTONOMOUS_STATE: state() } });

        expect(await main(["--host-request", JSON.stringify(STATUS)], d)).toBe(0);

        expect(out).toHaveLength(1);
        expect(JSON.parse(out[0]!)).toMatchObject({
            schema: "autonomous.host-answer.v1",
            op: "status",
            ok: true,
        });
        expect(err).toEqual([]);
    });

    it("Combined with another flag: prints the usage and exits 1", async () => {
        const { d, out, err } = dependencies(undefined);

        expect(await main(["--host-request", JSON.stringify(STATUS), "--apply"], d)).toBe(1);

        expect(out).toEqual([]);
        expect(err.join("\n")).toContain("Usage: /autonomous:run");
    });

    it("reads the request from a file when given its path", async () => {
        const dir = state();
        const file = join(dir, "request.json");
        writeFileSync(file, JSON.stringify({ ...STATUS, schema: "autonomous.host-request.v2" }));
        const { d, out } = dependencies(undefined, { env: { AUTONOMOUS_STATE: dir } });

        expect(await main(["--host-request", file], d)).toBe(0);

        expect(JSON.parse(out[0]!)).toMatchObject({
            op: "status",
            ok: false,
            unread: "autonomous.host-request.v2",
        });
    });

    it("answers a request it cannot read, and exits 0", async () => {
        const { d, out, err } = dependencies(undefined);

        expect(await main(["--host-request", "{"], d)).toBe(0);

        expect(out).toHaveLength(1);
        expect(JSON.parse(out[0]!)).toMatchObject({ op: null, ok: false });
        expect(err).toEqual([]);
    });

    it("answers a configuration that does not load, and exits 0", async () => {
        const dir = state();
        const config = join(dir, "config.json");
        writeFileSync(config, "{");
        const { d, out, err } = dependencies(undefined, {
            env: { AUTONOMOUS_CONFIG: config, AUTONOMOUS_STATE: dir },
        });
        const launch = {
            schema: "autonomous.host-request.v1",
            op: "launch",
            launch: "launch-1",
            loopMachine: "laptop",
            task: { source: "linear", id: "DOT-9" },
            stage: "implement",
        };

        expect(await main(["--host-request", JSON.stringify(launch)], d)).toBe(0);

        expect(out).toHaveLength(1);
        expect(JSON.parse(out[0]!)).toMatchObject({
            op: "launch",
            ok: false,
            reason: expect.stringContaining(config) as string,
        });
        expect(err).toEqual([]);
    });
});
