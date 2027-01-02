import { mkdirSync, mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { launchStep } from "../attempts/launch.ts";
import {
    ATTEMPT_SCHEMA,
    parseAttemptId,
    type AttemptId,
    type AttemptRecord,
} from "../attempts/record.ts";
import { attemptDir, resultPath } from "../attempts/state.ts";
import { tempState as temporaryState } from "../attempts/test-fixtures.ts";
import { ADVISED_STAGES } from "../config.ts";
import { emptyContext } from "../context/shared.ts";
import type { AutonomyLabel } from "../label-contract/contract.ts";
import { LAST_DEFINITION_KEY, type LastDefinition } from "../obsolescence/definition.ts";
import { workTask } from "../select/test-fixtures.ts";
import type { SessionSpec } from "../sessions/manager.ts";
import { recommendableStages } from "../sessions/recommendation.ts";
import { AUTONOMY_OPTIONS } from "../transition/table.ts";
import { ADVERSARIAL_REVIEW_KEY, PLANNOTATOR_KEY, REVIEW_TEAM_KEY } from "./code-review/prompt.ts";
import { codeReviewStage } from "./code-review/stage.ts";
import { THREADS_KEY } from "./code-review/threads.ts";
import { EXTERNAL_REVIEW_KEY, type ExternalReviewContext } from "./external-review/read.ts";
import { externalReviewStage } from "./external-review/stage.ts";
import { GRILL_ME_SKILLS } from "./grill-me/prompt.ts";
import { grillMeStage } from "./grill-me/stage.ts";
import { APPLY_WORKFLOW_KEY } from "./implement/prompt.ts";
import { implementStage } from "./implement/stage.ts";
import {
    CHANGE_KEY,
    CONTEXT_KEY,
    PULL_REQUEST_KEY,
    UPDATE_WORKFLOW_KEY,
} from "./openspec-stage.ts";
import { WORKFLOW_KEY } from "./proposal/prompt.ts";
import { proposalStage } from "./proposal/stage.ts";
import { QA_SKILL_KEY } from "./qa/prompt.ts";
import { QA_PULL_REQUEST_KEY } from "./qa/read.ts";
import { qaStage } from "./qa/stage.ts";
import { READY_TO_MERGE_KEY, type ReadyToMergeContext } from "./ready-to-merge/read.ts";
import { readyToMergeStage } from "./ready-to-merge/stage.ts";
import { expectedMarker } from "./prompt.ts";
import { stageFor, STAGES } from "./registry.ts";
import {
    isStageId,
    STAGE_IDS,
    type Stage,
    type StageContext,
    type StageId,
    type StagePromptInput,
} from "./stage.ts";
import {
    NO_THREADS,
    promptSection,
    recommendationCases,
    selectedLaunch,
    stageEnv,
    startedAttempt,
} from "./test-fixtures.ts";
import { testStage } from "./test.ts";
import { verifyStage } from "./verify/stage.ts";
import { WRAP_UP_KEY, type WrapUpContext } from "./wrap-up/read.ts";
import { wrapUpStage } from "./wrap-up/stage.ts";

const ID = "linear:DOT-109:test:1";
const RESULT_PATH = "/state/attempts/linear/DOT-109/test/1/result.json";

function attempt(): AttemptRecord {
    return {
        schema: ATTEMPT_SCHEMA,
        id: ID,
        task: { source: "linear", id: "DOT-109", title: "Stage sessions" },
        stage: "test",
        attempt: 1,
        state: "started",
        history: [{ state: "started", at: "2026-10-17T10:00:00Z" }],
        taken: { added: "2026-10-17T10:00:00Z", removed: null },
        workspace: {
            manager: "worktrunk",
            repository: "/home/me/WebstormProjects/repo",
            inferredFrom: "project",
            branch: "feature/DOT-109-stage-sessions",
            path: "/home/me/WebstormProjects/repo-worktrees/feature-DOT-109-stage-sessions",
        },
        session: null,
        observed: null,
        cleanup: null,
        retained: null,
        agentArgs: null,
        named: false,
        advice: null,
    };
}

function input(description: string | null = "Do the thing."): StagePromptInput {
    return {
        attempt: attempt(),
        task: { ...workTask("linear", "DOT-109"), description },
        resultPath: RESULT_PATH,
        context: {},
    };
}

describe("the stage registry", () => {
    it("holds the test, grill-me, proposal, implement, verify, code-review, qa, external-review, wrap-up and ready-to-merge stages", () => {
        expect([...STAGES.keys()]).toEqual([
            "test",
            "grill-me",
            "proposal",
            "implement",
            "verify",
            "code-review",
            "qa",
            "external-review",
            "wrap-up",
            "ready-to-merge",
        ]);
        expect(stageFor("test")).toBe(testStage);
        expect(stageFor("grill-me")).toBe(grillMeStage);
        expect(stageFor("proposal")).toBe(proposalStage);
        expect(stageFor("implement")).toBe(implementStage);
        expect(stageFor("verify")).toBe(verifyStage);
        expect(stageFor("code-review")).toBe(codeReviewStage);
        expect(stageFor("qa")).toBe(qaStage);
        expect(stageFor("external-review")).toBe(externalReviewStage);
        expect(stageFor("wrap-up")).toBe(wrapUpStage);
        expect(stageFor("ready-to-merge")).toBe(readyToMergeStage);
    });

    it("Stage with rounds: external-review and wrap-up declare both the completion check and the check of an ended round", () => {
        const task = workTask("linear", "DOT-121", ["external-review"]);
        expect(externalReviewStage.completed(task)).toBe(false);
        expect(externalReviewStage.roundEnded?.(task)).toBe(true);
        expect([...STAGES.values()].filter((stage) => "roundEnded" in stage)).toEqual([
            externalReviewStage,
            wrapUpStage,
        ]);
    });
});

describe("the declared stages", () => {
    it("every declared stage has an implementation registered (design D10 of add-wrap-up-stage)", () => {
        expect(STAGE_IDS.filter((id) => stageFor(id) === undefined)).toEqual([]);
    });

    it("Record naming ready-to-merge: the stage is declared, so a record naming it is read whether or not a build implements it", () => {
        expect(isStageId("ready-to-merge")).toBe(true);
        expect(STAGE_IDS.at(-1)).toBe("ready-to-merge");
        expect(parseAttemptId("linear:DOT-121:ready-to-merge:1")).toMatchObject({
            stage: "ready-to-merge",
            attempt: 1,
        });
    });

    it("Stage that asks no merge: only ready-to-merge may declare the check of a deferred merge", () => {
        const declaring = [...STAGES.values()].filter((stage) => "deferred" in stage);
        expect(declaring.map((stage) => stage.id)).toEqual(["ready-to-merge"]);
    });

    it("Fixed arguments: a stage declares fixed arguments exactly when its claude session is not advised", () => {
        const advised = [...STAGES.values()].filter((stage) => stage.agentArgs === undefined);
        expect(advised.map((stage) => stage.id)).toEqual(ADVISED_STAGES);
    });
});

const PULL_REQUEST = { number: 90, url: "https://github.com/demo/repo/pull/90", title: "feat: x" };
const CHANGE = { name: "x", archived: false, dir: "openspec/changes/x", unchecked: [] };

const LAST_DEFINITION: LastDefinition = {
    at: "2026-11-20T09:00:00.000Z",
    from: "creation",
    ageDays: 10,
    fullJudgement: false,
    fullJudgementAfterDays: 30,
};

const EXTERNAL_REVIEW: ExternalReviewContext = {
    head: "0ddba11",
    bots: [],
    report: {
        findings: [],
        human: [],
        failedChecks: [],
        passedOn: [],
        bodies: [],
        accounted: [],
        leftOut: [],
        fixedRounds: 0,
        quiet: true,
    },
    rounds: 3,
};

const WRAP_UP: WrapUpContext = {
    head: "0ddba11",
    bots: [],
    report: {
        findings: [],
        failedChecks: [],
        botRequests: [],
        personRequests: [],
        bodies: [],
        conflict: null,
        leftOut: [],
        decisions: [],
        waiting: [],
        accounted: [],
        fixedRounds: 0,
        openBesidesRequests: false,
        quiet: true,
    },
    change: CHANGE,
    qa: null,
    rounds: { pushed: 0, limit: 3 },
};

const READY_TO_MERGE: ReadyToMergeContext = {
    pullRequest: { ...PULL_REQUEST, state: "OPEN", head: "0ddba11" },
    change: CHANGE,
};

const EVERY_CONTEXT: StageContext = {
    ...Object.fromEntries(GRILL_ME_SKILLS.map((skill) => [skill, `The ${skill} skill.`])),
    [LAST_DEFINITION_KEY]: JSON.stringify(LAST_DEFINITION),
    [CONTEXT_KEY]: JSON.stringify({ ...emptyContext(), createdAt: LAST_DEFINITION.at }),
    [CHANGE_KEY]: CHANGE.name,
    [PULL_REQUEST_KEY]: JSON.stringify(PULL_REQUEST),
    [WORKFLOW_KEY]: "/opsx:propose",
    [APPLY_WORKFLOW_KEY]: "/opsx:apply",
    [UPDATE_WORKFLOW_KEY]: "/opsx:update",
    verifyWorkflow: "/opsx:verify",
    [ADVERSARIAL_REVIEW_KEY]: "The adversarial review.",
    [REVIEW_TEAM_KEY]: "The review team.",
    [PLANNOTATOR_KEY]: "",
    [THREADS_KEY]: JSON.stringify(NO_THREADS),
    [QA_SKILL_KEY]: "The QA.",
    [QA_PULL_REQUEST_KEY]: JSON.stringify({ base: "main", head: "0ddba11" }),
    [EXTERNAL_REVIEW_KEY]: JSON.stringify(EXTERNAL_REVIEW),
    [WRAP_UP_KEY]: JSON.stringify(WRAP_UP),
    [READY_TO_MERGE_KEY]: JSON.stringify(READY_TO_MERGE),
};

const PERSISTS: Record<StageId, Record<AutonomyLabel, number>> = {
    test: { AFK: 0, HITL: 0 },
    "grill-me": { AFK: 1, HITL: 1 },
    proposal: { AFK: 3, HITL: 2 },
    implement: { AFK: 2, HITL: 1 },
    verify: { AFK: 2, HITL: 1 },
    "code-review": { AFK: 2, HITL: 1 },
    qa: { AFK: 2, HITL: 1 },
    "external-review": { AFK: 2, HITL: 2 },
    "wrap-up": { AFK: 2, HITL: 2 },
    "ready-to-merge": { AFK: 0, HITL: 0 },
};

const promptOf = (stage: Stage, autonomy: AutonomyLabel, number: number): string => {
    const id: AttemptId = `linear:DOT-121:${stage.id}:${number}`;
    return stage.prompt({
        attempt: startedAttempt(id, stage.id, number, "feature/DOT-121-x"),
        task: workTask("linear", "DOT-121", ["personal", autonomy, stage.id]),
        resultPath: resultPath(attemptDir("/state", id)),
        context: EVERY_CONTEXT,
    });
};

const EVERY_PROMPT = [...STAGES.values()].flatMap((stage) =>
    AUTONOMY_OPTIONS.map((autonomy) => {
        const id: AttemptId = `linear:DOT-121:${stage.id}:1`;
        const text = promptOf(stage, autonomy, 1);
        return { stage: stage.id, autonomy, id, text, persists: PERSISTS[stage.id][autonomy] };
    }),
);

const stepTargets = (text: string) =>
    [
        ...text.matchAll(/write your recommendation for (.*?),? to `[^`]*\/recommendation\.json`/g),
    ].map(([, target = ""]) => [...target.matchAll(/`([^`]+)`/g)].map(([, stage]) => stage));

describe("the session recommendation in every registered stage's prompt", () => {
    const asked = EVERY_PROMPT.filter(({ persists }) => persists > 0);

    it("the stages from grill-me to wrap-up ask for one", () => {
        expect([...new Set(asked.map(({ stage }) => stage))]).toEqual(
            STAGE_IDS.slice(STAGE_IDS.indexOf("grill-me"), STAGE_IDS.indexOf("wrap-up") + 1),
        );
    });

    it.each(asked)(
        "$stage ($autonomy): every persist command comes after recommendation.json in its own section",
        ({ id, text, persists }) => {
            const before = text.split(`/autonomous:run --apply --persist ${id}`).slice(0, -1);

            expect(before).toHaveLength(persists);
            for (const part of before) {
                expect(part.slice(part.lastIndexOf("\n### "))).toContain("/recommendation.json`");
            }
        },
    );

    it.each(asked)(
        "$stage ($autonomy): each stage it names is one persist mode accepts, and the steps and the list name the same",
        ({ stage, text, persists }) => {
            const steps = stepTargets(text);
            const listed = recommendationCases(text).map((line) => line.split("`", 2)[1]);

            expect(steps).toHaveLength(persists);
            expect(new Set(steps.flat())).toEqual(new Set(listed));
            expect(recommendableStages(stage)).toEqual(expect.arrayContaining(listed));
        },
    );

    it.each(asked)(
        "$stage ($autonomy): the blocked case appears only with the blocked section",
        ({ text }) => {
            const isBlocked = recommendationCases(text).some((line) =>
                line.includes('the section "If you are blocked"'),
            );

            expect(isBlocked).toBe(/^### \d+\. If you are blocked$/m.test(text));
        },
    );

    it.each(asked)(
        "$stage ($autonomy): the constraints section it cites holds the rule for the stage summary",
        ({ text }) => {
            expect(promptSection(text, "Constraints")).toMatch(
                /write no absolute path and no other detail of this machine .* the stage summary or the logbook entry/,
            );
        },
    );

    it.each(EVERY_PROMPT.filter(({ persists }) => persists === 0))(
        "$stage ($autonomy): names no recommendation and no persist mode",
        ({ text }) => {
            expect(text).not.toMatch(/recommend|--persist/i);
        },
    );
});

const BRIEFINGS: Record<StageId, Record<AutonomyLabel, "detailed" | "short" | "merge" | null>> = {
    test: { AFK: null, HITL: null },
    "grill-me": { AFK: "detailed", HITL: "detailed" },
    proposal: { AFK: null, HITL: "detailed" },
    implement: { AFK: null, HITL: "short" },
    verify: { AFK: null, HITL: "short" },
    "code-review": { AFK: null, HITL: "short" },
    qa: { AFK: null, HITL: "short" },
    "external-review": { AFK: null, HITL: "short" },
    "wrap-up": { AFK: null, HITL: "short" },
    "ready-to-merge": { AFK: "merge", HITL: "merge" },
};

describe("the briefing in every registered stage's prompt", () => {
    const cases = STAGES.values()
        .toArray()
        .flatMap((stage) =>
            AUTONOMY_OPTIONS.flatMap((autonomy) =>
                [1, 2].map((number) => ({
                    stage: stage.id,
                    autonomy,
                    number,
                    version: BRIEFINGS[stage.id][autonomy],
                    text: promptOf(stage, autonomy, number),
                })),
            ),
        );

    it.each(cases.filter(({ version }) => version === null))(
        "$stage ($autonomy), attempt $number: mentions none",
        ({ text }) => {
            expect(text).not.toMatch(/briefing/i);
        },
    );

    it.each(cases.filter(({ version }) => version !== null))(
        "$stage ($autonomy), attempt $number: asks for the $version version",
        ({ text, version, number }) => {
            expect(text.split("remind them of the task with a briefing")).toHaveLength(2);
            expect(text.includes("In at most 150 words")).toBe(version === "detailed");
            expect(text.includes("at most 60 words")).toBe(version !== "detailed");
            expect(text.includes("what its pull request changes")).toBe(version === "merge");
            expect(text.includes("This is another attempt at this stage for this task.")).toBe(
                number === 2,
            );
        },
    );
});

describe("expectedMarker", () => {
    it("parses as a marker for the attempt", () => {
        expect(JSON.parse(expectedMarker(ID))).toMatchObject({
            schema: "autonomous.result.v1",
            attempt: ID,
            outcome: "completed",
        });
    });
});

describe("the test stage", () => {
    it("has its id and emoji", () => {
        expect(testStage.id).toBe("test");
        expect(testStage.emoji).toBe("🧪");
    });

    it("names the marker path, the attempt id and the expected marker in its prompt", () => {
        const prompt = testStage.prompt(input());
        expect(prompt).toContain(RESULT_PATH);
        expect(prompt).toContain(ID);
        expect(prompt).toContain(expectedMarker(ID));
    });

    it("carries the task and its description verbatim", () => {
        const prompt = testStage.prompt(input("Line one.\n\nLine two."));
        expect(prompt).toContain("linear");
        expect(prompt).toContain("DOT-109");
        expect(prompt).toContain("Line one.\n\nLine two.");
    });

    it("says so when the task has no description", () => {
        expect(testStage.prompt(input(null))).toContain("(no description)");
    });

    it("asks only for the marker and no change to the repository", () => {
        const prompt = testStage.prompt(input());
        expect(prompt).toContain("Do not change any file of the repository");
        expect(prompt).toContain("then stop");
    });

    it.each(["claude", "codex"] as const)(
        "holds its prerequisites without any check for %s",
        async (tool) => {
            expect(await testStage.prerequisites(stageEnv({ tool }))).toEqual({
                ok: true,
                context: {},
            });
        },
    );

    it("always completes", () => {
        expect(testStage.completed(workTask())).toBe(true);
    });

    it("passes the model and effort for claude and the effort alone for codex", () => {
        expect(testStage.agentArgs?.("claude")).toEqual(["--model", "haiku", "--effort", "low"]);
        expect(testStage.agentArgs?.("codex")).toEqual(["-c", "model_reasoning_effort=low"]);
    });
});

describe("prerequisites that cannot be read", () => {
    let state: string;
    let root: string;
    let home: string;

    beforeEach(() => {
        state = temporaryState();
        root = mkdtempSync(join(tmpdir(), "stages-root-"));
        home = mkdtempSync(join(tmpdir(), "stages-home-"));
        mkdirSync(join(root, "dotfiles", ".git"), { recursive: true });
    });

    afterEach(async () => {
        await Promise.all(
            [state, root, home].map(async (dir) => rm(dir, { recursive: true, force: true })),
        );
    });

    const registry = () => join(home, ".claude", "plugins", "installed_plugins.json");

    it("Plugin registry cannot be read: unreadable with the read error, and launch waits with that reason", async () => {
        const ready = await grillMeStage.prerequisites(stageEnv({ tool: "claude", home }));
        const calls: string[] = [];
        const ctx = selectedLaunch({
            calls,
            task: workTask("linear", "DOT-122", ["personal", "HITL", "grill-me"]),
            stage: "grill-me",
            autonomy: "HITL",
            root,
            state,
            home,
            worktree: "/unused/worktree",
            readers: stageEnv().readers,
            specs: [],
        });

        const run = await launchStep.run(ctx);

        expect(ready).toMatchObject({
            ok: false,
            reason: expect.stringContaining(
                `cannot read the plugin registry ${registry()}`,
            ) as string,
            unreadable: true,
        });
        expect(run).toMatchObject({
            outcome: "wait",
            reasons: [ready.ok ? "unreachable" : ready.reason],
            data: { workspace: null, attempt: null },
        });
        expect(readdirSync(state)).toEqual([]);
    });

    it("Skill missing from a readable registry: fails, not as unreadable", async () => {
        mkdirSync(join(home, ".claude", "plugins"), { recursive: true });
        writeFileSync(registry(), JSON.stringify({ version: 2, plugins: {} }));

        const ready = await grillMeStage.prerequisites(stageEnv({ tool: "claude", home }));

        expect(ready).toMatchObject({
            ok: false,
            reason: expect.stringContaining("not installed") as string,
        });
        expect(ready).not.toHaveProperty("unreadable");
    });
});

describe("repository prerequisites of a stage", () => {
    it.each([
        ["test", testStage],
        ["grill-me", grillMeStage],
    ] as const)("Stage with no repository prerequisites: %s declares none", (_, stage) => {
        expect("repositoryPrerequisites" in stage).toBe(false);
    });

    describe("Supplied task in a repository that fails them", () => {
        let state: string;
        let root: string;

        beforeEach(() => {
            state = temporaryState();
            root = mkdtempSync(join(tmpdir(), "stages-root-"));
            mkdirSync(join(root, "dotfiles", ".git"), { recursive: true });
        });

        afterEach(async () => {
            await Promise.all(
                [state, root].map(async (dir) => rm(dir, { recursive: true, force: true })),
            );
        });

        it("launch waits with the repository prerequisites' reason, and nothing is written", async () => {
            const calls: string[] = [];
            const specs: SessionSpec[] = [];
            const task = workTask("linear", "DOT-121", ["personal", "AFK", "proposal"]);
            const ctx = selectedLaunch({
                calls,
                task,
                stage: "proposal",
                autonomy: "AFK",
                root,
                state,
                home: "/unused/home",
                worktree: "/unused/worktree",
                readers: stageEnv().readers,
                specs,
            });
            const repository = join(root, "dotfiles");
            const failed = await proposalStage.repositoryPrerequisites?.(repository);

            const run = await launchStep.run({
                ...ctx,
                args: { ...ctx.args, task: { source: "linear", id: "DOT-121" }, stage: "proposal" },
            });

            expect(failed).toMatchObject({ ok: false });
            expect(run).toMatchObject({
                outcome: "wait",
                reasons: [failed?.ok === false ? failed.reason : "unreachable"],
                data: { input: "supplied", workspace: null, attempt: null },
            });
            expect(readdirSync(state)).toEqual([]);
            expect(readdirSync(repository)).toEqual([".git"]);
            expect(calls.filter((call) => call.includes("addLabel"))).toEqual([]);
            expect(specs).toEqual([]);
        });
    });
});
