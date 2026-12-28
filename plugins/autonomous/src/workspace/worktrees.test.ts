import { existsSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { gitSync, isolatedGit, temporaryDirectories } from "../stages/test-fixtures.ts";
import { readBranch } from "./branch.ts";
import {
    type Clones,
    commitFiles,
    copiedClones,
    pushFiles,
    readGit,
    takeBranch,
} from "./clone-fixtures.ts";
import { gitOutput, parseWorktrees } from "./worktrees.ts";

const BRANCH = "feature/DOT-9-old-title";

const dirs = temporaryDirectories("worktrees");

afterEach(() => dirs.removeAll());

const setUp = copiedClones(dirs, { name: "repo", branch: BRANCH, change: "add-x" });

async function addWorktree({ here }: Clones): Promise<string> {
    const worktree = join(dirs.make("worktrees"), "task");
    gitSync(["-C", here, "worktree", "add", worktree, BRANCH]);
    return readGit(worktree, "rev-parse", "--show-toplevel");
}

async function held() {
    const clones = setUp();
    takeBranch(clones, BRANCH);
    return { clones, worktree: await addWorktree(clones) };
}

const stateOf = async (here: string, worktree: string) => [
    await readGit(here, "for-each-ref", "refs/heads"),
    await readGit(here, "worktree", "list", "--porcelain"),
    existsSync(worktree)
        ? await readGit(worktree, "status", "--porcelain=v2", "--branch", "--ignored")
        : "gone",
];

// Every reading is also checked to leave the branches and the worktree as they were.
async function reading({ here }: Clones, worktree: string, title = "Old title") {
    const before = await stateOf(here, worktree);
    const task = { id: "DOT-9", title };
    const found = await readBranch(isolatedGit, { repository: here, task, recorded: null });
    expect(await stateOf(here, worktree)).toEqual(before);
    return found;
}

// The branch in the main worktree of a clone that keeps its Git directory in `gitDir`.
function separate(clones: Clones, gitDir: string): void {
    takeBranch(clones, BRANCH);
    gitSync(["-C", clones.here, "checkout", BRANCH]);
    gitSync(["init", `--separate-git-dir=${gitDir}`, clones.here]);
}

// Leaves `worktree` in a rebase that stopped on a conflict.
function stopRebase({ here }: Clones, worktree: string, backend: string): void {
    gitSync(["-C", here, "checkout", "-b", "onto", BRANCH]);
    writeFileSync(join(here, "conflict.md"), "theirs\n");
    gitSync(["-C", here, "add", "conflict.md"]);
    gitSync(["-C", here, "commit", "-m", "theirs"]);
    commitFiles(worktree, ["conflict.md"]);
    expect(() => {
        gitSync(["-C", worktree, "rebase", backend, "onto"]);
    }).toThrow();
}

describe("A branch held by an unusable worktree is refused", () => {
    it("Worktree deleted by hand: the reason says how to clear it, and that works", async () => {
        const { clones, worktree } = await held();
        rmSync(worktree, { recursive: true });

        expect(await reading(clones, worktree)).toEqual({
            ok: false,
            reason: `the directory of the worktree ${worktree} of ${BRANCH} is gone; in ${clones.here}, if you moved it, run \`git worktree repair <new path>\`, or, if it was deleted, run \`git worktree prune\``,
        });

        gitSync(["-C", clones.here, "worktree", "prune"]);
        expect(await reading(clones, worktree)).toMatchObject({ plan: { action: "use" } });
    });

    it("a locked one that is gone: Git does not call it prunable, and prune alone keeps it", async () => {
        const { clones, worktree } = await held();
        gitSync(["-C", clones.here, "worktree", "lock", worktree]);
        rmSync(worktree, { recursive: true });

        expect(await reading(clones, worktree)).toEqual({
            ok: false,
            reason: `the worktree ${worktree} of ${BRANCH} is locked and its directory is gone; bring it back, or in ${clones.here}, if you moved it, run \`git worktree repair <new path>\`, or, if it was deleted, run \`git worktree unlock ${worktree}\` and \`git worktree prune\``,
        });

        gitSync(["-C", clones.here, "worktree", "unlock", worktree]);
        gitSync(["-C", clones.here, "worktree", "prune"]);
        expect(await reading(clones, worktree)).toMatchObject({ plan: { action: "use" } });
    });

    it.each(["--merge", "--apply"])(
        "Rebase in progress (%s): refused, and the worktree is unchanged",
        async (backend) => {
            const { clones, worktree } = await held();
            stopRebase(clones, worktree, backend);

            expect(await reading(clones, worktree)).toEqual({
                ok: false,
                reason: `the worktree ${worktree} has a rebase of ${BRANCH} in progress; finish or abort it there`,
            });
        },
    );

    it("Rebase in progress in the repository's main worktree: it is named", async () => {
        const clones = setUp();
        takeBranch(clones, BRANCH);
        const linked = join(dirs.make("worktrees"), "onto");
        gitSync(["-C", clones.here, "worktree", "add", linked, "--detach", BRANCH]);
        gitSync(["-C", clones.here, "checkout", BRANCH]);
        stopRebase({ ...clones, here: linked }, clones.here, "--merge");
        const main = await readGit(clones.here, "rev-parse", "--show-toplevel");

        expect(await reading(clones, main)).toEqual({
            ok: false,
            reason: `the worktree ${main} has a rebase of ${BRANCH} in progress; finish or abort it there`,
        });
    });

    it("a rebase whose worktree is gone is cleared like any other worktree that is gone", async () => {
        const { clones, worktree } = await held();
        stopRebase(clones, worktree, "--merge");
        rmSync(worktree, { recursive: true });

        expect(await reading(clones, worktree)).toMatchObject({
            ok: false,
            reason: expect.stringMatching(
                / is gone; .* if it was deleted, run `git worktree prune`$/,
            ) as string,
        });
    });

    it("a rebase of another branch that will move this one too counts as one of this branch", async () => {
        const { clones, worktree } = await held();
        const stacked = "feature/DOT-9-stacked";
        gitSync(["-C", clones.here, "config", "rebase.updateRefs", "true"]);
        gitSync(["-C", worktree, "checkout", "-b", "top"]);
        commitFiles(worktree, ["first.md"]);
        gitSync(["-C", worktree, "branch", stacked]);
        stopRebase(clones, worktree, "--merge");

        expect(await reading(clones, worktree, "Stacked")).toEqual({
            ok: false,
            reason: `the worktree ${worktree} has a rebase of ${stacked} in progress; finish or abort it there`,
        });
    });

    it("a rebase of another branch is no obstacle", async () => {
        const { clones, worktree } = await held();
        stopRebase(clones, worktree, "--merge");
        gitSync(["-C", clones.here, "branch", "feature/DOT-9-other"]);

        expect(await reading(clones, worktree, "Other")).toMatchObject({
            plan: { action: "use" },
        });
    });

    it("a bisect of the branch is refused: wt cannot open the branch meanwhile", async () => {
        const { clones, worktree } = await held();
        gitSync(["-C", worktree, "bisect", "start", BRANCH, "main"]);

        expect(await reading(clones, worktree)).toEqual({
            ok: false,
            reason: `the worktree ${worktree} has a bisect of ${BRANCH} in progress; end it there with \`git bisect reset\``,
        });
    });

    it("Bisect still on the branch: the launch goes on as without it", async () => {
        const { clones, worktree } = await held();
        gitSync(["-C", worktree, "bisect", "start"]);

        expect(await reading(clones, worktree)).toMatchObject({ plan: { action: "use" } });
    });

    it.each([
        { settings: "shared", perWorktree: "false", flag: [] },
        { settings: "per worktree", perWorktree: "true", flag: ["--worktree"] },
    ])(
        "a main worktree that wt cannot find, settings $settings: the reason says how to set it, and that works",
        async ({ perWorktree, flag }) => {
            const clones = setUp();
            const main = clones.here;
            separate(clones, join(dirs.make("git-directory"), "repo.git"));
            const linked = join(dirs.make("worktrees"), "other");
            gitSync(["-C", main, "worktree", "add", linked, "-b", "other"]);
            gitSync(["-C", main, "config", "extensions.worktreeConfig", perWorktree]);
            const linkedTop = await readGit(linked, "rev-parse", "--show-toplevel");
            pushFiles(clones, ["src/a.ts"]);

            expect(await reading(clones, main)).toEqual({
                ok: false,
                reason: `the main worktree of ${main} is on ${BRANCH}, and wt cannot find its directory, because the setting core.worktree does not give it; run \`${["git config", ...flag, "core.worktree"].join(" ")} "$PWD"\` in the top directory of that worktree`,
            });

            gitSync(["-C", main, "config", ...flag, "core.worktree", main]);
            expect(await reading(clones, main)).toMatchObject({
                plan: {
                    action: "fast-forward",
                    worktree: await readGit(main, "rev-parse", "--show-toplevel"),
                },
            });
            expect(await readGit(linked, "rev-parse", "--show-toplevel")).toBe(linkedTop);
        },
    );

    it("a gone worktree is refused before the branch is compared with GitHub's", async () => {
        const { clones, worktree } = await held();
        rmSync(worktree, { recursive: true });
        pushFiles(clones, ["src/a.ts"]);

        expect(await reading(clones, worktree)).toMatchObject({
            reason: expect.stringContaining("git worktree prune") as string,
        });
    });

    it("a worktree left on the branch after the branch was deleted is refused", async () => {
        const { clones, worktree } = await held();
        gitSync(["-C", clones.here, "update-ref", "-d", `refs/heads/${BRANCH}`]);

        expect(await reading(clones, worktree)).toEqual({
            ok: false,
            reason: `the worktree ${worktree} is on ${BRANCH}, which has no commit on this machine; switch it to another branch with \`git switch -c <new branch>\`, then, unless it is the main worktree, move it with \`git worktree move ${worktree} <new path>\`, which keeps its files, or, if Git refuses because it has an initialised submodule, save what you need, its commits and the submodule's included, and remove it with \`git worktree remove --force ${worktree}\``,
        });
    });

    it("the same when GitHub does not have the branch either: it is not created", async () => {
        const { clones, worktree } = await held();
        gitSync(["-C", clones.here, "update-ref", "-d", `refs/heads/${BRANCH}`]);
        gitSync(["-C", clones.elsewhere, "push", "origin", `:refs/heads/${BRANCH}`]);

        expect(await reading(clones, worktree)).toEqual({
            ok: false,
            reason: `the worktree ${worktree} is on ${BRANCH}, which has no commit on this machine; switch it to another branch with \`git switch -c <new branch>\`, then, unless it is the main worktree, move it with \`git worktree move ${worktree} <new path>\`, which keeps its files, or, if Git refuses because it has an initialised submodule, save what you need, its commits and the submodule's included, and remove it with \`git worktree remove --force ${worktree}\``,
        });
    });
});

it("a main worktree whose Git directory is a folder inside it is used: wt finds it there", async () => {
    const clones = setUp();
    const main = await readGit(clones.here, "rev-parse", "--show-toplevel");
    separate(clones, join(main, ".gitdir"));
    writeFileSync(join(main, ".gitdir", "info", "exclude"), ".gitdir/\n");
    pushFiles(clones, ["src/a.ts"]);

    expect(await reading(clones, main)).toMatchObject({
        plan: { action: "fast-forward", worktree: main },
    });
});

describe("gitOutput", () => {
    it("names the failed command with each path as one shell word", async () => {
        const git = () => Promise.resolve({ ok: false as const, error: "git failed: broken" });

        await expect(
            gitOutput(git, "/r/main", ["ls-files", "--", ":(literal,icase)my notes.md"]),
        ).rejects.toThrow(
            "cannot run `git ls-files -- ':(literal,icase)my notes.md'` in /r/main: git failed: broken",
        );
    });
});

describe("parseWorktrees", () => {
    it("reads the branch, and marks what is detached, locked and prunable", () => {
        const blocks = [
            ["worktree /r/main tree", "HEAD 1", "branch refs/heads/main"],
            ["worktree /r/a", "HEAD 1", "detached", "locked"],
            ["worktree /r/b", "HEAD 1", "branch refs/heads/b", "locked usb disk", "prunable gone"],
        ];
        const listing = blocks.map((fields) => `${fields.join("\0")}\0\0`).join("");

        expect(parseWorktrees(listing)).toEqual([
            { path: "/r/main tree", branch: "main", locked: false, prunable: false },
            { path: "/r/a", branch: null, locked: true, prunable: false },
            { path: "/r/b", branch: "b", locked: true, prunable: true },
        ]);
    });
});
