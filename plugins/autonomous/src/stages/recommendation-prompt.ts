import { RECOMMENDATION_REASON_MAX, RECOMMENDATION_SCHEMA } from "../sessions/recommendation.ts";
import { ADVICE_EFFORTS, ADVICE_MODELS } from "../sessions/advice.ts";
import { type TransitionStage, transitionRow } from "../transition/table.ts";
import type { StageId } from "./stage.ts";

const TITLE = "Session recommendation";

export interface Recommends {
    stage: Exclude<TransitionStage, "ready-to-merge">;
    rounds?: true; // a round that acted ends without the transition, so the stage comes again
    returnsTo?: StageId;
}

const code = (value: string) => `\`${value}\``;

function anyOf(values: readonly string[]): string {
    const quoted = values.map(code);
    return `${quoted.slice(0, -1).join(", ")} or ${quoted.at(-1) ?? ""}`;
}

const nextStage = ({ stage }: Recommends): StageId => transitionRow(stage).to;

export function closingTarget(recommends: Recommends): string {
    const next = code(nextStage(recommends));
    return recommends.rounds === true
        ? `${code(recommends.stage)} after a round that acted, or for ${next} after the quiet round,`
        : next;
}

export function writeRecommendation(path: string, target: string): string {
    return `Beside it, write your recommendation for ${target} to \`${path}\`, as "${TITLE}" in the stage summary section says.`;
}

// Ahead of the step's own rule for a failed persist mode, which starts with `OTHERWISE_FAILED`.
export const SETTLE_REFUSAL = `If it refuses the recommendation, settle that first, as "${TITLE}" says.`;
export const OTHERWISE_FAILED = "If it exits non-zero for any other reason";

function stageCases(recommends: Recommends, blockedTitle: string | null): string[] {
    const { stage, rounds, returnsTo } = recommends;
    const next = code(nextStage(recommends));
    return [
        ...(rounds === true
            ? [
                  `${code(stage)}, for the next round, after a round that acted.`,
                  `${next}, for the next stage, after the quiet round.`,
              ]
            : [`${next}, for the next stage, when you close this one.`]),
        ...(returnsTo === undefined ? [] : [`${code(returnsTo)}, when you return the task to it.`]),
        ...(blockedTitle === null
            ? []
            : [
                  `${code(stage)}, for a new attempt of this stage, when you follow the section "${blockedTitle}".`,
              ]),
    ].map((line) => `    - ${line}`);
}

const SHAPE = JSON.stringify(
    {
        schema: RECOMMENDATION_SCHEMA,
        stage: "<stage>",
        model: "<model>",
        effort: "<effort>",
        reason: "<reason>",
    },
    null,
    2,
);

const VALUES = [
    `- \`model\`: ${anyOf(ADVICE_MODELS)}.`,
    `- \`effort\`: ${anyOf(ADVICE_EFFORTS)}.`,
    `- \`reason\`: one to three sentences, ${RECOMMENDATION_REASON_MAX} characters at most, on what you learnt that the task's text and the size of its change do not show: how risky the change turned out, what is still open, whether the next session only checks. Say also what in the work you did is hard to check.`,
    "",
    "Any model may be combined with any effort, from the cheapest to the most capable. Judge the work that comes next, not the work you did: neither your own model and effort nor the stage's usual ones are a reference.",
    "",
    "Persist mode shows the recommendation on the task, after the stage summary, so the reason follows the stage summary's rules: as the constraints section says, no absolute path and no other detail of this machine.",
];

const REFUSED =
    "Persist mode checks the file before it saves anything, and has refused the recommendation when its report names a fault in `recommendation.json`: correct the file as the report says and run persist mode again. If it refuses the recommendation a second time, delete the file and run persist mode once more. A refusal is never a blocker and never counts as a failed run of persist mode. Any other failure, one left after these runs included, falls under the rule of the step you came from.";

const SAVED =
    "Once persist mode has posted the stage summary, even in a run that then failed, the recommendation is final: leave the file as it is, or absent, even when the transition is then refused or left for later.";

export function recommendationLines(
    path: string,
    recommends: Recommends,
    blockedTitle: string | null,
): string[] {
    return [
        `#### ${TITLE}`,
        "",
        "Beside the stage summary, leave one recommendation: the model and the effort for the session that comes next on this task. You know the task better than the launch of that session does; a judgement made there weighs your recommendation, and decides. It is yours alone: write it, and settle any refusal of it, without asking the human.",
        "",
        `Write it to \`${path}\` before you run persist mode, in exactly this shape:`,
        "",
        "```json",
        SHAPE,
        "```",
        "",
        "- `stage`: the stage of the session that comes next:",
        ...stageCases(recommends, blockedTitle),
        ...VALUES,
        "",
        REFUSED,
        "",
        SAVED,
    ];
}
