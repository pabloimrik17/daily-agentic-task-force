import { existsSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { gitSync, isolatedGit, temporaryDirectories } from "../stages/test-fixtures.ts";
import { readBranch } from "./branch.ts";
import {
    type Clones,
    commitAt,
    commitFiles,
    copiedClones,
    pushFiles,
    readGit,
    takeBranch,
} from "./clone-fixtures.ts";

const BRANCH = "feature/DOT-9-old-title";
const TWIN = "Feature/DOT-9-old-title"; // another branch for Git, in the same folder on some disks

const dirs = temporaryDirectories("folder-letter-case");

afterEach(() => dirs.removeAll());

const setUp = copiedClones(dirs, { name: "repo", branch: BRANCH, change: "add-x" });

// A disk that ignores letter case, as macOS has by default. On any other disk each folder is its
// own: the same tests run there, and hold because the names never meet.
function ignoresLetterCase(directory: string): boolean {
    writeFileSync(join(directory, "probe"), "");
    return existsSync(join(directory, "PROBE"));
}

const originOf = ({ elsewhere }: Clones) => join(dirname(elsewhere), "origin.git");

const namesApart = (repository: string) =>
    gitSync(["-C", repository, "refs", "migrate", "--ref-format=reftable"]);

let clones: Clones;
let namesMeet: boolean;

beforeEach(async () => {
    clones = setUp();
    namesMeet = ignoresLetterCase(clones.root);
    if (namesMeet) {
        // GitHub holds both names on any disk, which a bare repository here does only in this format.
        namesApart(originOf(clones));
        expect(await readGit(clones.here, "rev-parse", "--show-ref-format")).toBe("files");
    }
});

const reading = () =>
    readBranch(isolatedGit, {
        repository: clones.here,
        task: { id: "DOT-9", title: "Old title" },
        recorded: null,
    });

const planned = (plan: object) => ({ ok: true, branch: BRANCH, plan });

// Pushed by path, so that `elsewhere` keeps no remote-tracking ref of it.
const push = (refspec: string) =>
    gitSync(["-C", clones.elsewhere, "push", originOf(clones), refspec]);

const onGitHub = (name: string) => commitAt(originOf(clones), `refs/heads/${name}`);

const here = (name: string) => commitAt(clones.here, `refs/heads/${name}`);

// GitHub loses the task's branch and has the twin, one commit further on, so that taking it for the
// task's would look like a fast-forward. `feature/other` keeps the folder of origin's refs.
async function onlyTheTwinOnGitHub(): Promise<void> {
    push("main:refs/heads/feature/other");
    gitSync(["-C", clones.here, "fetch", "origin"]);
    gitSync(["-C", clones.elsewhere, "checkout", "--detach"]);
    commitFiles(clones.elsewhere, ["src/twin.ts"]);
    push(`HEAD:refs/heads/${TWIN}`);
    push(`:refs/heads/${BRANCH}`);
    const names = await readGit(originOf(clones), "for-each-ref", "--format=%(refname:short)");
    expect(names.split("\n").toSorted()).toEqual([TWIN, "feature/other", "main"].toSorted());
}

describe("A branch that GitHub has only with other letter case in its folder", () => {
    it("does not move the task's local branch, which is then only on this machine", async () => {
        takeBranch(clones, BRANCH);
        const own = await here(BRANCH);
        await onlyTheTwinOnGitHub();

        expect(await reading()).toEqual(planned({ action: "use", commit: own }));
    });

    it("is not where the task's branch is created from", async () => {
        await onlyTheTwinOnGitHub();

        expect(await reading()).toEqual(planned({ action: "create" }));
    });
});

describe("A local branch of the person whose folder differs from the task's only in letter case", () => {
    beforeEach(() => {
        gitSync(["-C", clones.here, "branch", "Feature/mine", "main"]);
        takeBranch(clones, BRANCH);
    });

    async function addWorktree(): Promise<string> {
        const path = join(dirs.make("worktree"), "task");
        gitSync(["-C", clones.here, "worktree", "add", path, BRANCH]);
        return readGit(path, "rev-parse", "--show-toplevel");
    }

    const noWorktree = () => Promise.resolve(null);

    describe.each([
        ["with no worktree", noWorktree],
        ["in its worktree", addWorktree],
    ])("the task's local branch, %s", (_, held) => {
        it("is used as it is at GitHub's commit", async () => {
            await held();

            const commit = await onGitHub(BRANCH);
            expect(await reading()).toEqual(planned({ action: "use", commit }));
        });

        it("is fast-forwarded when it is behind GitHub", async () => {
            const worktree = await held();
            pushFiles(clones, ["src/more.ts"]);

            const commit = await onGitHub(BRANCH);
            expect(await reading()).toEqual(
                planned({ action: "fast-forward", commit, by: 1, worktree }),
            );
        });
    });
});

describe("A clone that keeps the two names apart", () => {
    beforeEach(() => {
        if (namesMeet) {
            namesApart(clones.here);
        }
    });

    it("the local twin is not taken for the task's branch, which is only on GitHub", async () => {
        gitSync(["-C", clones.here, "branch", TWIN, "main"]);

        const commit = await onGitHub(BRANCH);
        expect(await reading()).toEqual(planned({ action: "track", commit }));
    });

    it("the task's local branch is compared with GitHub, not the local twin beside it", async () => {
        takeBranch(clones, BRANCH);
        pushFiles(clones, ["src/more.ts"]);
        gitSync(["-C", clones.here, "fetch", "origin"]);
        const commit = await onGitHub(BRANCH);
        gitSync(["-C", clones.here, "branch", TWIN, commit]);

        expect(await here(BRANCH)).not.toBe(commit);
        expect(await reading()).toEqual(
            planned({ action: "fast-forward", commit, by: 1, worktree: null }),
        );
    });

    it("the twin on GitHub is not taken for the task's branch", async () => {
        takeBranch(clones, BRANCH);
        const own = await here(BRANCH);
        await onlyTheTwinOnGitHub();

        expect(await reading()).toEqual(planned({ action: "use", commit: own }));
    });
});
