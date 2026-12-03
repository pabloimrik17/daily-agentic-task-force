import { isAutonomyLabel } from "../../label-contract/contract.ts";
import type { TrackerTask } from "../../label-triage/trackers/tracker.ts";
import { laggingLabel } from "../../obsolescence/lagging.ts";
import { transitionRow } from "../../transition/table.ts";
import {
    notMet,
    opusHighArgs,
    type Stage,
    type StageEnv,
    type StagePrerequisites,
} from "../stage.ts";
import { loadSkills } from "../skills.ts";
import { GRILL_ME_SKILLS, grillMePrompt, SKILLS_PLUGIN } from "./prompt.ts";

// The lagging stage label is read last, so a task that cannot launch for a missing skill costs no
// git or gh read.
async function prerequisites(env: StageEnv): Promise<StagePrerequisites> {
    const { tool, home } = env;
    if (tool !== "claude") {
        return { ok: false, reason: `grill-me runs only with claude; sessions.tool is ${tool}` };
    }
    const skills = await loadSkills(home, SKILLS_PLUGIN, GRILL_ME_SKILLS);
    if (!skills.ok) {
        return notMet(skills);
    }
    const lagging = await laggingLabel(env, "grill-me");
    return lagging.ok ? { ok: true, context: skills.value } : notMet(lagging);
}

const { from, to } = transitionRow("grill-me");

function completed({ closed, labels }: TrackerTask): boolean {
    return (
        closed || (labels.includes(to) && !labels.includes(from) && labels.some(isAutonomyLabel))
    );
}

export const grillMeStage: Stage = {
    id: "grill-me",
    emoji: "🔥",
    prerequisites,
    agentArgs: opusHighArgs,
    prompt: grillMePrompt,
    completed,
};
