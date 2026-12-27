// An index that another Git command locks for a moment, as `git status` does (spec task-branch, "A
// branch behind GitHub with a busy worktree is refused"): only a lock that stays is an obstacle.

import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { Exec } from "../exec.ts";
import { gitSync, isolatedGit, temporaryDirectories } from "../stages/test-fixtures.ts";
import { readBranch } from "./branch.ts";
import { type Clones, copiedClones, pushFiles, readGit, takeBranch } from "./clone-fixtures.ts";

const BRANCH = "feature/DOT-9-old-title";
const HELD_MS = 25; // what `git status` takes in a worktree of some thousand files

const dirs = temporaryDirectories("fast-forward-lock");

afterEach(() => dirs.removeAll());

const setUp = copiedClones(dirs, { name: "repo", branch: BRANCH, change: "add-x" });

let clones: Clones;
let lock: string;

beforeEach(async () => {
    clones = setUp();
    takeBranch(clones, BRANCH);
    const worktree = join(dirs.make("worktrees"), "task");
    gitSync(["-C", clones.here, "worktree", "add", worktree, BRANCH]);
    pushFiles(clones, ["src/a.ts"]);
    const path = ["rev-parse", "--path-format=absolute", "--git-path", "index.lock"];
    lock = await readGit(worktree, ...path);
    writeFileSync(lock, "");
});

const reading = (git: Exec) =>
    readBranch(git, {
        repository: clones.here,
        task: { id: "DOT-9", title: "Old title" },
        recorded: null,
    });

// The other command ends `HELD_MS` after the reading asks where the worktree keeps its lock.
const releasing: Exec = async (args, input) => {
    const answer = await isolatedGit(args, input);
    if (args.includes("rev-parse")) {
        setTimeout(() => {
            rmSync(lock, { force: true });
        }, HELD_MS);
    }
    return answer;
};

describe("A locked index of a worktree behind GitHub", () => {
    it("a lock released within milliseconds does not refuse the launch", async () => {
        expect(await reading(releasing)).toMatchObject({
            ok: true,
            plan: { action: "fast-forward", by: 1 },
        });
    });

    it("a lock that stays is refused, and is not an unreadable prerequisite", async () => {
        const found = await reading(isolatedGit);

        expect(found).toMatchObject({ ok: false });
        expect(found).toHaveProperty("reason", expect.stringContaining("index.lock"));
        expect(found).not.toHaveProperty("unreadable");
    });
});
