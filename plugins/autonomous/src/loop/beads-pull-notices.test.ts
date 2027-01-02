import { describe, expect, it } from "vitest";

import { beadsPull } from "../beads-pull/test-fixtures.ts";
import type { RunReport } from "../report.ts";
import { beadsPullNotices, type PullFailing } from "./beads-pull-notices.ts";
import { report, stopStep } from "./test-fixtures.ts";

const ERROR = "cannot reach the remote";
const pulled = report("advance", [beadsPull({ result: "pulled" })]);
const noRemote = report("advance", [beadsPull({ result: "no-remote" })]);
const failed = (kind: "pull" | "conflict", error = ERROR): RunReport =>
    report("advance", [beadsPull({ result: "failed", kind, error })]);

const FAILED_LINE = `  ⚠ Beads: the pull failed: ${ERROR} · no Beads task is launched until a pull works`;
const CONFLICT_LINE = `  ⚠ Beads: a conflict is unresolved: ${ERROR} · no Beads task is launched until a person resolves it`;
const WORKS_LINE = "  ✔ Beads: the pull no longer fails · its tasks can be launched again";

describe("beadsPullNotices", () => {
    it.each([
        ["nothing", "pull", null, failed("pull"), [FAILED_LINE], "pull"],
        ["nothing", "conflict", null, failed("conflict"), [CONFLICT_LINE], "conflict"],
        ["pull", "conflict", "pull", failed("conflict"), [CONFLICT_LINE], "conflict"],
        ["pull", "pull", "pull", failed("pull"), [], "pull"],
        ["conflict", "conflict", "conflict", failed("conflict"), [], "conflict"],
        // Still `conflict`, so a conflict found again is not told a second time.
        ["conflict", "pull", "conflict", failed("pull"), [], "conflict"],
        ["pull", "pulled", "pull", pulled, [WORKS_LINE], null],
        ["pull", "no remote", "pull", noRemote, [WORKS_LINE], null],
        ["conflict", "pulled", "conflict", pulled, [WORKS_LINE], null],
        ["conflict", "no remote", "conflict", noRemote, [WORKS_LINE], null],
        ["nothing", "pulled", null, pulled, [], null],
        ["nothing", "no remote", null, noRemote, [], null],
    ] as const)("after %s, %s", (_before, _this, before, iteration, notices, failing) => {
        expect(beadsPullNotices(iteration, before)).toEqual({ notices, failing });
    });

    it("cuts a long error to 160 characters", () => {
        const { notices } = beadsPullNotices(failed("pull", "x".repeat(500)), null);
        expect(notices).toEqual([
            `  ⚠ Beads: the pull failed: ${"x".repeat(159)}… · no Beads task is launched until a pull works`,
        ]);
    });

    it.each([null, "pull", "conflict"] satisfies PullFailing[])(
        "leaves %s as it was in an iteration without the step",
        (before) => {
            const none = { notices: [], failing: before };
            const waited = report("wait", [stopStep("quota-gate", "wait", ["no quota"])]);
            expect(beadsPullNotices(waited, before)).toEqual(none);
            expect(beadsPullNotices(report("not-evaluable"), before)).toEqual(none);
        },
    );
});
