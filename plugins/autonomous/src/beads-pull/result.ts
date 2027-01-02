export const BEADS_PULL = "beads-pull";

export type BeadsPullData =
    | { result: "pulled" }
    | { result: "no-remote" }
    | { result: "failed"; kind: "pull" | "conflict" | "unchecked"; error: string };

export type BeadsPullFailure = Extract<BeadsPullData, { result: "failed" }>;

export const beadsPullFailure = (
    results: readonly { step: string; data: unknown }[],
): BeadsPullFailure | null => {
    const pull = results.find(({ step }) => step === BEADS_PULL)?.data as BeadsPullData | undefined;
    return pull?.result === "failed" ? pull : null;
};
