import { describe, expect, it } from "vitest";

import type { AttemptId } from "../attempts/record.ts";
import { attemptDir, resultPath } from "../attempts/state.ts";
import { emptyContext } from "../context/shared.ts";
import { LAST_DEFINITION_KEY, type LastDefinition } from "../obsolescence/definition.ts";
import { workTask } from "../select/test-fixtures.ts";
import { AUTONOMY_OPTIONS } from "../transition/table.ts";
import { ADVERSARIAL_REVIEW_KEY, PLANNOTATOR_KEY, REVIEW_TEAM_KEY } from "./code-review/prompt.ts";
import { THREADS_KEY } from "./code-review/threads.ts";
import { EXTERNAL_REVIEW_KEY, type ExternalReviewContext } from "./external-review/read.ts";
import { APPLY_WORKFLOW_KEY } from "./implement/prompt.ts";
import {
    CHANGE_KEY,
    CONTEXT_KEY,
    HANDOFF_SKILL,
    PULL_REQUEST_KEY,
    UPDATE_WORKFLOW_KEY,
} from "./openspec-stage.ts";
import { WORKFLOW_KEY } from "./proposal/prompt.ts";
import { QA_SKILL_KEY } from "./qa/prompt.ts";
import { QA_PULL_REQUEST_KEY } from "./qa/read.ts";
import { STAGES } from "./registry.ts";
import type { StageContext, StageId } from "./stage.ts";
import { promptSection, startedAttempt } from "./test-fixtures.ts";
import { WRAP_UP_KEY, type WrapUpContext } from "./wrap-up/read.ts";

const CHANGE = { name: "x", archived: false, dir: "openspec/changes/x", unchecked: [] };

const LAST_DEFINITION: LastDefinition = {
    at: "2026-11-20T09:00:00.000Z",
    from: "grill",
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

// What the prerequisites of every stage with a blocked section read, together.
const CONTEXT: StageContext = {
    [HANDOFF_SKILL]: "The handoff skill.",
    [LAST_DEFINITION_KEY]: JSON.stringify(LAST_DEFINITION),
    [CONTEXT_KEY]: JSON.stringify(emptyContext()),
    [CHANGE_KEY]: CHANGE.name,
    [PULL_REQUEST_KEY]: JSON.stringify({
        number: 90,
        url: "https://github.com/demo/repo/pull/90",
        title: "feat: x",
    }),
    [WORKFLOW_KEY]: "/opsx:propose",
    [APPLY_WORKFLOW_KEY]: "/opsx:apply",
    [UPDATE_WORKFLOW_KEY]: "/opsx:update",
    verifyWorkflow: "/opsx:verify",
    [ADVERSARIAL_REVIEW_KEY]: "The adversarial review.",
    [REVIEW_TEAM_KEY]: "The review team.",
    [PLANNOTATOR_KEY]: "",
    [THREADS_KEY]: "[]",
    [QA_SKILL_KEY]: "The QA.",
    [QA_PULL_REQUEST_KEY]: JSON.stringify({ base: "main", head: "0ddba11" }),
    [EXTERNAL_REVIEW_KEY]: JSON.stringify(EXTERNAL_REVIEW),
    [WRAP_UP_KEY]: JSON.stringify(WRAP_UP),
};

const BLOCKED_STAGES: StageId[] = [
    "proposal",
    "implement",
    "verify",
    "code-review",
    "qa",
    "external-review",
    "wrap-up",
];

const PROMPTS = BLOCKED_STAGES.flatMap((stage) =>
    AUTONOMY_OPTIONS.map((autonomy) => {
        const id: AttemptId = `linear:DOT-121:${stage}:1`;
        const text =
            STAGES.get(stage)?.prompt({
                attempt: startedAttempt(id, stage, 1, "feature/DOT-121-x"),
                task: workTask("linear", "DOT-121", ["personal", autonomy, stage]),
                resultPath: resultPath(attemptDir("/state", id)),
                context: CONTEXT,
            }) ?? "";
        return { stage, autonomy, text };
    }),
).filter(({ text }) => /^### \d+\. If you are blocked$/m.test(text));

// Persist mode may fail after it posted the comment: the closing's recommendation is then on the
// task, a rerun posts no other, and `launch` reads the file as it stands (design D3 and A4).
describe("the recommendation of a session blocked after persist mode posted its comment", () => {
    it("every stage with a blocked section is covered", () => {
        expect(new Set(PROMPTS.map(({ stage }) => stage))).toEqual(new Set(BLOCKED_STAGES));
    });

    it.each(PROMPTS)(
        "$stage ($autonomy): the blocked step leaves the file as it is once the comment is posted, and else writes one for its own stage",
        ({ stage, text }) => {
            const step =
                promptSection(text, "If you are blocked")
                    .split("\n")
                    .find((line) => line.includes("--persist")) ?? "";

            expect(step).toContain(`a new attempt of \`${stage}\``);
            expect(step).toMatch(/\bposted\b/);
            expect(step).toMatch(/\bleave\b/i);
        },
    );
});
