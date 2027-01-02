import { isAutonomyLabel } from "../../label-contract/contract.ts";
import type { TrackerTask } from "../../label-triage/trackers/tracker.ts";
import { obsolescenceContext } from "../../obsolescence/definition.ts";
import { laggingLabel } from "../../obsolescence/lagging.ts";
import { transitionRow } from "../../transition/table.ts";
import { CONTEXT_KEY } from "../openspec-stage.ts";
import { notMet, type Stage, type StageEnv, type StagePrerequisites } from "../stage.ts";
import { loadSkills } from "../skills.ts";
import { textTrustFacts } from "../text-trust.ts";
import { GRILL_ME_SKILLS, grillMePrompt, SKILLS_PLUGIN } from "./prompt.ts";

// The task's context is read once, for the obsolescence check and the prompt, and the lagging stage
// label comes last, so a task that cannot launch for a missing skill costs no tracker, git or gh
// read.
async function prerequisites(env: StageEnv): Promise<StagePrerequisites> {
    const { tool, home, task, readers } = env;
    if (tool !== "claude") {
        return { ok: false, reason: `grill-me runs only with claude; sessions.tool is ${tool}` };
    }
    const skills = await loadSkills(home, SKILLS_PLUGIN, GRILL_ME_SKILLS);
    if (!skills.ok) {
        return notMet(skills);
    }
    const trust = await textTrustFacts(env);
    if (!trust.ok) {
        return notMet(trust);
    }
    const read = await readers.context.read(task);
    if (!read.ok) {
        const error = `cannot read the context of ${task.source} ${task.id}: ${read.error}`;
        return notMet({ ok: false, error, unreadable: true });
    }
    const obsolescence = obsolescenceContext(env, read.value, "grill-me");
    if (!obsolescence.ok) {
        return notMet(obsolescence);
    }
    const lagging = await laggingLabel(env, "grill-me");
    if (!lagging.ok) {
        return notMet(lagging);
    }
    const context = {
        ...skills.value,
        ...trust.value,
        [CONTEXT_KEY]: JSON.stringify(read.value),
        ...obsolescence.value,
    };
    return { ok: true, context };
}

const { from, to } = transitionRow("grill-me");

function isCompleted({ closed, labels }: TrackerTask): boolean {
    return (
        closed || (labels.includes(to) && !labels.includes(from) && labels.some(isAutonomyLabel))
    );
}

export const grillMeStage: Stage = {
    id: "grill-me",
    emoji: "🔥",
    prerequisites,
    prompt: grillMePrompt,
    completed: isCompleted,
};
