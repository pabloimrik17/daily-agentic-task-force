// Carries out a `launch` request: this host's own launch step, for the unit the loop selected.

import { type LaunchData, launchedAttempt, launchStepFor } from "../attempts/launch.ts";
import { attemptOfLaunch } from "../attempts/record.ts";
import { listRecords } from "../attempts/state.ts";
import type { AutonomousConfig } from "../config.ts";
import type { StepResult } from "../runner.ts";
import { splitId } from "../select/readers/github.ts";
import type { AnsweringHost } from "./answering-host.ts";
import { type AnswerTo, failedAnswer, HOST_ANSWER_SCHEMA, type LaunchRequest } from "./request.ts";

type Answer = AnswerTo<LaunchRequest>;

const DONE = { schema: HOST_ANSWER_SCHEMA, op: "launch", ok: true } as const;

// Called with the run lock held.
export async function answerLaunch(
    { launch, loopMachine, task, stage }: LaunchRequest,
    { ctx }: AnsweringHost,
): Promise<Answer> {
    // Whatever became of it: one that never got its session is for `reconcile` to settle.
    const made = attemptOfLaunch(await listRecords(ctx.io.state), launch);
    if (made !== null) {
        return { ...DONE, outcome: "launched", attempt: launchedAttempt(made), warnings: [] };
    }
    // The launch step would say that the task is not open.
    const unread = ctx.config.ok ? whyNotRead(ctx.config.config, task) : null;
    if (unread !== null) {
        return failedAnswer("launch", unread);
    }
    return answerOf(await launchStepFor({ launch, loopMachine }, { task, stage }).run(ctx));
}

// Why this host's readers would not list the task, whether or not it is open.
function whyNotRead(
    { sources }: AutonomousConfig,
    { source, id }: LaunchRequest["task"],
): string | null {
    if (!sources[source].enabled) {
        return `${source} is not enabled`;
    }
    if (source !== "github") {
        return null;
    }
    const { repository } = splitId(id);
    return sources.github.repos.includes(repository)
        ? null
        : `sources.github.repos does not list ${repository}`;
}

function answerOf({ outcome, reasons, data }: StepResult<LaunchData>): Answer {
    const reason = reasons.join("; ");
    if (outcome === "advance" && data.attempt !== null) {
        // The first reason names the launch, which the loop tells in its own words.
        const warnings = reasons.slice(1);
        return { ...DONE, outcome: "launched", attempt: data.attempt, warnings };
    }
    return data.waited === undefined || data.waited === "repository"
        ? failedAnswer("launch", reason)
        : { ...DONE, outcome: "waits", waited: data.waited, reason };
}
