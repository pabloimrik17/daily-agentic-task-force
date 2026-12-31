// Files that a nested repository or a populated submodule keeps in the worktree (spec task-branch, "A
// branch behind GitHub with uncommitted work is refused"): Git lists none of them as untracked, and
// its merge refuses to overwrite them, or deletes them with a directory where it writes a file.

import { appendFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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

// The branch in a clean worktree, with a repository at `path` as a submodule that holds `a` and, if
// `nested`, the submodule `inner`, which holds `c`.
function withSubmodule(
    populated: boolean,
    { path = "lib", nested = false } = {},
): { clones: Clones; library: string; worktree: string } {
    const clones = setUp();
    const library = dirs.make("library");
    gitSync(["init", "-b", "main", library]);
    if (nested) {
        const inner = dirs.make("inner");
        gitSync(["init", "-b", "main", inner]);
        commitFiles(inner, ["c"]);
        gitSync(["-C", library, ...LOCAL_SUBMODULE, "submodule", "add", inner, "inner"]);
    }
    commitFiles(library, ["a"]);
    const { elsewhere } = clones;
    gitSync(["-C", elsewhere, ...LOCAL_SUBMODULE, "submodule", "add", library, path]);
    gitSync(["-C", elsewhere, "commit", "-m", "add lib"]);
    gitSync(["-C", elsewhere, "push"]);
    takeBranch(clones, BRANCH);
    const worktree = inWorktree(clones);
    if (populated) {
        gitSync(["-C", worktree, ...LOCAL_SUBMODULE, "submodule", "update", "--init"]);
    }
    return { clones, library, worktree };
}

async function ignoreIn(repository: string, pattern: string): Promise<void> {
    const args = ["rev-parse", "--path-format=absolute", "--git-path", "info/exclude"];
    appendFileSync(await readGit(repository, ...args), `${pattern}\n`);
}

// The worktree in cone mode, then `lines` in place of the patterns that Git wrote.
async function editCone(worktree: string, lines: string[]): Promise<void> {
    gitSync(["-C", worktree, "sparse-checkout", "set", "--cone", "openspec"]);
    const args = ["rev-parse", "--path-format=absolute", "--git-path", "info/sparse-checkout"];
    writeFileSync(await readGit(worktree, ...args), lines.map((line) => `${line}\n`).join(""));
    gitSync(["-C", worktree, "read-tree", "-mu", "HEAD"]);
}

// `elsewhere` replaces the submodule with plain `files`.
function replaceSubmodule(clones: Clones, files: string[], path = "lib"): void {
    gitSync(["-C", clones.elsewhere, "rm", "-f", path]);
    const [top = path] = path.split("/");
    rmSync(join(clones.elsewhere, top), { recursive: true, force: true });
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

    it("a file of an unpopulated submodule whose parent directory becomes a file", async () => {
        const { clones, worktree } = withSubmodule(false, { path: "mods/lib" });
        writeFileSync(join(worktree, "mods/lib/notes.md"), "mine\n");
        replaceSubmodule(clones, ["mods"], "mods/lib");

        expect(await refusalOf(clones)).toMatch(/ theirs: mods\/lib\/notes\.md; .*: mods\/lib$/);
    });

    it("a file of an unpopulated submodule inside one that a file replaces", async () => {
        const { clones, worktree } = withSubmodule(true, { nested: true });
        writeFileSync(join(worktree, "lib/inner/notes.md"), "mine\n");
        replaceSubmodule(clones, ["lib"]);

        expect(await refusalOf(clones)).toMatch(/ theirs: lib\/inner\/notes\.md; .*: lib$/);
    });

    it("the .git directory of a submodule that a file replaces, whatever it holds", async () => {
        const { clones, library, worktree } = withSubmodule(false);
        gitSync(["clone", library, join(worktree, "lib")]);
        replaceSubmodule(clones, ["lib"]);

        expect(await refusalOf(clones)).toMatch(/ theirs: lib\/\.git; .*: lib$/);
    });

    it("a commit of a submodule that was deinitialized inside such a .git directory", async () => {
        const { clones, library, worktree } = withSubmodule(false, { nested: true });
        const lib = join(worktree, "lib");
        const inner = join(lib, "inner");
        gitSync(["clone", library, lib]);
        gitSync(["-C", lib, ...LOCAL_SUBMODULE, "submodule", "update", "--init"]);
        gitSync(["-C", inner, "checkout", "-b", "mine"]);
        commitFiles(inner, ["d"]);
        gitSync(["-C", lib, "submodule", "deinit", "-f", "inner"]);
        replaceSubmodule(clones, ["lib"]);

        expect(await refusalOf(clones)).toMatch(/ theirs: lib\/\.git; .*: lib$/);
    });

    it.each([
        ["a populated submodule", true, "keys.env"],
        ["an unpopulated submodule", false, "keys.env"],
        ["a submodule, where another one is", true, "inner"],
    ])(
        "a directory inside %s where the missing commits add a file",
        async (_where, populated, name) => {
            const { clones, worktree } = withSubmodule(populated, { nested: true });
            const lib = join(worktree, "lib");
            if (populated) {
                await ignoreIn(lib, "*.env");
            }
            mkdirSync(join(lib, name), { recursive: true });
            writeFileSync(join(lib, name, "prod"), "mine\n");
            replaceSubmodule(clones, [`lib/${name}`]);

            expect(await refusalOf(clones)).toContain(` theirs: lib/${name}/prod; `);
        },
    );

    it.each([
        ["of directories", ["mods"]],
        ["of patterns", ["--no-cone", "lib/"]],
        ["of patterns that leave out its files", ["--no-cone", "/*", "!/mods/lib/*"]],
        [
            "of patterns with its directory but not its files",
            ["--no-cone", "/openspec/", "/mods/lib/", "!/mods/lib/*"],
        ],
    ])(
        "a file of a submodule that a file replaces inside a sparse checkout %s",
        async (_kind, set) => {
            const { clones, worktree } = withSubmodule(false, { path: "mods/lib" });
            gitSync(["-C", worktree, "sparse-checkout", "set", ...set]);
            writeFileSync(join(worktree, "mods/lib/notes.md"), "mine\n");
            replaceSubmodule(clones, ["mods/lib"], "mods/lib");

            expect(await refusalOf(clones)).toContain("mods/lib/notes.md");
        },
    );

    it("a file of a submodule that a file replaces, in cone mode with patterns that are not cone patterns", async () => {
        const { clones, worktree } = withSubmodule(false, { path: "mods/lib" });
        await editCone(worktree, ["/*", "!/mods/**", "/mods/lib/"]);
        mkdirSync(join(worktree, "mods/lib"), { recursive: true });
        writeFileSync(join(worktree, "mods/lib/notes.md"), "mine\n");
        replaceSubmodule(clones, ["mods/lib"], "mods/lib");

        expect(await refusalOf(clones)).toContain("mods/lib/notes.md");
    });

    it("a directory of it where a file goes, with patterns and no setting for cone mode", async () => {
        const { clones, worktree } = withNestedRepository(["a/b"]);
        const patterns = ["/*", "!/vendor/**", "/vendor/x/a/"];
        gitSync(["-C", worktree, "sparse-checkout", "set", "--no-cone", ...patterns]);
        gitSync(["-C", worktree, "config", "--worktree", "--unset", "core.sparseCheckoutCone"]);
        pushFiles(clones, ["vendor/x/a"]);

        expect(await refusalOf(clones)).toContain("vendor/x/a");
    });

    it("a directory of it where a file goes beside the directories of a sparse checkout", async () => {
        const { clones, worktree } = withNestedRepository(["a/b"]);
        gitSync(["-C", worktree, "sparse-checkout", "set", "vendor/x/c"]);
        pushFiles(clones, ["vendor/x/a"]);

        expect(await refusalOf(clones)).toContain("vendor/x/a");
    });

    // Git deletes it in the first two cases and keeps it in the last; its answers do not tell which.
    it.each([[["!/vendor/x/a/*"]], [["!/vendor/**", "/vendor/x/a/"]], [["!a/"]]])(
        "a directory of it where a file goes, with the sparse patterns %j",
        async (patterns) => {
            const { clones, worktree } = withNestedRepository(["a/b"]);
            gitSync(["-C", worktree, "sparse-checkout", "set", "--no-cone", "/*", ...patterns]);
            pushFiles(clones, ["vendor/x/a"]);

            expect(await refusalOf(clones)).toContain("vendor/x/a");
        },
    );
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

    it("a submodule inside another one, with nothing of its own, where a file goes", async () => {
        const { clones, worktree } = withSubmodule(true, { nested: true });
        const lib = join(worktree, "lib");
        gitSync(["-C", lib, ...LOCAL_SUBMODULE, "submodule", "update", "--init"]);
        await ignoreIn(lib, "*.env");
        writeFileSync(join(lib, "secret.env"), "mine\n");
        replaceSubmodule(clones, ["lib/inner"]);

        await expectForwards(clones, worktree);
        expect(readFileSync(join(lib, "secret.env"), "utf8")).toBe("mine\n");
    });

    it("an unpopulated submodule with only empty directories", async () => {
        const { clones, worktree } = withSubmodule(false);
        mkdirSync(join(worktree, "lib/drafts/old"), { recursive: true });
        replaceSubmodule(clones, ["lib"]);

        await expectForwards(clones, worktree);
    });

    it("a file of a submodule that a file replaces outside a sparse checkout", async () => {
        const { clones, worktree } = withSubmodule(false, { path: "mods/lib" });
        gitSync(["-C", worktree, "sparse-checkout", "set", "openspec"]);
        mkdirSync(join(worktree, "mods/lib"), { recursive: true });
        writeFileSync(join(worktree, "mods/lib/notes.md"), "mine\n");
        replaceSubmodule(clones, ["mods/lib"], "mods/lib");

        await expectForwards(clones, worktree);
        expect(readFileSync(join(worktree, "mods/lib/notes.md"), "utf8")).toBe("mine\n");
    });

    it.each([
        [
            "with a comment, an empty line and a repeated pattern",
            ["/*", "!/*/", "# mine", "", "/openspec/", "/openspec/"],
        ],
        ["to hold nothing", []],
    ])("a directory outside a cone edited by hand %s", async (_how, lines) => {
        const { clones, worktree } = withNestedRepository(["a/b"]);
        await editCone(worktree, lines);
        pushFiles(clones, ["vendor/x/a"]);

        await expectForwards(clones, worktree);
        expect(readFileSync(join(worktree, "vendor/x/a/b"), "utf8")).toBe("x\n");
    });

    it("a file of a nested clone that a sparse pattern includes only as a directory", async () => {
        const { clones, worktree } = withNestedRepository(["a"]);
        const kept = join(worktree, "vendor/x/a");
        writeFileSync(kept, "mine\n");
        gitSync(["-C", worktree, "sparse-checkout", "set", "--no-cone", "/openspec/", "a/"]);
        pushFiles(clones, ["vendor/x/a"]);

        await expectForwards(clones, worktree);
        expect(readFileSync(kept, "utf8")).toBe("mine\n");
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
