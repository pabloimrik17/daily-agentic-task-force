// Carries out a `launch` request: this host's own launch step, for the unit the loop selected.

import { launchedAttempt, launchStepFor, type LaunchData } from "../attempts/launch.ts";
import { attemptOfLaunch } from "../attempts/record.ts";
import { listRecords } from "../attempts/state.ts";
import type { StepResult } from "../runner.ts";
import { pullHere, whyOutOfStep } from "./answer-beads.ts";
import type { AnsweringHost } from "./answering-host.ts";
import {
    failedAnswer,
    HOST_ANSWER_SCHEMA,
    type AnswerTo,
    type BeforeWrites,
    type LaunchRequest,
} from "./request.ts";
import { whyNotRead } from "./why-not-read.ts";

type Answer = BeforeWrites<AnswerTo<LaunchRequest>>;

// The pull ends within 120 s: this, and the 5 s of grace that exec gives a stopped child.
const PULL_MS = 115_000;

const DONE = { schema: HOST_ANSWER_SCHEMA, op: "launch", ok: true } as const;

// Called with the run lock held.
export async function answerLaunch(
    { launch, loopMachine, task, stage }: LaunchRequest,
    host: AnsweringHost,
): Promise<Answer> {
    const { ctx } = host;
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
    // Without a configuration nothing is pulled, and the launch step says why.
    const isPulled = task.source === "beads" && ctx.config.ok;
    const reason = isPulled ? whyOutOfStep(await pullHere(host, PULL_MS)) : null;
    return reason === null
        ? answerOf(await launchStepFor({ launch, loopMachine }, { task, stage }).run(ctx))
        : { ...DONE, outcome: "waits", waited: "beads-pull", reason };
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
