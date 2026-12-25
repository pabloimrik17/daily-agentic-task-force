import type { RunArgs } from "../args.ts";
import type { AttemptId, AttemptState } from "../attempts/record.ts";
import type { ReconciledAttempt, ReconcileData } from "../attempts/reconcile.ts";
import type { AutonomousConfig } from "../config.ts";
import { config } from "../label-triage/test-fixtures.ts";
import type { FollowedHost, HeldAttempt } from "../dispatch/follow.ts";
import { context } from "../quota-gate/test-fixtures.ts";
import type { RunContext, StepResult } from "../runner.ts";
import type { StageId } from "../stages/stage.ts";

export function attempt(
    id: AttemptId,
    state: AttemptState = "started",
    parts: Partial<ReconciledAttempt> = {},
): ReconciledAttempt {
    return {
        id,
        before: state,
        state,
        session: null,
        marker: null,
        action: "none",
        detail: null,
        stageNow: null,
        ...parts,
    };
}

// The result of `reconcile` as the capacity step reads it.
function reconciled(
    attempts: HeldAttempt[],
    cleanups: AttemptId[] = [],
    leftOpen: AttemptId[] = [],
    named: AttemptId[] = [],
    dispatchedHere: NonNullable<ReconcileData["dispatchedHere"]> = [],
    hosts: FollowedHost[] = [],
    outsideLoop: AttemptId[] = [],
): StepResult<ReconcileData> {
    return {
        step: "reconcile",
        tier: "code",
        outcome: "advance",
        reasons: [],
        data: {
            attempts,
            retained: [],
            cleanups,
            needsHuman: [],
            errors: [],
            ...(leftOpen.length === 0 ? {} : { leftOpen }),
            ...(named.length === 0 ? {} : { named }),
            ...(dispatchedHere.length === 0 ? {} : { dispatchedHere }),
            ...(hosts.length === 0 ? {} : { hosts }),
            ...(outsideLoop.length === 0 ? {} : { outsideLoop }),
        },
    };
}

interface Options {
    attempts?: HeldAttempt[];
    cleanups?: AttemptId[];
    leftOpen?: AttemptId[];
    named?: AttemptId[];
    dispatchedHere?: NonNullable<ReconcileData["dispatchedHere"]>;
    hosts?: FollowedHost[]; // with what is still open on each
    outsideLoop?: AttemptId[];
    args?: Partial<RunArgs>;
    config?: AutonomousConfig;
    defaulted?: string[];
}

// `studio`, still holding one attempt of the loop at `stage`; null when it has not named it.
export function holding(attempt: AttemptId | null, stage: StageId = "implement"): FollowedHost {
    const open = {
        launch: "launch-1",
        task: "linear:DOT-9" as const,
        stage,
        attempt,
        state: attempt === null ? null : ("started" as const),
        needsHuman: false,
    };
    return { host: "studio", unanswered: null, errors: [], notes: [], open: [open] };
}

// Limits of the shipped defaults (1 grill, 2 work) unless the options say otherwise.
export function capacityContext(options: Options = {}): RunContext {
    const base = context(() => Promise.reject(new Error("capacity reads no OpenUsage")), {
        ...options.args,
    });
    return {
        ...base,
        config: {
            ok: true,
            path: "/home/me/.config/autonomous/config.json",
            config: options.config ?? config(),
            defaulted: options.defaulted ?? [],
        },
        results: [
            reconciled(
                options.attempts ?? [],
                options.cleanups,
                options.leftOpen,
                options.named,
                options.dispatchedHere,
                options.hosts,
                options.outsideLoop,
            ),
        ],
    };
}
