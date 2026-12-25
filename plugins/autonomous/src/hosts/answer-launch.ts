// Carries out a `launch` request: this host's own launch step, for the unit the loop selected.

import { type LaunchData, launchedAttempt, launchStepFor } from "../attempts/launch.ts";
import { attemptOfLaunch } from "../attempts/record.ts";
import { listRecords } from "../attempts/state.ts";
import type { StepResult } from "../runner.ts";
import type { AnsweringHost } from "./answering-host.ts";
import { type AnswerTo, failedAnswer, HOST_ANSWER_SCHEMA, type LaunchRequest } from "./request.ts";
import { whyNotRead } from "./why-not-read.ts";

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

function answerOf({ outcome, reasons, data }: StepResult<LaunchData>): Answer {
    const reason = reasons.join("; ");
    if (outcome === "advance" && data.attempt !== null) {
        // The first reason names the launch, which the loop tells in its own words.
        const warnings = reasons.slice(1);
        return { ...DONE, outcome: "launched", attempt: data.attempt, warnings };
    }
    const { waited } = data;
    return waited === undefined || waited === "repository" || waited === "no-time-left"
        ? failedAnswer("launch", reason)
        : { ...DONE, outcome: "waits", waited, reason };
}
