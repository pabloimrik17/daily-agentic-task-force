import type { StepOutcome, StepResult } from "../runner.ts";
import { beadsPullReason } from "./pull.ts";
import { BEADS_PULL, type BeadsPullData } from "./result.ts";

// The result the `beads-pull` step leaves in the run; a failed pull advances too, unless the
// run's task was named.
export const beadsPull = (
    data: BeadsPullData,
    outcome: StepOutcome = "advance",
): StepResult<BeadsPullData> => {
    const reasons = data.result === "failed" ? [beadsPullReason(data)] : [];
    return { step: BEADS_PULL, tier: "code", outcome, reasons, data };
};
