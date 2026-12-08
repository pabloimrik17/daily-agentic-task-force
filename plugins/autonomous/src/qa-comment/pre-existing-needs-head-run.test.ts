import { describe, expect, it } from "vitest";

import { parseQaRecord } from "./record.ts";
import { BASE, FILE, qaRecord as record, scenario, screenshot } from "./test-fixtures.ts";

// T14: a pre-existing scenario fails the same on the base and on the head (spec qa-evidence,
// "Fails the same on the base"; design D9), so its record names a head-side run.
describe("A pre-existing scenario ran on the head too", () => {
    it("refuses a pre-existing scenario that ran on the base only", () => {
        const baseOnly = record({
            scenarios: [
                scenario({
                    id: "old",
                    verdict: "pre-existing",
                    ranOn: [BASE],
                    evidence: [
                        screenshot({ path: "evidence/base.png", role: "before", commit: BASE }),
                    ],
                    finding: { followUp: "Fix the crash on the settings page" },
                }),
            ],
        });
        const parsed = parseQaRecord(JSON.stringify(baseOnly), FILE);
        expect(parsed.ok).toBe(false);
        if (!parsed.ok) {
            expect(parsed.faults.some((fault) => fault.includes("$.scenarios[old]"))).toBe(true);
        }
    });
});
