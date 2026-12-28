// The commands that a refusal gives a person work when they are pasted in a shell, whatever
// characters the worktree's path has.

import { execFileSync } from "node:child_process";
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { gitSync, isolatedGit, temporaryDirectories } from "../stages/test-fixtures.ts";
import { readBranch } from "./branch.ts";
import { copiedClones, readGit, takeBranch } from "./clone-fixtures.ts";

const BRANCH = "feature/DOT-9-old-title";

const dirs = temporaryDirectories("quote-paths");

afterEach(() => dirs.removeAll());

const setUp = copiedClones(dirs, { name: "repo", branch: BRANCH, change: "add-x" });

function heldAt(name: string) {
    const clones = setUp();
    takeBranch(clones, BRANCH);
    const worktree = join(dirs.make("worktrees"), name);
    gitSync(["-C", clones.here, "worktree", "add", worktree, BRANCH]);
    return { here: clones.here, worktree };
}

// The arguments git gets when a shell runs the command that starts with `start` in the reason.
async function advised(
    repository: string,
    start: string,
    fill: (command: string) => string = (command) => command,
): Promise<string[]> {
    const task = { id: "DOT-9", title: "Old title" };
    const reading = await readBranch(isolatedGit, { repository, task, recorded: null });
    const reason = reading.ok ? "" : reading.reason;
    const command = reason.split("`").find((part) => part.startsWith(start));
    if (command === undefined) {
        throw new Error(`no ${start} in: ${reason}`);
    }
    const script = `git() { printf '%s\\0' "$@"; }; ${fill(command)}`;
    return execFileSync("sh", ["-c", script], { encoding: "utf8" }).split("\0").slice(0, -1);
}

describe.each(["task", "my task", "it's $HOME"])("Worktree in a directory named %s", (name) => {
    it("the advised unlock is of that worktree", async () => {
        const { here, worktree } = heldAt(name);
        gitSync(["-C", here, "worktree", "lock", worktree]);
        rmSync(worktree, { recursive: true });

        gitSync(await advised(here, "git worktree unlock"), here);

        expect(await readGit(here, "worktree", "list", "--porcelain")).not.toContain("locked");
    });

    it("the advised move is of that worktree", async () => {
        const { here, worktree } = heldAt(name);
        gitSync(["-C", here, "update-ref", "-d", `refs/heads/${BRANCH}`]);
        const aside = join(dirs.make("aside"), "task");

        const move = await advised(here, "git worktree move", (command) =>
            command.replace("<new path>", aside),
        );
        gitSync(["-C", worktree, "switch", "-c", "set-aside"]);
        gitSync(move, here);

        expect(existsSync(aside)).toBe(true);
    });
});
