// Refusals of the reading of a task's branch that depend on the file system, on a submodule or on a
// worktree that is gone in the middle of an operation or has no `.git` file (spec task-branch).

import { chmodSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { afterAll, afterEach, describe, expect, it } from "vitest";

import type { Exec } from "../exec.ts";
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

const BRANCH = "feature/DOT-9-old-title";

const dirs = temporaryDirectories("reading-refusals");
const probe = temporaryDirectories("reading-refusals-probe");

afterEach(() => dirs.removeAll());
afterAll(() => probe.removeAll());

const setUp = copiedClones(dirs, { name: "repo", branch: BRANCH, change: "add-x" });

const ignoresCase = existsSync(probe.make("CASE").replace("CASE", "case"));

const reading = ({ here }: Clones, git: Exec = isolatedGit) =>
    readBranch(git, {
        repository: here,
        task: { id: "DOT-9", title: "Old title" },
        recorded: null,
    });

// The branch in a worktree of `here`, which ignores `ignored`.
async function held(clones: Clones, ignored = ""): Promise<string> {
    const { here } = clones;
    takeBranch(clones, BRANCH);
    const worktree = join(dirs.make("worktrees"), "task");
    gitSync(["-C", here, "worktree", "add", worktree, BRANCH]);
    writeFileSync(join(here, ".git", "info", "exclude"), `${ignored}\n`);
    return readGit(worktree, "rev-parse", "--show-toplevel");
}

function put(worktree: string, file: string): void {
    mkdirSync(dirname(join(worktree, file)), { recursive: true });
    writeFileSync(join(worktree, file), "mine\n");
}

async function whileUnreadable<T>(directory: string, act: () => Promise<T>): Promise<T> {
    chmodSync(directory, 0o000);
    try {
        return await act();
    } finally {
        chmodSync(directory, 0o755);
    }
}

function stopRebase({ here }: Clones, worktree: string): void {
    gitSync(["-C", here, "checkout", "-b", "onto", BRANCH]);
    writeFileSync(join(here, "conflict.md"), "theirs\n");
    gitSync(["-C", here, "add", "conflict.md"]);
    gitSync(["-C", here, "commit", "-m", "theirs"]);
    commitFiles(worktree, ["conflict.md"]);
    expect(() => {
        gitSync(["-C", worktree, "rebase", "--merge", "onto"]);
    }).toThrow();
}

const startBisect = (_: Clones, worktree: string) => {
    gitSync(["-C", worktree, "bisect", "start", BRANCH, "main"]);
};

describe("A path that cannot be read is not taken for an absent one", () => {
    it("the state of a rebase: unreadable", async () => {
        const clones = setUp();
        const worktree = await held(clones);
        stopRebase(clones, worktree);
        const state = await readGit(
            worktree,
            "rev-parse",
            "--path-format=absolute",
            "--git-path",
            "rebase-merge",
        );

        expect(await whileUnreadable(state, () => reading(clones))).toMatchObject({
            ok: false,
            unreadable: true,
        });
    });

    it("the ignored directory where the missing commits add a file: unreadable", async () => {
        const clones = setUp();
        const worktree = await held(clones, "/cache");
        put(worktree, "cache/a.ts");
        pushFiles(clones, ["cache/a.ts"]);

        const found = await whileUnreadable(join(worktree, "cache"), () => reading(clones));

        expect(found).toMatchObject({ ok: false, unreadable: true });
    });
});

const LOCAL_SUBMODULE = ["-c", "protocol.file.allow=always"]; // Git refuses one from a path without it

function sourceWith(file: string): string {
    const source = dirs.make("submodule");
    gitSync(["init", "--initial-branch", "main", source]);
    commitFiles(source, [file]);
    return source;
}

// The branch in a clean worktree, with the submodule `sub` that holds `file`.
async function heldWithSubmodule(clones: Clones, file: string): Promise<string> {
    const { elsewhere } = clones;
    const source = sourceWith(file);
    gitSync(["-C", elsewhere, ...LOCAL_SUBMODULE, "submodule", "add", source, "sub"]);
    gitSync(["-C", elsewhere, "commit", "-m", "submodule"]);
    gitSync(["-C", elsewhere, "push"]);
    const worktree = await held(clones);
    gitSync(["-C", worktree, ...LOCAL_SUBMODULE, "submodule", "update", "--init"]);
    return worktree;
}

// The same for a clone committed by accident, which `.gitmodules` does not name.
async function heldWithClone(clones: Clones, file: string): Promise<string> {
    const { elsewhere } = clones;
    const source = sourceWith(file);
    gitSync(["clone", source, join(elsewhere, "sub")]);
    gitSync(["-C", elsewhere, "add", "sub"]);
    gitSync(["-C", elsewhere, "commit", "-m", "clone"]);
    gitSync(["-C", elsewhere, "push"]);
    const worktree = await held(clones);
    gitSync(["clone", source, join(worktree, "sub")]);
    return worktree;
}

describe("A submodule at another commit in a branch behind GitHub", () => {
    it.each(["none", "all"])(
        "is refused with diff.ignoreSubmodules=%s",
        { timeout: 20_000 },
        async (hidden) => {
            const clones = setUp();
            const worktree = await heldWithSubmodule(clones, "a.md");
            pushFiles(clones, ["src/a.ts"]);
            expect(await reading(clones)).toMatchObject({ plan: { action: "fast-forward" } });
            commitFiles(join(worktree, "sub"), ["mine.md"]);
            gitSync(["-C", clones.here, "config", "diff.ignoreSubmodules", hidden]);

            expect(await reading(clones)).toMatchObject({
                ok: false,
                reason: expect.stringContaining("has uncommitted changes to sub;") as string,
            });
        },
    );
});

// Real Git agrees with the reading on whether the fast-forward goes through.
async function expectForwards(clones: Clones, worktree: string): Promise<void> {
    expect(await reading(clones)).toMatchObject({ ok: true, plan: { action: "fast-forward" } });
    merge(worktree);
}

function merge(worktree: string): void {
    const command = ["merge", "--ff-only", "--no-autostash", "--no-overwrite-ignore"];
    gitSync(["-C", worktree, ...command, `refs/remotes/origin/${BRANCH}`]);
}

describe("A repository inside the worktree of a branch behind GitHub", { timeout: 20_000 }, () => {
    async function heldWithNested(clones: Clones): Promise<string> {
        const worktree = await held(clones, "/vendor");
        gitSync(["init", join(worktree, "vendor", "x")]);
        return worktree;
    }

    function replaceSubmodule(clones: Clones, file: string): void {
        gitSync(["-C", clones.elsewhere, "rm", "--cached", "-f", "sub"]);
        rmSync(join(clones.elsewhere, "sub"), { recursive: true, force: true });
        pushFiles(clones, [file]);
    }

    it.each([
        ["a submodule", heldWithSubmodule],
        ["a clone committed without .gitmodules", heldWithClone],
    ])("a file of %s is refused, and doing what it says works", async (_kind, make) => {
        const clones = setUp();
        const worktree = await make(clones, "a");
        replaceSubmodule(clones, "sub/a");

        expect(await reading(clones)).toEqual({
            ok: false,
            reason: `the branch ${BRANCH} is 1 commit behind GitHub, and its worktree ${worktree} has submodule files where the missing commits add theirs: sub/a; save what you need, commits included, then empty these directories, .git included, without removing them: sub`,
        });

        rmSync(join(worktree, "sub"), { recursive: true });
        mkdirSync(join(worktree, "sub"));
        await expectForwards(clones, worktree);
    });

    it("a directory of a submodule is not refused, because Git replaces it", async () => {
        const clones = setUp();
        const worktree = await heldWithSubmodule(clones, "a/b");
        replaceSubmodule(clones, "sub/a");

        await expectForwards(clones, worktree);
    });

    it("an empty directory of an ignored repository is refused, as Git does", async () => {
        const clones = setUp();
        const worktree = await heldWithNested(clones);
        mkdirSync(join(worktree, "vendor/x/a"));
        pushFiles(clones, ["vendor/x/a"]);

        expect(await reading(clones)).toMatchObject({
            ok: false,
            reason: expect.stringContaining("add theirs: vendor/x/a;") as string,
        });
        expect(() => {
            merge(worktree);
        }).toThrow("vendor/x/a");
    });

    it("a directory of it where the missing commits add a submodule is not refused", async () => {
        const clones = setUp();
        const worktree = await heldWithNested(clones);
        put(worktree, "vendor/x/a/b");
        const { elsewhere } = clones;
        const entry = `160000,${await readGit(elsewhere, "rev-parse", "HEAD")},vendor/x/a`;
        gitSync(["-C", elsewhere, "update-index", "--add", "--cacheinfo", entry]);
        gitSync(["-C", elsewhere, "commit", "-m", "submodule"]);
        gitSync(["-C", elsewhere, "push"]);

        await expectForwards(clones, worktree);
    });

    it("a file of it is refused below a `.git` that is no repository to Git", async () => {
        const clones = setUp();
        const worktree = await held(clones, "/vendor");
        mkdirSync(join(worktree, "vendor", ".git"), { recursive: true });
        gitSync(["init", join(worktree, "vendor", "x")]);
        put(worktree, "vendor/x/a");
        pushFiles(clones, ["vendor/x/a"]);

        expect(await reading(clones)).toMatchObject({
            ok: false,
            reason: expect.stringContaining("add theirs: vendor/x/a;") as string,
        });
    });

    it("a file of it is not refused in a sparse checkout, where Git does not refuse it", async () => {
        const clones = setUp();
        const worktree = await heldWithNested(clones);
        put(worktree, "vendor/x/a");
        gitSync(["-C", worktree, "sparse-checkout", "set", "openspec"]);
        pushFiles(clones, ["vendor/x/a"]);

        await expectForwards(clones, worktree);
    });
});

describe("An ignored file whose name differs only in case", () => {
    it.runIf(ignoresCase)("is named where the disk ignores case", async () => {
        const clones = setUp();
        const worktree = await held(clones, "notes.md");
        put(worktree, "notes.md");
        pushFiles(clones, ["Notes.md"]);

        expect(await reading(clones)).toEqual({
            ok: false,
            reason: `the branch ${BRANCH} is 1 commit behind GitHub, and its worktree ${worktree} has ignored files where the missing commits add theirs: notes.md; move or remove them`,
        });
    });

    it("is asked of Git without regard to case, on any disk", async () => {
        const clones = setUp();
        const worktree = await held(clones, "Notes.md");
        put(worktree, "Notes.md");
        pushFiles(clones, ["Notes.md"]);
        const asked: string[] = [];

        await reading(clones, (args, input) => {
            asked.push(...(args[2] === "ls-files" ? args : []));
            return isolatedGit(args, input);
        });

        expect(asked).toContainEqual(expect.stringMatching(/^:\(.*icase.*\)Notes\.md$/));
    });
});

describe("A worktree whose directory has no .git file", () => {
    it("the reason offers a repair in place only to one that was not moved and has its files", async () => {
        const clones = setUp();
        const worktree = await held(clones);
        rmSync(join(worktree, ".git"));

        expect(await reading(clones)).toEqual({
            ok: false,
            reason: `the directory of the worktree ${worktree} of ${BRANCH} has no .git file; in ${clones.here}, if it was not moved and still has its files, run \`git worktree repair\`, if you moved it, run \`git worktree repair <new path>\`, or, to give it up, which loses what was staged and its submodules' unpushed commits, move that directory away, or remove it and lose its uncommitted files too, then run \`git worktree prune\``,
        });
    });

    it("a locked one: the reason also says to unlock it before the prune", async () => {
        const clones = setUp();
        const worktree = await held(clones);
        gitSync(["-C", clones.here, "worktree", "lock", worktree]);
        rmSync(join(worktree, ".git"));

        expect(await reading(clones)).toEqual({
            ok: false,
            reason: `the worktree ${worktree} of ${BRANCH} is locked and its directory has no .git file; bring it back, or in ${clones.here}, if it was not moved and still has its files, run \`git worktree repair\`, if you moved it, run \`git worktree repair <new path>\`, or, to give it up, which loses what was staged and its submodules' unpushed commits, move that directory away, or remove it and lose its uncommitted files too, then run \`git worktree unlock ${worktree}\` and \`git worktree prune\``,
        });
    });
});

describe("A worktree that is gone in the middle of an operation", () => {
    const operations = [
        ["rebase", stopRebase],
        ["bisect", startBisect],
    ] as const;

    it.each(operations)(
        "%s: the reason names it, and doing what it says works",
        async (_, start) => {
            const clones = setUp();
            const worktree = await held(clones);
            start(clones, worktree);
            rmSync(worktree, { recursive: true });

            expect(await reading(clones)).toEqual({
                ok: false,
                reason: `the directory of the worktree ${worktree} of ${BRANCH} is gone; in ${clones.here}, if you moved it, run \`git worktree repair <new path>\`, or, if it was deleted, run \`git worktree prune\``,
            });

            gitSync(["-C", clones.here, "worktree", "prune"]);
            expect(await reading(clones)).toMatchObject({ plan: { action: "use" } });
        },
    );

    it.each(operations)("%s, locked: the reason also says to unlock it", async (_, start) => {
        const clones = setUp();
        const worktree = await held(clones);
        start(clones, worktree);
        gitSync(["-C", clones.here, "worktree", "lock", worktree]);
        rmSync(worktree, { recursive: true });

        expect(await reading(clones)).toEqual({
            ok: false,
            reason: `the worktree ${worktree} of ${BRANCH} is locked and its directory is gone; bring it back, or in ${clones.here}, if you moved it, run \`git worktree repair <new path>\`, or, if it was deleted, run \`git worktree unlock ${worktree}\` and \`git worktree prune\``,
        });

        gitSync(["-C", clones.here, "worktree", "unlock", worktree]);
        gitSync(["-C", clones.here, "worktree", "prune"]);
        expect(await reading(clones)).toMatchObject({ plan: { action: "use" } });
    });
});
