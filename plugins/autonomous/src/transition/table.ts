// The transition table and what it answers about a task's stage.

import type { TaskRef } from "../attempts/record.ts";
import {
    type AutonomyLabel,
    GROUPS,
    isAutonomyLabel,
    type StageLabel,
} from "../label-contract/contract.ts";
import { isMergeAnswer } from "../merge/value.ts";
import type { Result } from "../result.ts";

// The transitions (spec label-contract, "A transition replaces the stage"), keyed by the stage
// they leave; `asks` names the question that leads out of it. The merge leads to no stage and
// persists nothing (design D1 of add-ready-to-merge-stage).
interface TargetFacts {
    ready: string; // what the question says about the stage it asks to leave
    guarded: boolean; // leaving needs the work finished (./guards.ts), or the merge guards
}

type TransitionTarget = TargetFacts &
    (
        | {
              to: StageLabel;
              asks: "autonomy" | "approval";
              persisted: string; // what persist mode saves for an attempt of the stage
          }
        | { to: null; asks: "merge"; persisted: null }
    );

const TRANSITIONS = {
    "grill-me": {
        to: "proposal",
        asks: "autonomy",
        ready: "the grill is over",
        persisted: "definition",
        guarded: false,
    },
    proposal: {
        to: "implement",
        asks: "approval",
        ready: "the proposal is ready",
        persisted: "stage summary",
        guarded: false,
    },
    implement: {
        to: "verify",
        asks: "approval",
        ready: "the implementation is ready",
        persisted: "stage summary",
        guarded: true,
    },
    verify: {
        to: "code-review",
        asks: "approval",
        ready: "the verification is ready",
        persisted: "stage summary",
        guarded: true,
    },
    "code-review": {
        to: "qa",
        asks: "approval",
        ready: "the code review is ready",
        persisted: "stage summary",
        guarded: true,
    },
    qa: {
        to: "external-review",
        asks: "approval",
        ready: "the QA is ready",
        persisted: "stage summary",
        guarded: true,
    },
    "external-review": {
        to: "wrap-up",
        asks: "approval",
        ready: "the external review is ready",
        persisted: "stage summary",
        guarded: true,
    },
    "wrap-up": {
        to: "ready-to-merge",
        asks: "approval",
        ready: "the wrap-up is ready",
        persisted: "stage summary",
        guarded: true,
    },
    "ready-to-merge": {
        to: null,
        asks: "merge",
        ready: "the pull request is ready to merge",
        persisted: null,
        guarded: true,
    },
} as const satisfies Partial<Record<StageLabel, TransitionTarget>>;

export type TransitionStage = keyof typeof TRANSITIONS;

export type TransitionRow = TransitionTarget & { from: TransitionStage };

// A row that leads to a stage: every row but the merge's.
export type StageRow = Extract<TransitionRow, { to: StageLabel }>;

type RowOf<S extends TransitionStage> = { from: S } & (typeof TRANSITIONS)[S];

export function transitionRow<S extends TransitionStage>(from: S): RowOf<S> {
    return { from, ...TRANSITIONS[from] };
}

export const TRANSITION_STAGES = Object.keys(TRANSITIONS) as TransitionStage[];

export function isTransitionStage(value: string): value is TransitionStage {
    return (TRANSITION_STAGES as readonly string[]).includes(value);
}

// Table order: a task a cut-short transition left with grill-me beside proposal is still in
// grill-me, so answering again completes that transition.
export function rowOf(labels: readonly string[]): TransitionRow | null {
    const from = TRANSITION_STAGES.find((stage) => labels.includes(stage));
    return from === undefined ? null : transitionRow(from);
}

// An autonomy answers the way out of grill-me, `merge@<head>` or `later` the way out of
// ready-to-merge; the next stage approves the way out of the others.
export function accepts(row: TransitionRow, value: string): boolean {
    if (row.asks === "merge") {
        return isMergeAnswer(value);
    }
    return row.asks === "autonomy" ? isAutonomyLabel(value) : value === row.to;
}

export const AUTONOMY_OPTIONS: readonly AutonomyLabel[] = GROUPS.autonomy.filter(isAutonomyLabel);

// What an approval answers with: the stage each approval row leads to.
export const APPROVAL_VALUES: readonly StageLabel[] = TRANSITION_STAGES.flatMap((from) => {
    const row: TransitionRow = transitionRow(from);
    return row.asks === "approval" ? [row.to] : [];
});

// The autonomy that decides how a task leaves a stage left on approval, `proposal`, `implement`, `verify`,
// `code-review`, `qa`, `external-review` or `wrap-up` (spec label-contract, "The autonomy decides whether leaving ... needs an answer"): exactly one,
// or the reason there is none.
export function stageAutonomy(
    ref: TaskRef,
    labels: readonly string[],
    stage: TransitionStage,
): Result<AutonomyLabel> {
    const found = labels.filter(isAutonomyLabel);
    const [only] = found;
    if (found.length === 1 && only !== undefined) {
        return { ok: true, value: only };
    }
    const expected = `expected one of ${AUTONOMY_OPTIONS.join(", ")}`;
    const problem =
        found.length === 0 ? "has no autonomy" : `has conflicting autonomy [${found.join(", ")}]`;
    return { ok: false, error: `${ref.source} ${ref.id} in ${stage} ${problem}: ${expected}` };
}
