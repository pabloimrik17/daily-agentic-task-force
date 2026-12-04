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
