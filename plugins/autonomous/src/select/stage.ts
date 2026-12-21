// A task without exactly one stage label has no next stage, and selection excludes it under
// classification before it asks. Every declared stage label has a stage behind it; a label declared later and not listed here is unsupported.

import type { Scope } from "../config.ts";
import { isStageLabel, STAGE_ORDER } from "../label-contract/contract.ts";
import type { SetAsideReason, StageName } from "./types.ts";

const SUPPORTED_STAGES: readonly StageName[] = [
    "grill-me",
    "proposal",
    "implement",
    "verify",
    "code-review",
    "qa",
    "external-review",
    "wrap-up",
    "ready-to-merge",
];

export function nextStage(labels: readonly string[]): StageName | null {
    const [stage, ...rest] = labels.filter(isStageLabel);
    return stage !== undefined && rest.length === 0 ? stage : null;
}

export function isSupported(stage: StageName): boolean {
    return SUPPORTED_STAGES.includes(stage);
}

interface StageSplit<T extends { stage: StageName }> {
    kept: T[]; // the candidates at the most advanced stage, in their order
    setAside: T[]; // every other candidate, in their order
}

export function splitByStage<T extends { stage: StageName }>(
    candidates: readonly T[],
): StageSplit<T> {
    const top = Math.max(...candidates.map(({ stage }) => STAGE_ORDER.indexOf(stage)));
    const kept = candidates.filter(({ stage }) => STAGE_ORDER.indexOf(stage) === top);
    return { kept, setAside: candidates.filter((candidate) => !kept.includes(candidate)) };
}

export interface ChoiceSplit<T> {
    kept: T[]; // the candidates of the first scope tier at its most advanced stage, in their order
    setAside: { candidate: T; reason: SetAsideReason }[]; // every other candidate, in their order
}

// Design D3 and D4 of select-by-accepted-scopes: the first tier with a candidate, then its most
// advanced stage. A candidate of a later tier is set aside for its tier, whatever its stage.
export function splitForChoice<T extends { stage: StageName; scope: Scope }>(
    candidates: readonly T[],
    tiers: readonly Scope[],
): ChoiceSplit<T> {
    const tier = tiers.find((scope) => candidates.some((candidate) => candidate.scope === scope));
    const inTier = candidates.filter((candidate) => candidate.scope === tier);
    const { kept } = splitByStage(inTier);
    const setAside = candidates
        .filter((candidate) => !kept.includes(candidate))
        .map((candidate) => ({
            candidate,
            reason: inTier.includes(candidate)
                ? ("less-advanced-stage" as const)
                : ("lower-scope-tier" as const),
        }));
    return { kept, setAside };
}
