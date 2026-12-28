// The tasks and attempts that a host request and its answer name.

import {
    isSource,
    parseAttemptId,
    type AttemptId,
    type AttemptState,
    type AttemptTask,
    type TaskRef,
} from "../attempts/record.ts";
import {
    isAutonomyLabel,
    isScope,
    isStageLabel,
    type StageLabel,
} from "../label-contract/contract.ts";
import type {
    Candidate,
    SelectionAnswer,
    SelectionRequest,
    TaskLink,
    WorkTask,
} from "../select/types.ts";
import {
    isFieldTrue,
    number,
    optional,
    ParseError,
    string,
    stringArray,
    type Json,
} from "../validate.ts";
import {
    field,
    filled,
    guarded,
    list,
    nullable,
    present,
    shape,
    valuesOf,
    type ValueReader,
} from "./request-json.ts";

export const source = guarded(isSource, "a source");
export const scope = guarded(isScope, "personal or work");
export const stageLabel = guarded<StageLabel>(isStageLabel, "a stage label");
const autonomy = guarded(isAutonomyLabel, "an autonomy");

export const attemptState = valuesOf<AttemptState>({
    pending: true,
    created: true,
    started: true,
    completed: true,
    retained: true,
    aborted: true,
    discarded: true,
});

export function attemptIdOf(value: unknown, path: string): AttemptId {
    const parsed = typeof value === "string" ? parseAttemptId(value) : null;
    if (parsed === null) {
        throw new ParseError(`${path} is not an attempt id`);
    }
    return parsed.id;
}

export const taskRef: ValueReader<TaskRef> = (value, path) => {
    const task = shape<TaskRef>(value, path, { source: true, id: true });
    return { source: source(task, "source", path), id: filled(task, "id", path) };
};

export const attemptTask: ValueReader<AttemptTask> = (value, path) => {
    const task = shape<AttemptTask>(value, path, { source: true, id: true, title: true });
    return {
        source: source(task, "source", path),
        id: filled(task, "id", path),
        title: string(task, "title", path),
    };
};

const strings = nullable(stringArray);
const text = nullable(string);

const taskLink: ValueReader<TaskLink> = (value, path) => {
    const link = shape<TaskLink>(value, path, { id: true, url: true });
    return { id: string(link, "id", path), url: text(link, "url", path) };
};

const workTask: ValueReader<WorkTask> = (value, path) => {
    const task = shape<WorkTask>(value, path, {
        source: true,
        id: true,
        title: true,
        description: true,
        labels: true,
        status: true,
        updatedAt: true,
        closed: true,
        priority: true,
        blocks: true,
        blockedBy: true,
        children: true,
        childCount: true,
        project: true,
        repository: true,
        bug: true,
        url: true,
        parent: true,
    });
    return present({
        source: source(task, "source", path),
        id: filled(task, "id", path),
        title: string(task, "title", path),
        description: text(task, "description", path),
        labels: stringArray(task, "labels", path),
        status: string(task, "status", path),
        updatedAt: string(task, "updatedAt", path),
        closed: isFieldTrue(task, "closed", path),
        priority: text(task, "priority", path),
        blocks: stringArray(task, "blocks", path),
        blockedBy: stringArray(task, "blockedBy", path),
        children: strings(task, "children", path),
        childCount: nullable(number)(task, "childCount", path),
        project: text(task, "project", path),
        repository: text(task, "repository", path),
        bug: isFieldTrue(task, "bug", path),
        url: optional(task, "url", path, text),
        parent: optional(task, "parent", path, nullable(field(taskLink))),
    });
};

const candidate: ValueReader<Candidate> = (value, path) => {
    const found = shape<Candidate>(value, path, {
        task: true,
        scope: true,
        autonomy: true,
        stage: true,
    });
    return {
        task: field(workTask)(found, "task", path),
        scope: scope(found, "scope", path),
        autonomy: nullable(autonomy)(found, "autonomy", path),
        stage: stageLabel(found, "stage", path),
    };
};

// The fields sit in the request itself, whose keys the caller has checked.
export function selectionRequest(root: Json, path: string): SelectionRequest {
    return {
        model: filled(root, "model", path),
        effort: filled(root, "effort", path),
        machineScope: scope(root, "machineScope", path),
        candidates: list(candidate)(root, "candidates", path),
    };
}

export const selectionAnswer: ValueReader<SelectionAnswer> = (value, path) => {
    const answer = shape<SelectionAnswer>(value, path, {
        source: true,
        id: true,
        explanation: true,
    });
    return {
        source: source(answer, "source", path),
        id: string(answer, "id", path),
        explanation: string(answer, "explanation", path),
    };
};
