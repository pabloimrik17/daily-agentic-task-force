// Refusals of the reading of a task's branch that depend on the file system, on a submodule or on a
// worktree that is gone in the middle of an operation (spec task-branch).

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

describe("A submodule at another commit in a branch behind GitHub", () => {
    it.each(["none", "all"])(
        "is refused with diff.ignoreSubmodules=%s",
        { timeout: 20_000 },
        async (hidden) => {
            const clones = setUp();
            const { here, elsewhere } = clones;
            const source = dirs.make("submodule");
            gitSync(["init", "--initial-branch", "main", source]);
            commitFiles(source, ["a.md"]);
            const allowed = ["-c", "protocol.file.allow=always"];
            gitSync(["-C", elsewhere, ...allowed, "submodule", "add", source, "sub"]);
            gitSync(["-C", elsewhere, "commit", "-m", "submodule"]);
            gitSync(["-C", elsewhere, "push"]);
            const worktree = await held(clones);
            gitSync(["-C", worktree, ...allowed, "submodule", "update", "--init"]);
            pushFiles(clones, ["src/a.ts"]);
            expect(await reading(clones)).toMatchObject({ plan: { action: "fast-forward" } });
            commitFiles(join(worktree, "sub"), ["mine.md"]);
            gitSync(["-C", here, "config", "diff.ignoreSubmodules", hidden]);

            expect(await reading(clones)).toMatchObject({
                ok: false,
                reason: expect.stringContaining("has uncommitted changes to sub;") as string,
            });
        },
    );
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
                reason: `the directory of the worktree ${worktree} of ${BRANCH} is gone; run \`git worktree prune\` in ${clones.here}`,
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
            reason: `the worktree ${worktree} of ${BRANCH} is locked and its directory is gone; bring it back, or run \`git worktree unlock ${worktree}\` and \`git worktree prune\` in ${clones.here}`,
        });

        gitSync(["-C", clones.here, "worktree", "unlock", worktree]);
        gitSync(["-C", clones.here, "worktree", "prune"]);
        expect(await reading(clones)).toMatchObject({ plan: { action: "use" } });
    });
});
