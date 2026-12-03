// Spec proposal-stage, "Proposal prerequisites" and "Proposal completion". The checks run in
// order and stop at the first failure, so each reason names the one thing missing; together they
// read everything the prompt needs.

import { laggingLabel } from "../../obsolescence/lagging.ts";
import {
    type Check,
    checkAll,
    leftStage,
    openspecChecks,
    openspecRepository,
} from "../openspec-stage.ts";
import { opusHighArgs, type Stage } from "../stage.ts";
import { proposalPrompt, WORKFLOW_KEY } from "./prompt.ts";

// No open pull request is fine: the first attempt opens it. The lagging stage label comes last
// (spec proposal-stage, "A lagging stage label fails the proposal prerequisites").
const CHECKS: readonly Check[] = [
    ...openspecChecks({
        stage: "proposal",
        workflows: { [WORKFLOW_KEY]: "propose" },
        pullRequest: "optional",
    }),
    (env) => laggingLabel(env, "proposal"),
];

export const proposalStage: Stage = {
    id: "proposal",
    emoji: "📝",
    prerequisites: checkAll(CHECKS),
    repositoryPrerequisites: openspecRepository,
    agentArgs: opusHighArgs,
    prompt: proposalPrompt,
    completed: leftStage("proposal"),
};
