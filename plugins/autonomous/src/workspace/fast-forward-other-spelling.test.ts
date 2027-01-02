// Local work that the missing commits reach under a name that only the disk takes for the same (spec
// task-branch, "A branch behind GitHub with uncommitted work is refused"): hard links, and the
// directories of repositories and submodules.

import { execFileSync } from "node:child_process";
import {
    existsSync,
    linkSync,
    mkdirSync,
    readFileSync,
    realpathSync,
    renameSync,
    writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";

import { afterAll, afterEach, describe, expect, it } from "vitest";

import type { Exec } from "../exec.ts";
import { gitSync, isolatedGit, temporaryDirectories } from "../stages/test-fixtures.ts";
import { applyPlan } from "./apply-plan.ts";
import { readBranch } from "./branch.ts";
import {
    type Clones,
    commitAt,
    commitFiles,
    copiedClones,
    pushFiles,
    takeBranch,
} from "./clone-fixtures.ts";

const BRANCH = "feature/DOT-9-old-title";

const LOWER = "caf\u{e9}";
const UPPER = "CAF\u{c9}";
const DECOMPOSED = "cafe\u{301}"; // LOWER for a reader, with the accent as a character of its own
const ONE_LETTER = "stra\u{df}e";
const TWO_LETTERS = "strasse"; // ONE_LETTER in capitals, in the case of these

const SLOW = { timeout: 20_000 }; // some thirty Git processes each

const dirs = temporaryDirectories("other-spelling");
const probe = temporaryDirectories("other-spelling-probe");

afterEach(() => dirs.removeAll());
afterAll(() => probe.removeAll());

const setUp = copiedClones(dirs, { name: "repo", branch: BRANCH, change: "add-x" });

// Whether the disk takes the two for one name.
const isOne = (name: string, other: string) => existsSync(probe.make(name).replace(name, other));

// The branch in a clean worktree of `here`, which ignores `ignored`.
function held(clones: Clones, ignored: string): string {
    takeBranch(clones, BRANCH);
    const worktree = join(dirs.make("worktrees"), "task");
    gitSync(["-C", clones.here, "worktree", "add", worktree, BRANCH]);
    writeFileSync(join(clones.here, ".git", "info", "exclude"), `${ignored}\n`);
    return worktree;
}

function put(file: string): void {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, "mine\n");
}

// The branch gets a submodule at `path`, which holds `b`.
function addSubmodule({ elsewhere }: Clones, path: string): void {
    const library = dirs.make("library");
    gitSync(["init", "-b", "main", library]);
    commitFiles(library, ["b"]);
    const add = ["-c", "protocol.file.allow=always", "submodule", "add", "--name", "library"];
    gitSync(["-C", elsewhere, ...add, library, path]);
    gitSync(["-C", elsewhere, "commit", "-m", "add the submodule"]);
    gitSync(["-C", elsewhere, "push"]);
}

function pushRename({ elsewhere }: Clones, from: string, to: string): void {
    gitSync(["-C", elsewhere, "mv", "-f", from, to]);
    gitSync(["-C", elsewhere, "commit", "-m", "rename"]);
    gitSync(["-C", elsewhere, "push"]);
}

// Reads the branch and, unless that refuses, prepares it as the launch does.
async function launch({ here }: Clones, git: Exec = isolatedGit) {
    const task = { id: "DOT-9", title: "Old title" };
    const found = await readBranch(git, { repository: here, task, recorded: null });
    return found.ok ? applyPlan(isolatedGit, here, BRANCH, found.plan) : found;
}

async function expectKept(clones: Clones, file: string, reason: string, git?: Exec): Promise<void> {
    const before = readFileSync(file, "utf8");

    const launched = await launch(clones, git);

    expect(readFileSync(file, "utf8")).toBe(before);
    expect(launched).toMatchObject({
        ok: false,
        reason: expect.stringContaining(reason) as string,
    });
    expect(launched).not.toHaveProperty("unreadable");
}

async function expectForwarded(clones: Clones, worktree: string, git?: Exec): Promise<void> {
    expect(await launch(clones, git)).toMatchObject({ ok: true });
    expect(await commitAt(worktree, "HEAD")).toBe(await commitAt(clones.elsewhere, "HEAD"));
}

describe("Local work under another spelling is kept, and the task refused", SLOW, () => {
    it.runIf(isOne(LOWER, UPPER))(
        "an ignored file that is a hard link of a committed one",
        async () => {
            const clones = setUp();
            commitFiles(clones.elsewhere, ["0.md"]);
            gitSync(["-C", clones.elsewhere, "push"]);
            const worktree = held(clones, "*.log");
            const file = join(worktree, `${LOWER}.log`);
            linkSync(join(worktree, "0.md"), file);
            pushFiles(clones, [`${UPPER}.log`]);

            await expectKept(clones, file, ` theirs: ${LOWER}.log;`);
        },
    );

    it.each([
        ["a decomposed accent, as in the commits", DECOMPOSED, DECOMPOSED],
        ["one letter where the commits have two", ONE_LETTER, TWO_LETTERS],
    ])(
        "a file of an ignored repository with %s, in a sparse checkout",
        async (_what, mine, theirs) => {
            const clones = setUp();
            const worktree = held(clones, "/vendor");
            gitSync(["-C", worktree, "sparse-checkout", "set", "--no-cone", "/*"]);
            gitSync(["init", join(worktree, "vendor", mine)]);
            const file = join(worktree, "vendor", mine, "a");
            put(file);
            gitSync(["-C", clones.elsewhere, "config", "core.precomposeunicode", "false"]);
            pushFiles(clones, [`vendor/${isOne(mine, theirs) ? theirs : mine}/a`]);

            await expectKept(clones, file, ` theirs: vendor/${mine}/a;`);
        },
    );

    it.runIf(isOne(ONE_LETTER, TWO_LETTERS)).each([
        ["a file in place of its directory", TWO_LETTERS],
        ["a file of the same name", `${TWO_LETTERS}/a`],
    ])(
        "a file of a submodule where the commits put %s, in a sparse checkout",
        async (_what, theirs) => {
            const clones = setUp();
            addSubmodule(clones, ONE_LETTER);
            const worktree = held(clones, "*.log");
            gitSync(["-C", worktree, "sparse-checkout", "set", "--no-cone", "/*"]);
            const file = join(worktree, ONE_LETTER, "a");
            put(file);
            gitSync(["-C", clones.elsewhere, "rm", "-f", ONE_LETTER]);
            pushFiles(clones, [theirs]);

            await expectKept(
                clones,
                file,
                `has submodule files where the missing commits add theirs: ${ONE_LETTER}/a;`,
            );
        },
    );
});

it.runIf(isOne(LOWER, UPPER))(
    "An ignored file is kept where Git fails only once",
    SLOW,
    async () => {
        const clones = setUp();
        const worktree = held(clones, "*.log");
        gitSync(["-C", worktree, "sparse-checkout", "set", "--no-cone", "/*"]);
        const file = join(worktree, `${LOWER}.log`);
        put(file);
        pushFiles(clones, [`${UPPER}.log`]);
        let failures = 0;
        const git: Exec = (args, input) => {
            if (failures > 0 || !args.includes("--others")) {
                return isolatedGit(args, input);
            }
            failures += 1;
            return Promise.resolve({ ok: false, error: "git failed: spawn EAGAIN" });
        };

        await expectKept(clones, file, ` theirs: ${LOWER}.log;`, git);
        expect(failures).toBe(1);
    },
);

it(
    "A hard link of a committed file does not stop its rename in the case of its letters",
    SLOW,
    async () => {
        const clones = setUp();
        commitFiles(clones.elsewhere, ["notes.md"]);
        gitSync(["-C", clones.elsewhere, "push"]);
        const worktree = held(clones, "*.log");
        linkSync(join(worktree, "notes.md"), join(worktree, "a.log"));
        pushRename(clones, "notes.md", "NOTES.md");

        await expectForwarded(clones, worktree);
    },
);

describe("Directories that the disk has with decomposed accents", SLOW, () => {
    const isSame = isOne(LOWER, DECOMPOSED);
    const LONG = Array.from({ length: 32 }, () => "\u{e9}".repeat(10)).join("/");

    // Gives the directories of `path` decomposed names, which take more bytes. Each is reached by the
    // composed names above it.
    function decompose(worktree: string, path: string): string {
        let directory = worktree;
        for (const name of path.split("/")) {
            renameSync(join(directory, name), join(directory, name.normalize("NFD")));
            directory = join(directory, name);
        }
        return join(realpathSync(worktree), path.normalize("NFD"));
    }

    // macOS opens no path of more than 1024 bytes, and `rm` enters one directory at a time.
    async function expectForwardedOver1024Bytes(clones: Clones, worktree: string): Promise<void> {
        try {
            expect(Buffer.byteLength(decompose(worktree, LONG))).toBeGreaterThan(1024);
            await expectForwarded(clones, worktree);
        } finally {
            execFileSync("rm", ["-rf", worktree]);
        }
    }

    it.runIf(isSame)("do not stop a rename where their path is too long to open", async () => {
        const clones = setUp();
        pushFiles(clones, [`${LONG}/readme.md`]);
        const worktree = held(clones, "*.log");
        pushRename(clones, `${LONG}/readme.md`, `${LONG}/README.md`);

        await expectForwardedOver1024Bytes(clones, worktree);
    });

    it.runIf(isSame)(
        "do not stop a file in place of an empty submodule where their path is too long to open",
        async () => {
            const clones = setUp();
            addSubmodule(clones, `${LONG}/lib`);
            const worktree = held(clones, "*.log");
            gitSync(["-C", clones.elsewhere, "rm", "-f", `${LONG}/lib`]);
            pushFiles(clones, [`${LONG}/lib`]);

            await expectForwardedOver1024Bytes(clones, worktree);
        },
    );

    // A rename in such a directory, and a Git that answers `error` when it is asked by the name on disk.
    function renamedWith(error: string): { clones: Clones; worktree: string; git: Exec } {
        const clones = setUp();
        pushFiles(clones, [`${LOWER}/readme.md`]);
        const worktree = held(clones, "*.log");
        pushRename(clones, `${LOWER}/readme.md`, `${LOWER}/README.md`);
        decompose(worktree, LOWER);
        const git: Exec = (args, input) =>
            args.some((arg) => arg.includes(DECOMPOSED))
                ? Promise.resolve({ ok: false, error })
                : isolatedGit(args, input);
        return { clones, worktree, git };
    }

    it.runIf(isSame)("do not stop a rename where Git fails with their names", async () => {
        const { clones, worktree, git } = renamedWith("git failed: fatal: Invalid path");

        await expectForwarded(clones, worktree, git);
    });

    it.runIf(isSame)(
        "are not left out where Git only ran out of time with their names",
        async () => {
            const { clones, git } = renamedWith("git timed out after 120 s");

            expect(await launch(clones, git)).toMatchObject({ ok: false, unreadable: true });
        },
    );
});
