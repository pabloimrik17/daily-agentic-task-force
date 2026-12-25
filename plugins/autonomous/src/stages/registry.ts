// The registered stages (spec stage-sessions, "Registered stage implementations"; design D6):
// what `launch` consults. A stage selected but absent here is reported as
// waiting for an implementation.

import { codeReviewStage } from "./code-review/stage.ts";
import { externalReviewStage } from "./external-review/stage.ts";
import { grillMeStage } from "./grill-me/stage.ts";
import { implementStage } from "./implement/stage.ts";
import { proposalStage } from "./proposal/stage.ts";
import { qaStage } from "./qa/stage.ts";
import { readyToMergeStage } from "./ready-to-merge/stage.ts";
import type { Stage, StageId } from "./stage.ts";
import { testStage } from "./test.ts";
import { verifyStage } from "./verify/stage.ts";
import { wrapUpStage } from "./wrap-up/stage.ts";

export const STAGES: ReadonlyMap<StageId, Stage> = new Map([
    [testStage.id, testStage],
    [grillMeStage.id, grillMeStage],
    [proposalStage.id, proposalStage],
    [implementStage.id, implementStage],
    [verifyStage.id, verifyStage],
    [codeReviewStage.id, codeReviewStage],
    [qaStage.id, qaStage],
    [externalReviewStage.id, externalReviewStage],
    [wrapUpStage.id, wrapUpStage],
    [readyToMergeStage.id, readyToMergeStage],
]);

export function stageFor(id: StageId): Stage | undefined {
    return STAGES.get(id);
}
