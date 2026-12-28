import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { answeringSteps, applyAnswers, type AnswerHandler } from "./answer-mode.ts";
import type { Answer } from "./args.ts";
import { config, trackers } from "./label-triage/test-fixtures.ts";
import { runTriagePush } from "./label-triage/triage-push.ts";
import { hasUnpushed } from "./label-triage/unpushed.ts";
import { main, type MainDeps as MainDependencies } from "./run.ts";
import type { AnswerContext, AnswerRecord, AnswerStatus, Step } from "./runner.ts";
import { fakeForges } from "./pull-request/test-fixtures.ts";

const STARTED = new Date("2026-10-17T09:00:00Z");
const CTX: AnswerContext = { config: config(), trackers: trackers([], {}) };

const answer = (id: string, ...values: string[]): Answer => ({ id, values });

const recordOf = (given: Answer, status: AnswerStatus): AnswerRecord => ({
    id: given.id,
    labels: given.values,
    status,
    detail: `${status} by the fake`,
});

// Records come back reversed, so applyAnswers must restore the answers' order.
function handler(id: string, status: AnswerStatus = "applied") {
    const calls: Answer[][] = [];
    const made: AnswerHandler = {
        id,
        answer: async (answers) => {
            calls.push([...answers]);
            return Promise.resolve(answers.map((given) => recordOf(given, status)).reverse());
        },
    };
    return { made, calls };
}

describe("applyAnswers routing", () => {
    it("gives a handler all its answers in one call, in input order, and returns the records in the answers' order", async () => {
        const triage = handler("label-triage");
        const transition = handler("transition");
        const answers = [
            answer("label-triage:beads:B-1:autonomy", "HITL"),
            answer("transition:linear:DOT-110", "AFK"),
            answer("label-triage:beads:B-2:scope", "personal"),
        ];

        const report = await applyAnswers([triage.made, transition.made], answers, CTX, STARTED);

        expect(triage.calls).toEqual([[answers[0], answers[2]]]);
        expect(transition.calls).toEqual([[answers[1]]]);
        expect(report).toEqual({
            schema: "autonomous.answers.v1",
            startedAt: "2026-10-17T09:00:00.000Z",
            outcome: "advance",
            answers: answers.map((given) => recordOf(given, "applied")),
        });
    });

    it("reaches the handler with id transition for an answer id that names the transition", async () => {
        const transition = handler("transition");
        const triage = handler("label-triage");
        const given = answer("transition:linear:DOT-110", "AFK");

        const report = await applyAnswers([triage.made, transition.made], [given], CTX, STARTED);

        expect(transition.calls).toEqual([[given]]);
        expect(triage.calls).toEqual([]);
        expect(report.answers).toEqual([recordOf(given, "applied")]);
    });

    it("hands the handler the context it was given", async () => {
        const seen: AnswerContext[] = [];
        const spy: AnswerHandler = {
            id: "transition",
            answer: async (answers, ctx) => {
                seen.push(ctx);
                return Promise.resolve(answers.map((given) => recordOf(given, "applied")));
            },
        };

        await applyAnswers([spy], [answer("transition:beads:B-1", "HITL")], CTX, STARTED);

        expect(seen).toEqual([CTX]);
        expect(seen[0]).toBe(CTX);
    });

    it("rejects an answer whose prefix names no handler and still processes the others", async () => {
        const triage = handler("label-triage");
        const stray = answer("nope:beads:B-1", "HITL", "grill-me");
        const known = answer("label-triage:beads:B-1:autonomy", "HITL");

        const report = await applyAnswers([triage.made], [stray, known], CTX, STARTED);

        expect(triage.calls).toEqual([[known]]);
        expect(report.outcome).toBe("not-evaluable");
        expect(report.answers).toEqual([
            {
                id: "nope:beads:B-1",
                labels: ["HITL", "grill-me"],
                status: "rejected",
                detail: "no step nope takes answers",
            },
            recordOf(known, "applied"),
        ]);
    });

    it("takes the whole id as the prefix when it holds no colon", async () => {
        const report = await applyAnswers([], [answer("loose", "HITL")], CTX, STARTED);

        expect(report.answers).toEqual([
            {
                id: "loose",
                labels: ["HITL"],
                status: "rejected",
                detail: "no step loose takes answers",
            },
        ]);
    });

    it.each<[AnswerStatus, "advance" | "not-evaluable"]>([
        ["applied", "advance"],
        ["skipped", "advance"],
        ["rejected", "not-evaluable"],
        ["failed", "not-evaluable"],
    ])("reports %s as %s", async (status, outcome) => {
        const report = await applyAnswers(
            [handler("transition", status).made],
            [answer("transition:beads:B-1", "HITL")],
            CTX,
            STARTED,
        );

        expect(report.outcome).toBe(outcome);
    });

    it("throws when a handler returns no record for an answer", async () => {
        const silent: AnswerHandler = {
            id: "label-triage",
            answer: async () => Promise.resolve([]),
        };

        await expect(
            applyAnswers([silent], [answer("label-triage:1", "HITL")], CTX, STARTED),
        ).rejects.toThrow("no record for answer label-triage:1");
    });
});

describe("answeringSteps", () => {
    const step = (id: string, answers?: Step["answer"]): Step => ({
        id,
        run: async () => Promise.reject(new Error(`${id} ran`)),
        render: () => "",
        ...(answers !== undefined && { answer: answers }),
    });

    it("keeps only the steps that take answers, in step order", () => {
        const takes = async () => Promise.resolve([]);
        const handlers = answeringSteps([
            step("reconcile"),
            step("label-triage", takes),
            step("select"),
            step("launch", takes),
        ]);

        expect(handlers.map((handled) => handled.id)).toEqual(["label-triage", "launch"]);
    });

    it("yields handlers that route like any other", async () => {
        const [handled] = answeringSteps([
            step("label-triage", async (answers) =>
                Promise.resolve(answers.map((given) => recordOf(given, "applied"))),
            ),
        ]);
        const given = answer("label-triage:beads:B-1:autonomy", "HITL");

        const report = await applyAnswers(
            handled === undefined ? [] : [handled],
            [given],
            CTX,
            STARTED,
        );

        expect(report.answers).toEqual([recordOf(given, "applied")]);
    });
});

// Spec triage-sync, "Record of unpushed answers": answer mode sets the record, in the state
// directory, when it applies a label-triage answer to a Beads task.
describe("main --answer and the record of unpushed answers", () => {
    const dir = mkdtempSync(join(tmpdir(), "autonomous-answer-record-"));
    const configPath = join(dir, "config.json");
    writeFileSync(configPath, JSON.stringify(config()));
    afterAll(() => {
        rmSync(dir, { recursive: true, force: true });
    });

    const unused = (): never => {
        throw new Error("unused");
    };
    const refused = async () => Promise.resolve({ ok: false as const, error: "unused" });
    let counter = 0;

    // The label-triage step takes the answers and gives each the status listed for its id.
    async function answered(...answers: [id: string, status: AnswerStatus][]) {
        counter += 1;
        const state = join(dir, `state-${counter}`);
        const step: Step = {
            id: "label-triage",
            run: async () => Promise.reject(new Error("a step ran")),
            render: () => "",
            answer: async (given) =>
                Promise.resolve(
                    given.map((one) =>
                        recordOf(one, answers.find(([id]) => id === one.id)?.[1] ?? "failed"),
                    ),
                ),
        };
        const err: string[] = [];
        const d: MainDependencies = {
            now: () => STARTED,
            env: { AUTONOMOUS_CONFIG: configPath, AUTONOMOUS_STATE: state },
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
            stdout: () => {},
            stderr: (text) => err.push(text),
            wait: async () => Promise.resolve(),
            stopSignal: () => new AbortController().signal,
            signalLoop: () => {},
            claude: refused,
            copyDir: dir,
            steps: [step],
        };
        const argv = ["--apply", ...answers.flatMap(([id]) => ["--answer", `${id}=AFK`])];
        await main(argv, d);
        return { set: await hasUnpushed(state), err };
    }

    it("Beads answer applied: sets the record", async () => {
        const result = await answered(["label-triage:beads:B-1:autonomy", "applied"]);
        expect(result).toEqual({ set: true, err: [] });
    });

    it("Only Linear answers: does not set the record", async () => {
        const result = await answered(["label-triage:linear:DOT-1:autonomy", "applied"]);
        expect(result).toEqual({ set: false, err: [] });
    });

    it("Beads answer not applied: does not set the record", async () => {
        const result = await answered(["label-triage:beads:B-1:autonomy", "skipped"]);
        expect(result).toEqual({ set: false, err: [] });
    });

    it("Beads answer applied but the record cannot be written: the warning says the answers will not be pushed", async () => {
        const state = join(dir, `state-${String(counter + 1)}`);
        mkdirSync(state);
        chmodSync(state, 0o500);
        try {
            const { set, err } = await answered(["label-triage:beads:B-1:autonomy", "applied"]);
            expect(set).toBe(false);
            expect(err).toHaveLength(1);
            expect(err[0]).toMatch(/this machine|not be pushed|never be pushed/);
            const report = await runTriagePush(
                {
                    state,
                    beads: () => {
                        throw new Error("Beads must not be contacted");
                    },
                },
                STARTED,
            );
            expect(report.outcome).toBe("nothing to push");
        } finally {
            chmodSync(state, 0o700);
        }
    });
});
