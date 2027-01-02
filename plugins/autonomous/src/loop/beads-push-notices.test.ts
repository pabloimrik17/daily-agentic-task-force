import { describe, expect, it } from "vitest";

import { beadsPushNotices, NO_PUSH_TOLD } from "./beads-push-notices.ts";
import { hostMemory, type HostMemory } from "./host-inventory.ts";

type Failing = Pick<HostMemory, "pushFailures" | "ownPushFailure">;

const REASON = "authentication failed";
const NONE: Failing = hostMemory();

const hostFails = (reason = REASON): Failing => ({
    ...NONE,
    pushFailures: new Map([["studio", { host: "Studio", outcome: "failed", reason }]]),
});
const ownFails = (reason = REASON): Failing => ({ ...NONE, ownPushFailure: reason });

// The lines after each iteration, which leaves the memory as given.
const linesOf = (iterations: readonly Failing[]): string[][] => {
    let told = NO_PUSH_TOLD;
    return iterations.map((memory) => {
        const next = beadsPushNotices(memory, told);
        ({ told } = next);
        return next.notices;
    });
};

describe("beadsPushNotices", () => {
    it("Beads push that fails and works again: one line of each for a host", () => {
        expect(linesOf([hostFails(), hostFails("timed out"), NONE, NONE, hostFails()])).toEqual([
            [`  ⚠ Studio cannot push Beads: ${REASON} · the loop does not see its changes yet`],
            [],
            ["  ⌂ Studio pushes Beads again"],
            [],
            [`  ⚠ Studio cannot push Beads: ${REASON} · the loop does not see its changes yet`],
        ]);
    });

    it("The loop's machine cannot push: one line of each too", () => {
        expect(linesOf([NONE, ownFails(), ownFails("timed out"), NONE])).toEqual([
            [],
            [`  ⚠ this machine cannot push Beads: ${REASON} · Beads tasks stay on it`],
            [],
            ["  ⌂ this machine pushes Beads again"],
        ]);
    });

    it("tells each machine apart", () => {
        const both = { ...hostFails(), ownPushFailure: REASON };
        expect(linesOf([ownFails(), both, hostFails()])).toEqual([
            [`  ⚠ this machine cannot push Beads: ${REASON} · Beads tasks stay on it`],
            [`  ⚠ Studio cannot push Beads: ${REASON} · the loop does not see its changes yet`],
            ["  ⌂ this machine pushes Beads again"],
        ]);
    });

    it("cuts a long reason to 160 characters", () => {
        const [[line] = []] = linesOf([ownFails("x".repeat(500))]);
        expect(line).toContain(`: ${"x".repeat(159)}… · `);
    });
});
