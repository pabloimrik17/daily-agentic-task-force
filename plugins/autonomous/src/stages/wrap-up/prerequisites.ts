// Spec wrap-up-stage, "Wrap-up prerequisites"; design D5 and D9 of add-wrap-up-stage. External
// review's checks, with the change read active or archived, and wrap-up's read of the pull request
// in place of external review's. The threads a code review published are in wrap-up's report. The
// qa skill is read for the replay of QA scenarios, as a QA reads it.

import { ADVERSARIAL_REVIEW_KEY } from "../code-review/prompt.ts";
import {
    type Check,
    checkAll,
    openspecChecks,
    pluginSkillCheck,
    wrapUpChangeCheck,
} from "../openspec-stage.ts";
import { ADVERSARIAL_REVIEW_SKILL, QA_SKILL } from "../plugin-skill.ts";
import { QA_SKILL_KEY } from "../qa/prompt.ts";
import { wrapUpCheck } from "./read.ts";

const CHECKS: readonly Check[] = [
    ...openspecChecks({ stage: "wrap-up", workflows: {}, pullRequest: "required" }),
    wrapUpChangeCheck,
    pluginSkillCheck(ADVERSARIAL_REVIEW_SKILL, ADVERSARIAL_REVIEW_KEY, { resolveRoot: true }),
    pluginSkillCheck(QA_SKILL, QA_SKILL_KEY, { resolveRoot: true }),
    wrapUpCheck,
];

export const wrapUpPrerequisites = checkAll(CHECKS);
