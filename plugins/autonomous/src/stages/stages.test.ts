import { mkdirSync, mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { launchStep } from "../attempts/launch.ts";
import { ATTEMPT_SCHEMA, parseAttemptId, type AttemptRecord } from "../attempts/record.ts";
import { tempState as temporaryState } from "../attempts/test-fixtures.ts";
import { ADVISED_STAGES } from "../config.ts";
import { workTask } from "../select/test-fixtures.ts";
import type { SessionSpec } from "../sessions/manager.ts";
import { codeReviewStage } from "./code-review/stage.ts";
import { externalReviewStage } from "./external-review/stage.ts";
import { grillMeStage } from "./grill-me/stage.ts";
import { implementStage } from "./implement/stage.ts";
import { proposalStage } from "./proposal/stage.ts";
import { qaStage } from "./qa/stage.ts";
import { readyToMergeStage } from "./ready-to-merge/stage.ts";
import { expectedMarker } from "./prompt.ts";
import { stageFor, STAGES } from "./registry.ts";
import { isStageId, STAGE_IDS, type StagePromptInput } from "./stage.ts";
import { selectedLaunch, stageEnv } from "./test-fixtures.ts";
import { testStage } from "./test.ts";
import { verifyStage } from "./verify/stage.ts";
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
