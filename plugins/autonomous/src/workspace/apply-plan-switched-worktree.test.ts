// The error when the worktree of a fast-forward left the branch after the reading (spec task-branch,
// "Preparation ends at the expected commit"): it names the branch, the commit and what was found.

import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { gitSync, isolatedGit, temporaryDirectories, tipOf } from "../stages/test-fixtures.ts";
import { applyPlan } from "./apply-plan.ts";
import { readBranch } from "./branch.ts";
import { copiedClones, pushFiles, takeBranch } from "./clone-fixtures.ts";

const BRANCH = "feature/DOT-9-old-title";

const dirs = temporaryDirectories("apply-plan-switched");

afterEach(() => dirs.removeAll());

const setUp = copiedClones(dirs, { name: "repo", branch: BRANCH, change: "add-x" });

describe("Worktree of a fast-forward that left the branch after the reading", () => {
    it.each([
        { left: "on another branch", checkout: ["-b", "other"], found: "other" },
        { left: "detached", checkout: ["--detach"], found: "detached" },
    ])("$left: the error names the expected commit", async ({ checkout, found }) => {
        const clones = setUp();
        const { here, elsewhere } = clones;
        takeBranch(clones, BRANCH);
        const worktree = join(dirs.make("worktrees"), "task");
        gitSync(["-C", here, "worktree", "add", worktree, BRANCH]);
        pushFiles(clones, ["src/new.ts"]);
        const task = { id: "DOT-9", title: "Old title" };
        const reading = await readBranch(isolatedGit, { repository: here, task, recorded: null });
        if (!reading.ok) {
            throw new Error(reading.reason);
        }
        gitSync(["-C", worktree, "checkout", ...checkout]);

        const applied = await applyPlan(isolatedGit, here, BRANCH, reading.plan);

        const error = applied.ok ? "" : applied.error;
        expect(error).toContain(BRANCH);
        expect(error).toContain(found);
        expect(error).toContain(tipOf(elsewhere, BRANCH));
    });
});
