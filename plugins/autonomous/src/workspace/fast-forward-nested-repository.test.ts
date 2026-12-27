// Files that a nested repository or a populated submodule keeps in the worktree (spec task-branch, "A
// branch behind GitHub with uncommitted work is refused"): Git lists none of them as untracked, and
// its merge refuses to overwrite them.

import { appendFileSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { gitSync, isolatedGit, temporaryDirectories } from "../stages/test-fixtures.ts";
import { readBranch } from "./branch.ts";
import { type Clones, commitFiles, copiedClones, pushFiles, takeBranch } from "./clone-fixtures.ts";

const BRANCH = "feature/DOT-9-old-title";

const SLOW = { timeout: 20_000 }; // a submodule takes some ten Git processes more

const dirs = temporaryDirectories("fast-forward-nested");

afterEach(() => dirs.removeAll());

const setUp = copiedClones(dirs, { name: "repo", branch: BRANCH, change: "add-x" });

// The branch in a clean worktree of `here`, which ignores `ignored`.
function inWorktree({ here }: Clones, ignored: string[] = []): string {
    const worktree = join(dirs.make("worktrees"), "task");
    gitSync(["-C", here, "worktree", "add", worktree, BRANCH]);
    const exclude = join(here, ".git", "info", "exclude");
    appendFileSync(exclude, ignored.map((pattern) => `${pattern}\n`).join(""));
    return worktree;
}

function reading({ here }: Clones) {
    const task = { id: "DOT-9", title: "Old title" };
    return readBranch(isolatedGit, { repository: here, task, recorded: null });
}

// What a refused prerequisite says; an unreadable one is not a refusal.
async function refusalOf(clones: Clones): Promise<string> {
    const found = await reading(clones);
    expect(found).toMatchObject({ ok: false });
    expect(found).not.toHaveProperty("unreadable");
    return found.ok ? "" : found.reason;
}

// The reading allows the fast-forward, and real Git agrees that it goes through.
async function expectForwards(clones: Clones, worktree: string): Promise<void> {
    expect(await reading(clones)).toMatchObject({ ok: true, plan: { action: "fast-forward" } });
    const merge = ["merge", "--ff-only", "--no-autostash", "--no-overwrite-ignore"];
    gitSync(["-C", worktree, ...merge, `refs/remotes/origin/${BRANCH}`]);
}

// The branch in a worktree that ignores `vendor`, where `vendor/x` is a repository with `files`.
function withNestedRepository(files: string[]): { clones: Clones; worktree: string } {
    const clones = setUp();
    takeBranch(clones, BRANCH);
    const worktree = inWorktree(clones, ["/vendor"]);
    const nested = join(worktree, "vendor", "x");
    mkdirSync(nested, { recursive: true });
    gitSync(["init", "-b", "main", nested]);
    commitFiles(nested, files);
    return { clones, worktree };
}

const LOCAL_SUBMODULE = ["-c", "protocol.file.allow=always"]; // Git refuses one from a path without it

// The branch in a clean worktree, with the repository `lib` as a submodule that holds `a`.
function withSubmodule(populated: boolean): { clones: Clones; worktree: string } {
    const clones = setUp();
    const library = dirs.make("library");
    gitSync(["init", "-b", "main", library]);
    commitFiles(library, ["a"]);
    const { elsewhere } = clones;
    gitSync(["-C", elsewhere, ...LOCAL_SUBMODULE, "submodule", "add", library, "lib"]);
    gitSync(["-C", elsewhere, "commit", "-m", "add lib"]);
    gitSync(["-C", elsewhere, "push"]);
    takeBranch(clones, BRANCH);
    const worktree = inWorktree(clones);
    if (populated) {
        gitSync(["-C", worktree, ...LOCAL_SUBMODULE, "submodule", "update", "--init"]);
    }
    return { clones, worktree };
}

// `elsewhere` replaces the submodule with plain `files`.
function replaceSubmodule(clones: Clones, files: string[]): void {
    gitSync(["-C", clones.elsewhere, "rm", "-f", "lib"]);
    rmSync(join(clones.elsewhere, "lib"), { recursive: true, force: true });
    pushFiles(clones, files);
}

describe("A file of a nested repository that blocks the fast-forward is refused", SLOW, () => {
    it("a file of an ignored nested clone where the missing commits add theirs", async () => {
        const { clones, worktree } = withNestedRepository(["a"]);
        pushFiles(clones, ["vendor/x/a"]);

        expect(await refusalOf(clones)).toContain("vendor/x");
        expect(readFileSync(join(worktree, "vendor/x/a"), "utf8")).toBe("x\n");
    });

    it("a file of it where the missing commits need a directory", async () => {
        const { clones } = withNestedRepository(["a"]);
        pushFiles(clones, ["vendor/x/a/b"]);

        expect(await refusalOf(clones)).toContain("vendor/x");
    });

    it("a directory of it where the missing commits add a file", async () => {
        const { clones } = withNestedRepository(["a/b"]);
        pushFiles(clones, ["vendor/x/a"]);

        expect(await refusalOf(clones)).toContain("vendor/x");
    });

    it("a file of a populated submodule that the missing commits replace with plain files", async () => {
        const { clones, worktree } = withSubmodule(true);
        replaceSubmodule(clones, ["lib/a"]);

        expect(await refusalOf(clones)).toContain("lib/");
        expect(readFileSync(join(worktree, "lib/a"), "utf8")).toBe("x\n");
    });
});

describe("What does not block the fast-forward is not refused", SLOW, () => {
    it("a nested clone with no file where the missing commits add theirs", async () => {
        const { clones, worktree } = withNestedRepository(["b"]);
        pushFiles(clones, ["vendor/x/a"]);

        await expectForwards(clones, worktree);
    });

    it.each([
        ["plain files", "lib/a"],
        ["a file", "lib"],
    ])("an unpopulated submodule that the missing commits replace with %s", async (_kind, file) => {
        const { clones, worktree } = withSubmodule(false);
        replaceSubmodule(clones, [file]);

        await expectForwards(clones, worktree);
    });

    it("a rename that changes only letter case", async () => {
        const clones = setUp();
        pushFiles(clones, ["Notes.md"]);
        takeBranch(clones, BRANCH);
        const worktree = inWorktree(clones);
        gitSync(["-C", clones.elsewhere, "mv", "-f", "Notes.md", "notes.md"]);
        gitSync(["-C", clones.elsewhere, "commit", "-m", "rename"]);
        gitSync(["-C", clones.elsewhere, "push"]);

        await expectForwards(clones, worktree);
    });

    it("an empty directory where the missing commits add a file", async () => {
        const clones = setUp();
        takeBranch(clones, BRANCH);
        const worktree = inWorktree(clones);
        mkdirSync(join(worktree, "docs", "drafts"), { recursive: true });
        pushFiles(clones, ["docs"]);

        await expectForwards(clones, worktree);
    });

    it("a tracked directory that the missing commits replace with a file", async () => {
        const clones = setUp();
        pushFiles(clones, ["docs/guide.md"]);
        takeBranch(clones, BRANCH);
        const worktree = inWorktree(clones);
        gitSync(["-C", clones.elsewhere, "rm", "-r", "docs"]);
        pushFiles(clones, ["docs"]);

        await expectForwards(clones, worktree);
    });
});
