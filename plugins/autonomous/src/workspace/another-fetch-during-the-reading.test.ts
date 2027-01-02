// Another program runs `git fetch origin main` in the clone just after the fetch of a reading, and so
// overwrites FETCH_HEAD, which had the names as GitHub gave them (spec task-branch).

import { existsSync } from "node:fs";
import { dirname, join } from "node:path";

import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";

import type { Exec } from "../exec.ts";
import { gitSync, isolatedGit, temporaryDirectories } from "../stages/test-fixtures.ts";
import { readBranch } from "./branch.ts";
import {
    type Clones,
    commitAt,
    commitFiles,
    copiedClones,
    gitWorktrunk,
    takeBranch,
} from "./clone-fixtures.ts";
import { worktrunkManager } from "./worktrunk.ts";

const BRANCH = "feature/DOT-9-old-title";

const dirs = temporaryDirectories("another-fetch");
const probe = temporaryDirectories("probe");

afterAll(() => probe.removeAll());
afterEach(() => dirs.removeAll());

const ignoresCase = existsSync(probe.make("CASE").replace("CASE", "case"));

const setUp = copiedClones(dirs, { name: "repo", branch: BRANCH, change: "add-x" });

let clones: Clones;
let fetches: number; // of the other program

const originOf = ({ elsewhere }: Clones) => join(dirname(elsewhere), "origin.git");

beforeEach(() => {
    clones = setUp();
    fetches = 0;
});

const interrupted: Exec = async (args, input) => {
    const run = await isolatedGit(args, input);
    if (run.ok && args.includes("fetch") && args.includes("origin")) {
        gitSync(["-C", clones.here, "fetch", "origin", "main"]);
        fetches += 1;
    }
    return run;
};

async function launch(git: Exec): Promise<string> {
    const task = { id: "DOT-9", title: "Old title" };
    const reading = await readBranch(git, { repository: clones.here, task, recorded: null });
    if (!reading.ok) {
        return "not launched";
    }
    const manager = worktrunkManager(gitWorktrunk(dirs.make("worktrees")), git);
    const prepared = await manager.prepare(clones.here, reading.branch, reading.plan);
    return prepared.ok
        ? `launched on ${reading.branch} at ${await commitAt(prepared.value.path, "HEAD")}`
        : `failed: ${prepared.error}`;
}

const launchedAtGitHubs = async () =>
    `launched on ${BRANCH} at ${await commitAt(originOf(clones), `refs/heads/${BRANCH}`)}`;

const STATES: [string, () => void][] = [
    ["only on GitHub", () => gitSync(["-C", clones.here, "fetch", "origin"])],
    ["here at GitHub's commit", () => takeBranch(clones, BRANCH)],
];

describe("Another fetch between the fetch of a reading and its look at FETCH_HEAD", () => {
    it.each(STATES)("does not stop the launch of a branch %s", async (_, held) => {
        held();

        expect(await launch(interrupted)).toBe(await launchedAtGitHubs());
        expect(fetches).toBeGreaterThan(0);
    });

    describe.runIf(ignoresCase).each([
        ["its last part", "feature/dot-9-old-title"],
        ["its folder", "Feature/DOT-9-old-title"],
    ])("with a branch on GitHub that differs only in the letter case of %s", (_, twin) => {
        // One commit further on than the task's branch, so taking it would look like a fast-forward.
        beforeEach(() => {
            gitSync(["-C", originOf(clones), "refs", "migrate", "--ref-format=reftable"]);
        });

        function pushTwin(): void {
            gitSync(["-C", clones.elsewhere, "checkout", "--detach"]);
            commitFiles(clones.elsewhere, ["src/twin.ts"]);
            const refspec = `HEAD:refs/heads/${twin}`;
            gitSync(["-C", clones.elsewhere, "push", originOf(clones), refspec]);
        }

        it.each(STATES)("does not launch a branch %s at that other one", async (_state, held) => {
            held();
            pushTwin();

            const outcome = await launch(interrupted);

            const other = await commitAt(originOf(clones), `refs/heads/${twin}`);
            expect(outcome).not.toContain(other);
            expect([await launchedAtGitHubs(), "not launched"]).toContain(outcome);
            expect(fetches).toBeGreaterThan(0);
        });

        it.each(STATES)("launches a branch %s when nothing else fetches", async (_state, held) => {
            held();
            pushTwin();

            expect(await launch(isolatedGit)).toBe(await launchedAtGitHubs());
        });
    });
});
