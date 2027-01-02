import type { AttemptId } from "../attempts/record.ts";
import type { ReconciledAttempt } from "../attempts/reconcile.ts";
import { candidate, workTask } from "../select/test-fixtures.ts";
import {
    HOST_ANSWER_SCHEMA,
    HOST_REQUEST_SCHEMA,
    type CompareRequest,
    type DiscardRequest,
    type LaunchRequest,
    type PushRequest,
    type StatusAnswer,
    type StatusRequest,
    type TransitionAnswer,
    type TransitionRequest,
} from "./request.ts";
import type { HostExclusion, HostTask } from "./request-host-task.ts";
import type { LaunchStatus } from "./request-status.ts";

export const ATTEMPT: AttemptId = "linear:DOT-9:implement:1";
export const TASK = { source: "linear", id: "DOT-9" } as const;
export const AT = "2026-01-01T10:00:00.000Z";

export const asks = { schema: HOST_REQUEST_SCHEMA } as const;
export const answers = { schema: HOST_ANSWER_SCHEMA, ok: true } as const;

export const STATUS: StatusRequest = {
    ...asks,
    op: "status",
    launches: ["launch-1"],
    askAgainMinutes: 100,
};
export const LAUNCH: LaunchRequest = {
    ...asks,
    op: "launch",
    launch: "launch-1",
    loopMachine: "laptop",
    task: TASK,
    stage: "implement",
};
export const DISCARD: DiscardRequest = {
    ...asks,
    op: "discard",
    launch: "launch-1",
    releaseWorkspace: true,
};
export const LEAVE: Extract<TransitionRequest, { action: "leave" }> = {
    ...asks,
    op: "transition",
    action: "leave",
    task: TASK,
    from: "qa",
};
export const ANSWER: TransitionRequest = {
    ...asks,
    op: "transition",
    action: "answer",
    answer: { id: "transition:linear:DOT-9", values: ["external-review"] },
};
export const COMPARE: CompareRequest = {
    ...asks,
    op: "compare",
    model: "opus",
    effort: "high",
    machineScope: "personal",
    candidates: [
        candidate(),
        candidate({
            scope: "work",
            autonomy: "AFK",
            stage: "implement",
            task: workTask("github", "owner/name#1", ["work", "implement"], {
                description: "What to do",
                priority: null,
                children: null,
                childCount: null,
                repository: "owner/name",
                url: null,
                parent: { id: "owner/name#2", url: "https://example.com/2" },
            }),
        }),
    ],
};

export const PUSH: PushRequest = { ...asks, op: "push" };

export const NOTHING_UNPUSHED = { beads: { unpushed: false } } as const;

export const ATTEMPT_VIEW: ReconciledAttempt = {
    id: ATTEMPT,
    manager: "rex",
    before: "started",
    state: "started",
    session: { state: "open", status: "waiting", busy: false, needsHuman: true },
    marker: { ok: false, reason: "no result marker" },
    action: "observed",
    detail: null,
    stageNow: null,
};

export function status(changes: Partial<StatusAnswer> = {}): StatusAnswer {
    return {
        ...answers,
        op: "status",
        version: "3.9.0",
        scope: { ok: true, scope: "work" },
        quota: { outcome: "advance", reason: "" },
        beads: { state: "in step", unpushed: false },
        repositories: { ok: true, names: ["repo"] },
        launches: [{ launch: "launch-1", kind: "none" }],
        tasks: [],
        ...changes,
    };
}

export function followed(
    changes: Partial<ReconciledAttempt>,
    isCleanupPending = false,
): LaunchStatus {
    const attempt = { ...ATTEMPT_VIEW, ...changes };
    return {
        launch: "launch-1",
        kind: "attempt",
        attempt,
        cleanupPending: isCleanupPending,
        error: null,
        session: true,
    };
}

export function waiting(check: HostTask["check"], changes: Partial<HostTask> = {}): HostTask {
    const task = { ...TASK, title: "A task" };
    return { task, scope: "work", stage: "external-review", check, ...changes };
}

export const excluded = (exclusion: HostExclusion) => waiting({ kind: "excluded", exclusion });

export const LEFT: Extract<TransitionAnswer, { action: "leave" }> = {
    ...answers,
    ...NOTHING_UNPUSHED,
    op: "transition",
    action: "leave",
    report: {
        schema: "autonomous.transition.v1",
        startedAt: AT,
        outcome: "advance",
        applied: false,
        task: { ...TASK, title: "A task", labels: ["qa", "HITL"] },
        reasons: [],
        handoff: {
            questions: [
                {
                    id: "transition:linear:DOT-9",
                    step: "transition",
                    header: "DOT-9",
                    question: "Approve it?",
                    options: [
                        { label: "Approve", value: "external-review", description: "Move it" },
                        { label: "Later", value: null, description: "Leave it" },
                    ],
                    multiSelect: false,
                },
            ],
            remaining: 0,
        },
    },
};
