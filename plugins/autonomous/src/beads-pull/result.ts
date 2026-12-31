// What the `beads-pull` step found, for the steps and the loop's notices that depend on it.

export const BEADS_PULL = "beads-pull";

export type BeadsPullData =
    | { result: "pulled" }
    | { result: "no-remote" }
    // `conflict`: a conflict is unresolved. `unchecked`: the check could not say there is none.
    | { result: "failed"; kind: "pull" | "conflict" | "unchecked"; error: string };

export type BeadsPullFailure = Extract<BeadsPullData, { result: "failed" }>;

// Null when the pull did not fail, and when the step did not run.
export const beadsPullFailure = (
    results: readonly { step: string; data: unknown }[],
): BeadsPullFailure | null => {
    const pull = results.find(({ step }) => step === BEADS_PULL)?.data as BeadsPullData | undefined;
    return pull?.result === "failed" ? pull : null;
};
