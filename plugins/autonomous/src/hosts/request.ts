// What the loop asks of the runner of another host and what that host answers, both as one JSON
// object. Everything these types embed is part of the version: a change to any of them that the
// other side would reject needs a new schema, or a host one release apart reads as malformed.

import type { Answer } from "../args.ts";
import type { DiscardReport } from "../attempts/discard.ts";
import type { TaskRef } from "../attempts/record.ts";
import type { StageLabel } from "../label-contract/contract.ts";
import type { SelectionAnswer, SelectionRequest } from "../select/types.ts";
import type { TransitionReport } from "../transition/mode.ts";
import { isTransitionStage, type TransitionStage } from "../transition/table.ts";
import {
    isFieldTrue,
    number,
    object,
    ParseError,
    string,
    stringArray,
    type Json,
} from "../validate.ts";
import {
    pushReport,
    unpushedWrites,
    type PushReport,
    type UnpushedWrites,
} from "./request-beads.ts";
import {
    field,
    filled,
    guarded,
    nullable,
    only,
    ROOT,
    shape,
    valuesOf,
    type ValueReader,
} from "./request-json.ts";
import { launchReport, type LaunchReport } from "./request-launch.ts";
import {
    answersReport,
    discardReport,
    transitionReport,
    type AnswersReport,
} from "./request-reports.ts";
import { statusReport, type StatusReport } from "./request-status.ts";
import { selectionAnswer, selectionRequest, stageLabel, taskRef } from "./request-task.ts";

export const HOST_REQUEST_SCHEMA = "autonomous.host-request.v2";
export const HOST_ANSWER_SCHEMA = "autonomous.host-answer.v2";

interface RequestOf<Op extends string> {
    schema: typeof HOST_REQUEST_SCHEMA;
    op: Op;
}

export interface StatusRequest extends RequestOf<"status"> {
    launches: string[]; // the identifiers of the launches open in the loop
    askAgainMinutes: number; // how long a merge answered `later` waits; the host has no loop to tell
}

// The host reads the task again itself, so the request only names it.
export interface LaunchRequest extends RequestOf<"launch"> {
    launch: string; // the launch's identifier; the same one never launches twice
    loopMachine: string; // the name of the machine whose loop asks
    task: TaskRef;
    stage: StageLabel;
}

export interface DiscardRequest extends RequestOf<"discard"> {
    launch: string;
    releaseWorkspace: boolean;
}

export type TransitionRequest = RequestOf<"transition"> &
    (
        | { action: "leave"; task: TaskRef; from: TransitionStage | null } // null: whichever stage it is in
        | { action: "answer"; answer: Answer } // to the question of an earlier `leave`
    );

export type CompareRequest = RequestOf<"compare"> & SelectionRequest;

export type PushRequest = RequestOf<"push">;

export type HostRequest =
    | StatusRequest
    | LaunchRequest
    | DiscardRequest
    | TransitionRequest
    | CompareRequest
    | PushRequest;

type HostOperation = HostRequest["op"];

interface AnswerOf<Op extends HostOperation> {
    schema: typeof HOST_ANSWER_SCHEMA;
    op: Op;
    ok: true;
}

export type StatusAnswer = AnswerOf<"status"> & StatusReport;

// With it the loop knows whether to send a `push` after an answer to an operation that may write.
interface Writes {
    beads: UnpushedWrites;
}

// What such an operation answers before the host adds that.
export type BeforeWrites<A> = A extends Writes ? Omit<A, "beads"> : A;

// A launch the host could not do its part of is a FailedAnswer.
export type LaunchAnswer = AnswerOf<"launch"> & LaunchReport & Writes;

export type DiscardAnswer = AnswerOf<"discard"> &
    ({ outcome: "reported"; session: boolean; report: DiscardReport } | { outcome: "busy" }) &
    Writes;

export type TransitionAnswer = AnswerOf<"transition"> &
    ({ action: "leave"; report: TransitionReport } | { action: "answer"; report: AnswersReport }) &
    Writes;

// As the model gave it: the loop checks that it chose a candidate.
export type CompareAnswer = AnswerOf<"compare"> & { answer: SelectionAnswer };

export type PushAnswer = AnswerOf<"push"> & PushReport;

// The host carried out nothing, or could not do its part.
export interface FailedAnswer {
    schema: typeof HOST_ANSWER_SCHEMA;
    op: HostOperation | null; // null when the request was malformed and named no known operation
    ok: false;
    reason: string;
}

// The answer to a request of a schema the host does not read. The operation is the request's own
// word, which may be none of the known ones, or null when it has none.
interface UnreadAnswer {
    schema: typeof HOST_ANSWER_SCHEMA;
    op: string | null;
    ok: false;
    reason: string;
    unread: string; // the request's schema
}

type DoneAnswer =
    | StatusAnswer
    | LaunchAnswer
    | DiscardAnswer
    | TransitionAnswer
    | CompareAnswer
    | PushAnswer;

export type HostAnswer = DoneAnswer | FailedAnswer | UnreadAnswer;

export type AnswerTo<R extends HostRequest> = Extract<DoneAnswer, { op: R["op"] }> | FailedAnswer;

interface Invalid {
    kind: "invalid";
    error: string;
}

type HostRequestParse =
    | Invalid
    | { kind: "request"; request: HostRequest }
    | { kind: "other-schema"; schema: string; op: string | null };

// `other-schema` whichever side does not read the other: `schema` is the answer's when the loop
// does not, and the request's own when the host does not.
type HostAnswerParse<R extends HostRequest> =
    | Invalid
    | { kind: "answer"; answer: AnswerTo<R> }
    | { kind: "other-schema"; schema: string };

const operation = valuesOf<HostOperation>({
    status: true,
    launch: true,
    discard: true,
    transition: true,
    compare: true,
    push: true,
});

// The schema is looked at before anything else, since another version may change all the rest.
function reading<T>(text: string, read: (root: Json, schema: string) => T): T | Invalid {
    let json: unknown;
    try {
        json = JSON.parse(text);
    } catch (error) {
        return { kind: "invalid", error: `not valid JSON (${(error as Error).message})` };
    }
    try {
        const root = object(json, ROOT);
        return read(root, string(root, "schema", ROOT));
    } catch (error) {
        if (error instanceof ParseError) return { kind: "invalid", error: error.message };
        throw error;
    }
}

export function parseHostRequest(text: string): HostRequestParse {
    return reading<HostRequestParse>(text, (root, schema) => {
        if (schema !== HOST_REQUEST_SCHEMA) {
            return {
                kind: "other-schema",
                schema,
                op: typeof root.op === "string" ? root.op : null,
            };
        }
        return { kind: "request", request: requestOf(root) };
    });
}

function requestOf(root: Json): HostRequest {
    const schema = HOST_REQUEST_SCHEMA;
    const op = operation(root, "op", ROOT);
    switch (op) {
        case "status": {
            only(root, ["launches", "askAgainMinutes"]);
            return {
                schema,
                op,
                launches: stringArray(root, "launches", ROOT),
                askAgainMinutes: number(root, "askAgainMinutes", ROOT),
            };
        }
        case "launch": {
            only(root, ["launch", "loopMachine", "task", "stage"]);
            return {
                schema,
                op,
                launch: filled(root, "launch", ROOT),
                loopMachine: filled(root, "loopMachine", ROOT),
                task: field(taskRef)(root, "task", ROOT),
                stage: stageLabel(root, "stage", ROOT),
            };
        }
        case "discard": {
            only(root, ["launch", "releaseWorkspace"]);
            return {
                schema,
                op,
                launch: filled(root, "launch", ROOT),
                releaseWorkspace: isFieldTrue(root, "releaseWorkspace", ROOT),
            };
        }
        case "transition": {
            return { schema, op, ...transitionOf(root) };
        }
        case "compare": {
            only(root, ["model", "effort", "machineScope", "candidates"]);
            return { schema, op, ...selectionRequest(root, ROOT) };
        }
        case "push": {
            only(root, []);
            return { schema, op };
        }
    }
}

const action = valuesOf<TransitionRequest["action"]>({ leave: true, answer: true });
const transitionStage = guarded(isTransitionStage, "a stage a task can leave");

const answerOf: ValueReader<Answer> = (value, path) => {
    const root = shape<Answer>(value, path, { id: true, values: true });
    return { id: filled(root, "id", path), values: stringArray(root, "values", path) };
};

function transitionOf(root: Json) {
    const asked = action(root, "action", ROOT);
    if (asked === "answer") {
        only(root, ["action", "answer"]);
        return { action: asked, answer: field(answerOf)(root, "answer", ROOT) };
    }
    only(root, ["action", "task", "from"]);
    return {
        action: asked,
        task: field(taskRef)(root, "task", ROOT),
        from: nullable(transitionStage)(root, "from", ROOT),
    };
}

// `request` is the one the text answers: an answer to anything else is malformed.
export function parseHostAnswer<R extends HostRequest>(
    text: string,
    request: R,
): HostAnswerParse<R> {
    return reading<HostAnswerParse<R>>(text, (root, schema) => {
        if (schema !== HOST_ANSWER_SCHEMA) {
            return { kind: "other-schema", schema };
        }
        const isOk = isFieldTrue(root, "ok", ROOT);
        if (!isOk && "unread" in root) {
            only(root, ["ok", "reason", "unread"]);
            string(root, "reason", ROOT);
            nullable(string)(root, "op", ROOT);
            return { kind: "other-schema", schema: filled(root, "unread", ROOT) };
        }
        const op = isOk ? operation(root, "op", ROOT) : nullable(operation)(root, "op", ROOT);
        if (op !== null && op !== request.op) {
            throw new ParseError(`$.op is ${op}, but the request was ${request.op}`);
        }
        // The operation is the request's, which the compiler cannot carry over to the answer.
        const answer = (isOk ? doneOf(root, request) : failedOf(root, op)) as AnswerTo<R>;
        return { kind: "answer", answer };
    });
}

function failedOf(root: Json, op: FailedAnswer["op"]): FailedAnswer {
    only(root, ["ok", "reason"]);
    return failedAnswer(op, string(root, "reason", ROOT));
}

export function failedAnswer(op: FailedAnswer["op"], reason: string): FailedAnswer {
    return { schema: HOST_ANSWER_SCHEMA, op, ok: false, reason };
}

const writesOf = (root: Json): Writes => ({ beads: field(unpushedWrites)(root, "beads", ROOT) });

function doneOf(root: Json, request: HostRequest): DoneAnswer {
    const done = { schema: HOST_ANSWER_SCHEMA, ok: true } as const;
    switch (request.op) {
        case "status": {
            only(root, [
                "ok",
                "version",
                "scope",
                "quota",
                "beads",
                "repositories",
                "launches",
                "tasks",
            ]);
            return { ...done, op: request.op, ...statusReport(root, ROOT, request.launches) };
        }
        case "launch": {
            return { ...done, op: request.op, ...launchReport(root), ...writesOf(root) };
        }
        case "discard": {
            return { ...done, op: request.op, ...discardedOf(root), ...writesOf(root) };
        }
        case "transition": {
            return {
                ...done,
                op: request.op,
                ...transitionedOf(root, request.action),
                ...writesOf(root),
            };
        }
        case "compare": {
            only(root, ["ok", "answer"]);
            return {
                ...done,
                op: request.op,
                answer: field(selectionAnswer)(root, "answer", ROOT),
            };
        }
        case "push": {
            return { ...done, op: request.op, ...pushReport(root) };
        }
    }
}

const discardOutcome = valuesOf<DiscardAnswer["outcome"]>({ reported: true, busy: true });

function discardedOf(root: Json) {
    const outcome = discardOutcome(root, "outcome", ROOT);
    if (outcome === "busy") {
        only(root, ["ok", "outcome", "beads"]);
        return { outcome };
    }
    only(root, ["ok", "outcome", "session", "report", "beads"]);
    return {
        outcome,
        session: isFieldTrue(root, "session", ROOT),
        report: field(discardReport)(root, "report", ROOT),
    };
}

function transitionedOf(root: Json, asked: TransitionRequest["action"]) {
    only(root, ["ok", "action", "report", "beads"]);
    const answered = action(root, "action", ROOT);
    if (answered !== asked) {
        throw new ParseError(`$.action is ${answered}, but the request was ${asked}`);
    }
    return answered === "answer"
        ? { action: answered, report: field(answersReport)(root, "report", ROOT) }
        : { action: answered, report: field(transitionReport)(root, "report", ROOT) };
}
