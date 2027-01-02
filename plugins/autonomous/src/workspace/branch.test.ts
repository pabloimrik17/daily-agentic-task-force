import { rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import type { Exec } from "../exec.ts";
import { gitSync, isolatedGit, temporaryDirectories } from "../stages/test-fixtures.ts";
import {
    type BranchRequest,
    fetchBranches,
    findTaskBranch,
    missingBranch,
    readBranch,
} from "./branch.ts";
import {
    type Clones,
    commitAt,
    commitFiles,
    copiedClones,
    pushFiles,
    readGit,
    takeBranch,
} from "./clone-fixtures.ts";
import type { FetchedBranches } from "./fetched-branches.ts";

const BRANCH = "feature/DOT-9-old-title";

const dirs = temporaryDirectories("branch");

afterEach(() => dirs.removeAll());

const setUp = copiedClones(dirs, { name: "repo", branch: BRANCH, change: "add-x" });

const TASK = { id: "DOT-9", title: "Old title" };
const RETITLED = { ...TASK, title: "New title" };

const localState = async (here: string) => [
    await readGit(here, "for-each-ref", "refs/heads"),
    await readGit(here, "worktree", "list", "--porcelain"),
];

// Every reading is also checked to leave the local branches and the worktrees as they were.
async function reading(
    { here }: Clones,
    request: Partial<BranchRequest> = {},
    git: Exec = isolatedGit,
) {
    const before = await localState(here);
    const found = await readBranch(git, {
        repository: here,
        task: TASK,
        recorded: null,
        ...request,
    });
    expect(await localState(here)).toEqual(before);
    return found;
}

const branchElsewhere = ({ elsewhere }: Clones, name: string) =>
    gitSync(["-C", elsewhere, "push", "origin", `${BRANCH}:refs/heads/${name}`]);

const deleteOnGitHub = ({ elsewhere }: Clones, name = BRANCH) =>
    gitSync(["-C", elsewhere, "push", "origin", `:refs/heads/${name}`]);

function logged(calls: string[][], git: Exec = isolatedGit): Exec {
    return (args, input) => {
        calls.push(args);
        return git(args, input);
    };
}

const fetchesOf = (calls: string[][]) => calls.filter(([, , command]) => command === "fetch");

describe("The branch is read before a launch", () => {
    it("Branch pushed after the last fetch: it is found on GitHub", async () => {
        const clones = setUp();

        expect(await reading(clones)).toEqual({
            ok: true,
            branch: BRANCH,
            plan: { action: "track", commit: await commitAt(clones.elsewhere, BRANCH) },
        });
    });

    it("Branch deleted on GitHub: origin's old ref does not count", async () => {
        const clones = setUp();
        gitSync(["-C", clones.here, "fetch", "origin"]);
        deleteOnGitHub(clones);

        expect(await reading(clones)).toEqual({
            ok: true,
            branch: BRANCH,
            plan: { action: "create" },
        });
    });

    it("finds the branch in a clone that fetches only the default branch", async () => {
        const clones = setUp();
        const refspec = "+refs/heads/main:refs/remotes/origin/main";
        gitSync(["-C", clones.here, "config", "remote.origin.fetch", refspec]);

        expect(await reading(clones)).toMatchObject({ plan: { action: "track" } });
    });

    // `git fetch --porcelain` refuses to be asked for submodules on its command line.
    it.each(["fetch.recurseSubmodules", "submodule.recurse"])(
        "finds the branch in a clone where %s is true",
        async (setting) => {
            const clones = setUp();
            gitSync(["-C", clones.here, "config", setting, "true"]);

            expect(await reading(clones)).toMatchObject({ plan: { action: "track" } });
        },
    );

    it("refreshes the default branch with the same fetch", async () => {
        const clones = setUp();
        await reading(clones);

        expect(await commitAt(clones.here, "origin/main")).toBe(
            await commitAt(clones.elsewhere, "main"),
        );
    });
});

describe("The refspecs of the person in remote.origin.fetch", () => {
    const addRefspec = ({ here }: Clones, refspec: string) =>
        gitSync(["-C", here, "config", "--add", "remote.origin.fetch", refspec]);

    it("one that Git rejects after a forced push does not fail the fetch", async () => {
        const clones = setUp();
        const { here, elsewhere } = clones;
        addRefspec(clones, "refs/heads/*:refs/remotes/mine/*");
        gitSync(["-C", here, "fetch", "origin"]);
        gitSync(["-C", elsewhere, "commit", "--amend", "-m", "again"]);
        gitSync(["-C", elsewhere, "push", "--force"]);

        expect(await reading(clones)).toMatchObject({
            plan: { action: "track", commit: await commitAt(elsewhere, BRANCH) },
        });
    });

    it("one that writes another branch into origin makes no branch of GitHub", async () => {
        const clones = setUp();
        const { here, elsewhere } = clones;
        const other = "release/DOT-9-old-title";
        gitSync(["-C", elsewhere, "push", "origin", `main:refs/heads/${other}`]);
        gitSync(["-C", here, "branch", "Feature/mine"]);
        takeBranch(clones, BRANCH);
        addRefspec(clones, "+refs/heads/release/*:refs/remotes/origin/Feature/*");

        const fetched = await fetchBranches(isolatedGit, here);

        expect(fetched.ok && [...fetched.value.keys()].sort()).toEqual([BRANCH, "main", other]);
        expect(await reading(clones)).toMatchObject({ branch: BRANCH, plan: { action: "use" } });
    });

    it("one that writes to refs/heads/ moves no local branch", async () => {
        const clones = setUp();
        takeBranch(clones, BRANCH);
        pushFiles(clones, ["src/a.ts"]);
        gitSync(["-C", clones.here, "checkout", "--detach"]);
        addRefspec(clones, "refs/heads/*:refs/heads/*");

        expect(await reading(clones)).toMatchObject({ plan: { action: "fast-forward", by: 1 } });
    });
});

describe("The name of the task's branch", () => {
    it("Title edited since the first attempt: the branch is found by the id", async () => {
        expect(await reading(setUp(), { task: RETITLED })).toMatchObject({
            branch: BRANCH,
            plan: { action: "track" },
        });
    });

    it("Id that starts another id: DOT-91 is no match for DOT-9", async () => {
        const clones = setUp();
        branchElsewhere(clones, "feature/DOT-91-other");
        deleteOnGitHub(clones);

        expect(await reading(clones, { task: RETITLED })).toEqual({
            ok: true,
            branch: "feature/DOT-9-new-title",
            plan: { action: "create" },
        });
    });

    it("Subtask of a Beads task: its branch is no match for its parent", async () => {
        const clones = setUp();
        branchElsewhere(clones, "feature/agentic-task-1647w.1-forge");
        const task = { id: "agentic-task-1647w", title: "Parent" };

        expect(await reading(clones, { task })).toMatchObject({
            branch: "feature/agentic-task-1647w-parent",
            plan: { action: "create" },
        });
    });

    it("cleans a GitHub id as the derived name does", async () => {
        const clones = setUp();
        branchElsewhere(clones, "feature/owner-name-12-old");
        const task = { id: "owner/name#12", title: "New" };

        expect(await reading(clones, { task })).toMatchObject({
            branch: "feature/owner-name-12-old",
        });
    });

    it("Same branch in both places: it counts as one match", async () => {
        const clones = setUp();
        takeBranch(clones, BRANCH);

        expect(await reading(clones, { task: RETITLED })).toMatchObject({
            branch: BRANCH,
            plan: { action: "use" },
        });
    });

    it("finds by the id a branch that is only on this machine", async () => {
        const clones = setUp();
        takeBranch(clones, BRANCH);
        deleteOnGitHub(clones);

        expect(await reading(clones, { task: RETITLED })).toMatchObject({
            branch: BRANCH,
            plan: { action: "use" },
        });
    });

    it("prefers the derived name to another branch of the same id", async () => {
        const clones = setUp();
        branchElsewhere(clones, "feature/DOT-9-another");

        expect(await reading(clones)).toMatchObject({ branch: BRANCH });
    });

    it("Record on this machine: its branch is the task's, whatever the title says", async () => {
        const clones = setUp();
        branchElsewhere(clones, "feature/DOT-9-new-title");

        expect(await reading(clones, { task: RETITLED, recorded: BRANCH })).toMatchObject({
            branch: BRANCH,
        });
    });

    it("a recorded branch that is gone is not looked up by the id", async () => {
        const recorded = "feature/DOT-9-recorded";

        expect(await reading(setUp(), { recorded })).toEqual({
            ok: true,
            branch: recorded,
            plan: { action: "create" },
        });
    });

    it("is found on its own, without a fetch", async () => {
        const { here, elsewhere } = setUp();
        const calls: string[][] = [];
        const find = (fetched: FetchedBranches) =>
            findTaskBranch(logged(calls), here, { task: RETITLED, recorded: null, fetched });

        expect(await find(new Map())).toMatchObject({
            value: { name: "feature/DOT-9-new-title", local: null, remote: null },
        });

        const remote = await commitAt(elsewhere, BRANCH);
        expect(await find(new Map([[BRANCH, remote]]))).toEqual({
            ok: true,
            value: { name: BRANCH, local: null, remote },
        });
        expect(fetchesOf(calls)).toEqual([]);
    });
});

describe("Several branches of one task", () => {
    it("Two matches: refused, naming the one here and the one on GitHub", async () => {
        const clones = setUp();
        branchElsewhere(clones, "feature/DOT-9-two");
        deleteOnGitHub(clones);
        gitSync(["-C", clones.here, "branch", "feature/DOT-9-one"]);

        expect(await reading(clones)).toEqual({
            ok: false,
            reason: "several branches match DOT-9: feature/DOT-9-one, feature/DOT-9-two; delete or rename the ones that are not the task's",
        });
    });
});

describe("A failed read is never a missing branch", () => {
    it("GitHub cannot be reached: unreadable, with the fetch's error", async () => {
        const clones = setUp();
        const missing = join(clones.root, "missing.git");
        gitSync(["-C", clones.here, "remote", "set-url", "origin", missing]);

        const found = await reading(clones);

        expect(found).toMatchObject({ ok: false, unreadable: true });
        const reason = found.ok ? "" : found.reason;
        expect(reason).toContain(`fetching the branches of ${clones.here}: git failed: `);
        expect(reason).toContain(missing);
    });

    it("a ref that Git rejects without an error is named in the reason", async () => {
        const clones = setUp();
        const { here } = clones;
        gitSync(["-C", here, "fetch", "origin"]);
        gitSync(["-C", here, "symbolic-ref", "HEAD", `refs/remotes/origin/${BRANCH}`]);
        pushFiles(clones, ["src/a.ts"]);

        const found = await reading(clones);

        expect(found).toMatchObject({ ok: false, unreadable: true });
        expect(found.ok ? "" : found.reason).toContain(
            `; Git did not update refs/remotes/origin/${BRANCH}`,
        );
    });

    it("Passing failure: a ref held by another Git process is tried once more", async () => {
        const clones = setUp();
        gitSync(["-C", clones.here, "fetch", "origin"]);
        pushFiles(clones, ["src/a.ts"]);
        const lock = join(clones.here, ".git", "refs", "remotes", "origin", `${BRANCH}.lock`);
        writeFileSync(lock, "");
        const calls: string[][] = [];
        const outcomes: boolean[] = [];
        const git: Exec = async (args, input) => {
            const run = await isolatedGit(args, input);
            if (args[2] === "fetch") {
                outcomes.push(run.ok);
                rmSync(lock, { force: true });
            }
            return run;
        };

        expect(await reading(clones, {}, logged(calls, git))).toMatchObject({
            plan: { action: "track", commit: await commitAt(clones.elsewhere, BRANCH) },
        });
        expect(outcomes).toEqual([false, true]);
    });

    it.each([
        ["a timeout is not tried again", "git timed out after 120 s", 1],
        ["a second failure stands", "git failed: fatal: Operation timed out after 75 s", 2],
    ])("%s", async (_, error, tries) => {
        const calls: string[][] = [];
        const git = logged(calls, () => Promise.resolve({ ok: false, error }));

        expect(await readBranch(git, { repository: "/r", task: TASK, recorded: null })).toEqual({
            ok: false,
            reason: `fetching the branches of /r: ${error}`,
            unreadable: true,
        });
        expect(calls).toHaveLength(tries);
    });

    it("a failure of any command is unreadable, naming the command", async () => {
        const clones = setUp();
        const { here } = clones;
        takeBranch(clones, BRANCH);
        const worktree = join(dirs.make("worktrees"), "task");
        gitSync(["-C", here, "worktree", "add", worktree, BRANCH]);
        writeFileSync(join(here, ".git", "info", "exclude"), "notes.md\n");
        writeFileSync(join(worktree, "notes.md"), "mine\n");
        pushFiles(clones, ["notes.md"]);
        const reads = [
            "for-each-ref",
            "worktree",
            "rev-list",
            "rev-parse",
            "status",
            "diff",
            "ls-files",
        ];

        for (const command of reads) {
            const git: Exec = (args, input) =>
                args[2] === command
                    ? Promise.resolve({ ok: false, error: "git failed: broken" })
                    : isolatedGit(args, input);

            const request = { repository: here, task: TASK, recorded: null };
            const found = await readBranch(git, request);

            expect(found, command).toMatchObject({ ok: false, unreadable: true });
            const reason = found.ok ? "" : found.reason;
            expect(reason).toContain(`cannot run \`git ${command} `);
            expect(reason).toContain("git failed: broken");
        }
    });

    it("a count that is not two numbers is unreadable", async () => {
        const clones = setUp();
        takeBranch(clones, BRANCH);
        pushFiles(clones, ["src/a.ts"]);
        const git: Exec = (args, input) =>
            args[2] === "rev-list"
                ? Promise.resolve({ ok: true, stdout: "2\n" })
                : isolatedGit(args, input);

        expect(await reading(clones, {}, git)).toMatchObject({ ok: false, unreadable: true });
    });
});

describe("A fetch shared by several readings", () => {
    it("reads with the fetch it is given, and makes none", async () => {
        const clones = setUp();
        const asked: string[] = [];
        const calls: string[][] = [];
        const fetch = (repository: string) => {
            asked.push(repository);
            return fetchBranches(isolatedGit, repository);
        };

        expect(await reading(clones, { fetch }, logged(calls))).toMatchObject({
            plan: { action: "track" },
        });
        expect(asked).toEqual([clones.here]);
        expect(fetchesOf(calls)).toEqual([]);
    });

    it("a shared failure is unreadable, and nothing else is read", async () => {
        const calls: string[][] = [];
        const fetch = () => Promise.resolve({ ok: false as const, error: "no network" });

        expect(await reading(setUp(), { fetch }, logged(calls))).toEqual({
            ok: false,
            reason: "no network",
            unreadable: true,
        });
        expect(calls).toEqual([]);
    });
});

describe("What the fetch printed, beside the refs of origin", () => {
    // Runs `change` between the fetch and the rest of the reading.
    const afterFetch =
        (change: () => void): Exec =>
        async (args, input) => {
            const run = await isolatedGit(args, input);
            if (args[2] === "fetch") {
                change();
            }
            return run;
        };

    it.each<[string, (clones: Clones) => void]>([
        [
            "removed",
            ({ here }) => {
                rmSync(join(here, ".git", "FETCH_HEAD"));
            },
        ],
        [
            "overwritten by a fetch of another branch",
            ({ here }) => gitSync(["-C", here, "fetch", "origin", "main"]),
        ],
        [
            "overwritten by a fetch of another remote with a branch of that name",
            ({ here, elsewhere }) => {
                commitFiles(elsewhere, ["src/not-pushed.ts"]);
                gitSync(["-C", here, "remote", "add", "fork", elsewhere]);
                gitSync(["-C", here, "fetch", "fork"]);
            },
        ],
    ])("FETCH_HEAD %s: it does not count", async (_, change) => {
        const clones = setUp();
        const commit = await commitAt(clones.elsewhere, BRANCH);
        const git = afterFetch(() => {
            change(clones);
        });

        expect(await reading(clones, {}, git)).toEqual({
            ok: true,
            branch: BRANCH,
            plan: { action: "track", commit },
        });
    });

    it("GitHub had no branch, and another fetch fills the refs of origin: none counts", async () => {
        const clones = setUp();
        const { here, elsewhere } = clones;
        gitSync(["-C", dirname(elsewhere), "init", "--bare", "empty.git"]);
        const empty = join(dirname(elsewhere), "empty.git");
        gitSync(["-C", here, "remote", "set-url", "origin", empty]);
        const git = afterFetch(() => {
            gitSync(["-C", elsewhere, "push", empty, BRANCH]);
            gitSync(["-C", here, "fetch", "origin"]);
        });

        expect(await reading(clones, {}, git)).toEqual({
            ok: true,
            branch: BRANCH,
            plan: { action: "create" },
        });
        expect(await commitAt(here, `origin/${BRANCH}`)).toBe(await commitAt(elsewhere, BRANCH));
    });

    // The refs of origin have BRANCH, and the fetch says that GitHub has `names`.
    async function readingFetched(names: readonly string[], request: Partial<BranchRequest>) {
        const clones = setUp();
        const commit = await commitAt(clones.elsewhere, "main");
        const fetch = async (repository: string) => {
            expect((await fetchBranches(isolatedGit, repository)).ok).toBe(true);
            return { ok: true as const, value: new Map(names.map((name) => [name, commit])) };
        };
        return { commit, found: await reading(clones, { ...request, fetch }) };
    }

    it("a recorded branch is at the commit that was fetched", async () => {
        const request = { task: RETITLED, recorded: BRANCH };
        const { commit, found } = await readingFetched([BRANCH], request);

        expect(found).toEqual({ ok: true, branch: BRANCH, plan: { action: "track", commit } });
    });

    it("found by the id, a branch has GitHub's spelling and counts once", async () => {
        const spelt = "feature/DOT-9-Old-Title";
        const { commit, found } = await readingFetched([spelt], { task: RETITLED });

        expect(found).toEqual({ ok: true, branch: spelt, plan: { action: "track", commit } });
    });

    it("two branches of GitHub that differ only in letter case are two matches", async () => {
        const names = [BRANCH, "feature/DOT-9-Old-Title"];
        const { found } = await readingFetched(names, { task: RETITLED });

        expect(found).toMatchObject({
            ok: false,
            reason: expect.stringContaining(`feature/DOT-9-Old-Title, ${BRANCH};`) as string,
        });
    });
});

// The rows of the table in proposal.md; the ones with uncommitted work are in fast-forward.test.ts.
describe("What each state of the branch means for a launch", () => {
    it("None here, on GitHub: created from GitHub's latest commit", async () => {
        const clones = setUp();
        pushFiles(clones, ["src/a.ts"]);

        expect(await reading(clones)).toMatchObject({
            plan: { action: "track", commit: await commitAt(clones.elsewhere, BRANCH) },
        });
    });

    it("Same commit: used as it is, uncommitted changes included", async () => {
        const clones = setUp();
        takeBranch(clones, BRANCH);
        gitSync(["-C", clones.here, "checkout", BRANCH]);
        writeFileSync(join(clones.here, "new.txt"), "mine\n");

        expect(await reading(clones)).toEqual({
            ok: true,
            branch: BRANCH,
            plan: { action: "use", commit: await commitAt(clones.elsewhere, BRANCH) },
        });
    });

    it("Only behind, in no worktree: fast-forwarded, with the count", async () => {
        const clones = setUp();
        takeBranch(clones, BRANCH);
        pushFiles(clones, ["src/a.ts"]);
        pushFiles(clones, ["src/b.ts"]);

        expect(await reading(clones)).toEqual({
            ok: true,
            branch: BRANCH,
            plan: {
                action: "fast-forward",
                commit: await commitAt(clones.elsewhere, BRANCH),
                by: 2,
                worktree: null,
            },
        });
    });

    it("Only ahead: the local branch is used, its commit included", async () => {
        const clones = setUp();
        takeBranch(clones, BRANCH);
        gitSync(["-C", clones.here, "checkout", BRANCH]);
        commitFiles(clones.here, ["src/a.ts"]);

        expect(await reading(clones)).toMatchObject({
            plan: { action: "use", commit: await commitAt(clones.here, BRANCH) },
        });
    });

    it("Diverged: refused, with both counts and what to do", async () => {
        const clones = setUp();
        takeBranch(clones, BRANCH);
        gitSync(["-C", clones.here, "checkout", BRANCH]);
        commitFiles(clones.here, ["src/mine.ts"]);
        pushFiles(clones, ["src/a.ts"]);
        pushFiles(clones, ["src/b.ts"]);

        expect(await reading(clones)).toEqual({
            ok: false,
            reason: `the branch ${BRANCH} has diverged: 1 commit only on this machine and 2 only on GitHub; merge or rebase the two by hand, then push`,
        });
    });

    it("Only on the machine: used as it is", async () => {
        const clones = setUp();
        takeBranch(clones, BRANCH);
        deleteOnGitHub(clones);

        expect(await reading(clones)).toMatchObject({
            plan: { action: "use", commit: await commitAt(clones.here, BRANCH) },
        });
    });

    it("Nowhere: to be created, or refused by a stage that cannot start a branch", async () => {
        const clones = setUp();
        deleteOnGitHub(clones);

        expect(await reading(clones)).toEqual({
            ok: true,
            branch: BRANCH,
            plan: { action: "create" },
        });
        expect(missingBranch(BRANCH)).toEqual({
            ok: false,
            reason: `the branch ${BRANCH} exists neither on this machine nor on GitHub; push it from the machine that has it, or move the task back to an earlier stage`,
        });
    });
});
