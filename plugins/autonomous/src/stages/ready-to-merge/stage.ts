// Spec ready-to-merge-stage, "The ready to merge stage" and "Ready to merge completion"; design
// D6 and D12. Launched whatever the task's autonomy, with no repository prerequisites: the merge
// guards and the change reading are its prerequisites.

import type { SessionTool } from "../../sessions/manager.ts";
import type { Stage } from "../stage.ts";
import { readyToMergePrompt } from "./prompt.ts";
import { readyToMergePrerequisites } from "./read.ts";

const STAGE = "ready-to-merge";

// No codex flags: the user's default model applies.
const AGENT_ARGS: Record<SessionTool, readonly string[]> = {
    claude: ["--model", "sonnet", "--effort", "low"],
    codex: [],
};

export const readyToMergeStage: Stage = {
    id: STAGE,
    emoji: "🚢",
    prerequisites: readyToMergePrerequisites,
    agentArgs: (tool) => [...AGENT_ARGS[tool]],
    prompt: readyToMergePrompt,
    // Answer mode closes the task only after the pull request reads back as merged.
    completed: ({ closed }) => closed,
    // A merge answered Later leaves the task in the stage; reconcile also needs the answer's record.
    deferred: ({ labels }) => labels.includes(STAGE),
};
