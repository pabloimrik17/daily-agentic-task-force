// What the waits say when the pull request cannot be found, by what is at the path of the task's
// repository.

import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { NOW } from "../quota-gate/test-fixtures.ts";
import { CONFIG } from "../review-bots/test-fixtures.ts";
import { fakePullRequests, workTask } from "./test-fixtures.ts";
import { reviewBotsCheck, wrapUpCheck } from "./wait.ts";

const BRANCH = "feature/DOT-9-task-dot-9";

let root: string;
let repository: string;
let worktree: string;

beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "select-gone-"));
    repository = join(root, "repo");
    worktree = join(root, "the worktrees", "task");
});

afterEach(() => {
    rmSync(root, { recursive: true, force: true });
});

// The reason in external-review, then the one in wrap-up. Without `path`, no record names a worktree.
async function told(path?: string): Promise<(string | null | undefined)[]> {
    const task = workTask("linear", "DOT-9");
    const value = { repository, branch: BRANCH, path };
    const deps = {
        locate: () => Promise.resolve({ ok: true, value } as const),
        pullRequests: fakePullRequests([], { found: "gh: offline" }),
    };
    const wait = await reviewBotsCheck({ ...deps, config: CONFIG, apply: false, now: NOW })(task);
    const wrapUp = await wrapUpCheck({ ...deps, bots: CONFIG.bots })(task);
    return [wait?.reasons.join("; "), wrapUp?.detail];
}

const both = (reason: string) => [reason, `waiting for your replies: ${reason}`];

const LAUNCH = "launch the task once with /autonomous:run --apply --task linear:DOT-9";

// `replaced` and `repair` are the steps that only some states need.
const gone = ({ replaced = "", repair = "" } = {}) =>
    both(
        `the repository ${repository} of the branch ${BRANCH}, which the task's latest attempt record names, no longer exists; on the machine with that record, move it back to that path${replaced} if the path is directly under the workspace root, or, with it elsewhere directly under that root, ${repair}${LAUNCH}`,
    );

describe("The reason of a wait whose pull request cannot be found", () => {
    it("nothing at the path of the repository: names it and the branch, and says what to do", async () => {
        expect(await told()).toEqual(gone());
    });

    it("a link there to a folder that is gone: says the same", async () => {
        symlinkSync(join(root, "gone"), repository);

        expect(await told()).toEqual(gone());
    });

    it("a folder left there without its .git: also says that the repository takes its place", async () => {
        mkdirSync(repository);

        expect(await told()).toEqual(gone({ replaced: ", in place of what is left there," }));
    });

    it("the worktree stayed where it was: also gives its repair, before the launch", async () => {
        mkdirSync(worktree, { recursive: true });
        writeFileSync(join(worktree, ".git"), `gitdir: ${repository}/.git/worktrees/task\n`);

        const repair = `run \`git worktree repair '${worktree}'\` in it if you moved it, then `;
        expect(await told(worktree)).toEqual(gone({ repair }));
    });

    it.each([
        ["gone", () => {}],
        ["left without its .git", () => mkdirSync(worktree, { recursive: true })],
    ])("the worktree is %s: leaves its repair to the launch", async (_, leave) => {
        leave();

        expect(await told(worktree)).toEqual(gone());
    });

    it("a path that cannot be read: is not taken for gone", async () => {
        symlinkSync(repository, repository); // every read of it fails with ELOOP

        expect(await told()).toEqual(
            both(`cannot find the pull request of the branch ${BRANCH}: gh: offline`),
        );
    });
});
