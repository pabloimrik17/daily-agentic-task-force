// A repository whose Git directory is not `<repository>/.git` (`git clone --separate-git-dir`, a
// submodule): `git worktree list` gives the Git directory as the path of the main worktree.

import { rmSync } from "node:fs";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { gitSync, isolatedGit, temporaryDirectories, tipOf } from "../stages/test-fixtures.ts";
import { applyPlan } from "./apply-plan.ts";
import { type BranchReading, readBranch } from "./branch.ts";
import { type Clones, copiedClones, pushFiles, readGit, takeBranch } from "./clone-fixtures.ts";

const BRANCH = "feature/DOT-9-old-title";

const dirs = temporaryDirectories("separate-git-directory");

afterEach(() => dirs.removeAll());

const setUp = copiedClones(dirs, { name: "repo", branch: BRANCH, change: "add-x" });

type Form = "plain" | "separate" | "submodule";

// `separate` is what `git clone --separate-git-dir` leaves; a submodule also sets `core.worktree`,
// and there wt 0.83.0 finds the main worktree, which it does not in the other.
function cloned(form: Form): Clones {
    const clones = setUp();
    const { here } = clones;
    takeBranch(clones, BRANCH);
    if (form !== "plain") {
        const gitDir = join(dirs.make("git-directory"), "repo.git");
        gitSync(["init", `--separate-git-dir=${gitDir}`, here]);
    }
    if (form === "submodule") {
        gitSync(["-C", here, "config", "core.worktree", here]);
    }
    return clones;
}

function onBranch(form: Form): Clones {
    const clones = cloned(form);
    gitSync(["-C", clones.here, "checkout", BRANCH]);
    return clones;
}

const read = ({ here }: Clones) =>
    readBranch(isolatedGit, {
        repository: here,
        task: { id: "DOT-9", title: "Old title" },
        recorded: null,
    });

const reasonOf = (reading: BranchReading) => (reading.ok ? "" : reading.reason);

// The plan brings the main worktree, its files included, to GitHub's commit.
async function expectApplies({ here, elsewhere }: Clones, reading: BranchReading): Promise<void> {
    if (!reading.ok) {
        throw new Error(reading.reason);
    }
    expect(await applyPlan(isolatedGit, here, BRANCH, reading.plan)).toMatchObject({ ok: true });
    expect(await readGit(here, "rev-parse", "HEAD")).toBe(tipOf(elsewhere, BRANCH));
    expect(await readGit(here, "status", "--porcelain")).toBe("");
}

const STATES = [
    { state: "at GitHub's commit", files: [] },
    { state: "behind GitHub", files: ["src/a.ts"] },
];

const pushed = (clones: Clones, files: readonly string[]) => {
    if (files.length > 0) {
        pushFiles(clones, files);
    }
    return clones;
};

describe("Task's branch in the main worktree", () => {
    it.each(STATES)("of a submodule, $state: the launch goes on", async ({ files }) => {
        const clones = pushed(onBranch("submodule"), files);

        await expectApplies(clones, await read(clones));
    });

    it.each(STATES)(
        "of a clone with a separate Git directory, $state: it is not called gone",
        async ({ files }) => {
            const clones = pushed(onBranch("separate"), files);

            const reading = await read(clones);

            expect(reasonOf(reading)).not.toMatch(/ gone|git worktree prune/);
            if (reading.ok) {
                await expectApplies(clones, reading);
            }
        },
    );

    it("of a clone with a separate Git directory, in a rebase: the reason is the rebase", async () => {
        const clones = onBranch("separate");
        expect(() => {
            gitSync(["-C", clones.here, "rebase", "--exec", "false", "main"]);
        }).toThrow();

        expect(reasonOf(await read(clones))).toContain("rebase");
    });

    it.each(STATES)("of a plain clone, $state: the launch goes on", async ({ files }) => {
        const clones = pushed(onBranch("plain"), files);

        await expectApplies(clones, await read(clones));
    });
});

describe("Task's branch in a linked worktree of a clone with a separate Git directory", () => {
    function linked() {
        const clones = cloned("separate");
        const worktree = join(dirs.make("worktrees"), "task");
        gitSync(["-C", clones.here, "worktree", "add", worktree, BRANCH]);
        return { clones, worktree };
    }

    it("a healthy one is used", async () => {
        const { clones } = linked();

        expect(await read(clones)).toMatchObject({ plan: { action: "use" } });
    });

    it("one that was deleted is still refused as gone", async () => {
        const { clones, worktree } = linked();
        rmSync(worktree, { recursive: true });

        expect(reasonOf(await read(clones))).toContain("git worktree prune");
    });
});
