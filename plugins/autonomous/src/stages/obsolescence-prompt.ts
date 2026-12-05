// Spec obsolescence-check, "The check opens the grill and proposal preparation", "The quick look",
// "The full judgement" and "Each outcome names its evidence"; design D1 and D2. The text of the
// check the grill-me and the proposal prompts share, written from the last definition the run read
// in code at launch, so the two stages cannot drift on what the check looks at.

import {
    LAST_DEFINITION_KEY,
    type LastDefinition,
    RETURN_REASON_KEY,
    type ReturnReason,
} from "../obsolescence/definition.ts";
import type { StageContext } from "./stage.ts";

export const CHECK_TITLE = "Obsolescence check";

const SOURCE: Record<LastDefinition["from"], string> = {
    grill: "the stage summary of the task's last grill",
    creation: "the task's creation, since it has never been grilled",
};

export function lastDefinitionOf(context: StageContext, stage: string): LastDefinition {
    const json = context[LAST_DEFINITION_KEY];
    if (json === undefined) {
        throw new Error(`the ${stage} prerequisites read no ${LAST_DEFINITION_KEY}`);
    }
    return JSON.parse(json) as LastDefinition;
}

// Absent when no proposal attempt left a stage summary since the last definition.
export function returnReasonOf(context: StageContext): ReturnReason | null {
    const json = context[RETURN_REASON_KEY];
    return json === undefined ? null : (JSON.parse(json) as ReturnReason);
}

function judgement({ ageDays, fullJudgement, fullJudgementAfterDays }: LastDefinition): string[] {
    return fullJudgement
        ? [
              `The full judgement applies: the last definition is ${ageDays} days old, older than the ${fullJudgementAfterDays} days after which it is made. Besides the quick look, judge whether the task still fits where the work is going: read the repository's specs, ADRs and glossaries, the decisions recorded since the last definition, and the state of the task's parent and sibling tasks.`,
          ]
        : [
              `No full judgement is needed: the last definition is ${ageDays} days old, within the ${fullJudgementAfterDays} days after which it is made. Take the quick look only.`,
          ];
}

// A grill that set the definition already weighed the work before it; a task never grilled has
// nothing weighed, so any work counts, even work done before the task was created (design D3).
function olderWork(definition: LastDefinition, since: string): string {
    return definition.from === "grill"
        ? `Work done before ${since} does not make the task obsolete: the grill that set that definition already weighed it.`
        : `The task was never grilled, so no grill weighed earlier work: any work counts, including work done before the task was created.`;
}

function quickLook(definition: LastDefinition, since: string): string {
    return definition.from === "grill"
        ? `is the task already done, or covered by work done since ${since}? Look at the pull requests merged and the commits made in the task's repository since ${since}, the tasks closed in its tracker since then, and the repository's OpenSpec specs and archived changes.`
        : "is the task already done, or covered by other work? Look at the pull requests merged and the commits made in the task's repository, the tasks closed in its tracker, and the repository's OpenSpec specs and archived changes, whenever they were done.";
}

// What the check is: the same text in both stages, ending with the outcomes. What each stage does
// with an outcome follows it, in the stage's own prompt.
export function checkLines(definition: LastDefinition): string[] {
    const since = definition.at.slice(0, 10);
    return [
        "Before any other work of this stage, check whether the task is still worth doing. It is a phase of this session: it adds no stage, no label and no session.",
        "",
        `The task's last definition is ${since}, from ${SOURCE[definition.from]}; it is ${definition.ageDays} days old. The run computed this in code.`,
        "",
        `- The quick look, always: ${quickLook(definition, since)} ${olderWork(definition, since)}`,
        `- ${judgement(definition).join(" ")}`,
        "",
        "End the check with one outcome:",
        "",
        "- **Still holds:** nothing makes the task obsolete or drifted.",
        "- **Obsolete:** the task is already done, covered by another task, or no longer makes sense.",
        "- **Drifted:** the task's definition no longer fits where the work is going.",
        "",
        "An obsolete or drifted outcome must name its evidence: a link to the pull request, the commit or the task, or the exact text the definition contradicts. Without evidence the task counts as still holding, however strong the suspicion.",
    ];
}
