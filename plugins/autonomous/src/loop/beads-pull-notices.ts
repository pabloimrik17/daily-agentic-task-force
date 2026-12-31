// The detail lines of a Beads pull that starts to fail, or no longer fails: one of each, with
// nothing in between, and one more for a conflict that follows another failure.

import { BEADS_PULL, type BeadsPullData, type BeadsPullFailure } from "../beads-pull/result.ts";
import type { RunReport } from "../report.ts";
import { DETAIL, shortDetail } from "./notices.ts";

// The kind of the failure told, null while none is.
export type PullFailing = "pull" | "conflict" | null;

const failedLine = ({ kind, error }: BeadsPullFailure): string => {
    const [what, until] =
        kind === "conflict"
            ? ["a conflict is unresolved", "a person resolves it"]
            : ["the pull failed", "a pull works"];
    return `${DETAIL}⚠ Beads: ${what}: ${shortDetail(error)} · no Beads task is launched until ${until}`;
};

// An iteration without the step says nothing about the pull.
export const beadsPullNotices = (
    report: RunReport,
    before: PullFailing,
): { notices: string[]; failing: PullFailing } => {
    const step = report.steps.find((result) => result.step === BEADS_PULL);
    const pull = step?.data as BeadsPullData | null | undefined;
    if (!pull) {
        return { notices: [], failing: before };
    }
    if (pull.result !== "failed") {
        const works = `${DETAIL}✔ Beads: the pull no longer fails · its tasks can be launched again`;
        return { notices: before === null ? [] : [works], failing: null };
    }
    // A check that could not run found no conflict, so it is told as a plain failure.
    const kind = pull.kind === "conflict" ? "conflict" : "pull";
    // A conflict stays told through a plain failure that follows it.
    const isTold = before === "conflict" || before === kind;
    return isTold
        ? { notices: [], failing: before }
        : { notices: [failedLine(pull)], failing: kind };
};
