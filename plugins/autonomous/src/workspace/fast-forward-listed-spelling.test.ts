// What a fast-forward must not move (spec task-branch, "Preparation ends at the expected commit") on a
// disk that ignores letter case, when Git lists the branch under the folder of a person's branch.

import { existsSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";

import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";

import { gitSync, isolatedGit, temporaryDirectories, tipOf } from "../stages/test-fixtures.ts";
import { readBranch } from "./branch.ts";
import {
    type Clones,
    commitFiles,
    copiedClones,
    gitWorktrunk,
    pushFiles,
    takeBranch,
} from "./clone-fixtures.ts";
import { worktrunkManager } from "./worktrunk.ts";

const BRANCH = "feature/DOT-9-old-title";
const LISTED = "Feature/DOT-9-old-title";
const THIRD = "FEATURE/DOT-9-old-title";
const OTHER_LAST_PART = "feature/DOT-9-Old-Title";

const dirs = temporaryDirectories("listed-spelling");
const probe = temporaryDirectories("probe");

afterAll(() => probe.removeAll());
afterEach(() => dirs.removeAll());

const ignoresCase = existsSync(probe.make("CASE").replace("CASE", "case"));

const setUp = copiedClones(dirs, { name: "repo", branch: BRANCH, change: "add-x" });

let clones: Clones;

const git = (...args: string[]) => gitSync(["-C", clones.here, ...args]);

const tip = (branch = BRANCH) => tipOf(clones.here, branch);

const onGitHub = () => tipOf(clones.elsewhere, BRANCH);

// The error of the launch, empty when it goes on. `between` runs after the reading.
async function launch(between: () => void = () => undefined): Promise<string> {
    const repository = clones.here;
    const task = { id: "DOT-9", title: "Old title" };
    const reading = await readBranch(isolatedGit, { repository, task, recorded: null });
    expect(reading).toMatchObject({ plan: { action: "fast-forward", worktree: null } });
    if (!reading.ok) {
        throw new Error(reading.reason);
    }
    between();
    const manager = worktrunkManager(gitWorktrunk(dirs.make("worktrees")), isolatedGit);
    const prepared = await manager.prepare(repository, reading.branch, reading.plan);
    return prepared.ok ? "" : prepared.error;
}

function addWorktree(branch: string): string {
    const path = join(dirs.make("held"), "worktree");
    git("worktree", "add", path, branch);
    return path;
}

function addCommit(): void {
    const path = addWorktree(BRANCH);
    commitFiles(path, ["src/added.ts"]);
    git("worktree", "remove", path);
}

beforeEach(() => {
    clones = setUp();
});

describe.runIf(ignoresCase)(
    "A branch listed only in the folder of the person's, behind GitHub",
    () => {
        beforeEach(() => {
            git("branch", "Feature/mine", "main");
            takeBranch(clones, BRANCH);
            pushFiles(clones, ["src/new.ts"]);
        });

        it("is moved to GitHub's commit", async () => {
            expect(await launch()).toBe("");
            expect(tip()).toBe(onGitHub());
        });

        it("is moved without the remote of a submodule, which Git is set to fetch too", async () => {
            const library = dirs.make("library");
            gitSync(["-C", library, "init"]);
            commitFiles(library, ["lib.ts"]);
            git("-c", "protocol.file.allow=always", "submodule", "add", library, "lib");
            git("config", "fetch.recurseSubmodules", "true");
            rmSync(library, { recursive: true });

            expect(await launch()).toBe("");
            expect(tip()).toBe(onGitHub());
        });

        it("keeps a commit added after the reading, and the launch fails", async () => {
            const error = await launch(addCommit);

            const added = tip();
            expect(added).not.toBe(onGitHub());
            expect(error).toContain(
                `fast-forwarding the branch ${BRANCH}, now at ${added}, to ${onGitHub()}: `,
            );
        });

        it.each([BRANCH, LISTED])("stays under a worktree added since on %s", async (branch) => {
            const read = tip();

            expect(await launch(() => addWorktree(branch))).toContain(`refs/heads/${branch}'`);
            expect(tip()).toBe(read);
        });
    },
);

describe.runIf(ignoresCase)("A branch packed in the folder of the person's", () => {
    it("is not created over a branch whose last part is spelled differently", async () => {
        git("branch", "Feature/mine", "main");
        takeBranch(clones, BRANCH);
        pushFiles(clones, ["src/new.ts"]);
        git("pack-refs", "--all");
        git("update-ref", `refs/heads/${OTHER_LAST_PART}`, "main");

        expect(await launch()).toContain("lists it at another commit");
        expect(tip(OTHER_LAST_PART)).toBe(tip("main"));
    });
});

describe.runIf(ignoresCase)("A packed branch, behind GitHub", () => {
    beforeEach(() => {
        takeBranch(clones, BRANCH);
        pushFiles(clones, ["src/new.ts"]);
    });

    // A reset made the newest commit here, but the refs are the same when a person made the other
    // spelling, and then the session would start without a commit that was never pushed.
    it("is not moved past a packed commit that GitHub lacks", async () => {
        const pushed = tip()!;
        addCommit();
        git("pack-refs", "--all");
        git("branch", "Feature/mine", "main");
        git("update-ref", `refs/heads/${BRANCH}`, `${pushed}~1`);
        const older = tip();

        expect(await launch()).toContain("fast-forwarding the branch");
        expect(tip()).toBe(older);
    });

    // Three spellings: one packed at `third`, an old packed commit of the branch, and its newest one.
    function besideThird(third: string): void {
        const newest = tip()!;
        git("update-ref", "-d", `refs/heads/${BRANCH}`);
        git("update-ref", `refs/heads/${THIRD}`, third);
        git("pack-refs", "--all");
        git("update-ref", `refs/heads/${BRANCH}`, `${newest}~1`);
        git("pack-refs", "--all");
        git("branch", "Feature/mine", "main");
        git("update-ref", `refs/heads/${BRANCH}`, newest);
    }

    it.each([
        { held: LISTED, third: "the same commit", back: 0 },
        { held: THIRD, third: "an older commit", back: 1 },
    ])(
        "stays under a worktree on $held, with a third spelling at $third",
        async ({ held, back }) => {
            const read = tip()!;
            besideThird(`${read}~${back}`);

            expect(await launch(() => addWorktree(held))).toContain(`refs/heads/${held}'`);
            expect(tip()).toBe(read);
        },
    );

    it("is moved beside a third spelling whose packed commit has diverged", async () => {
        const read = tip()!;
        addCommit();
        const diverged = tip()!;
        git("update-ref", `refs/heads/${BRANCH}`, read);
        besideThird(diverged);

        expect(await launch()).toBe("");
        expect(tip()).toBe(onGitHub());
    });

    // Here the packed commit is the branch's own, and Git resolves its name to the other one's.
    function hideBy(other: string): void {
        git("pack-refs", "--all");
        git("branch", "Feature/mine", "main");
        git("update-ref", `refs/heads/${other}`, "main");
    }

    it("does not move the other branch of GitHub that hides it", async () => {
        const origin = join(dirname(clones.elsewhere), "origin.git");
        gitSync(["-C", origin, "refs", "migrate", "--ref-format=reftable"]);
        gitSync(["-C", clones.elsewhere, "push", origin, `main:refs/heads/${LISTED}`]);
        // Packed beside the other branch's, this one would fail the fetch of the reading.
        git("update-ref", "-d", `refs/remotes/origin/${BRANCH}`);
        hideBy(LISTED);

        expect(await launch()).toContain("fast-forwarding the branch");
        expect(tip(LISTED)).toBe(tip("main"));
    });

    it("does not move a branch whose last part is spelled differently and hides it", async () => {
        hideBy(OTHER_LAST_PART);

        expect(await launch()).toContain("fast-forwarding the branch");
        expect(tip(OTHER_LAST_PART)).toBe(tip("main"));
    });
});
