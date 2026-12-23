import type { AnsweringHost } from "./answering-host.ts";
import { type AnswerTo, failedAnswer, type DiscardRequest } from "./request.ts";

// Called with the run lock held.
export function answerDiscard(
    request: DiscardRequest,
    _host: AnsweringHost,
): Promise<AnswerTo<DiscardRequest>> {
    return Promise.resolve(failedAnswer(request.op, "this version does not carry it out yet"));
}
