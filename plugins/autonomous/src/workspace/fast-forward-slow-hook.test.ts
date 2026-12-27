// The merge of a fast-forward runs the repository's `post-merge` hook, after the branch has moved.
// When Git's time limit ends in that hook, the workspace is already where the reading expected it
// (spec task-branch, "Preparation ends at the expected commit").

import { chmodSync, existsSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import type { Exec } from "../exec.ts";
import { gitSync, isolatedGit, temporaryDirectories } from "../stages/test-fixtures.ts";
import { readBranch } from "./branch.ts";
import {
    type Clones,
    commitAt,
    copiedClones,
    gitWorktrunk,
    pushFiles,
    takeBranch,
} from "./clone-fixtures.ts";
import { worktrunkManager } from "./worktrunk.ts";

const BRANCH = "feature/DOT-9-old-title";
const TIMED_OUT = { ok: false, error: "git timed out after 120 s" } as const;

const dirs = temporaryDirectories("slow-hook");

afterEach(() => dirs.removeAll());

const setUp = copiedClones(dirs, { name: "repo", branch: BRANCH, change: "add-x" });

// The branch in a clean worktree, one commit behind GitHub, and the plan that its reading gives.
async function behind() {
    const clones = setUp();
    takeBranch(clones, BRANCH);
    const worktrees = dirs.make("worktrees");
    const worktree = join(worktrees, "task");
    gitSync(["-C", clones.here, "worktree", "add", worktree, BRANCH]);
    pushFiles(clones, ["src/new.ts"]);
    const reading = await readBranch(isolatedGit, {
        repository: clones.here,
        task: { id: "DOT-9", title: "Old title" },
        recorded: null,
    });
    if (!reading.ok) {
        throw new Error(reading.reason);
    }
    expect(reading.plan.action).toBe("fast-forward");
    const prepare = (git: Exec) =>
        worktrunkManager(gitWorktrunk(worktrees), git).prepare(clones.here, BRANCH, reading.plan);
    return { clones, worktree, prepare };
}

// A `post-merge` hook that leaves a file when it runs.
function hooked({ here }: Clones): string {
    const ran = join(dirs.make("hook"), "ran");
    const hook = join(here, ".git", "hooks", "post-merge");
    writeFileSync(hook, `#!/bin/sh\ntouch '${ran}'\n`);
    chmodSync(hook, 0o755);
    return ran;
}

describe("A fast-forward whose post-merge hook outlasts Git's time limit", () => {
    it("goes on: the worktree is on the branch at GitHub's commit", async () => {
        const { clones, worktree, prepare } = await behind();
        const ran = hooked(clones);
        // As `execCommand` answers for a merge that it stopped while the hook ran.
        const git: Exec = async (args, input) => {
            rmSync(ran, { force: true });
            const done = await isolatedGit(args, input);
            return existsSync(ran) ? TIMED_OUT : done;
        };

        const prepared = await prepare(git);

        const expected = await commitAt(clones.elsewhere, BRANCH);
        expect(await commitAt(worktree, "HEAD")).toBe(expected);
        expect(await commitAt(clones.here, BRANCH)).toBe(expected);
        expect(prepared).toMatchObject({ ok: true, value: { created: false } });
    });

    it("goes on when the hook ends in time", async () => {
        const { clones, worktree, prepare } = await behind();
        hooked(clones);

        expect(await prepare(isolatedGit)).toMatchObject({ ok: true });
        expect(await commitAt(worktree, "HEAD")).toBe(await commitAt(clones.elsewhere, BRANCH));
    });

    it("fails when the merge ran out of time before it moved the branch", async () => {
        const { clones, worktree, prepare } = await behind();
        const before = await commitAt(worktree, "HEAD");
        const git: Exec = (args, input) =>
            args.includes("merge") ? Promise.resolve(TIMED_OUT) : isolatedGit(args, input);

        const prepared = await prepare(git);

        expect(prepared).toMatchObject({
            ok: false,
            error: expect.stringContaining(TIMED_OUT.error) as string,
        });
        expect(await commitAt(worktree, "HEAD")).toBe(before);
        expect(await commitAt(clones.here, BRANCH)).toBe(before);
    });
});
