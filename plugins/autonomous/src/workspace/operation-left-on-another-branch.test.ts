// A bisect or a rebase of the task's branch left open in a worktree that then moved to another
// branch. Git's fetch still refuses to move the branch, while a worktree can be made for it.

import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { gitSync, isolatedGit, temporaryDirectories } from "../stages/test-fixtures.ts";
import { type BranchReading, readBranch } from "./branch.ts";
import {
    type Clones,
    copiedClones,
    gitWorktrunk,
    pushFiles,
    readGit,
    takeBranch,
} from "./clone-fixtures.ts";
import { worktrunkManager } from "./worktrunk.ts";

const BRANCH = "feature/DOT-9-old-title";

const dirs = temporaryDirectories("operation-left");

afterEach(() => dirs.removeAll());

const setUp = copiedClones(dirs, { name: "repo", branch: BRANCH, change: "add-x" });

type Operation = "bisect" | "rebase";

function start(operation: Operation, worktree: string): void {
    if (operation === "bisect") {
        gitSync(["-C", worktree, "bisect", "start", BRANCH, "main"]);
        return;
    }
    expect(() => {
        gitSync(["-C", worktree, "rebase", "--exec", "false", "main"]);
    }).toThrow();
}

// The branch in a linked worktree that an open `operation` has detached.
async function operating(operation: Operation) {
    const clones = setUp();
    takeBranch(clones, BRANCH);
    const added = join(dirs.make("worktrees"), "operating");
    gitSync(["-C", clones.here, "worktree", "add", added, BRANCH]);
    start(operation, added);
    expect(await readGit(added, "rev-parse", "--abbrev-ref", "HEAD")).toBe("HEAD");
    return { clones, worktree: await readGit(added, "rev-parse", "--show-toplevel") };
}

async function leftOpen(operation: Operation) {
    const made = await operating(operation);
    gitSync(["-C", made.worktree, "checkout", "-b", "other"]);
    return made;
}

function addUnrelatedDetached({ here }: Clones): void {
    const unrelated = join(dirs.make("unrelated"), "detached");
    gitSync(["-C", here, "worktree", "add", "--detach", unrelated, "main"]);
}

const read = ({ here }: Clones) =>
    readBranch(isolatedGit, {
        repository: here,
        task: { id: "DOT-9", title: "Old title" },
        recorded: null,
    });

function prepare({ here }: Clones, reading: BranchReading) {
    if (!reading.ok) {
        throw new Error(reading.reason);
    }
    const manager = worktrunkManager(gitWorktrunk(dirs.make("made")), isolatedGit);
    return manager.prepare(here, BRANCH, reading.plan);
}

const deleteHere = ({ here }: Clones) => {
    gitSync(["-C", here, "update-ref", "-d", `refs/heads/${BRANCH}`]);
};

const LAUNCHABLE: { where: string; action: string; arrange: (clones: Clones) => void }[] = [
    { where: "at GitHub's commit", action: "use", arrange: () => undefined },
    { where: "only on GitHub", action: "track", arrange: deleteHere },
    {
        where: "nowhere",
        action: "create",
        arrange: (clones) => {
            deleteHere(clones);
            gitSync(["-C", clones.elsewhere, "push", "origin", `:refs/heads/${BRANCH}`]);
        },
    },
];

const DETACHED = [
    { others: "no worktree is detached", addOthers: () => undefined },
    { others: "an unrelated worktree is detached", addOthers: addUnrelatedDetached },
];

describe.each(["bisect", "rebase"] as const)("A %s of the branch left open", (operation) => {
    describe.each(DETACHED)("in a worktree now on another branch, and $others", ({ addOthers }) => {
        it("behind GitHub: refused by the worktree's name, or the preparation works", async () => {
            const { clones, worktree } = await leftOpen(operation);
            addOthers(clones);
            pushFiles(clones, ["src/a.ts"]);

            const reading = await read(clones);

            if (reading.ok) {
                expect(await prepare(clones, reading)).toMatchObject({ ok: true });
            } else {
                expect(reading.reason).toContain(worktree);
                expect(reading.reason).toContain(operation);
            }
        });
    });

    it.each(LAUNCHABLE)(
        "in a worktree now on another branch, $where: the launch goes on",
        async ({ action, arrange }) => {
            const { clones } = await leftOpen(operation);
            arrange(clones);

            const reading = await read(clones);

            expect(reading).toMatchObject({ ok: true, plan: { action } });
            expect(await prepare(clones, reading)).toMatchObject({ ok: true });
        },
    );

    it.each([
        { where: "at GitHub's commit", action: "use", files: [] },
        { where: "behind GitHub", action: "fast-forward", files: ["src/a.ts"] },
    ])(
        "is no obstacle while a healthy worktree is on the branch, $where",
        async ({ action, files }) => {
            const { clones } = await leftOpen(operation);
            addUnrelatedDetached(clones);
            const healthy = join(dirs.make("healthy"), "task");
            gitSync(["-C", clones.here, "worktree", "add", healthy, BRANCH]);
            if (files.length > 0) {
                pushFiles(clones, files);
            }

            const reading = await read(clones);

            expect(reading).toMatchObject({ ok: true, plan: { action } });
            expect(await prepare(clones, reading)).toMatchObject({ ok: true });
        },
    );

    it("refuses the branch while its own worktree is detached", async () => {
        const { clones, worktree } = await operating(operation);

        expect(await read(clones)).toMatchObject({
            ok: false,
            reason: expect.stringContaining(worktree) as string,
        });
    });
});
