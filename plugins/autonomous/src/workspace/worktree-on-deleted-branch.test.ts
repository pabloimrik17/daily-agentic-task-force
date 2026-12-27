import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { gitSync, isolatedGit, temporaryDirectories } from "../stages/test-fixtures.ts";
import { readBranch } from "./branch.ts";
import { type Clones, copiedClones, gitWorktrunk, takeBranch } from "./clone-fixtures.ts";
import { worktrunkManager } from "./worktrunk.ts";

const BRANCH = "feature/DOT-9-old-title";
const TASK = { id: "DOT-9", title: "Old title" };

const dirs = temporaryDirectories("worktree-on-deleted-branch");

afterEach(() => dirs.removeAll());

const setUp = copiedClones(dirs, { name: "repo", branch: BRANCH, change: "add-x" });

const read = ({ here }: Clones) =>
    readBranch(isolatedGit, { repository: here, task: TASK, recorded: null });

// The worktree where wt puts the one of the branch, with a file never added, after the local
// branch was deleted under it.
function leftBehind() {
    const clones = setUp();
    takeBranch(clones, BRANCH);
    const worktrees = dirs.make("worktrees");
    const worktree = join(worktrees, BRANCH.replaceAll("/", "-"));
    gitSync(["-C", clones.here, "worktree", "add", worktree, BRANCH]);
    writeFileSync(join(worktree, "notes.md"), "mine\n");
    gitSync(["-C", clones.here, "update-ref", "-d", `refs/heads/${BRANCH}`]);
    return { clones, worktrees, worktree };
}

// What a person does on reading `reason`; returns where the worktree is then. Git refuses to
// remove it, because without its branch every file counts as a new one.
function follow(reason: string, { here }: Clones, worktree: string): string {
    gitSync(["-C", worktree, "switch", "-c", "set-aside"]);
    if (!reason.includes("git worktree move")) {
        return worktree;
    }
    const aside = join(dirs.make("aside"), "task");
    gitSync(["-C", here, "worktree", "move", worktree, aside]);
    return aside;
}

const onGitHub = () => undefined;
const nowhere = ({ elsewhere }: Clones) =>
    gitSync(["-C", elsewhere, "push", "origin", `:refs/heads/${BRANCH}`]);

describe("Worktree left on a deleted branch", () => {
    it.each([
        ["on GitHub", onGitHub, "track"],
        ["nowhere", nowhere, "create"],
    ] as const)(
        "doing what the refusal says leads to a workspace and keeps the files there: branch %s",
        async (_, arrange, action) => {
            const { clones, worktrees, worktree } = leftBehind();
            arrange(clones);
            const refused = await read(clones);
            const reason = refused.ok ? "" : refused.reason;
            expect(reason).toContain(worktree);

            const aside = follow(reason, clones, worktree);

            const again = await read(clones);
            expect(again).toMatchObject({ ok: true, branch: BRANCH, plan: { action } });
            const { plan } = again as Extract<typeof again, { ok: true }>;
            const manager = worktrunkManager(gitWorktrunk(worktrees), isolatedGit);
            expect(await manager.prepare(clones.here, BRANCH, plan)).toMatchObject({ ok: true });
            expect(existsSync(join(aside, "notes.md"))).toBe(true);
        },
    );
});
