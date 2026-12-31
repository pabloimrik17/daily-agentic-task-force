import { describe, expect, it } from "vitest";

import type { RunArgs } from "../args.ts";
import { config, trackers, triageContext } from "../label-triage/test-fixtures.ts";
import type {
    BeadsSync,
    BeadsSyncFactory,
    PullResult,
} from "../label-triage/trackers/beads-sync.ts";
import type { StepResult } from "../runner.ts";
import type { BeadsPullData } from "./result.ts";
import { beadsPullStep } from "./step.ts";

const NAMED: Partial<RunArgs> = { apply: true, task: { source: "beads", id: "X-12" } };

const run = async (
    args: Partial<RunArgs>,
    { remote = true, pull = { ok: true } }: { remote?: boolean; pull?: PullResult } = {},
): Promise<{ result: StepResult<BeadsPullData>; calls: string[] }> => {
    const calls: string[] = [];
    const context = triageContext({ trackers: trackers([], {}), args });
    const sync: BeadsSync = {
        remotes: async () => {
            calls.push("remotes");
            return Promise.resolve({ ok: true, value: remote });
        },
        pull: async (timeoutMs) => {
            calls.push(`pull:${String(timeoutMs)}`);
            return Promise.resolve(pull);
        },
        push: async () => Promise.reject(new Error("the step never pushes")),
    };
    const beadsSync: BeadsSyncFactory = ({ directory }) => {
        calls.push(`sync:${directory}`);
        return sync;
    };
    const result = await beadsPullStep.run({ ...context, io: { ...context.io, beadsSync } });
    return { result, calls };
};

describe("beads-pull", () => {
    it("pulls the configured database once, with 55 s as the limit of the pull", async () => {
        const { calls } = await run({ apply: true });
        expect(calls).toEqual([
            `sync:${config().sources.beads.directory}`,
            "remotes",
            "pull:55000",
        ]);
    });

    describe.each([
        ["without --task", { apply: true }, "advance"],
        ["with --task", NAMED, "not-evaluable"],
    ] as const)("%s", (_name, args, onFailure) => {
        it("advances when Beads was pulled", async () => {
            const { result } = await run(args);
            expect(result).toEqual({
                step: "beads-pull",
                tier: "code",
                outcome: "advance",
                reasons: ["Beads pulled"],
                data: { result: "pulled" },
            });
            expect(beadsPullStep.render(result)).toBe(
                "[beads-pull] advance (code)\n  reasons:\n    - Beads pulled",
            );
        });

        it("advances, pulling nothing, when the database has no remote", async () => {
            const { result, calls } = await run(args, { remote: false });
            expect(result).toMatchObject({
                outcome: "advance",
                reasons: ["nothing to pull: the Beads database has no remote"],
                data: { result: "no-remote" },
            });
            expect(calls).not.toContain("pull:55000");
            expect(beadsPullStep.render(result)).toBe(
                "[beads-pull] advance (code)\n  reasons:\n    - nothing to pull: the Beads database has no remote",
            );
        });

        it.each([
            ["pull", "the pull failed: bd dolt pull: exit 1"],
            ["conflict", "a conflict is unresolved: bd dolt pull: exit 1"],
            ["unchecked", "a conflict is unresolved: bd dolt pull: exit 1"],
        ] as const)(`is ${onFailure} on a failure of kind %s`, async (kind, reason) => {
            const error = "bd dolt pull: exit 1";
            const { result } = await run(args, { pull: { ok: false, kind, error } });
            const data: BeadsPullData = { result: "failed", kind, error };
            expect(result).toMatchObject({ outcome: onFailure, reasons: [reason], data });
            expect(beadsPullStep.render(result)).toBe(
                `[beads-pull] ${onFailure} (code)\n  reasons:\n    - ${reason}`,
            );
        });
    });
});
