// The reports a host answers with whole, for the loop's machine to print as its own.

import type { applyAnswers } from "../answer-mode.ts";
import type { DiscardReport } from "../attempts/discard.ts";
import type { AnswerRecord, AnswerStatus, HandoffOption, HandoffQuestion } from "../runner.ts";
import type { TransitionReport } from "../transition/mode.ts";
import { choice, isFieldTrue, number, optional, string, stringArray } from "../validate.ts";
import {
    field,
    list,
    nullable,
    present,
    shape,
    valuesOf,
    type ValueReader,
} from "./request-json.ts";
import { attemptIdOf, source, taskRef } from "./request-task.ts";

export type AnswersReport = Awaited<ReturnType<typeof applyAnswers>>;

const outcome = valuesOf<"advance" | "not-evaluable">({ advance: true, "not-evaluable": true });

type Removed = DiscardReport["removed"];

const removed: ValueReader<Removed> = (value, path) => {
    const root = shape<Removed>(value, path, { session: true, taken: true, workspace: true });
    return {
        session: isFieldTrue(root, "session", path),
        taken: isFieldTrue(root, "taken", path),
        workspace: isFieldTrue(root, "workspace", path),
    };
};

type DiscardConfig = NonNullable<DiscardReport["config"]>;

const discardConfig: ValueReader<DiscardConfig> = (value, path) => {
    const root = shape<DiscardConfig>(value, path, { path: true, error: true, defaulted: true });
    return present({
        path: optional(root, "path", path, string),
        error: optional(root, "error", path, string),
        defaulted: optional(root, "defaulted", path, stringArray),
    });
};

export const discardReport: ValueReader<DiscardReport> = (value, path) => {
    const root = shape<DiscardReport>(value, path, {
        schema: true,
        startedAt: true,
        outcome: true,
        attempt: true,
        task: true,
        found: true,
        removed: true,
        reasons: true,
        notes: true,
        config: true,
    });
    return present({
        schema: choice(root, "schema", path, ["autonomous.discard.v1"]),
        startedAt: string(root, "startedAt", path),
        outcome: outcome(root, "outcome", path),
        attempt: nullable(field(attemptIdOf))(root, "attempt", path),
        task: nullable(field(taskRef))(root, "task", path),
        found: list(attemptIdOf)(root, "found", path),
        removed: field(removed)(root, "removed", path),
        reasons: stringArray(root, "reasons", path),
        notes: stringArray(root, "notes", path),
        config: optional(root, "config", path, field(discardConfig)),
    });
};

type ConfigFailure = NonNullable<TransitionReport["config"]>;

const configFailure: ValueReader<ConfigFailure> = (value, path) => {
    const root = shape<ConfigFailure>(value, path, { path: true, error: true });
    return { path: string(root, "path", path), error: string(root, "error", path) };
};

type TransitionTask = NonNullable<TransitionReport["task"]>;

const transitionTask: ValueReader<TransitionTask> = (value, path) => {
    const root = shape<TransitionTask>(value, path, {
        source: true,
        id: true,
        title: true,
        labels: true,
    });
    return {
        source: source(root, "source", path),
        id: string(root, "id", path),
        title: string(root, "title", path),
        labels: stringArray(root, "labels", path),
    };
};

const handoffOption: ValueReader<HandoffOption> = (value, path) => {
    const root = shape<HandoffOption>(value, path, { label: true, value: true, description: true });
    return {
        label: string(root, "label", path),
        value: nullable(string)(root, "value", path),
        description: string(root, "description", path),
    };
};

const handoffQuestion: ValueReader<HandoffQuestion> = (value, path) => {
    const root = shape<HandoffQuestion>(value, path, {
        id: true,
        step: true,
        header: true,
        question: true,
        options: true,
        multiSelect: true,
    });
    return {
        id: string(root, "id", path),
        step: string(root, "step", path),
        header: string(root, "header", path),
        question: string(root, "question", path),
        options: list(handoffOption)(root, "options", path),
        multiSelect: isFieldTrue(root, "multiSelect", path),
    };
};

type Handoff = NonNullable<TransitionReport["handoff"]>;

const handoff: ValueReader<Handoff> = (value, path) => {
    const root = shape<Handoff>(value, path, { questions: true, remaining: true });
    return {
        questions: list(handoffQuestion)(root, "questions", path),
        remaining: number(root, "remaining", path),
    };
};

export const transitionReport: ValueReader<TransitionReport> = (value, path) => {
    const root = shape<TransitionReport>(value, path, {
        schema: true,
        startedAt: true,
        outcome: true,
        applied: true,
        task: true,
        reasons: true,
        handoff: true,
        config: true,
    });
    return present({
        schema: choice(root, "schema", path, ["autonomous.transition.v1"]),
        startedAt: string(root, "startedAt", path),
        outcome: outcome(root, "outcome", path),
        applied: isFieldTrue(root, "applied", path),
        task: nullable(field(transitionTask))(root, "task", path),
        reasons: stringArray(root, "reasons", path),
        handoff: optional(root, "handoff", path, field(handoff)),
        config: optional(root, "config", path, field(configFailure)),
    });
};

const answerStatus = valuesOf<AnswerStatus>({
    applied: true,
    skipped: true,
    rejected: true,
    failed: true,
});

const answerRecord: ValueReader<AnswerRecord> = (value, path) => {
    const root = shape<AnswerRecord>(value, path, {
        id: true,
        labels: true,
        status: true,
        detail: true,
    });
    return {
        id: string(root, "id", path),
        labels: stringArray(root, "labels", path),
        status: answerStatus(root, "status", path),
        detail: string(root, "detail", path),
    };
};

export const answersReport: ValueReader<AnswersReport> = (value, path) => {
    const root = shape<AnswersReport>(value, path, {
        schema: true,
        startedAt: true,
        outcome: true,
        answers: true,
        config: true,
    });
    return present({
        schema: choice(root, "schema", path, ["autonomous.answers.v1"]),
        startedAt: string(root, "startedAt", path),
        outcome: outcome(root, "outcome", path),
        answers: list(answerRecord)(root, "answers", path),
        config: optional(root, "config", path, field(configFailure)),
    });
};
