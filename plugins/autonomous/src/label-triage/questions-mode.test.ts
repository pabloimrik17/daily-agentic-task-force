import { chmodSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { Source } from "../config.ts";
import { NOW } from "../quota-gate/test-fixtures.ts";
import {
    renderTriageQuestionsJson,
    renderTriageQuestionsSkipped,
    renderTriageQuestionsText,
    runTriageQuestions,
    TRIAGE_QUESTIONS_SCHEMA,
    unconfiguredTriageQuestions,
    type TriageQuestionsReport,
} from "./questions-mode.ts";
import { type FakeSyncOptions, fakeBeadsSync } from "./sync-fixtures.ts";
import { config, task, trackers } from "./test-fixtures.ts";
import type { Trackers } from "./trackers/tracker.ts";
import { readUnpushed, setUnpushed } from "./unpushed.ts";

// A state directory that every test of this file may write the record of unpushed answers to.
let state = "";

beforeEach(async () => {
    state = await mkdtemp(join(tmpdir(), "questions-mode-"));
});

afterEach(async () => {
    await rm(state, { recursive: true, force: true });
});

const WRITES = [
    "addLabel",
    "removeLabel",
    "createLabel",
    "recolourLabel",
    "addComment",
    "updateDescription",
    "closeTask",
    "cancelTask",
    "writeState",
] as const;

// The fixture's trackers with every write method recorded and refused, so a test can assert
// that nothing was written, whatever the fixture itself logs.
function readOnly(inner: Trackers, writes: string[]): Trackers {
    const guard = (source: Source) => {
        const tracker = { ...inner[source] };
        for (const method of WRITES) {
            tracker[method] = async () => {
                writes.push(`${source}:${method}`);
                return Promise.reject(new Error(`${method} is a write`));
            };
        }
        return tracker;
    };
    return { beads: guard("beads"), github: guard("github"), linear: guard("linear") };
}

async function run(
    listings: Parameters<typeof trackers>[1],
    config_ = config(),
    options: Parameters<typeof trackers>[2] = {},
) {
    const calls: string[] = [];
    const writes: string[] = [];
    const report = await runTriageQuestions(
        { config: config_, trackers: readOnly(trackers(calls, listings, options), writes), state },
        NOW,
    );
    return { report, calls, writes };
}

const headers = (questions: { header: string }[]) => questions.map((q) => q.header).toSorted();

// Three tasks lacking the scope and three lacking the autonomy, all marked.
const sixMarked = {
    github: [
        task("github", "gh-1", ["triage-me", "AFK", "proposal"]),
        task("github", "gh-2", ["triage-me", "HITL", "proposal"]),
        task("github", "gh-3", ["triage-me", "AFK", "implement"]),
    ],
    beads: [
        task("beads", "bd-1", ["triage-me", "work", "proposal"]),
        task("beads", "bd-2", ["triage-me", "personal", "proposal"]),
        task("beads", "bd-3", ["triage-me", "work", "implement"]),
    ],
};

describe("runTriageQuestions", () => {
    it("Marked tasks waiting: six marked tasks each lacking one group give six questions and no write", async () => {
        const { report, calls, writes } = await run(sixMarked);
        expect(report.outcome).toBe("advance");
        expect(report.marked).toBe(6);
        expect(headers(report.questions)).toEqual(
            ["bd-1", "bd-2", "bd-3", "gh-1", "gh-2", "gh-3"].toSorted(),
        );
        expect(writes).toEqual([]);
        // Every task was listed with its description, so reading the open tasks is the only
        // thing the mode asks of a tracker: no readTask, no listLabels, no write.
        expect(calls.toSorted()).toEqual(
            ["beads:listTasks", "github:listTasks", "linear:listTasks"].toSorted(),
        );
    });

    it("Nothing marked: the report counts no marked task and carries no question or handoff", async () => {
        const { report } = await run({
            github: [task("github", "gh-1", ["AFK", "proposal"])],
        });
        expect(report).toMatchObject({ outcome: "advance", marked: 0, questions: [], reasons: [] });
        expect(report.handoff).toBeUndefined();
        expect(renderTriageQuestionsText(report)).toBe(
            [
                `triage questions — started ${NOW.toISOString()}`,
                "outcome: advance",
                "no marked task",
            ].join("\n"),
        );
    });

    it("More questions than a round holds: the handoff carries 4 questions and remaining 2", async () => {
        const { report } = await run(sixMarked);
        expect(report.handoff?.questions).toEqual(report.questions.slice(0, 4));
        expect(report.handoff?.remaining).toBe(2);
        expect(renderTriageQuestionsText(report).split("\n").at(-1)).toBe(
            `handoff: ${JSON.stringify(report.handoff)}`,
        );
    });

    it("No question: a marked task whose groups are all present carries no handoff", async () => {
        const { report } = await run({
            github: [task("github", "gh-1", ["triage-me", "work", "AFK", "proposal"])],
        });
        expect(report.marked).toBe(1);
        expect(report.questions).toEqual([]);
        expect(report.handoff).toBeUndefined();
        expect(renderTriageQuestionsText(report)).toContain("marked: 1 task");
    });

    it("Description not listed: a marked Linear task with a question is read for its description", async () => {
        const { report, calls, writes } = await run(
            {
                linear: [
                    task("linear", "DOT-1", ["triage-me", "personal"]),
                    task("linear", "DOT-2", ["triage-me", "personal", "AFK", "proposal"]),
                    task("linear", "DOT-3", []),
                ],
            },
            config(),
            { linear: { descriptions: { "DOT-1": "Rework the importer" } } },
        );
        expect(report.questions.map((q) => q.question.split("\n").at(-1))).toEqual([
            "Description: Rework the importer",
        ]);
        // Only the task with a question is read: not the complete one, not the unmarked one.
        expect(calls.filter((call) => call.includes("readTask"))).toEqual([
            "linear:readTask:DOT-1",
        ]);
        expect(writes).toEqual([]);
    });

    it("Description unreadable: the question is listed without it and the mode still advances", async () => {
        const { report } = await run(
            { linear: [task("linear", "DOT-1", ["triage-me", "personal"])] },
            config(),
            { linear: { readErrors: { "DOT-1": "linear failed" } } },
        );
        expect(report.outcome).toBe("advance");
        expect(report.questions).toHaveLength(1);
        expect(report.questions[0]?.question).not.toContain("Description:");
    });

    it("an unmarked task with a doubt contributes no question", async () => {
        const { report } = await run({
            github: [task("github", "gh-1", ["AFK", "proposal"]), task("github", "gh-2", [])],
            beads: [task("beads", "bd-1", ["triage-me", "work", "proposal"])],
        });
        expect(report.marked).toBe(1);
        expect(headers(report.questions)).toEqual(["bd-1"]);
    });

    it("a marked task lacking both scope and autonomy contributes two questions", async () => {
        const { report } = await run({ github: [task("github", "gh-1", ["triage-me"])] });
        expect(report.questions.map((q) => q.id)).toHaveLength(2);
        expect(new Set(report.questions.map((q) => q.id)).size).toBe(2);
        expect(report.questions.map((q) => q.question.split("\n", 1)[0])).toEqual([
            'github gh-1 "Task gh-1": which scope label?',
            'github gh-1 "Task gh-1": which autonomy label?',
        ]);
    });

    it("asks a group that conflicting rule evidence leaves undecided, with the contract's reason", async () => {
        const config_ = config();
        config_.sources.linear = {
            enabled: true,
            scope: "personal",
            aliases: { work: ["nazaries"] },
        };
        const { report } = await run(
            { linear: [task("linear", "DOT-1", ["triage-me", "nazaries", "AFK", "proposal"])] },
            config_,
        );
        expect(report.questions).toHaveLength(1);
        expect(report.questions[0]?.question).toContain("invalid under the contract");
        expect(report.questions[0]?.question).toContain("conflicting evidence");
    });

    it("Source unreachable: the reason names Linear and the command, and no question is printed", async () => {
        const { report, writes } = await run({
            ...sixMarked,
            linear: "linear issue query --json: linear failed: unreachable",
        });
        expect(report.outcome).toBe("not-evaluable");
        expect(report.questions).toEqual([]);
        expect(report.handoff).toBeUndefined();
        expect(report.reasons).toEqual([
            "linear: linear issue query --json: linear failed: unreachable",
        ]);
        expect(writes).toEqual([]);
        const text = renderTriageQuestionsText(report);
        expect(text).toContain("reason: linear: linear issue query --json");
        expect(text).not.toContain("no marked task");
    });
});

describe("renderers", () => {
    it("emits one autonomous.triage-questions.v1 JSON document", async () => {
        const { report } = await run(sixMarked);
        const parsed = JSON.parse(renderTriageQuestionsJson(report)) as TriageQuestionsReport;
        expect(parsed).toMatchObject({
            schema: TRIAGE_QUESTIONS_SCHEMA,
            startedAt: NOW.toISOString(),
            outcome: "advance",
            marked: 6,
            skipped: [],
            reasons: [],
        });
        expect(parsed.schema).toBe("autonomous.triage-questions.v1");
        expect(parsed.questions).toHaveLength(6);
        expect(parsed.handoff?.remaining).toBe(2);
    });

    it("renders one stderr line per skipped source, each on one line, and none when none is skipped", async () => {
        const { report } = await run({});
        expect(renderTriageQuestionsSkipped(report)).toEqual([]);
        const skipped: TriageQuestionsReport = {
            ...report,
            skipped: [{ source: "beads", reason: "the pull failed: bd dolt pull:\n  exit 1" }],
        };
        expect(renderTriageQuestionsSkipped(skipped)).toEqual([
            "skipped: beads: the pull failed: bd dolt pull: exit 1",
        ]);
    });

    it("omits the handoff key from the JSON when there is no question", async () => {
        const { report } = await run({});
        expect(JSON.parse(renderTriageQuestionsJson(report))).not.toHaveProperty("handoff");
    });

    it("prints one block per question, then the handoff as the last line", async () => {
        const { report } = await run({
            github: [task("github", "gh-1", ["triage-me", "AFK", "proposal"])],
        });
        const lines = renderTriageQuestionsText(report).split("\n");
        expect(lines.slice(0, 3)).toEqual([
            `triage questions — started ${NOW.toISOString()}`,
            "outcome: advance",
            "marked: 1 task",
        ]);
        expect(lines[3]).toBe(`question ${report.questions[0]?.id}`);
        expect(lines).toContain('  github gh-1 "Task gh-1": which scope label?');
        expect(lines.at(-2)).toMatch(/^ {2}options: work \| personal \| Later$/);
        expect(lines.at(-1)).toMatch(/^handoff: /);
    });

    it("a configuration that cannot be loaded is one not-evaluable document with the error", () => {
        const report = unconfiguredTriageQuestions(
            "/c/config.json",
            "/c/config.json: missing",
            NOW,
        );
        expect(report).toEqual({
            schema: TRIAGE_QUESTIONS_SCHEMA,
            startedAt: NOW.toISOString(),
            outcome: "not-evaluable",
            marked: 0,
            questions: [],
            skipped: [],
            reasons: ["/c/config.json: missing"],
        });
        expect(unconfiguredTriageQuestions("/c/config.json", "unreadable", NOW).reasons).toEqual([
            "/c/config.json: unreadable",
        ]);
    });
});

// Spec autonomous-run, "Triage questions of one task".
describe("runTriageQuestions of one task", () => {
    const DOT = { source: "linear", id: "DOT-120" } as const;

    async function runTask(
        listings: Parameters<typeof trackers>[1],
        task: { source: Source; id: string } = DOT,
        config_ = config(),
    ) {
        const calls: string[] = [];
        const writes: string[] = [];
        const report = await runTriageQuestions(
            { config: config_, trackers: readOnly(trackers(calls, listings), writes), state, task },
            NOW,
        );
        return { report, calls, writes };
    }

    it("One marked task among several: lists one question, for the task, reading only its source", async () => {
        const { report, calls, writes } = await runTask({
            ...sixMarked,
            linear: [
                task("linear", "DOT-120", ["triage-me", "work", "proposal"]),
                task("linear", "DOT-121", ["triage-me", "work", "proposal"]),
            ],
        });
        expect(report.outcome).toBe("advance");
        expect(report.marked).toBe(1);
        expect(headers(report.questions)).toEqual(["DOT-120"]);
        expect(report.handoff?.questions).toEqual(report.questions);
        expect(calls).not.toContain("beads:listTasks");
        expect(calls).not.toContain("github:listTasks");
        expect(calls.filter((call) => call.endsWith(":listTasks"))).toEqual(["linear:listTasks"]);
        expect(writes).toEqual([]);
    });

    it("Task not marked: lists no question, carries no handoff and is advance", async () => {
        const { report } = await runTask({
            linear: [
                task("linear", "DOT-120", ["work", "AFK", "proposal"]),
                task("linear", "DOT-121", ["triage-me", "work", "proposal"]),
            ],
        });
        expect(report).toMatchObject({ outcome: "advance", marked: 0, questions: [], reasons: [] });
        expect(report.handoff).toBeUndefined();
    });

    it("Task not open: lists no question when its source does not list it", async () => {
        const { report } = await runTask({
            linear: [task("linear", "DOT-121", ["triage-me", "work", "proposal"])],
        });
        expect(report).toMatchObject({ outcome: "advance", marked: 0, questions: [] });
        expect(report.handoff).toBeUndefined();
    });

    it("Task of a disabled source: lists no question and reads no source", async () => {
        const base = config();
        const config_ = {
            ...base,
            sources: { ...base.sources, linear: { enabled: false, scope: "personal" as const } },
        };
        const { report, calls } = await runTask(
            { linear: [task("linear", "DOT-120", ["triage-me", "work", "proposal"])] },
            DOT,
            config_,
        );
        expect(report).toMatchObject({ outcome: "advance", marked: 0, questions: [] });
        expect(calls.filter((call) => call.endsWith(":listTasks"))).toEqual([]);
    });

    it("Source unreachable: is not evaluable and names the task's source", async () => {
        const { report } = await runTask({ linear: "boom" });
        expect(report.outcome).toBe("not-evaluable");
        expect(report.questions).toEqual([]);
        expect(report.reasons[0]).toContain("linear");
    });

    it("Source of another task unreachable: does not matter", async () => {
        const { report } = await runTask({
            linear: [task("linear", "DOT-120", ["triage-me", "work", "proposal"])],
            github: "boom",
        });
        expect(report.outcome).toBe("advance");
        expect(headers(report.questions)).toEqual(["DOT-120"]);
    });

    it("Combined with a task: the JSON report is one document", async () => {
        const { report } = await runTask({
            linear: [task("linear", "DOT-120", ["triage-me", "work", "proposal"])],
        });
        const json = renderTriageQuestionsJson(report);
        expect(JSON.parse(json)).toMatchObject({ schema: TRIAGE_QUESTIONS_SCHEMA, marked: 1 });
    });
});

// Spec triage-sync, "Pull at the start of the triage phase", "Beads database with no remote" and
// "Failed pull skips the Beads questions".
describe("runTriageQuestions pulls Beads first", () => {
    const withBeadsAndLinear = {
        beads: [task("beads", "bd-1", ["triage-me", "work", "proposal"])],
        linear: [task("linear", "DOT-1", ["triage-me", "work", "proposal"])],
    };
    const failedPull: FakeSyncOptions = {
        pull: { ok: false, kind: "pull", error: "bd dolt pull: exit 1" },
    };
    const syncCalls = (calls: string[]) => calls.filter((call) => call.startsWith("beads-sync:"));

    async function runSync(
        listings: Parameters<typeof trackers>[1],
        sync: FakeSyncOptions | null,
        options: { task?: { source: Source; id: string }; cfg?: ReturnType<typeof config> } = {},
    ) {
        const calls: string[] = [];
        const report = await runTriageQuestions(
            {
                config: options.cfg ?? config(),
                trackers: trackers(calls, listings),
                state,
                ...(sync === null ? {} : { beadsSync: fakeBeadsSync(calls, sync) }),
                ...(options.task === undefined ? {} : { task: options.task }),
            },
            NOW,
        );
        return { report, calls };
    }

    function withoutBeads() {
        const config_ = config();
        config_.sources.beads = { ...config_.sources.beads, enabled: false };
        return config_;
    }

    it("Beads pulled first: the pull and its conflict check come before the Beads tasks are listed", async () => {
        const { report, calls } = await runSync(withBeadsAndLinear, {});
        expect(report.outcome).toBe("advance");
        expect(report.skipped).toEqual([]);
        expect(headers(report.questions)).toEqual(["DOT-1", "bd-1"]);
        expect(calls.filter((call) => !call.includes(":readTask:"))).toEqual([
            "beads-sync:remotes",
            "beads-sync:pull",
            "beads:listTasks",
            "github:listTasks",
            "linear:listTasks",
        ]);
    });

    it("Single-machine tracker: no remote means no pull, no warning and both questions", async () => {
        const { report, calls } = await runSync(withBeadsAndLinear, {
            remotes: { ok: true, value: false },
        });
        expect(syncCalls(calls)).toEqual(["beads-sync:remotes"]);
        expect(report.skipped).toEqual([]);
        expect(report.reasons).toEqual([]);
        expect(headers(report.questions)).toEqual(["DOT-1", "bd-1"]);
        expect(renderTriageQuestionsText(report)).not.toContain("skipped");
    });

    it("Remote unreachable: Beads is left out, the reason is given and only the Linear question is asked", async () => {
        const { report, calls } = await runSync(withBeadsAndLinear, {
            pull: { ok: false, kind: "pull", error: "bd dolt pull: exit 1: unreachable" },
        });
        expect(report.outcome).toBe("advance");
        expect(report.reasons).toEqual([]);
        expect(report.skipped).toEqual([
            { source: "beads", reason: "the pull failed: bd dolt pull: exit 1: unreachable" },
        ]);
        expect(headers(report.questions)).toEqual(["DOT-1"]);
        expect(report.marked).toBe(1);
        expect(calls).not.toContain("beads:listTasks");
        expect(calls).toContain("linear:listTasks");
        expect(renderTriageQuestionsText(report)).toContain(
            "skipped: beads (the pull failed: bd dolt pull: exit 1: unreachable)",
        );
        const json = JSON.parse(renderTriageQuestionsJson(report)) as TriageQuestionsReport;
        expect(json.skipped).toEqual(report.skipped);
    });

    it("Unresolved conflict: Beads is left out and the reason says a conflict is unresolved", async () => {
        const { report, calls } = await runSync(withBeadsAndLinear, {
            pull: { ok: false, kind: "conflict", error: "bd conflicts list --json: 2 conflicts" },
        });
        expect(report.skipped).toEqual([
            {
                source: "beads",
                reason: "a conflict is unresolved: bd conflicts list --json: 2 conflicts",
            },
        ]);
        expect(headers(report.questions)).toEqual(["DOT-1"]);
        expect(calls).not.toContain("beads:listTasks");
    });

    it("Remote list fails: it counts as a failed pull", async () => {
        const { report, calls } = await runSync(withBeadsAndLinear, {
            remotes: { ok: false, error: "bd dolt remote list --json: boom" },
        });
        expect(report.skipped).toEqual([
            { source: "beads", reason: "the pull failed: bd dolt remote list --json: boom" },
        ]);
        expect(calls).not.toContain("beads-sync:pull");
        expect(calls).not.toContain("beads:listTasks");
    });

    it("Only Beads has questions: the report gives the reason, no question and no handoff, and advances", async () => {
        const { report } = await runSync({ beads: withBeadsAndLinear.beads }, failedPull);
        expect(report.outcome).toBe("advance");
        expect(report.questions).toEqual([]);
        expect(report.handoff).toBeUndefined();
        expect(report.skipped).toHaveLength(1);
    });

    it("a multi-line reason stays on the one skipped line of the text", async () => {
        const { report } = await runSync(withBeadsAndLinear, {
            pull: { ok: false, kind: "pull", error: "bd dolt pull: exit 1\nfirst\n  second" },
        });
        const lines = renderTriageQuestionsText(report).split("\n");
        expect(lines.filter((line) => line.startsWith("skipped:"))).toEqual([
            "skipped: beads (the pull failed: bd dolt pull: exit 1 first second)",
        ]);
        expect(lines.at(-1)).toMatch(/^handoff: /);
    });

    it("Task of another source: --task linear makes no sync call", async () => {
        const { report, calls } = await runSync(
            withBeadsAndLinear,
            {},
            { task: { source: "linear", id: "DOT-1" } },
        );
        expect(headers(report.questions)).toEqual(["DOT-1"]);
        expect(syncCalls(calls)).toEqual([]);
    });

    it("a Beads task: --task beads pulls, and lists no question when the pull fails", async () => {
        const target = { source: "beads", id: "bd-1" } as const;
        const pulled = await runSync(withBeadsAndLinear, {}, { task: target });
        expect(headers(pulled.report.questions)).toEqual(["bd-1"]);
        expect(pulled.calls).toContain("beads-sync:pull");
        const failed = await runSync(withBeadsAndLinear, failedPull, { task: target });
        expect(failed.report.questions).toEqual([]);
        expect(failed.report.skipped).toHaveLength(1);
        expect(failed.report.outcome).toBe("advance");
    });

    it("Beads not enabled: no sync call and nothing skipped", async () => {
        const { report, calls } = await runSync(withBeadsAndLinear, {}, { cfg: withoutBeads() });
        expect(headers(report.questions)).toEqual(["DOT-1"]);
        expect(report.skipped).toEqual([]);
        expect(syncCalls(calls)).toEqual([]);
    });

    it("without a sync dependency the mode reads Beads as before", async () => {
        const { report, calls } = await runSync(withBeadsAndLinear, null);
        expect(headers(report.questions)).toEqual(["DOT-1", "bd-1"]);
        expect(report.skipped).toEqual([]);
        expect(syncCalls(calls)).toEqual([]);
    });

    describe("the record of unpushed answers", () => {
        const cases: [string, FakeSyncOptions | null, { source: Source; id: string }?][] = [
            ["a successful pull", {}],
            ["a failed pull", failedPull],
            ["no remote", { remotes: { ok: true, value: false } }],
            ["a failed remote list", { remotes: { ok: false, error: "boom" } }],
            ["no sync dependency", null],
            ["--task of another source", {}, { source: "linear", id: "DOT-1" }],
        ];

        it.each(cases)("is cleared with %s", async (_name, sync, target) => {
            await setUnpushed(state, NOW);
            expect(await readUnpushed(state)).toBe(true);
            await runSync(withBeadsAndLinear, sync, target === undefined ? {} : { task: target });
            expect(await readUnpushed(state)).toBe(false);
        });

        it("is cleared with Beads not enabled", async () => {
            await setUnpushed(state, NOW);
            await runSync(withBeadsAndLinear, {}, { cfg: withoutBeads() });
            expect(await readUnpushed(state)).toBe(false);
        });

        it("a record that cannot be removed does not stop the questions of the other sources", async () => {
            await setUnpushed(state, NOW);
            chmodSync(state, 0o555);
            try {
                const { report } = await runSync(withBeadsAndLinear, {});
                expect(report.questions.length).toBeGreaterThan(0);
            } finally {
                chmodSync(state, 0o755);
            }
        });

        it("a record that cannot be removed does not stop a run with Beads not enabled", async () => {
            await setUnpushed(state, NOW);
            chmodSync(state, 0o555);
            try {
                const { report } = await runSync(withBeadsAndLinear, {}, { cfg: withoutBeads() });
                expect(report.outcome).toBe("advance");
            } finally {
                chmodSync(state, 0o755);
            }
        });
    });

    it("a Beads skip reason survives when another source then fails", async () => {
        const calls: string[] = [];
        const report = await runTriageQuestions(
            {
                config: config(),
                trackers: trackers(calls, {
                    beads: [task("beads", "bd-1", ["triage-me", "work", "proposal"])],
                    linear: "linear is down",
                }),
                state,
                beadsSync: fakeBeadsSync(calls, {
                    pull: { ok: false, kind: "pull", error: "bd dolt pull: exit 1: unreachable" },
                }),
            },
            NOW,
        );
        expect(report.outcome).toBe("not-evaluable");
        expect(report.skipped).toEqual([
            { source: "beads", reason: "the pull failed: bd dolt pull: exit 1: unreachable" },
        ]);
    });
});
