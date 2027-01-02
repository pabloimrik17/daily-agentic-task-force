// Workspace preparation over real clones, with only `wt` faked (spec task-branch, "Preparation ends
// at the expected commit").

import {
    appendFileSync,
    existsSync,
    mkdirSync,
    readFileSync,
    realpathSync,
    rmSync,
    writeFileSync,
} from "node:fs";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import type { Exec } from "../exec.ts";
import { gitSync, isolatedGit, temporaryDirectories, tipOf } from "../stages/test-fixtures.ts";
import { type BranchPlan, readBranch } from "./branch.ts";
import {
    type Clones,
    commitAt,
    commitFiles,
    copiedClones,
    gitWorktrunk,
    pushFiles,
    readGit,
    takeBranch,
} from "./clone-fixtures.ts";
import { worktrunkManager } from "./worktrunk.ts";

const BRANCH = "feature/DOT-9-old-title";

const dirs = temporaryDirectories("apply-plan");

afterEach(() => dirs.removeAll());

const setUp = copiedClones(dirs, { name: "repo", branch: BRANCH, change: "add-x" });

async function planOf({ here }: Clones): Promise<BranchPlan> {
    const task = { id: "DOT-9", title: "Old title" };
    const reading = await readBranch(isolatedGit, { repository: here, task, recorded: null });
    if (!reading.ok) {
        throw new Error(reading.reason);
    }
    return reading.plan;
}

function preparing({ here }: Clones, plan: BranchPlan, git: Exec = isolatedGit, wt?: Exec) {
    const switches: string[][] = [];
    const tool = wt ?? gitWorktrunk(dirs.make("worktrees"));
    const manager = worktrunkManager((args) => {
        switches.push(args.slice(3));
        return tool(args);
    }, git);
    return { switches, prepared: manager.prepare(here, BRANCH, plan) };
}

const errorOf = (prepared: { ok: true } | { ok: false; error: string }) =>
    prepared.ok ? "" : prepared.error;

function worktreeOf({ here }: Clones): string {
    const path = join(dirs.make("held"), "worktree");
    gitSync(["-C", here, "worktree", "add", path, BRANCH]);
    return realpathSync(path); // as Git names it
}

const upstreamOf = ({ here }: Clones) =>
    readGit(here, "config", "--get-regexp", `^branch[.]${BRANCH}[.]`);

const UPSTREAM = [
    `branch.${BRANCH}.remote origin`,
    `branch.${BRANCH}.merge refs/heads/${BRANCH}`,
].join("\n");

// The branch here, one commit behind GitHub, which gained `src/new.ts`.
function behind(): Clones {
    const clones = setUp();
    takeBranch(clones, BRANCH);
    pushFiles(clones, ["src/new.ts"]);
    return clones;
}

const SWITCH = [BRANCH, "--no-cd", "--format=json"];

describe("Preparation does what the reading decided", () => {
    it("Create: the branch starts at the default branch, the only plan that passes --create", async () => {
        const clones = setUp();
        gitSync(["-C", clones.elsewhere, "push", "origin", `:refs/heads/${BRANCH}`]);
        const plan = await planOf(clones);
        const { switches, prepared } = preparing(clones, plan);

        expect(plan).toEqual({ action: "create" });
        expect(await prepared).toMatchObject({ ok: true, value: { created: true } });
        expect(switches).toEqual([["--create", ...SWITCH]]);
        expect(tipOf(clones.here, BRANCH)).toBe(await commitAt(clones.here, "main"));
    });

    it("Track: the local branch is created at GitHub's commit, with its upstream", async () => {
        const clones = setUp();
        const plan = await planOf(clones);
        const { switches, prepared } = preparing(clones, plan);

        expect(plan).toMatchObject({ action: "track" });
        expect(await prepared).toMatchObject({ ok: true, value: { created: true } });
        expect(switches).toEqual([SWITCH]);
        expect(tipOf(clones.here, BRANCH)).toBe(tipOf(clones.elsewhere, BRANCH));
        expect(await upstreamOf(clones)).toBe(UPSTREAM);
    });

    it("Track in a single-branch clone: created with its upstream too", async () => {
        const clones = setUp();
        const origin = await readGit(clones.here, "remote", "get-url", "origin");
        rmSync(clones.here, { recursive: true });
        gitSync(["clone", "--single-branch", "--branch", "main", origin, clones.here]);

        const { prepared } = preparing(clones, await planOf(clones));

        expect(errorOf(await prepared)).toBe("");
        expect(tipOf(clones.here, BRANCH)).toBe(tipOf(clones.elsewhere, BRANCH));
        expect(await upstreamOf(clones)).toBe(UPSTREAM);
    });

    it("Use: the local branch stays where it is, ahead of GitHub", async () => {
        const clones = setUp();
        takeBranch(clones, BRANCH);
        const path = worktreeOf(clones);
        commitFiles(path, ["src/here.ts"]);
        const tip = tipOf(clones.here, BRANCH);
        const plan = await planOf(clones);
        const { switches, prepared } = preparing(clones, plan);

        expect(plan).toEqual({ action: "use", commit: tip });
        expect(await prepared).toMatchObject({ ok: true, value: { created: false } });
        expect(switches).toEqual([SWITCH]);
        expect(await commitAt(path, "HEAD")).toBe(tip);
    });

    it("Fast-forward, held by a worktree: the worktree moves to GitHub's commit", async () => {
        const clones = behind();
        const path = worktreeOf(clones);
        const plan = await planOf(clones);
        const { switches, prepared } = preparing(clones, plan);

        expect(plan).toMatchObject({ action: "fast-forward", by: 1 });
        expect(await prepared).toMatchObject({ ok: true, value: { created: false } });
        expect(switches).toEqual([SWITCH]);
        expect(await commitAt(path, "HEAD")).toBe(tipOf(clones.elsewhere, BRANCH));
        expect(existsSync(join(path, "src", "new.ts"))).toBe(true);
    });

    it("Fast-forward, not held: the branch is at GitHub's commit before wt makes the worktree", async () => {
        const clones = behind();
        const plan = await planOf(clones);
        const wt = gitWorktrunk(dirs.make("worktrees"));
        const seen: (string | null)[] = [];
        const { switches, prepared } = preparing(clones, plan, isolatedGit, (args) => {
            seen.push(tipOf(clones.here, BRANCH));
            return wt(args);
        });

        expect(plan).toMatchObject({ action: "fast-forward", worktree: null });
        expect(await prepared).toMatchObject({ ok: true, value: { created: true } });
        expect(switches).toEqual([SWITCH]);
        expect(seen).toEqual([tipOf(clones.elsewhere, BRANCH)]);
    });

    it("goes to the commit that was read when origin's ref moved since", async () => {
        const clones = behind();
        const read = tipOf(clones.elsewhere, BRANCH);
        const plan = await planOf(clones);
        pushFiles(clones, ["src/later.ts"]);
        gitSync(["-C", clones.here, "fetch", "origin"]);

        const { prepared } = preparing(clones, plan);

        expect(errorOf(await prepared)).toBe("");
        expect(tipOf(clones.here, BRANCH)).toBe(read);
    });
});

describe("Preparation ends at the expected commit", () => {
    it("Branch moved after the reading: fails with both commits, and the added commit is kept", async () => {
        const clones = setUp();
        takeBranch(clones, BRANCH);
        const path = worktreeOf(clones);
        const plan = await planOf(clones);
        const read = tipOf(clones.here, BRANCH);
        commitFiles(path, ["src/later.ts"]);
        const added = tipOf(clones.here, BRANCH);

        const { prepared } = preparing(clones, plan);

        expect(errorOf(await prepared)).toBe(
            `the branch ${BRANCH} is at ${added} in ${path}, not at the expected ${read}: it moved after it was read`,
        );
        expect(tipOf(clones.here, BRANCH)).toBe(added);
    });

    it.each(["held by a worktree", "not held"])(
        "Branch that diverged after the reading, %s: fails with both commits, and nothing moves",
        async (where) => {
            const clones = behind();
            gitSync(["-C", clones.here, "config", "fetch.prune", "true"]);
            const path = worktreeOf(clones);
            const held = where === "held by a worktree";
            const plan = await planOf(clones);
            commitFiles(path, ["src/later.ts"]);
            const added = tipOf(clones.here, BRANCH);
            if (!held) {
                gitSync(["-C", clones.here, "worktree", "remove", path]);
            }
            const given = held ? plan : { ...plan, worktree: null };

            const { switches, prepared } = preparing(clones, given);

            expect(errorOf(await prepared)).toContain(
                `fast-forwarding the branch ${BRANCH}, now at ${added}, to ${tipOf(clones.elsewhere, BRANCH)}: `,
            );
            expect(switches).toEqual([]);
            expect(tipOf(clones.here, BRANCH)).toBe(added);
        },
    );

    it("Branch that diverged after the reading, with fetch.showForcedUpdates false: nothing moves", async () => {
        const clones = behind();
        gitSync(["-C", clones.here, "config", "fetch.showForcedUpdates", "false"]);
        const plan = await planOf(clones);
        const path = worktreeOf(clones);
        commitFiles(path, ["src/later.ts"]);
        gitSync(["-C", clones.here, "worktree", "remove", path]);
        const added = tipOf(clones.here, BRANCH);

        const { prepared } = preparing(clones, plan);

        expect(errorOf(await prepared)).toContain(`${BRANCH}, now at ${added}, to `);
        expect(tipOf(clones.here, BRANCH)).toBe(added);
    });

    it("Uncommitted change made after the reading: fails, and the modification is kept", async () => {
        const clones = setUp();
        takeBranch(clones, BRANCH);
        const file = join("openspec", "changes", "add-x", "tasks.md");
        writeFileSync(join(clones.elsewhere, file), "- [x] 1.1 Done\n");
        gitSync(["-C", clones.elsewhere, "commit", "-am", "check a task"]);
        gitSync(["-C", clones.elsewhere, "push"]);
        const path = worktreeOf(clones);
        const plan = await planOf(clones);
        appendFileSync(join(path, file), "mine\n");

        const { prepared } = preparing(clones, plan);

        expect(errorOf(await prepared)).toContain(`fast-forwarding the branch ${BRANCH}`);
        expect(readFileSync(join(path, file), "utf8")).toBe("x\nmine\n");
    });

    it("Ignored file made after the reading where the commits add theirs: fails, and the file is kept", async () => {
        const clones = behind();
        const path = worktreeOf(clones);
        const plan = await planOf(clones);
        appendFileSync(join(clones.here, ".git", "info", "exclude"), "src/\n");
        mkdirSync(join(path, "src"));
        writeFileSync(join(path, "src", "new.ts"), "mine\n");

        const { prepared } = preparing(clones, plan);

        expect(errorOf(await prepared)).toContain(`fast-forwarding the branch ${BRANCH}`);
        expect(readFileSync(join(path, "src", "new.ts"), "utf8")).toBe("mine\n");
    });

    it("Worktree that switched to another branch after the reading: fails, and that branch does not move", async () => {
        const clones = behind();
        const path = worktreeOf(clones);
        const plan = await planOf(clones);
        const read = tipOf(clones.elsewhere, BRANCH);
        gitSync(["-C", path, "checkout", "-b", "other", "main"]);
        const other = tipOf(clones.here, "other");

        const { prepared } = preparing(clones, plan);

        expect(errorOf(await prepared)).toBe(
            `fast-forwarding the branch ${BRANCH} to ${read}: the worktree ${path} is on other, not on ${BRANCH}`,
        );
        expect(tipOf(clones.here, "other")).toBe(other);
    });

    it("Detached worktree that wt reports as existing: fails, even at the expected commit", async () => {
        const clones = setUp();
        takeBranch(clones, BRANCH);
        const path = worktreeOf(clones);
        const plan = await planOf(clones);
        gitSync(["-C", path, "checkout", "--detach"]);
        const tip = tipOf(clones.here, BRANCH);
        const answer = JSON.stringify({ action: "existing", branch: BRANCH, path });

        const { prepared } = preparing(clones, plan, isolatedGit, () =>
            Promise.resolve({ ok: true, stdout: answer }),
        );

        expect(errorOf(await prepared)).toBe(
            `the worktree ${path} is detached at ${tip}, not on ${BRANCH} at ${tip}`,
        );
    });

    it.each([1, 2])(
        "Upstream that cannot be written, setting %i: no local branch is left, and the next launch creates it whole",
        async (failing) => {
            const clones = setUp();
            const plan = await planOf(clones);
            let settings = 0;
            const git: Exec = (args, input) => {
                settings += args.includes("config") ? 1 : 0;
                return args.includes("config") && settings === failing
                    ? Promise.resolve({ ok: false, error: "could not lock config file" })
                    : isolatedGit(args, input);
            };

            const { switches, prepared } = preparing(clones, plan, git);

            expect(errorOf(await prepared)).toBe(
                `creating the branch ${BRANCH} at ${tipOf(clones.elsewhere, BRANCH)}: could not lock config file`,
            );
            expect(switches).toEqual([]);
            expect(tipOf(clones.here, BRANCH)).toBeNull();

            const next = await planOf(clones);
            expect(next).toEqual(plan);
            expect(errorOf(await preparing(clones, next).prepared)).toBe("");
            expect(await upstreamOf(clones)).toBe(UPSTREAM);
        },
    );
});
