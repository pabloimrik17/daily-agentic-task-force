// Files of an ignored repository inside a sparse worktree (spec task-branch, "A branch behind GitHub
// with uncommitted work is refused"): the merge overwrites those that the sparse patterns include.

import {
    appendFileSync,
    existsSync,
    lstatSync,
    mkdirSync,
    readFileSync,
    writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { gitSync, isolatedGit, temporaryDirectories } from "../stages/test-fixtures.ts";
import { applyPlan } from "./apply-plan.ts";
import { readBranch } from "./branch.ts";
import { copiedClones, pushFiles, takeBranch } from "./clone-fixtures.ts";

const BRANCH = "feature/DOT-9-old-title";

const SLOW = { timeout: 20_000 }; // some thirty Git processes each

const dirs = temporaryDirectories("fast-forward-nested-sparse");

afterEach(() => dirs.removeAll());

const setUp = copiedClones(dirs, { name: "repo", branch: BRANCH, change: "add-x" });

function contentOf(file: string): string | null {
    return existsSync(file) && lstatSync(file).isFile() ? readFileSync(file, "utf8") : null;
}

// The branch in a clean worktree with the sparse `patterns`, where the ignored repository `vendor/x`
// holds the uncommitted `mine` and the missing commits add `theirs`. Then what a launch does to it:
// the reading, and the plan it gives.
async function launched(patterns: string[], mine: string, theirs: string) {
    const clones = setUp();
    takeBranch(clones, BRANCH);
    const worktree = join(dirs.make("worktrees"), "task");
    gitSync(["-C", clones.here, "worktree", "add", worktree, BRANCH]);
    appendFileSync(join(clones.here, ".git", "info", "exclude"), "/vendor\n");
    gitSync(["-C", worktree, "sparse-checkout", "set", ...patterns]);
    gitSync(["init", join(worktree, "vendor", "x")]);
    const file = join(worktree, mine);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, "mine\n");
    pushFiles(clones, [theirs]);

    const reading = await readBranch(isolatedGit, {
        repository: clones.here,
        task: { id: "DOT-9", title: "Old title" },
        recorded: null,
    });
    if (reading.ok) {
        const applied = await applyPlan(isolatedGit, clones.here, BRANCH, reading.plan);
        expect(applied).toMatchObject({ ok: true });
    }
    return { reading, kept: contentOf(file) };
}

const INSIDE = [
    ["directories", ["openspec", "vendor"]],
    ["patterns", ["--no-cone", "/openspec/", "/vendor/"]],
] as const;

const OUTSIDE = [
    ["directories", ["openspec"]],
    ["patterns", ["--no-cone", "/*", "!/vendor/"]],
] as const;

describe("An uncommitted file of an ignored repository in a sparse checkout", SLOW, () => {
    it.each(INSIDE)(
        "is kept, and the task refused, where the %s include it",
        async (_kind, patterns) => {
            const { reading, kept } = await launched([...patterns], "vendor/x/a", "vendor/x/a");

            expect(kept).toBe("mine\n");
            expect(reading).toMatchObject({
                ok: false,
                reason: expect.stringContaining("vendor/x/a") as string,
            });
        },
    );

    it.each([
        ["at a path where they need a directory", "vendor/x/a", "vendor/x/a/b"],
        ["in a directory where they put a file", "vendor/x/a/b", "vendor/x/a"],
    ])("is kept, and the task refused, %s", async (_where, mine, theirs) => {
        const { reading, kept } = await launched(["openspec", "vendor"], mine, theirs);

        expect(kept).toBe("mine\n");
        expect(reading).toMatchObject({ ok: false });
    });

    it("is kept, and the branch fast-forwarded, in a directory where they put a file outside the checkout", async () => {
        const { reading, kept } = await launched(["openspec"], "vendor/x/a/b", "vendor/x/a");

        expect(kept).toBe("mine\n");
        expect(reading).toMatchObject({ ok: true, plan: { action: "fast-forward" } });
    });

    it.each(OUTSIDE)(
        "is kept, and the branch fast-forwarded, where the %s leave it out",
        async (_kind, patterns) => {
            const { reading, kept } = await launched([...patterns], "vendor/x/a", "vendor/x/a");

            expect(kept).toBe("mine\n");
            expect(reading).toMatchObject({ ok: true, plan: { action: "fast-forward" } });
        },
    );
});
