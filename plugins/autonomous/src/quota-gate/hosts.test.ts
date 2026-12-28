import { describe, expect, it } from "vitest";

import type { IterationHost } from "../dispatch/iteration-hosts.ts";
import { answered, asleep, hostOut, iterationHost } from "../dispatch/test-fixtures.ts";
import { quotaGateStep } from "./step.ts";
import {
    ACCOUNT,
    context,
    exitExec,
    fakeExec,
    limits,
    provider,
    session,
    weekly,
} from "./test-fixtures.ts";

const account = (used: number) =>
    fakeExec(limits({ [ACCOUNT]: provider({ session: session(20), weekly: weekly(used) }) }));

const QUOTA = answered({ launches: [] });
const SPENT = answered({
    launches: [],
    quota: { outcome: "wait", reason: "weekly window exhausted" },
});

async function gate(hosts: IterationHost[] | undefined, openUsage = account(100)) {
    const ctx = context(openUsage);
    return quotaGateStep.run(hosts === undefined ? ctx : { ...ctx, hosts });
}

describe("The quota of the hosts in an iteration", () => {
    it("Only a host has quota", async () => {
        const result = await gate([iterationHost("studio", [], QUOTA)]);
        expect(result.outcome).toBe("advance");
        expect(result.reasons).toEqual([expect.stringContaining("weekly"), "studio has quota"]);
        expect(result.data).toMatchObject({
            local: "wait",
            hosts: [{ host: "studio", outcome: "advance" }],
        });
    });

    it("Nobody has quota", async () => {
        const result = await gate([iterationHost("studio", [], SPENT)]);
        expect(result.outcome).toBe("wait");
        expect(result.reasons).toEqual([
            expect.stringContaining("weekly"),
            "studio: weekly window exhausted",
        ]);
    });

    it("Local quota not evaluable", async () => {
        const failing = exitExec("", "OpenUsage is not running", 1);
        const alone = await gate(undefined, failing);
        expect(alone.outcome).toBe("not-evaluable");
        const result = await gate([iterationHost("studio", [], QUOTA)], failing);
        expect(result.outcome).toBe("advance");
        expect(result.reasons).toEqual([...alone.reasons, "studio has quota"]);
        expect(result.data.local).toBe("not-evaluable");
    });

    it("Run outside the loop", async () => {
        const result = await gate(undefined);
        expect(result.outcome).toBe("wait");
        expect(result.data).not.toHaveProperty("hosts");
        expect(result.data).not.toHaveProperty("local");
    });

    it("says whose quota it is when this machine has it", async () => {
        const result = await gate([iterationHost("studio", [], SPENT)], account(30));
        expect(result.outcome).toBe("advance");
        expect(result.data.local).toBe("advance");
        expect(result.reasons).toContain("studio: weekly window exhausted");
    });

    it("counts a host out for `no quota` whose answer advances", async () => {
        const back = iterationHost("studio", [], QUOTA, hostOut("studio", "no quota"));
        expect((await gate([back])).outcome).toBe("advance");
    });

    it.each([
        ["does not answer", iterationHost("studio", [], asleep("studio"))],
        [
            "cannot read its scope",
            iterationHost(
                "studio",
                [],
                answered({ launches: [], scope: { ok: false, reason: "chezmoi failed" } }),
            ),
        ],
        ["is no longer listed", iterationHost("studio", [], QUOTA, null)],
        [
            "is out for another reason",
            iterationHost("studio", [], QUOTA, hostOut("studio", "not logged in")),
        ],
    ])("waits when the only host %s", async (_what, host) => {
        expect((await gate([host])).outcome).toBe("wait");
    });
});
