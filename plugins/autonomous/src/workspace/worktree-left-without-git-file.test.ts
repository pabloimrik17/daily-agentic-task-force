// A worktree whose `.git` file is missing while its directory is still there: after a prune alone, the
// directory is in the way of the new worktree.

import { existsSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { gitSync, isolatedGit, temporaryDirectories } from "../stages/test-fixtures.ts";
import { readBranch } from "./branch.ts";
import { copiedClones, gitWorktrunk, takeBranch } from "./clone-fixtures.ts";
import { worktrunkManager } from "./worktrunk.ts";

const BRANCH = "feature/DOT-9-old-title";

const dirs = temporaryDirectories("without-git-file");

afterEach(() => dirs.removeAll());

const setUp = copiedClones(dirs, { name: "repo", branch: BRANCH, change: "add-x" });

const read = (repository: string) =>
    readBranch(isolatedGit, {
        repository,
        task: { id: "DOT-9", title: "Old title" },
        recorded: null,
    });

async function reasonFor(repository: string): Promise<string> {
    const reading = await read(repository);
    expect(reading).toMatchObject({ ok: false });
    return reading.ok ? "" : reading.reason;
}

// The branch's worktree where wt puts it, with a file never added.
function held() {
    const clones = setUp();
    takeBranch(clones, BRANCH);
    const worktrees = dirs.make("worktrees");
    const worktree = join(worktrees, BRANCH.replaceAll("/", "-"));
    gitSync(["-C", clones.here, "worktree", "add", worktree, BRANCH]);
    writeFileSync(join(worktree, "notes.md"), "mine\n");
    return { here: clones.here, worktrees, worktree };
}

const MOVE_OR_REMOVE = /\b(?:move|remove|delete)\b/i;

describe("Worktree whose directory is there without its .git file", () => {
    it("the reason says to move or remove the directory", async () => {
        const { here, worktree } = held();
        rmSync(join(worktree, ".git"));

        expect(await reasonFor(here)).toMatch(MOVE_OR_REMOVE);
    });

    it("a locked one: the same", async () => {
        const { here, worktree } = held();
        gitSync(["-C", here, "worktree", "lock", worktree]);
        rmSync(join(worktree, ".git"));

        expect(await reasonFor(here)).toMatch(MOVE_OR_REMOVE);
    });

    it("moving it aside and pruning leads to a workspace, and keeps the files", async () => {
        const { here, worktrees, worktree } = held();
        rmSync(join(worktree, ".git"));
        const aside = join(dirs.make("aside"), "task");
        renameSync(worktree, aside);
        gitSync(["-C", here, "worktree", "prune"]);

        const reading = await read(here);
        if (!reading.ok) {
            throw new Error(reading.reason);
        }
        const manager = worktrunkManager(gitWorktrunk(worktrees), isolatedGit);
        expect(await manager.prepare(here, BRANCH, reading.plan)).toMatchObject({ ok: true });
        expect(existsSync(join(aside, "notes.md"))).toBe(true);
    });

    it("one whose directory was deleted is still cleared with a prune", async () => {
        const { here, worktree } = held();
        rmSync(worktree, { recursive: true });

        expect(await reasonFor(here)).toContain("git worktree prune");
    });
});
