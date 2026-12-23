import type { AnsweringHost } from "./answering-host.ts";
import { type AnswerTo, failedAnswer, type CompareRequest } from "./request.ts";

// Called without the run lock.
export function answerCompare(
    request: CompareRequest,
    _host: AnsweringHost,
): Promise<AnswerTo<CompareRequest>> {
    return Promise.resolve(failedAnswer(request.op, "this version does not carry it out yet"));
}
