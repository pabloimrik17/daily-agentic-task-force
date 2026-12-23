import type { AnsweringHost } from "./answering-host.ts";
import { type AnswerTo, failedAnswer, type TransitionRequest } from "./request.ts";

// Called without the run lock.
export function answerTransition(
    request: TransitionRequest,
    _host: AnsweringHost,
): Promise<AnswerTo<TransitionRequest>> {
    return Promise.resolve(failedAnswer(request.op, "this version does not carry it out yet"));
}
