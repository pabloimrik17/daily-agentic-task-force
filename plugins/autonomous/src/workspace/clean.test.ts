import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { gitSync, isolatedGit } from "../stages/test-fixtures.ts";
import { removeCleanWorkspace } from "./clean.ts";

// A temporary repository with the branch `feature/done` checked out in a sibling worktree. Every
// git process drops the GIT_* variables a hook hands its children (gitSync, isolatedGit).
let root: string;
let repository: string;
let path: string;

const git = (...args: string[]) => {
    gitSync(["-C", repository, ...args]);
};
const branches = async () => isolatedGit(["-C", repository, "branch", "--list", "feature/done"]);

beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "autonomous-clean-"));
    repository = join(root, "repo");
    path = join(root, "repo-worktrees", "feature-done");
    gitSync(["init", "-b", "main", repository]);
    writeFileSync(join(repository, "tracked.txt"), "one\n");
    git("add", "tracked.txt");
    git("commit", "-m", "first");
    git("worktree", "add", "-b", "feature/done", path);
});

afterEach(() => {
    rmSync(root, { recursive: true, force: true });
});

describe("removeCleanWorkspace", () => {
    it("Clean workspace: removes the worktree and the branch still exists", async () => {
        expect(await removeCleanWorkspace(isolatedGit, { repository, path })).toEqual({
            removed: true,
        });
        expect(existsSync(path)).toBe(false);
        const listed = await branches();
        expect(listed.ok && listed.stdout).toContain("feature/done");
    });

    it("Workspace with changes: an untracked file keeps the worktree and says why", async () => {
        writeFileSync(join(path, "notes.txt"), "scratch\n");
        const removal = await removeCleanWorkspace(isolatedGit, { repository, path });
        expect(removal).toEqual({
            removed: false,
            note: `workspace ${path} kept: it has uncommitted or untracked changes`,
        });
        expect(existsSync(join(path, "notes.txt"))).toBe(true);
    });

    it("Workspace with changes: a modified tracked file keeps the worktree", async () => {
        writeFileSync(join(path, "tracked.txt"), "two\n");
        const removal = await removeCleanWorkspace(isolatedGit, { repository, path });
        expect(removal.removed).toBe(false);
        expect(existsSync(path)).toBe(true);
    });

    it("A refusal of git is a note, and the worktree and the branch stay", async () => {
        git("worktree", "lock", path);
        const removal = await removeCleanWorkspace(isolatedGit, { repository, path });
        expect(removal.removed).toBe(false);
        expect(!removal.removed && removal.note).toContain(`workspace ${path} kept: `);
        expect(existsSync(path)).toBe(true);
        const listed = await branches();
        expect(listed.ok && listed.stdout).toContain("feature/done");
    });

    it("A worktree that is not there is a note, not an error", async () => {
        rmSync(path, { recursive: true, force: true });
        const removal = await removeCleanWorkspace(isolatedGit, { repository, path });
        expect(removal).toMatchObject({ removed: false });
    });
});

// A repository that hides untracked files from `git status` (status.showUntrackedFiles=no).
describe("removeCleanWorkspace under status.showUntrackedFiles=no", () => {
    beforeEach(() => {
        git("config", "status.showUntrackedFiles", "no");
    });

    it("Workspace with changes: an untracked file keeps the worktree", async () => {
        writeFileSync(join(path, "notes.txt"), "scratch\n");
        const removal = await removeCleanWorkspace(isolatedGit, { repository, path });
        expect(existsSync(join(path, "notes.txt"))).toBe(true);
        expect(removal).toEqual({
            removed: false,
            note: `workspace ${path} kept: it has uncommitted or untracked changes`,
        });
    });

    it("Clean workspace: removes the worktree", async () => {
        expect(await removeCleanWorkspace(isolatedGit, { repository, path })).toEqual({
            removed: true,
        });
        expect(existsSync(path)).toBe(false);
    });
});
