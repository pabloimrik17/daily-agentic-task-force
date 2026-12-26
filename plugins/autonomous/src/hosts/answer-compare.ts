// Carries out a `compare` request: the comparison of `select`, with this host's account. The loop
// validates the choice.

import type { AnsweringHost } from "./answering-host.ts";
import { type AnswerTo, type CompareRequest, failedAnswer, HOST_ANSWER_SCHEMA } from "./request.ts";

// Called without the run lock.
export async function answerCompare(
    { op, model, effort, machineScope, candidates }: CompareRequest,
    { ctx }: AnsweringHost,
): Promise<AnswerTo<CompareRequest>> {
    const chosen = await ctx.io.selection({ model, effort, machineScope, candidates });
    return chosen.ok
        ? { schema: HOST_ANSWER_SCHEMA, op, ok: true, answer: chosen.answer }
        : failedAnswer(op, chosen.error);
}
