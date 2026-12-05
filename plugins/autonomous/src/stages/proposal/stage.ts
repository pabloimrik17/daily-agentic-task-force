// Spec proposal-stage, "Proposal prerequisites" and "Proposal completion". The checks run in
// order and stop at the first failure, so each reason names the one thing missing; together they
// read everything the prompt needs.

import type { TaskContext } from "../../context/types.ts";
import type { TrackerTask } from "../../label-triage/trackers/tracker.ts";
import { obsolescenceContext } from "../../obsolescence/definition.ts";
import { laggingLabel } from "../../obsolescence/lagging.ts";
import {
    type Check,
    CONTEXT_KEY,
    checkAll,
    leftStage,
    openspecChecks,
    openspecRepository,
} from "../openspec-stage.ts";
import { opusHighArgs, type Stage } from "../stage.ts";
import { proposalPrompt, WORKFLOW_KEY } from "./prompt.ts";

// The last definition, from the task context the checks above already read.
const lastDefinition: Check = (env, read) =>
    Promise.resolve(
        obsolescenceContext(
            env,
            JSON.parse(read[CONTEXT_KEY] ?? "null") as TaskContext,
            "proposal",
        ),
    );

// No open pull request is fine: the first attempt opens it. The last definition and then the
// lagging stage label come last (spec proposal-stage, "A lagging stage label fails the proposal prerequisites").
const CHECKS: readonly Check[] = [
    ...openspecChecks({
        stage: "proposal",
        workflows: { [WORKFLOW_KEY]: "propose" },
        pullRequest: "optional",
    }),
    lastDefinition,
    (env) => laggingLabel(env, "proposal"),
];

const left = leftStage("proposal");

// Left forward, closed, or returned to the grill (spec proposal-stage, "Proposal completion"); a
// returned task keeps its autonomy for the grill to confirm, so none is required here.
function completed(task: TrackerTask): boolean {
    const { labels } = task;
    return left(task) || (labels.includes("grill-me") && !labels.includes("proposal"));
}

export const proposalStage: Stage = {
    id: "proposal",
    emoji: "📝",
    prerequisites: checkAll(CHECKS),
    repositoryPrerequisites: openspecRepository,
    agentArgs: opusHighArgs,
    prompt: proposalPrompt,
    completed,
};
