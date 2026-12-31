import { describe, expect, it } from "vitest";

import { pullBeads } from "../beads-pull/pull.ts";
import { beadsPull } from "../beads-pull/test-fixtures.ts";
import type { ExecResult } from "../exec.ts";
import { beadsSync } from "../label-triage/trackers/beads-sync.ts";
import type { RunReport } from "../report.ts";
import { beadsPullNotices } from "./beads-pull-notices.ts";
import { report } from "./test-fixtures.ts";

const ok = (value: unknown): ExecResult => ({ ok: true, stdout: JSON.stringify(value) });
const LOCKED: ExecResult = { ok: false, error: "bd failed: database is locked" };
const CONFLICT = "  ⚠ Beads: a conflict is unresolved:";

// An iteration whose pull works, with what `bd conflicts list` then answers.
const iteration = async (conflicts: ExecResult): Promise<RunReport> => {
    const answers: Record<string, ExecResult> = {
        "dolt remote list --json": ok([{ name: "origin" }]),
        "dolt pull": ok(""),
        "conflicts list --json": conflicts,
    };
    const exec = async (args: string[]): Promise<ExecResult> =>
        Promise.resolve(answers[args.join(" ")] ?? { ok: false, error: "unexpected bd call" });
    const sync = beadsSync(() => exec, { enabled: true, directory: "/repo/.beads" });
    return report("advance", [beadsPull(await pullBeads(sync))]);
};

describe("beadsPullNotices after a conflict check that cannot run", () => {
    it.each([
        ["fails", LOCKED],
        ["prints no count", ok({})],
    ])("tells no conflict for a person to resolve when the check %s", async (_name, answer) => {
        const { notices } = beadsPullNotices(await iteration(answer), null);
        expect(notices).toHaveLength(1);
        expect(notices[0]).toMatch(/^ {2}⚠ Beads: /);
        expect(notices[0]).not.toContain(CONFLICT);
        expect(notices[0]).not.toContain("until a person resolves it");
    });

    it("tells a conflict that the next iteration finds", async () => {
        const { failing } = beadsPullNotices(await iteration(LOCKED), null);
        const { notices } = beadsPullNotices(await iteration(ok({ conflicts: 1 })), failing);
        expect(notices).toEqual([expect.stringContaining(CONFLICT)]);
    });
});
