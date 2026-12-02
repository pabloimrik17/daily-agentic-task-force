// Spec qa-stage, "The QA stage", "QA prerequisites", "The QA skills are the running plugin's", "QA
// tools are never prerequisites", "Findings passed on to QA are read at launch" and "QA completion";
// design D4 and D11. The code review's checks without the review team skill, then the qa skill, the
// threads addressed to QA and the draft. No QA tool is checked: the session checks the tools its
// QA plan needs.

import { ADVERSARIAL_REVIEW_KEY } from "../code-review/prompt.ts";
import { readThreads } from "../code-review/threads.ts";
import {
    type Check,
    changeCheck,
    checkAll,
    leftStage,
    openspecChecks,
    openspecRepository,
    pluginSkillCheck,
} from "../openspec-stage.ts";
import { ADVERSARIAL_REVIEW_SKILL, QA_SKILL } from "../plugin-skill.ts";
import { opusHighArgs, type Stage } from "../stage.ts";
import { QA_SKILL_KEY, qaPrompt } from "./prompt.ts";
import { draftCheck } from "./read.ts";

// Both skills' commands name the plugin this run belongs to.
const CHECKS: readonly Check[] = [
    ...openspecChecks({ stage: "qa", workflows: {}, pullRequest: "required" }),
    changeCheck,
    pluginSkillCheck(ADVERSARIAL_REVIEW_SKILL, ADVERSARIAL_REVIEW_KEY, { resolveRoot: true }),
    pluginSkillCheck(QA_SKILL, QA_SKILL_KEY, { resolveRoot: true }),
    readThreads({ stage: "qa", resolved: true }),
    draftCheck,
];

export const qaStage: Stage = {
    id: "qa",
    emoji: "🧪",
    prerequisites: checkAll(CHECKS),
    repositoryPrerequisites: openspecRepository,
    agentArgs: opusHighArgs,
    prompt: qaPrompt,
    completed: leftStage("qa"),
};
