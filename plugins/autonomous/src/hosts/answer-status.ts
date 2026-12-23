import type { AnsweringHost } from "./answering-host.ts";
import { type AnswerTo, failedAnswer, type StatusRequest } from "./request.ts";

// `locked`: whether this request holds the run lock. Without it, another run does, and nothing may be
// changed.
export function answerStatus(
    request: StatusRequest,
    _host: AnsweringHost,
    _locked: boolean,
): Promise<AnswerTo<StatusRequest>> {
    return Promise.resolve(failedAnswer(request.op, "this version does not carry it out yet"));
}
