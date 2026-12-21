// Spec proposal-stage, "Proposal prerequisites" and "Proposal completion". The checks run in
// order and stop at the first failure, so each reason names the one thing missing; together they
// read everything the prompt needs.

import type { TaskContext } from "../../context/types.ts";
import type { TrackerTask } from "../../label-triage/trackers/tracker.ts";
import { obsolescenceContext } from "../../obsolescence/definition.ts";
import { laggingLabel } from "../../obsolescence/lagging.ts";
import {
    checkAll,
    CONTEXT_KEY,
    leftStage,
    openspecChecks,
    openspecRepository,
    type Check,
} from "../openspec-stage.ts";
import { opusHighArgs, type Stage } from "../stage.ts";
import { proposalPrompt, WORKFLOW_KEY } from "./prompt.ts";

// eslint-disable-next-line @typescript-eslint/require-await -- a stage check is async; this one has nothing to await
const lastDefinition: Check = async (env, read) =>
    obsolescenceContext(env, JSON.parse(read[CONTEXT_KEY] ?? "null") as TaskContext, "proposal");

// No open pull request is fine: the first attempt opens it. The last definition and then the
// lagging stage label come last.
const CHECKS: readonly Check[] = [
    ...openspecChecks({
        stage: "proposal",
        workflows: { [WORKFLOW_KEY]: "propose" },
        pullRequest: "optional",
    }),
    lastDefinition,
    async (env) => laggingLabel(env, "proposal"),
];

const hasLeftProposal = leftStage("proposal");

// A task returned to the grill keeps its autonomy for the grill to confirm, so none is required.
function isCompleted(task: TrackerTask): boolean {
    const { labels } = task;
    return hasLeftProposal(task) || (labels.includes("grill-me") && !labels.includes("proposal"));
}

export const proposalStage: Stage = {
    id: "proposal",
    emoji: "📝",
    prerequisites: checkAll(CHECKS),
    repositoryPrerequisites: openspecRepository,
    agentArgs: opusHighArgs,
    prompt: proposalPrompt,
    completed: isCompleted,
};
