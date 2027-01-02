// What the reason for a worktree that Git cannot use makes of the work in it, when a person runs what it
// prints: a directory without its `.git` file is repaired where it is, and a deleted or a moved
// worktree is still cleared or found again.

import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { gitSync, isolatedGit, temporaryDirectories } from "../stages/test-fixtures.ts";
import { readBranch } from "./branch.ts";
import { type Clones, copiedClones, readGit, takeBranch } from "./clone-fixtures.ts";

const BRANCH = "feature/DOT-9-old-title";
const WORK = ["staged.md", "untracked.md", "ignored.log"];

const SLOW = { timeout: 20_000 }; // some twenty Git processes each

const dirs = temporaryDirectories("without-git-file-advice");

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

interface Variant {
    name: string;
    directory: string;
    arrange: (clones: Clones, worktree: string) => void;
}

const VARIANTS: Variant[] = [
    { name: "plain", directory: "task", arrange: () => undefined },
    {
        name: "locked",
        directory: "task",
        arrange: ({ here }, worktree) => {
            gitSync(["-C", here, "worktree", "lock", worktree]);
        },
    },
    {
        name: "beside a detached main worktree",
        directory: "task",
        arrange: ({ here }) => {
            gitSync(["-C", here, "checkout", "--detach"]);
        },
    },
    {
        name: "with a submodule inside",
        directory: "task",
        arrange: ({ elsewhere }, worktree) => {
            const add = ["submodule", "add", elsewhere, "library"];
            gitSync(["-C", worktree, "-c", "protocol.file.allow=always", ...add]);
        },
    },
    { name: "at a path with spaces", directory: "the task's tree", arrange: () => undefined },
];

// Every uncommitted file, and which of them are staged. Git cannot look inside a submodule whose
// worktree was moved by hand, even after the repair.
const STATUS = ["--porcelain=v2", "--ignored", "--untracked-files=all", "--ignore-submodules=all"];

const statusOf = (worktree: string) => readGit(worktree, "status", ...STATUS);

const contentsIn = (directory: string) =>
    WORK.map((file) => readFileSync(join(directory, file), "utf8"));

// The branch's worktree, with a staged, an untracked and an ignored file.
async function held({ directory, arrange }: Variant) {
    const clones = setUp();
    takeBranch(clones, BRANCH);
    const { here } = clones;
    const worktrees = dirs.make("worktrees");
    const worktree = join(worktrees, directory);
    gitSync(["-C", here, "worktree", "add", worktree, BRANCH]);
    writeFileSync(join(here, ".git", "info", "exclude"), "*.log\n");
    for (const file of WORK) {
        writeFileSync(join(worktree, file), `my ${file}\n`);
    }
    gitSync(["-C", worktree, "add", "staged.md"]);
    arrange(clones, worktree);
    return { here, worktree, aside: join(worktrees, "aside"), status: await statusOf(worktree) };
}

const work = WORK.map((file) => `my ${file}\n`);

const NEW_PATH = "<new path>";

// The `git` commands that the reason prints, without that word.
const printed = (reason: string) =>
    [...reason.matchAll(/`git ([^`]+)`/g)].map(([, command = ""]) => command);

const repairs = (reason: string) =>
    printed(reason).filter((command) => /\bworktree repair\b/.test(command));

const clearing = (reason: string) =>
    printed(reason).filter((command) => /\bworktree (?:unlock|prune)\b/.test(command));

// Runs them in the repository, with the shell's reading of their quotes.
function run(repository: string, commands: readonly string[]): void {
    for (const command of commands) {
        const words = execFileSync("sh", ["-c", `printf '%s\\0' ${command}`], { encoding: "utf8" });
        gitSync(words.split("\0").slice(0, -1), repository);
    }
}

describe.each(VARIANTS)("The reason for a worktree $name", SLOW, (variant) => {
    it("without its .git file: offers a command that brings it back in place, with all its work", async () => {
        const { here, worktree, status } = await held(variant);
        rmSync(join(worktree, ".git"));

        const inPlace = repairs(await reasonFor(here)).filter((one) => !one.includes(NEW_PATH));
        expect(inPlace).not.toEqual([]);
        run(here, inPlace);

        expect(await read(here)).toMatchObject({ plan: { action: "use" } });
        expect(await statusOf(worktree)).toBe(status);
        expect(contentsIn(worktree)).toEqual(work);
    });

    it("deleted: what it prints clears the worktree", async () => {
        const { here, worktree } = await held(variant);
        rmSync(worktree, { recursive: true });

        run(here, clearing(await reasonFor(here)));

        expect(await read(here)).toMatchObject({ plan: { action: "use" } });
    });

    it.each([
        ["moved", false],
        ["moved, with a directory again at its old path", true],
    ])("%s: the repair it prints finds it again, with all its work", async (_, isRemade) => {
        const { here, worktree, aside, status } = await held(variant);
        renameSync(worktree, aside);
        if (isRemade) {
            mkdirSync(worktree);
        }

        const elsewhere = repairs(await reasonFor(here)).filter((one) => one.includes(NEW_PATH));
        expect(elsewhere).toHaveLength(1);
        run(
            here,
            elsewhere.map((command) => command.replace(NEW_PATH, () => `'${aside}'`)),
        );

        expect(await read(here)).toMatchObject({ plan: { action: "use" } });
        expect(await statusOf(aside)).toBe(status);
        expect(contentsIn(aside)).toEqual(work);
    });
});

// Only the lock changes the words about the directory.
describe.each(VARIANTS.slice(0, 2))("The other way out for a worktree $name", SLOW, (variant) => {
    it("without its .git file: says that removing the directory loses uncommitted files, if it says to remove it", async () => {
        const { here, worktree } = await held(variant);
        rmSync(join(worktree, ".git"));

        const reason = await reasonFor(here);

        const saysToRemove = /\b(?:remove|delete)\b/i.test(reason);
        expect(!saysToRemove || /\buncommitted\b/i.test(reason), reason).toBe(true);
    });

    it("without its .git file, moved aside: what it prints clears the worktree, and the files stay there", async () => {
        const { here, worktree, aside } = await held(variant);
        rmSync(join(worktree, ".git"));

        const reason = await reasonFor(here);
        renameSync(worktree, aside);
        run(here, clearing(reason));

        expect(await read(here)).toMatchObject({ plan: { action: "use" } });
        expect(contentsIn(aside)).toEqual(work);
    });
});
