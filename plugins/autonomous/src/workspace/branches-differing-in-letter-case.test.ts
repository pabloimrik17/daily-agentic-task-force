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
    readGit,
    takeBranch,
} from "./clone-fixtures.ts";

const BRANCH = "feature/DOT-9-old-title";
const TWIN = "feature/dot-9-old-title"; // another branch for GitHub, the same file on some disks

const dirs = temporaryDirectories("letter-case");

afterEach(() => dirs.removeAll());

const setUp = copiedClones(dirs, { name: "repo", branch: BRANCH, change: "add-x" });

// A disk that ignores letter case, as macOS has by default. On any other disk each name has its own
// file: the same tests run there, and hold because the names never meet.
function ignoresLetterCase(directory: string): boolean {
    writeFileSync(join(directory, "probe"), "");
    return existsSync(join(directory, "PROBE"));
}

const originOf = ({ elsewhere }: Clones) => join(dirname(elsewhere), "origin.git");

let clones: Clones;

beforeEach(async () => {
    clones = setUp();
    if (ignoresLetterCase(clones.root)) {
        // GitHub holds both names on any disk, which a bare repository here does only in this format.
        gitSync(["-C", originOf(clones), "refs", "migrate", "--ref-format=reftable"]);
        expect(await readGit(clones.here, "rev-parse", "--show-ref-format")).toBe("files");
    }
});

const fetchHere = () => gitSync(["-C", clones.here, "fetch", "origin"]);

// Pushed by path, so that `elsewhere` keeps no remote-tracking ref of it.
const push = (commit: string, name: string) =>
    gitSync(["-C", clones.elsewhere, "push", originOf(clones), `${commit}:refs/heads/${name}`]);

const onGitHub = (name: string) => commitAt(originOf(clones), `refs/heads/${name}`);

const reading = () =>
    readBranch(isolatedGit, {
        repository: clones.here,
        task: { id: "DOT-9", title: "Old title" },
        recorded: null,
    });

describe("A branch of GitHub whose name differs from the task's only in letter case", () => {
    // One commit further on than the task's branch, so that taking it for the task's would look
    // like a fast-forward.
    async function pushTwin(): Promise<string> {
        const own = await onGitHub(BRANCH);
        gitSync(["-C", clones.elsewhere, "checkout", "--detach"]);
        commitFiles(clones.elsewhere, ["src/twin.ts"]);
        push("HEAD", TWIN);
        expect(await onGitHub(BRANCH)).toBe(own);
        expect(await onGitHub(TWIN)).not.toBe(own);
        return own;
    }

    it("does not move a local branch that is at GitHub's commit", async () => {
        takeBranch(clones, BRANCH);
        const own = await pushTwin();

        expect(await reading()).toEqual({
            ok: true,
            branch: BRANCH,
            plan: { action: "use", commit: own },
        });
    });

    it("is not where the task's branch is created from", async () => {
        fetchHere();
        const own = await pushTwin();

        expect(await reading()).toEqual({
            ok: true,
            branch: BRANCH,
            plan: { action: "track", commit: own },
        });
    });
});

describe("Another branch of GitHub whose folder differs from the task's only in letter case", () => {
    it("does not hide the task's branch, which would then start at the default branch", async () => {
        push("main", "Feature/other");
        gitSync(["-C", clones.here, "fetch", "origin", "+refs/heads/F*:refs/remotes/origin/F*"]);

        expect(await reading()).toEqual({
            ok: true,
            branch: BRANCH,
            plan: { action: "track", commit: await onGitHub(BRANCH) },
        });
    });
});
