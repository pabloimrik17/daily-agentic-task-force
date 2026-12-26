import {
    appendFileSync,
    existsSync,
    mkdirSync,
    readFileSync,
    rmSync,
    symlinkSync,
    writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { gitSync, isolatedGit, temporaryDirectories } from "../stages/test-fixtures.ts";
import { readBranch } from "./branch.ts";
import {
    type Clones,
    commitAt,
    commitFiles,
    copiedClones,
    pushFiles,
    readGit,
    takeBranch,
} from "./clone-fixtures.ts";

const BRANCH = "feature/DOT-9-old-title";

const dirs = temporaryDirectories("fast-forward");

afterEach(() => dirs.removeAll());

const setUp = copiedClones(dirs, { name: "repo", branch: BRANCH, change: "add-x" });

// The branch in a clean worktree of `here`, which ignores `ignored`.
async function inWorktree({ here }: Clones, ignored: string[] = []) {
    const worktree = join(dirs.make("worktrees"), "task");
    gitSync(["-C", here, "worktree", "add", worktree, BRANCH]);
    const exclude = join(here, ".git", "info", "exclude");
    appendFileSync(exclude, ignored.map((pattern) => `${pattern}\n`).join(""));
    // As Git names it, which is not how a temporary directory is named on macOS.
    return readGit(worktree, "rev-parse", "--show-toplevel");
}

async function behindBy(files: string[], ignored: string[] = []) {
    const clones = setUp();
    takeBranch(clones, BRANCH);
    const worktree = await inWorktree(clones, ignored);
    pushFiles(clones, files);
    return { clones, worktree };
}

function put(worktree: string, file: string): void {
    mkdirSync(dirname(join(worktree, file)), { recursive: true });
    writeFileSync(join(worktree, file), "mine\n");
}

const stateOf = async (worktree: string) => [
    await commitAt(worktree, BRANCH),
    await readGit(worktree, "status", "--porcelain", "--ignored", "--untracked-files=all"),
    await readGit(worktree, "diff"),
];

async function reading({ here }: Clones, worktree: string) {
    const before = await stateOf(worktree);
    const task = { id: "DOT-9", title: "Old title" };
    const found = await readBranch(isolatedGit, { repository: here, task, recorded: null });
    expect(await stateOf(worktree)).toEqual(before);
    return found;
}

const refusal = (worktree: string, obstacle: string) => ({
    ok: false,
    reason: `the branch ${BRANCH} is 1 commit behind GitHub, and its worktree ${worktree} ${obstacle}`,
});

const forwarded = async ({ elsewhere }: Clones, worktree: string) => ({
    ok: true,
    branch: BRANCH,
    plan: {
        action: "fast-forward",
        commit: await commitAt(elsewhere, BRANCH),
        by: 1,
        worktree,
    },
});

// Real Git agrees that the fast-forward the reading allows goes through.
async function expectForwards(clones: Clones, worktree: string): Promise<void> {
    expect(await reading(clones, worktree)).toEqual(await forwarded(clones, worktree));
    const merge = ["merge", "--ff-only", "--no-autostash", "--no-overwrite-ignore"];
    gitSync(["-C", worktree, ...merge, `refs/remotes/origin/${BRANCH}`]);
}

describe("A branch behind GitHub is fast-forwarded", () => {
    it("Behind with a clean worktree: the plan names the worktree", async () => {
        const { clones, worktree } = await behindBy(["src/a.ts"]);

        await expectForwards(clones, worktree);
    });

    it("the repository's main worktree holds the branch like any other", async () => {
        const clones = setUp();
        takeBranch(clones, BRANCH);
        gitSync(["-C", clones.here, "checkout", BRANCH]);
        pushFiles(clones, ["src/a.ts"]);
        const main = await readGit(clones.here, "rev-parse", "--show-toplevel");

        await expectForwards(clones, main);
    });

    it("a locked worktree that is there is no obstacle", async () => {
        const { clones, worktree } = await behindBy(["src/a.ts"]);
        gitSync(["-C", clones.here, "worktree", "lock", worktree]);

        await expectForwards(clones, worktree);
    });

    it("Ignored file not in the way: only the paths the missing commits add count", async () => {
        const { clones, worktree } = await behindBy(["src/a.ts"], ["*.log"]);
        put(worktree, "src/debug.log");

        await expectForwards(clones, worktree);
    });

    it("a tracked file that the missing commits replace by a directory is not in the way", async () => {
        const clones = setUp();
        pushFiles(clones, ["docs"]);
        takeBranch(clones, BRANCH);
        const worktree = await inWorktree(clones);
        rmSync(join(clones.elsewhere, "docs"));
        gitSync(["-C", clones.elsewhere, "add", "-A"]);
        pushFiles(clones, ["docs/guide.md"]);

        await expectForwards(clones, worktree);
    });
});

describe("A branch behind GitHub with uncommitted work is refused", () => {
    it("Modified file: named, with what to do", async () => {
        const { clones, worktree } = await behindBy(["src/a.ts"]);
        const file = "openspec/changes/add-x/tasks.md";
        put(worktree, file);

        expect(await reading(clones, worktree)).toEqual(
            refusal(
                worktree,
                `has uncommitted changes to ${file}; remove them, or commit them and rebase onto GitHub's branch`,
            ),
        );
        expect(readFileSync(join(worktree, file), "utf8")).toBe("mine\n");
    });

    it("Untracked file: it counts even where Git is told not to show it", async () => {
        const { clones, worktree } = await behindBy(["src/a.ts"]);
        gitSync(["-C", clones.here, "config", "status.showUntrackedFiles", "no"]);
        put(worktree, "drafts/new.md");

        expect(await reading(clones, worktree)).toEqual(
            refusal(
                worktree,
                "has uncommitted changes to drafts/new.md; remove them, or commit them and rebase onto GitHub's branch",
            ),
        );
        expect(readFileSync(join(worktree, "drafts/new.md"), "utf8")).toBe("mine\n");
    });

    it("names at most five files, then a count", async () => {
        const { clones, worktree } = await behindBy(["src/a.ts"]);
        for (const name of ["1", "2", "3", "4", "5", "6", "7"]) {
            put(worktree, name);
        }

        expect(await reading(clones, worktree)).toEqual(
            refusal(
                worktree,
                "has uncommitted changes to 1, 2, 3, 4, 5 and 2 more; remove them, or commit them and rebase onto GitHub's branch",
            ),
        );
    });

    it("Ignored file in the way: named, and unchanged", async () => {
        const { clones, worktree } = await behindBy(["notes.md"], ["notes.md"]);
        put(worktree, "notes.md");

        expect(await reading(clones, worktree)).toEqual(
            refusal(
                worktree,
                "has ignored files where the missing commits add theirs: notes.md; move or remove them",
            ),
        );
        expect(readFileSync(join(worktree, "notes.md"), "utf8")).toBe("mine\n");
    });

    it("an ignored file at the new path of a renamed file is in the way", async () => {
        const clones = setUp();
        takeBranch(clones, BRANCH);
        const worktree = await inWorktree(clones, ["moved.md"]);
        put(worktree, "moved.md");
        const { elsewhere } = clones;
        gitSync(["-C", elsewhere, "mv", "openspec/changes/add-x/tasks.md", "moved.md"]);
        gitSync(["-C", elsewhere, "commit", "-m", "rename"]);
        gitSync(["-C", elsewhere, "push"]);

        expect(await reading(clones, worktree)).toEqual(
            refusal(
                worktree,
                "has ignored files where the missing commits add theirs: moved.md; move or remove them",
            ),
        );
    });

    it("an ignored file where the missing commits need a directory is in the way", async () => {
        const { clones, worktree } = await behindBy(["cache/a.ts"], ["/cache"]);
        put(worktree, "cache");

        expect(await reading(clones, worktree)).toMatchObject({
            reason: expect.stringContaining("add theirs: cache;") as string,
        });
    });

    it("so is an ignored link there, which Git would not follow", async () => {
        const { clones, worktree } = await behindBy(["cache/a.ts"], ["/cache"]);
        symlinkSync(dirs.make("target"), join(worktree, "cache"));

        expect(await reading(clones, worktree)).toMatchObject({
            reason: expect.stringContaining("add theirs: cache;") as string,
        });
    });

    it("so are the ignored files of a directory where the missing commits add a file", async () => {
        const { clones, worktree } = await behindBy(["cache"], ["*.log"]);
        put(worktree, "cache/a.log");

        expect(await reading(clones, worktree)).toMatchObject({
            reason: expect.stringContaining("add theirs: cache/a.log;") as string,
        });
    });

    it("an ignored file whose name differs only in case is in the way where the disk says so", async () => {
        const { clones, worktree } = await behindBy(["Notes.md"], ["notes.md"]);
        put(worktree, "notes.md");
        const sameFile = existsSync(join(worktree, "NOTES.md"));

        const found = await reading(clones, worktree);

        expect(found.ok).toBe(!sameFile);
    });

    it("an unfinished merge with a clean status is refused", async () => {
        const { clones, worktree } = await behindBy(["src/a.ts"]);
        const { here } = clones;
        gitSync(["-C", here, "checkout", "-b", "other"]);
        commitFiles(here, ["other.ts"]);
        gitSync(["-C", worktree, "merge", "-s", "ours", "--no-commit", "other"]);

        expect(await reading(clones, worktree)).toEqual(
            refusal(worktree, "has an unfinished merge; finish or abort it there"),
        );
    });

    it("an unfinished cherry-pick with a clean status is refused", async () => {
        const { clones, worktree } = await behindBy(["src/a.ts"]);
        // The branch already has that commit, so Git stops on an empty cherry-pick.
        expect(() => {
            gitSync(["-C", worktree, "cherry-pick", "HEAD~1"]);
        }).toThrow();

        expect(await reading(clones, worktree)).toEqual(
            refusal(worktree, "has an unfinished cherry-pick; finish or abort it there"),
        );
    });

    it("a held index is refused, saying which file may be stale", async () => {
        const { clones, worktree } = await behindBy(["src/a.ts"]);
        writeFileSync(await readGit(worktree, "rev-parse", "--git-path", "index.lock"), "");

        expect(await reading(clones, worktree)).toEqual(
            refusal(
                worktree,
                "has a locked index; wait for the Git command that uses it, or remove its index.lock if none is running",
            ),
        );
    });
});
