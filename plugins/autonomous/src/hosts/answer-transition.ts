// Carries out a `transition` request: this host's own transition mode, or its answer mode for the
// question that mode asked.

import { applyAnswers, unconfiguredAnswers } from "../answer-mode.ts";
import { transitionHandler } from "../transition/answer.ts";
import { runTransition, unconfiguredTransition } from "../transition/mode.ts";
import type { AnsweringHost } from "./answering-host.ts";
import {
    HOST_ANSWER_SCHEMA,
    type AnswerTo,
    type BeforeWrites,
    type TransitionRequest,
} from "./request.ts";

const DONE = { schema: HOST_ANSWER_SCHEMA, op: "transition", ok: true } as const;

// Called without the run lock.
export async function answerTransition(
    request: TransitionRequest,
    { ctx, now, openspecIn }: AnsweringHost,
): Promise<BeforeWrites<AnswerTo<TransitionRequest>>> {
    const { config: load, io } = ctx;
    if (!load.ok) {
        const failure = [load.path, load.error, ctx.now] as const;
        return request.action === "answer"
            ? { ...DONE, action: "answer", report: unconfiguredAnswers(...failure) }
            : { ...DONE, action: "leave", report: unconfiguredTransition(...failure) };
    }
    const { config } = load;
    const { state, git, pullRequests } = io;
    const trackers = io.trackers(config);
    const tools = { git, openspecIn, pullRequests, bots: config.review.external.bots };
    if (request.action === "answer") {
        const handlers = [transitionHandler(state, tools, undefined, now)];
        const answering = { config, trackers };
        const report = await applyAnswers(handlers, [request.answer], answering, ctx.now);
        return { ...DONE, action: "answer", report };
    }
    const dependencies = { config, trackers, state, ...tools, now };
    const report = await runTransition(
        request.task,
        dependencies,
        ctx.now,
        request.from ?? undefined,
    );
    return { ...DONE, action: "leave", report };
}
