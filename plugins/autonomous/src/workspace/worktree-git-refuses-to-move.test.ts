// A worktree left on a deleted branch that `git worktree move` refuses to move: a locked one, and one
// with an initialised submodule.

import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { gitSync, isolatedGit, temporaryDirectories } from "../stages/test-fixtures.ts";
import { readBranch } from "./branch.ts";
import { type Clones, copiedClones, takeBranch } from "./clone-fixtures.ts";

const BRANCH = "feature/DOT-9-old-title";

const dirs = temporaryDirectories("refuses-to-move");

afterEach(() => dirs.removeAll());

const setUp = copiedClones(dirs, { name: "repo", branch: BRANCH, change: "add-x" });

// Reads the branch, deleted under its worktree, and switches that worktree as the reason says.
async function leftBehind(arrange: (clones: Clones, worktree: string) => void) {
    const clones = setUp();
    const { here } = clones;
    takeBranch(clones, BRANCH);
    const worktree = join(dirs.make("worktrees"), "task");
    gitSync(["-C", here, "worktree", "add", worktree, BRANCH]);
    arrange(clones, worktree);
    gitSync(["-C", here, "update-ref", "-d", `refs/heads/${BRANCH}`]);
    const task = { id: "DOT-9", title: "Old title" };
    const reading = await readBranch(isolatedGit, { repository: here, task, recorded: null });
    gitSync(["-C", worktree, "switch", "-c", "set-aside"]);
    const move = () => {
        const aside = join(dirs.make("aside"), "task");
        gitSync(["-C", here, "worktree", "move", worktree, aside]);
    };
    return { reason: reading.ok ? "" : reading.reason, move };
}

const lock = ({ here }: Clones, worktree: string) => {
    gitSync(["-C", here, "worktree", "lock", worktree]);
};

function addSubmodule({ elsewhere }: Clones, worktree: string): void {
    const add = ["submodule", "add", elsewhere, "library"];
    gitSync(["-C", worktree, "-c", "protocol.file.allow=always", ...add]);
}

describe("Worktree left on a deleted branch that Git refuses to move", () => {
    it("a locked one: the reason says how to move it all the same", async () => {
        const { reason, move } = await leftBehind(lock);

        expect(move).toThrow();
        expect(reason).toMatch(/git worktree unlock|--force|-f -f/);
    });

    it("one with a submodule: the reason does not send it to a move that fails", async () => {
        const { reason, move } = await leftBehind(addSubmodule);

        expect(move).toThrow();
        expect(reason).not.toBe("");
        expect(/submodule/i.test(reason) || !reason.includes("git worktree move")).toBe(true);
    });

    it("any other can be moved as the reason says", async () => {
        const { reason, move } = await leftBehind(() => undefined);

        expect(reason).toContain("git worktree move");
        expect(move).not.toThrow();
    });
});
