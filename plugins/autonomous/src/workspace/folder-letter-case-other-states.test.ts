// More states of a folder that two branches spell with other letter case (spec task-branch): the
// lookup by id, packed refs, and a worktree on the other spelling.

import { chmodSync, existsSync, rmSync, writeFileSync } from "node:fs";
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
const TWIN = "Feature/DOT-9-old-title"; // one ref with BRANCH on a disk that ignores letter case

const dirs = temporaryDirectories("folder-letter-case-more");

afterEach(() => dirs.removeAll());

const setUp = copiedClones(dirs, { name: "repo", branch: BRANCH, change: "add-x" });

const originOf = ({ elsewhere }: Clones) => join(dirname(elsewhere), "origin.git");

let clones: Clones;
let namesMeet: boolean; // whether this disk ignores letter case, as macOS does by default

beforeEach(() => {
    clones = setUp();
    writeFileSync(join(clones.root, "probe"), "");
    namesMeet = existsSync(join(clones.root, "PROBE"));
    if (namesMeet) {
        gitSync(["-C", originOf(clones), "refs", "migrate", "--ref-format=reftable"]);
    }
});

const readTitled = (title: string) =>
    readBranch(isolatedGit, {
        repository: clones.here,
        task: { id: "DOT-9", title },
        recorded: null,
    });

const planned = (plan: object) => ({ ok: true, branch: BRANCH, plan });

const push = (refspec: string) =>
    gitSync(["-C", clones.elsewhere, "push", originOf(clones), refspec]);

const here = (name: string) => commitAt(clones.here, `refs/heads/${name}`);

function pushTwin(file: string): void {
    gitSync(["-C", clones.elsewhere, "checkout", "--detach"]);
    commitFiles(clones.elsewhere, [file]);
    push(`HEAD:refs/heads/${TWIN}`);
}

// GitHub has the twin and not the task's branch, and the refs of origin have the task's folder.
function onlyTheTwinOnGitHub(): void {
    push("main:refs/heads/feature/other");
    gitSync(["-C", clones.here, "fetch", "origin"]);
    push(`:refs/heads/${BRANCH}`);
    pushTwin("src/twin.ts");
}

function worktreeOn(branch: string): string {
    const path = join(dirs.make("worktree"), "task");
    gitSync(["-C", clones.here, "worktree", "add", path, branch]);
    return path;
}

const personBranchFirst = () => gitSync(["-C", clones.here, "branch", "Feature/mine", "main"]);

describe("A task with an edited title", () => {
    it("does not take the branch that GitHub has only in the other folder", async () => {
        onlyTheTwinOnGitHub();

        expect(await readTitled("New title")).toEqual({
            ok: true,
            branch: "feature/DOT-9-new-title",
            plan: { action: "create" },
        });
    });

    it("finds its local branch under the folder of a branch of the person", async () => {
        personBranchFirst();
        takeBranch(clones, BRANCH);

        expect(await readTitled("New title")).toEqual(
            planned({ action: "use", commit: await here(BRANCH) }),
        );
    });

    it("does not take a local branch of the person in the other folder", async () => {
        push(`:refs/heads/${BRANCH}`);
        gitSync(["-C", clones.here, "branch", "Feature/DOT-9-mine", "main"]);

        expect(await readTitled("New title")).toMatchObject({
            branch: "feature/DOT-9-new-title",
            plan: { action: "create" },
        });
    });

    it("finds its branch on GitHub beside a local one of the person", async () => {
        gitSync(["-C", clones.here, "branch", "Feature/DOT-9-mine", "main"]);

        expect(await readTitled("New title")).toMatchObject({
            branch: BRANCH,
            plan: { action: "track" },
        });
    });
});

describe("Packed refs", () => {
    it("an old packed commit of the task's branch does not hide its newest one", async () => {
        takeBranch(clones, BRANCH);
        gitSync(["-C", clones.here, "pack-refs", "--all"]);
        personBranchFirst();
        pushFiles(clones, ["src/more.ts"]);
        gitSync(["-C", clones.here, "fetch", "origin"]);
        const newest = await readGit(clones.here, "rev-parse", `refs/remotes/origin/${BRANCH}`);
        gitSync(["-C", clones.here, "update-ref", `refs/heads/${BRANCH}`, newest]);

        expect(await readTitled("Old title")).toEqual(planned({ action: "use", commit: newest }));
    });

    it("a packed ref of the other branch of GitHub does not make it the task's", async () => {
        push(`:refs/heads/${BRANCH}`);
        gitSync(["-C", clones.here, "fetch", "--prune", "origin"]);
        pushTwin("src/twin.ts");
        gitSync(["-C", clones.here, "fetch", "--prune", "origin"]);
        gitSync(["-C", clones.here, "pack-refs", "--all"]);
        push("main:refs/heads/feature/other");
        gitSync(["-C", clones.here, "fetch", "origin"]);
        pushTwin("src/twin-2.ts");

        expect(await readTitled("Old title")).toEqual(planned({ action: "create" }));
    });
});

describe("A local branch that is not the task's", () => {
    it("is not taken for it when GitHub has a branch of that other name", async () => {
        gitSync(["-C", clones.here, "fetch", "origin"]);
        const asked = await commitAt(clones.here, `refs/remotes/origin/${BRANCH}`);
        pushTwin("src/twin.ts");
        const twin = await commitAt(originOf(clones), `refs/heads/${TWIN}`);
        gitSync(["-C", clones.here, "fetch", originOf(clones), `refs/heads/${TWIN}`]);
        gitSync(["-C", clones.here, "branch", TWIN, twin]);

        expect(await readTitled("Old title")).toEqual(planned({ action: "track", commit: asked }));
    });

    it("is not taken for it when this disk lists that name with a third spelling", async () => {
        gitSync(["-C", clones.here, "branch", "FEATURE/mine", "main"]);
        pushTwin("src/twin.ts");
        gitSync(["-C", clones.here, "fetch", originOf(clones), `refs/heads/${TWIN}`]);
        gitSync(["-C", clones.here, "branch", TWIN, "FETCH_HEAD"]);

        expect(await readTitled("Old title")).toEqual(
            planned({ action: "track", commit: await commitAt(clones.elsewhere, BRANCH) }),
        );
    });

    it("is not taken for it when more than the folder differs", async () => {
        const other = "Feature/dot-9-old-title";
        gitSync(["-C", clones.here, "branch", other, "main"]);
        const own = await here(other);

        const reading = await readTitled("Old title");

        expect(reading).toMatchObject({ ok: true, plan: { action: "track" } });
        expect(await here(other)).toBe(own);
    });
});

describe("A worktree of another branch", () => {
    it("does not stop the task when its directory cannot be read", async () => {
        takeBranch(clones, BRANCH);
        gitSync(["-C", clones.here, "branch", "other", "main"]);
        const path = worktreeOn("other");
        gitSync(["-C", clones.here, "worktree", "lock", path]);
        chmodSync(dirname(path), 0o000);
        try {
            expect(await readTitled("Old title")).toMatchObject({ plan: { action: "use" } });
        } finally {
            chmodSync(dirname(path), 0o700);
        }
    });
});

describe("A worktree on the other spelling of the task's branch", () => {
    // The person made the branch, or switched to it, with the other spelling.
    function onTheTwin(): string {
        gitSync(["-C", clones.here, "fetch", "origin"]);
        gitSync(["-C", clones.here, "branch", TWIN, `origin/${BRANCH}`]);
        return worktreeOn(TWIN);
    }

    it.each([
        ["at GitHub's commit", []],
        ["behind GitHub", ["src/more.ts"]],
    ])("is named in a refusal where both are one branch, %s", async (_where, missing) => {
        const path = onTheTwin();
        if (missing.length > 0) {
            pushFiles(clones, missing);
        }

        const reading = await readTitled("Old title");

        if (!namesMeet) {
            expect(reading).toMatchObject({ ok: true, plan: { action: "track" } });
            return;
        }
        expect(reading).toMatchObject({ ok: false });
        expect(reading).not.toHaveProperty("unreadable");
        const reason = reading.ok ? "" : reading.reason;
        expect(reason).toContain(await readGit(path, "rev-parse", "--show-toplevel"));
        expect(reason).toContain(`run \`git switch ${BRANCH}\` there`);

        gitSync(["-C", path, "switch", BRANCH]);
        expect(await readTitled("Old title")).toMatchObject({ ok: true, branch: BRANCH });
    });

    it("does not stop the task once its directory is gone", async () => {
        rmSync(onTheTwin(), { recursive: true });

        expect(await readTitled("Old title")).toMatchObject({ ok: true, branch: BRANCH });
    });

    describe("beside the task's own worktree", () => {
        beforeEach(() => {
            takeBranch(clones, BRANCH);
            worktreeOn(BRANCH);
            if (!namesMeet) {
                gitSync(["-C", clones.here, "branch", TWIN, "main"]);
            }
            const path = join(dirs.make("other"), "other");
            gitSync(["-C", clones.here, "worktree", "add", "--detach", path]);
            gitSync(["-C", path, "symbolic-ref", "HEAD", `refs/heads/${TWIN}`]);
        });

        it("does not stop the task at GitHub's commit", async () => {
            expect(await readTitled("Old title")).toMatchObject({ plan: { action: "use" } });
        });

        it("stops a fast-forward, which would move it too", async () => {
            pushFiles(clones, ["src/more.ts"]);

            const reading = await readTitled("Old title");

            expect(reading.ok).toBe(!namesMeet);
            const reason = reading.ok ? "" : reading.reason;
            expect(reason).not.toContain("git switch");
            expect(reason.endsWith("; switch it to another branch")).toBe(namesMeet);
        });
    });
});
