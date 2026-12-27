// What only this machine has inside a submodule (spec task-branch, "A branch behind GitHub with
// uncommitted work is refused"): Git deletes the whole directory, without a word and with status 0,
// when the missing commits replace the submodule with a file or a link.

import { appendFileSync, existsSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { gitSync, isolatedGit, temporaryDirectories } from "../stages/test-fixtures.ts";
import { applyPlan } from "./apply-plan.ts";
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

const SLOW = { timeout: 20_000 }; // a submodule takes some ten Git processes more

const dirs = temporaryDirectories("fast-forward-submodule");

afterEach(() => dirs.removeAll());

const setUp = copiedClones(dirs, { name: "repo", branch: BRANCH, change: "add-x" });

const LOCAL_SUBMODULE = ["-c", "protocol.file.allow=always"]; // Git refuses one from a path without it

interface WithSubmodule {
    clones: Clones;
    library: string; // the repository of the submodule, which ignores `*.env`
    worktree: string; // clean, on the branch
    lib: string; // the submodule in `worktree`, not populated yet
}

function withSubmodule(): WithSubmodule {
    const clones = setUp();
    const library = dirs.make("library");
    gitSync(["init", "-b", "main", library]);
    writeFileSync(join(library, ".gitignore"), "*.env\n");
    gitSync(["-C", library, "add", ".gitignore"]);
    commitFiles(library, ["a"]);
    const { elsewhere, here } = clones;
    gitSync(["-C", elsewhere, ...LOCAL_SUBMODULE, "submodule", "add", library, "lib"]);
    gitSync(["-C", elsewhere, "commit", "-m", "add lib"]);
    gitSync(["-C", elsewhere, "push"]);
    takeBranch(clones, BRANCH);
    const worktree = join(dirs.make("worktrees"), "task");
    gitSync(["-C", here, "worktree", "add", worktree, BRANCH]);
    return { clones, library, worktree, lib: join(worktree, "lib") };
}

function populated(): WithSubmodule {
    const made = withSubmodule();
    gitSync(["-C", made.worktree, ...LOCAL_SUBMODULE, "submodule", "update", "--init"]);
    return made;
}

function removeSubmodule({ elsewhere }: Clones): void {
    gitSync(["-C", elsewhere, "rm", "-f", "lib"]);
    rmSync(join(elsewhere, "lib"), { recursive: true, force: true });
}

function replaceWith(clones: Clones, files: string[]): void {
    removeSubmodule(clones);
    pushFiles(clones, files);
}

function replaceWithLink(clones: Clones): void {
    const { elsewhere } = clones;
    removeSubmodule(clones);
    symlinkSync("openspec", join(elsewhere, "lib"));
    gitSync(["-C", elsewhere, "add", "lib"]);
    gitSync(["-C", elsewhere, "commit", "-m", "link lib"]);
    gitSync(["-C", elsewhere, "push"]);
}

function moveSubmodule({ elsewhere }: Clones, library: string): void {
    commitFiles(library, ["b"]);
    gitSync(["-C", join(elsewhere, "lib"), ...LOCAL_SUBMODULE, "pull", "origin", "main"]);
    gitSync(["-C", elsewhere, "commit", "-am", "move lib"]);
    gitSync(["-C", elsewhere, "push"]);
}

function reading({ here }: Clones) {
    const task = { id: "DOT-9", title: "Old title" };
    return readBranch(isolatedGit, { repository: here, task, recorded: null });
}

// Reads the branch and, unless that refuses, prepares it as the launch does.
async function launch(clones: Clones): Promise<void> {
    const found = await reading(clones);
    if (found.ok) {
        await applyPlan(isolatedGit, clones.here, found.branch, found.plan);
    }
}

async function expectFastForward({ clones, worktree }: WithSubmodule): Promise<void> {
    const found = await reading(clones);
    expect(found).toMatchObject({ ok: true, plan: { action: "fast-forward" } });
    await launch(clones);
    const pushed = await commitAt(clones.elsewhere, "HEAD");
    expect(await commitAt(worktree, "HEAD")).toBe(pushed);
}

const status = (directory: string) =>
    readGit(
        directory,
        "status",
        "--porcelain",
        "--untracked-files=all",
        "--ignore-submodules=none",
    );

describe("Work inside a submodule outlives a branch behind GitHub", SLOW, () => {
    it("an ignored file, where the missing commits put a file", async () => {
        const { clones, worktree, lib } = populated();
        writeFileSync(join(lib, "secret.env"), "mine\n");
        replaceWith(clones, ["lib"]);
        expect(await status(worktree)).toBe("");

        await launch(clones);

        expect(existsSync(join(lib, "secret.env"))).toBe(true);
    });

    it("an ignored file, where the missing commits put a link", async () => {
        const { clones, worktree, lib } = populated();
        writeFileSync(join(lib, "secret.env"), "mine\n");
        replaceWithLink(clones);
        expect(await status(worktree)).toBe("");

        await launch(clones);

        expect(existsSync(join(lib, "secret.env"))).toBe(true);
    });

    it("an ignored file of a submodule inside the submodule", async () => {
        const { clones, library, worktree, lib } = withSubmodule();
        const inner = dirs.make("inner");
        gitSync(["init", "-b", "main", inner]);
        commitFiles(inner, ["c"]);
        gitSync(["-C", library, ...LOCAL_SUBMODULE, "submodule", "add", inner, "inner"]);
        moveSubmodule(clones, library);
        gitSync(["-C", worktree, "pull", "--no-recurse-submodules", "origin", BRANCH]);
        const update = ["submodule", "update", "--init", "--recursive"];
        gitSync(["-C", worktree, ...LOCAL_SUBMODULE, ...update]);
        const exclude = ["rev-parse", "--path-format=absolute", "--git-path", "info/exclude"];
        appendFileSync(await readGit(join(lib, "inner"), ...exclude), "*.env\n");
        writeFileSync(join(lib, "inner", "secret.env"), "mine\n");
        replaceWith(clones, ["lib"]);
        expect(await status(worktree)).toBe("");

        await launch(clones);

        expect(existsSync(join(lib, "inner", "secret.env"))).toBe(true);
    });

    it("a file in a submodule that is not populated, which git status does not show", async () => {
        const { clones, worktree, lib } = withSubmodule();
        writeFileSync(join(lib, "notes.md"), "mine\n");
        replaceWith(clones, ["lib"]);
        expect(await status(worktree)).toBe("");

        await launch(clones);

        expect(existsSync(join(lib, "notes.md"))).toBe(true);
    });

    it("a commit on a branch of a submodule that holds its own .git directory", async () => {
        const { clones, library, worktree, lib } = withSubmodule();
        gitSync(["clone", library, lib]);
        gitSync(["-C", lib, "checkout", "-b", "mine"]);
        commitFiles(lib, ["b"]);
        gitSync(["-C", lib, "checkout", "main"]);
        replaceWith(clones, ["lib"]);
        expect(await status(worktree)).toBe("");

        await launch(clones);

        expect(existsSync(join(lib, ".git", "refs", "heads", "mine"))).toBe(true);
    });
});

describe("A submodule that loses nothing is no obstacle", SLOW, () => {
    it("populated with nothing of its own, replaced with a file", async () => {
        const made = populated();
        replaceWith(made.clones, ["lib"]);

        await expectFastForward(made);
    });

    it("not populated, replaced with a file", async () => {
        const made = withSubmodule();
        replaceWith(made.clones, ["lib"]);

        await expectFastForward(made);
    });

    it("with an ignored file, replaced with a directory of other files", async () => {
        const made = populated();
        writeFileSync(join(made.lib, "secret.env"), "mine\n");
        replaceWith(made.clones, ["lib/other"]);

        await expectFastForward(made);
        expect(existsSync(join(made.lib, "secret.env"))).toBe(true);
    });

    it("with an ignored file, moved to another commit", async () => {
        const made = populated();
        writeFileSync(join(made.lib, "secret.env"), "mine\n");
        moveSubmodule(made.clones, made.library);

        await expectFastForward(made);
        expect(existsSync(join(made.lib, "secret.env"))).toBe(true);
    });
});
