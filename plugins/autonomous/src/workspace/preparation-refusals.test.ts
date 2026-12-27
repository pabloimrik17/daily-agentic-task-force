// What the preparation refuses because something changed after the reading, or because the worktree
// it was given is not the task's (spec task-branch, "Preparation ends at the expected commit").

import { appendFileSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import type { Exec } from "../exec.ts";
import { gitSync, isolatedGit, temporaryDirectories, tipOf } from "../stages/test-fixtures.ts";
import { type BranchPlan, readBranch } from "./branch.ts";
import {
    type Clones,
    commitAt,
    copiedClones,
    gitWorktrunk,
    readGit,
    takeBranch,
} from "./clone-fixtures.ts";
import { worktrunkManager } from "./worktrunk.ts";

const BRANCH = "feature/DOT-9-old-title";

const dirs = temporaryDirectories("preparation-refusals");

afterEach(() => dirs.removeAll());

const setUp = copiedClones(dirs, { name: "repo", branch: BRANCH, change: "add-x" });

async function planOf({ here }: Clones): Promise<BranchPlan> {
    const task = { id: "DOT-9", title: "Old title" };
    const reading = await readBranch(isolatedGit, { repository: here, task, recorded: null });
    if (!reading.ok) {
        throw new Error(reading.reason);
    }
    return reading.plan;
}

// The error of the preparation, "" when it succeeds, and how often it ran `wt`.
async function prepare(
    { here }: Clones,
    plan: BranchPlan,
    {
        git = isolatedGit,
        wt = gitWorktrunk(dirs.make("worktrees")),
    }: { git?: Exec; wt?: Exec } = {},
) {
    let switches = 0;
    const counted: Exec = (args) => {
        switches += 1;
        return wt(args);
    };
    const prepared = await worktrunkManager(counted, git).prepare(here, BRANCH, plan);
    return { error: prepared.ok ? "" : prepared.error, switches };
}

const deleteOnGitHub = ({ elsewhere }: Clones) => {
    gitSync(["-C", elsewhere, "push", "origin", `:refs/heads/${BRANCH}`]);
};

describe("Uncommitted change made after the reading, with merge.autostash on", () => {
    it("fails, keeps the change in the file, and does not move the worktree", async () => {
        const clones = setUp();
        const { here, elsewhere } = clones;
        takeBranch(clones, BRANCH);
        const file = join("openspec", "changes", "add-x", "tasks.md");
        writeFileSync(join(elsewhere, file), "- [x] 1.1 Done\n");
        gitSync(["-C", elsewhere, "commit", "-am", "check a task"]);
        gitSync(["-C", elsewhere, "push"]);
        const path = join(dirs.make("held"), "worktree");
        gitSync(["-C", here, "worktree", "add", path, BRANCH]);
        gitSync(["-C", here, "config", "merge.autostash", "true"]);
        const plan = await planOf(clones);
        const read = tipOf(here, BRANCH);
        appendFileSync(join(path, file), "mine\n");

        const { error } = await prepare(clones, plan);

        expect(error).toContain(`fast-forwarding the branch ${BRANCH}`);
        expect(readFileSync(join(path, file), "utf8")).toBe("x\nmine\n");
        expect(tipOf(here, BRANCH)).toBe(read);
        expect(await readGit(here, "stash", "list")).toBe("");
    });
});

describe("Branch created here after a reading that found it only on GitHub", () => {
    it("fails, and the branch stays where it was created", async () => {
        const clones = setUp();
        const { here, elsewhere } = clones;
        const plan = await planOf(clones);
        gitSync(["-C", here, "branch", "--no-track", BRANCH, "main"]);
        const created = await commitAt(here, "main");
        expect(plan).toEqual({ action: "track", commit: tipOf(elsewhere, BRANCH) });
        expect(created).not.toBe(tipOf(elsewhere, BRANCH));

        const { error, switches } = await prepare(clones, plan);

        expect(error).toContain(`creating the branch ${BRANCH}`);
        expect(tipOf(here, BRANCH)).toBe(created);
        expect(switches).toBe(0);
    });
});

describe("New worktree of a branch that existed nowhere", () => {
    it("control: succeeds on the task's branch", async () => {
        const clones = setUp();
        deleteOnGitHub(clones);
        const plan = await planOf(clones);

        expect(plan).toEqual({ action: "create" });
        expect(await prepare(clones, plan)).toEqual({ error: "", switches: 1 });
    });

    it("fails when wt reports a worktree on another branch, and names both", async () => {
        const clones = setUp();
        deleteOnGitHub(clones);
        const plan = await planOf(clones);
        const path = join(dirs.make("other"), "worktree");
        gitSync(["-C", clones.here, "worktree", "add", "-b", "other", path, "main"]);
        const stdout = JSON.stringify({ action: "created", branch: BRANCH, path });

        const { error } = await prepare(clones, plan, {
            wt: () => Promise.resolve({ ok: true, stdout }),
        });

        expect(plan).toEqual({ action: "create" });
        expect(error).toContain(path);
        expect(error).toContain("on other");
        expect(error).toContain(BRANCH);
    });

    it("fails when the commit of the worktree cannot be read, with Git's error", async () => {
        const clones = setUp();
        deleteOnGitHub(clones);
        const plan = await planOf(clones);
        const worktrees = realpathSync(dirs.make("worktrees"));
        const git: Exec = (args, input) =>
            args[1]?.startsWith(worktrees) === true
                ? Promise.resolve({ ok: false, error: "git failed: broken" })
                : isolatedGit(args, input);

        const { error } = await prepare(clones, plan, { git, wt: gitWorktrunk(worktrees) });

        expect(error).toContain(worktrees);
        expect(error).toContain("git failed: broken");
    });
});
