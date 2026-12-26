import { describe, expect, it } from "vitest";

import { answered, iterationHost } from "../dispatch/test-fixtures.ts";
import type { StepOutcome } from "../runner.ts";
import { quotaGateStep } from "./step.ts";
import {
    ACCOUNT,
    context,
    fakeExec,
    limits,
    LUIS,
    provider,
    session,
    weekly,
} from "./test-fixtures.ts";

const WORK = "claude@9f8e7d6c";

// The active account is exhausted here and another one of this machine has capacity.
async function gate(outcome: StepOutcome) {
    const openUsage = fakeExec(
        limits({
            [ACCOUNT]: provider({ session: session(20), weekly: weekly(100) }),
            [WORK]: provider(
                { session: session(20), weekly: weekly(30) },
                { displayName: `Claude · ${LUIS}` },
            ),
        }),
    );
    const quota = { outcome, reason: outcome === "advance" ? "" : "weekly window exhausted" };
    const studio = iterationHost("studio", [], answered({ launches: [], quota }));
    const result = await quotaGateStep.run({ ...context(openUsage), hosts: [studio] });
    return { ...result, text: quotaGateStep.render(result) };
}

describe("Other accounts with capacity in an iteration with hosts", () => {
    it("are not listed when a host's quota makes the step advance", async () => {
        const { outcome, data, text } = await gate("advance");
        expect(outcome).toBe("advance");
        expect(data.local).toBe("wait");
        expect(data).not.toHaveProperty("accountsWithCapacity");
        expect(text).not.toContain("capacity elsewhere");
        expect(text).not.toContain(LUIS);
    });

    it("are listed when no host has quota either", async () => {
        const { outcome, data, text } = await gate("wait");
        expect(outcome).toBe("wait");
        expect(data.accountsWithCapacity).toEqual([{ email: LUIS, key: WORK }]);
        expect(text).toContain("capacity elsewhere");
        expect(text).toContain(LUIS);
    });
});
