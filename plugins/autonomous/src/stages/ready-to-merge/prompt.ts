// Spec ready-to-merge-stage, "The ready to merge prompt" and "The stage never merges by hand and
// never changes the branch"; design D12. Short and closed: the run composes the question and does
// the merge, and the agent only relays them.

import { taskKey } from "../../attempts/record.ts";
import { briefingLines } from "../briefing-prompt.ts";
import { renderPrompt } from "../prompt.ts";
import type { StagePromptInput } from "../stage.ts";
import { readyToMergeOf } from "./read.ts";

const STAGE = "ready-to-merge";

function steps(task: string): string[] {
    return [
        `1. Give the human the briefing described below, then run \`/autonomous:run --apply --transition ${task} --from ${STAGE}\`. It checks the merge guards again, asks the human the merge question and applies the answer: it puts the question to the human with the question tool (AskUserQuestion), exactly as it was handed off, whatever the task's autonomy (a task carrying \`AFK\` is asked it as a task carrying \`HITL\` is), and passes the human's choice to answer mode unchanged, \`merge@<head commit>\` for \`Merge\` or \`later\` for \`Later\`, then relays what answer mode reports. Wait for the answer for as long as it takes. Never answer the question yourself, never choose an option for the human, never ask it again and never run answer mode yourself. Never end the session while it is unanswered: with no answer, write no result marker and stay. If the transition exits non-zero, it asked no question: tell the human the reason it reported, do not repeat the briefing, write no result marker, and stop.`,
        "2. Write the result marker by what answer mode reported in step 1: after an applied `merge@…`, with its `outcome` left `completed`; after an applied `later`, with its `outcome` set to `deferred`. When the answer is not applied (the merge failed: a guard failed, the head commit moved, GitHub refused the merge, or the task could not be closed), write no result marker: tell the human the reason answer mode reported, and stop.",
    ];
}

const CONSTRAINTS = [
    "- The answer mode invocation made by the command of step 1 is the only command run for the merge. Never merge the pull request any other way: no `gh pr merge`, no `gh api` call, no other tool.",
    "- Never edit, commit or push anything on the task's branch, and change nothing on the pull request: no comment, review, label, or draft or ready change.",
    "- Close no task and change no label yourself: answer mode does it after the merge.",
];

export function readyToMergePrompt(input: StagePromptInput): string {
    const { attempt, context } = input;
    const { number, title, url, head } = readyToMergeOf(context).pullRequest;
    const task = taskKey(attempt.task.source, attempt.task.id);
    const instructions = [
        `Ask the human whether to merge the task's pull request #${number} "${title}", ${url}, on its head commit \`${head}\`, and have the run apply their answer. The run composes the question and does the merge; you relay them. Do these steps in order, then stop.`,
        "",
        ...steps(task),
        "",
        "Briefing:",
        "",
        ...briefingLines(input, "short with pull request"),
        "",
        "Constraints:",
        "",
        ...CONSTRAINTS,
    ];
    return renderPrompt(input, instructions.join("\n"));
}
