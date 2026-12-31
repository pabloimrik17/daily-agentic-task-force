// Files of an ignored repository inside a sparse worktree with cone mode on, whose patterns were edited
// by hand into ones that are not cone patterns: Git then takes them as patterns, and deletes a
// directory that they include where it writes a file (spec task-branch, "A branch behind GitHub with
// uncommitted work is refused").

import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { gitSync, isolatedGit, temporaryDirectories } from "../stages/test-fixtures.ts";
import { applyPlan } from "./apply-plan.ts";
import { readBranch } from "./branch.ts";
import {
    type Clones,
    commitAt,
    copiedClones,
    pushFiles,
    readGit,
    takeBranch,
} from "./clone-fixtures.ts";

const BRANCH = "feature/DOT-9-old-title";

const SLOW = { timeout: 20_000 }; // some thirty Git processes each

const dirs = temporaryDirectories("fast-forward-edited-cone");

afterEach(() => dirs.removeAll());

const setUp = copiedClones(dirs, { name: "repo", branch: BRANCH, change: "add-x" });

// The branch in a clean worktree in cone mode, with the ignored repository `vendor/x`. With `edited`,
// those lines took the place of the patterns that Git wrote.
async function held(clones: Clones, edited: readonly string[] | null): Promise<string> {
    takeBranch(clones, BRANCH);
    const worktree = join(dirs.make("worktrees"), "task");
    gitSync(["-C", clones.here, "worktree", "add", worktree, BRANCH]);
    appendFileSync(join(clones.here, ".git", "info", "exclude"), "/vendor\n");
    gitSync(["-C", worktree, "sparse-checkout", "set", "--cone", "openspec"]);
    if (edited !== null) {
        const args = ["rev-parse", "--path-format=absolute", "--git-path", "info/sparse-checkout"];
        writeFileSync(await readGit(worktree, ...args), edited.map((line) => `${line}\n`).join(""));
        gitSync(["-C", worktree, "read-tree", "-mu", "HEAD"]);
    }
    expect(await readGit(worktree, "config", "--get", "core.sparseCheckoutCone")).toBe("true");
    gitSync(["init", join(worktree, "vendor", "x")]);
    return worktree;
}

function put(file: string): void {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, "mine\n");
}

const contentOf = (file: string) => (existsSync(file) ? readFileSync(file, "utf8") : null);

// What a launch does to the branch: the reading, and the plan it gives.
async function launched({ here }: Clones) {
    const reading = await readBranch(isolatedGit, {
        repository: here,
        task: { id: "DOT-9", title: "Old title" },
        recorded: null,
    });
    if (reading.ok) {
        const applied = await applyPlan(isolatedGit, here, BRANCH, reading.plan);
        expect(applied).toMatchObject({ ok: true });
    }
    return reading;
}

const EDITED = ["/*", "!/vendor/**", "/vendor/x/a/"];

describe("An ignored repository in cone mode with patterns edited by hand", SLOW, () => {
    it("keeps an uncommitted file, and the task is refused, in an included directory where the missing commits put a file", async () => {
        const clones = setUp();
        const file = join(await held(clones, EDITED), "vendor/x/a/b");
        put(file);
        pushFiles(clones, ["vendor/x/a"]);

        const reading = await launched(clones);

        expect(contentOf(file)).toBe("mine\n");
        expect(reading).toMatchObject({
            ok: false,
            reason: expect.stringContaining("vendor/x/a") as string,
        });
    });

    it.each([
        ["a file that the edited patterns leave out", EDITED, "vendor/x/c", "vendor/x/c"],
        ["a directory outside the cone", null, "vendor/x/a/b", "vendor/x/a"],
        ["a file that is not in the way", EDITED, "vendor/x/c", "src/a.ts"],
    ])("keeps %s, and the branch is fast-forwarded", async (_what, edited, mine, theirs) => {
        const clones = setUp();
        const worktree = await held(clones, edited);
        put(join(worktree, mine));
        pushFiles(clones, [theirs]);

        expect(await launched(clones)).toMatchObject({ plan: { action: "fast-forward" } });

        expect(contentOf(join(worktree, mine))).toBe("mine\n");
        expect(await commitAt(worktree, "HEAD")).toBe(await commitAt(clones.elsewhere, "HEAD"));
    });
});
