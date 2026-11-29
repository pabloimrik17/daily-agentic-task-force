// Spec ready-to-merge-stage, "The ready to merge prompt" and "The stage never merges by hand and
// never changes the branch"; design D12. Short and closed: the run composes the question and does
// the merge, and the agent only relays them.

import { taskKey } from "../../attempts/record.ts";
import { renderPrompt } from "../prompt.ts";
import type { StagePromptInput } from "../stage.ts";
import { readyToMergeOf } from "./read.ts";

const STAGE = "ready-to-merge";

function steps(task: string): string[] {
    return [
        `1. Run \`/autonomous:run --apply --transition ${task} --from ${STAGE}\`. It checks the merge guards again and hands off the merge question. If it exits non-zero, it asked no question: tell the human the reason it reported, write no result marker, and stop.`,
        "2. Put the handed-off merge question to the human with the question tool (AskUserQuestion), exactly as it was handed off, whatever the task's autonomy: a task carrying `AFK` is asked it as a task carrying `HITL` is. Wait for the answer for as long as it takes. Never answer it yourself, never choose an option for the human, and never end the session while it is unanswered: with no answer, write no result marker and stay.",
        "3. Pass the human's choice to answer mode unchanged, as the transition's procedure does it: `/autonomous:run --apply --answer '<question id>=<value>'`, with the id of the handed-off question and the value of the option the human chose, `merge@<head commit>` for `Merge` or `later` for `Later`. Never change the value, and never pass one the human did not choose.",
        "4. Write the result marker by what answer mode reports: after an applied `merge@…`, with its `outcome` left `completed`; after an applied `later`, with its `outcome` set to `deferred`. When the answer is not applied (the merge failed: a guard failed, the head commit moved, GitHub refused the merge, or the task could not be closed), write no result marker: tell the human the reason answer mode reported, and stop.",
    ];
}

const CONSTRAINTS = [
    "- The answer mode invocation of step 3 is the only command you run for the merge. Never merge the pull request any other way: no `gh pr merge`, no `gh api` call, no other tool.",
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
        "Constraints:",
        "",
        ...CONSTRAINTS,
    ];
    return renderPrompt(input, instructions.join("\n"));
}
