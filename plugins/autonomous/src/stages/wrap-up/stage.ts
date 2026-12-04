// Spec wrap-up-stage, "The wrap-up stage" and "Wrap-up completion"; design D9 of add-wrap-up-stage.
// External review's session in a work slot, with wrap-up's prerequisites and prompt.

import { leftStage, openspecRepository } from "../openspec-stage.ts";
import { opusHighArgs, type Stage } from "../stage.ts";
import { wrapUpPrerequisites } from "./prerequisites.ts";
import { wrapUpPrompt } from "./prompt.ts";

export const wrapUpStage: Stage = {
    id: "wrap-up",
    emoji: "🎁",
    prerequisites: wrapUpPrerequisites,
    repositoryPrerequisites: openspecRepository,
    agentArgs: opusHighArgs,
    prompt: wrapUpPrompt,
    completed: leftStage("wrap-up"),
    // A round that acted ends without a transition, so the task keeps its stage.
    roundEnded: ({ labels }) => labels.includes("wrap-up"),
};
