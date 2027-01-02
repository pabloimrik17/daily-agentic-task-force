// A fast-forward of a branch that also has an old packed ref (spec task-branch). On a disk that
// ignores letter case, a branch of the person in `Feature/` makes Git list both: the packed commit
// under `feature/`, and the newer one in the folder of the person's branch.

import { existsSync } from "node:fs";

import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";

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

const dirs = temporaryDirectories("old-packed-ref");
const probe = temporaryDirectories("probe");

afterAll(() => probe.removeAll());
afterEach(() => dirs.removeAll());

const ignoresCase = existsSync(probe.make("CASE").replace("CASE", "case"));

const setUp = copiedClones(dirs, { name: "repo", branch: BRANCH, change: "add-x" });

let clones: Clones;
let worktrees: string;

const git = (...args: string[]) => gitSync(["-C", clones.here, ...args]);

// The packed ref of the task's branch stays at the commit before `src/second.ts`.
function moveOnFromPackedRef(): void {
    pushFiles(clones, ["src/second.ts"]);
    git("fetch", "origin");
    git("update-ref", `refs/heads/${BRANCH}`, `refs/remotes/origin/${BRANCH}`);
}

beforeEach(() => {
    clones = setUp();
    worktrees = dirs.make("worktrees");
    takeBranch(clones, BRANCH);
    git("pack-refs", "--all");
});

const onGitHub = () => commitAt(clones.elsewhere, BRANCH);

const launch = async (): Promise<string> => {
    const task = { id: "DOT-9", title: "Old title" };
    const reading = await readBranch(isolatedGit, {
        repository: clones.here,
        task,
        recorded: null,
    });
    if (!reading.ok) {
        return `${reading.unreadable === true ? "unreadable" : "refused"}: ${reading.reason}`;
    }
    const manager = worktrunkManager(gitWorktrunk(worktrees), isolatedGit);
    const prepared = await manager.prepare(clones.here, reading.branch, reading.plan);
    return prepared.ok
        ? `launched on ${reading.branch} at ${await commitAt(prepared.value.path, "HEAD")}`
        : `failed: ${prepared.error}`;
};

describe("A branch with an old packed ref, launched with no worktree", () => {
    it("is fast-forwarded to GitHub's commit", async () => {
        moveOnFromPackedRef();
        pushFiles(clones, ["src/third.ts"]);

        expect(await launch()).toBe(`launched on ${BRANCH} at ${await onGitHub()}`);
    });

    describe.runIf(ignoresCase)("beside a branch of the person in the other folder", () => {
        beforeEach(() => {
            git("branch", "Feature/mine", "main");
            moveOnFromPackedRef();
        });

        it("is used at GitHub's commit", async () => {
            expect(await launch()).toBe(`launched on ${BRANCH} at ${await onGitHub()}`);
        });

        it("is fast-forwarded to GitHub's commit when it is behind", async () => {
            pushFiles(clones, ["src/third.ts"]);

            expect(await launch()).toBe(`launched on ${BRANCH} at ${await onGitHub()}`);
        });
    });
});
