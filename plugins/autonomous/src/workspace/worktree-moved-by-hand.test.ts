// A worktree moved with `mv`: Git finds it again with `git worktree repair`, and never after a prune.

import { renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { gitSync, isolatedGit, temporaryDirectories } from "../stages/test-fixtures.ts";
import { readBranch } from "./branch.ts";
import { copiedClones, readGit, takeBranch } from "./clone-fixtures.ts";

const BRANCH = "feature/DOT-9-old-title";

const dirs = temporaryDirectories("moved-by-hand");

afterEach(() => dirs.removeAll());

const setUp = copiedClones(dirs, { name: "repo", branch: BRANCH, change: "add-x" });

const read = (repository: string) =>
    readBranch(isolatedGit, {
        repository,
        task: { id: "DOT-9", title: "Old title" },
        recorded: null,
    });

// The branch's worktree, with a staged file, after `mv`.
function moved() {
    const clones = setUp();
    takeBranch(clones, BRANCH);
    const worktrees = dirs.make("worktrees");
    const worktree = join(worktrees, "task");
    gitSync(["-C", clones.here, "worktree", "add", worktree, BRANCH]);
    writeFileSync(join(worktree, "staged.md"), "mine\n");
    gitSync(["-C", worktree, "add", "staged.md"]);
    const now = join(worktrees, "now");
    renameSync(worktree, now);
    return { here: clones.here, now };
}

describe("Worktree moved by hand", () => {
    it("the reason also offers to repair it", async () => {
        const { here } = moved();

        expect(await read(here)).toMatchObject({
            ok: false,
            reason: expect.stringContaining("git worktree repair") as string,
        });
    });

    it("a repair leads to a launch and keeps what was staged", async () => {
        const { here, now } = moved();
        gitSync(["-C", here, "worktree", "repair", now]);

        expect(await read(here)).toMatchObject({ plan: { action: "use" } });
        expect(await readGit(now, "diff", "--cached", "--name-only")).toBe("staged.md");
    });

    it("a prune loses it", async () => {
        const { here, now } = moved();
        gitSync(["-C", here, "worktree", "prune"]);

        expect(() => {
            gitSync(["-C", here, "worktree", "repair", now]);
        }).toThrow();
        await expect(readGit(now, "status")).rejects.toThrow();
    });
});
