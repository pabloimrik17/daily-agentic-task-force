import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";

import type { Exec } from "../exec.ts";
import type { Result } from "../result.ts";
import {
    findBranchChange,
    readBranchChange,
    type ChangeLookup,
} from "../stages/openspec-change.ts";
import { changeFiles, gitSync, isolatedGit } from "../stages/test-fixtures.ts";
import {
    DEVELOP_ACTIVE_CHANGE,
    DEVELOP_ARCHIVED_CHANGE,
    DEVELOP_CODE,
    developRepository,
    PULL_REQUEST,
    pullRequestInto,
    type DevelopRepository,
} from "./base-fixtures.ts";
import { fetchBranches, fetchedBase, readBase } from "./base.ts";
import { gitHubPullRequests } from "./github.ts";

const BRANCH = "feature/work";

const failed = async (error: string): Promise<Result<never>> =>
    Promise.resolve({ ok: false, error });

const output = async (directory: string, ...args: string[]): Promise<string> => {
    const run = await isolatedGit(["-C", directory, ...args]);
    if (!run.ok) throw new Error(run.error);
    return run.stdout.trim();
};

const trackingReferences = async (directory: string): Promise<string> =>
    output(directory, "for-each-ref", "--format=%(refname)", "refs/remotes/origin");

const DEVELOP_REF = "refs/remotes/origin/develop";

describe("readBase", () => {
    it("Open pull request into another branch: its base, and the pull request", async () => {
        const defaultBranch = vi.fn(pullRequestInto("develop").defaultBranch);
        const port = { ...pullRequestInto("develop"), defaultBranch };

        expect(await readBase(port, BRANCH)).toEqual({
            ok: true,
            value: { name: "develop", pullRequest: PULL_REQUEST },
        });
        expect(defaultBranch).not.toHaveBeenCalled();
    });

    it("No pull request: the default branch", async () => {
        const port = {
            ...pullRequestInto("develop"),
            find: async (): Promise<Result<null>> => Promise.resolve({ ok: true, value: null }),
        };

        expect(await readBase(port, BRANCH)).toEqual({
            ok: true,
            value: { name: "main", pullRequest: null },
        });
    });

    it.each(["CLOSED", "MERGED"] as const)(
        "Only a pull request that is %s: the default branch",
        async (state) => {
            // The real lookup, over a `gh` that lists its one pull request by the `--state` asked.
            const ghExec: Exec = async (args) => {
                const asked = args[args.indexOf("--state") + 1];
                const isListed = asked === "all" || asked === state.toLowerCase();
                const list = isListed ? [{ ...PULL_REQUEST, isCrossRepository: false }] : [];
                return Promise.resolve({ ok: true, stdout: JSON.stringify(list) });
            };
            const { find } = gitHubPullRequests(
                { gh: ghExec, git: ghExec, hooked: ghExec },
                "/work/tree",
            );
            // A listed pull request would still end in the default branch, after this read.
            const read = vi.fn(pullRequestInto("develop", state).state);
            const port = { ...pullRequestInto("develop", state), find, state: read };

            expect(await readBase(port, BRANCH)).toEqual({
                ok: true,
                value: { name: "main", pullRequest: null },
            });
            expect(read).not.toHaveBeenCalled();
        },
    );

    it.each(["CLOSED", "MERGED"] as const)(
        "Pull request found open and then read as %s: the default branch, and no pull request",
        async (state) => {
            const port = {
                ...pullRequestInto("develop", state),
                find: pullRequestInto("develop").find,
            };

            expect(await readBase(port, BRANCH)).toEqual({
                ok: true,
                value: { name: "main", pullRequest: null },
            });
        },
    );

    it.each([
        ["find", "gh pr list --head feature/work: gh failed: boom"],
        ["state", "gh pr view 7: gh failed: boom"],
    ] as const)("%s fails: the error, and never the default branch", async (method, error) => {
        const defaultBranch = vi.fn(pullRequestInto("develop").defaultBranch);
        const port = {
            ...pullRequestInto("develop"),
            defaultBranch,
            [method]: async (): Promise<Result<never>> => failed(error),
        };

        expect(await readBase(port, BRANCH)).toEqual({
            ok: false,
            error: `cannot read the base branch of ${BRANCH}: ${error}`,
        });
        expect(defaultBranch).not.toHaveBeenCalled();
    });

    it("The default branch cannot be read: the error", async () => {
        const port = {
            ...pullRequestInto("develop", "CLOSED"),
            defaultBranch: async (): Promise<Result<never>> =>
                failed("gh repo view: gh failed: boom"),
        };

        expect(await readBase(port, BRANCH)).toEqual({
            ok: false,
            error: `cannot read the base branch of ${BRANCH}: gh repo view: gh failed: boom`,
        });
    });
});

describe("the fetch", () => {
    let repository: DevelopRepository;

    beforeEach(() => {
        repository = developRepository(BRANCH);
    });

    const onOrigin = async (branch: string): Promise<string> =>
        output(repository.origin, "rev-parse", branch);
    const tracked = async (ref = DEVELOP_REF): Promise<string> =>
        output(repository.directory, "rev-parse", ref);
    const read = async (): ReturnType<typeof fetchedBase> =>
        fetchedBase(pullRequestInto("develop"), isolatedGit, repository.directory, BRANCH);

    it("Base missing locally: it is fetched", async () => {
        repository.git("update-ref", "-d", DEVELOP_REF);
        expect(await trackingReferences(repository.directory)).not.toContain(DEVELOP_REF);

        expect(await read()).toEqual({
            ok: true,
            value: { name: "develop", pullRequest: PULL_REQUEST },
        });
        expect(await tracked()).toBe(await onOrigin("develop"));
    });

    it("Base outdated locally: it is updated", async () => {
        repository.advanceDevelop({ "src/later.ts": "later\n" });
        expect(await tracked()).not.toBe(await onOrigin("develop"));

        expect(await read()).toMatchObject({ ok: true });
        expect(await tracked()).toBe(await onOrigin("develop"));
    });

    it("Base outside a single-branch clone's refspec: it is fetched", async () => {
        const narrow = path.join(repository.directory, "..", "narrow");
        gitSync(["clone", "--single-branch", "--branch", "main", repository.origin, narrow]);
        // What the explicit refspec is for: naming the branch alone leaves no `origin/develop`.
        gitSync(["-C", narrow, "fetch", "origin", "develop"]);
        expect(await trackingReferences(narrow)).not.toContain(DEVELOP_REF);

        expect(await fetchBranches(isolatedGit, narrow, ["develop"])).toEqual({
            ok: true,
            value: undefined,
        });
        expect(await output(narrow, "rev-parse", DEVELOP_REF)).toBe(await onOrigin("develop"));
    });

    it("Branch checked out in the worktree: only its remote-tracking ref moves", async () => {
        repository.push();
        repository.commit({ "src/unpushed.ts": "unpushed\n" });
        const head = await tracked("HEAD");
        repository.git("update-ref", "-d", `refs/remotes/origin/${BRANCH}`);

        expect(await fetchBranches(isolatedGit, repository.directory, [BRANCH])).toMatchObject({
            ok: true,
        });
        expect(await tracked(`refs/remotes/origin/${BRANCH}`)).toBe(await onOrigin(BRANCH));
        expect(await tracked("HEAD")).toBe(head);
    });

    it("Branches that do not exist: the error names them all", async () => {
        const fetched = await fetchBranches(isolatedGit, repository.directory, ["gone", "lost"]);

        expect(!fetched.ok && fetched.error).toMatch(
            /^cannot fetch gone and lost from origin: git failed: .*refs\/heads\/gone/,
        );
    });

    it("Base gone from origin: the fetch's error, though a local copy is left", async () => {
        gitSync(["-C", repository.origin, "update-ref", "-d", "refs/heads/develop"]);
        expect(await trackingReferences(repository.directory)).toContain(DEVELOP_REF);

        const base = await read();

        expect(!base.ok && base.error).toMatch(/^cannot fetch develop from origin: git failed: /);
    });

    it("Another fetch moved the base first: it is fetched again", async () => {
        repository.advanceDevelop({ "src/later.ts": "later\n" });
        const moved = await onOrigin("develop");
        // What git prints when another worktree's fetch updates the shared ref during this one.
        const lost = `git failed: error: cannot lock ref '${DEVELOP_REF}': is at ${moved} but expected ${await tracked()}`;
        let fetches = 0;
        const git: typeof isolatedGit = async (args) => {
            fetches += args.includes("fetch") ? 1 : 0;
            return fetches === 1 ? { ok: false, error: lost } : isolatedGit(args);
        };

        const wait = async (): Promise<void> => Promise.resolve();

        expect(await fetchBranches(git, repository.directory, ["develop"], wait)).toEqual({
            ok: true,
            value: undefined,
        });
        expect(await tracked()).toBe(moved);
    });

    it(
        "Lock on the base's ref held for 1.5 s: it is fetched once the lock is gone",
        { timeout: 15_000 },
        async () => {
            repository.advanceDevelop({ "src/later.ts": "later\n" });
            const lock = path.join(repository.directory, ".git", `${DEVELOP_REF}.lock`);
            // Packed refs leave no directory for a loose ref's lock.
            mkdirSync(path.dirname(lock), { recursive: true });
            writeFileSync(lock, "");
            const release = setTimeout(() => {
                rmSync(lock, { force: true });
            }, 1500);
            onTestFinished(() => {
                clearTimeout(release);
            });

            expect(await fetchBranches(isolatedGit, repository.directory, ["develop"])).toEqual({
                ok: true,
                value: undefined,
            });
            expect(await tracked()).toBe(await onOrigin("develop"));
        },
    );

    it("Base that cannot be read: nothing is fetched", async () => {
        const git = vi.fn(isolatedGit);
        const port = {
            ...pullRequestInto("develop"),
            find: async (): Promise<Result<never>> => failed("boom"),
        };

        expect(await fetchedBase(port, git, repository.directory, BRANCH)).toEqual({
            ok: false,
            error: `cannot read the base branch of ${BRANCH}: boom`,
        });
        expect(git).not.toHaveBeenCalled();
    });
});

// The fixture must tell the two bases apart, or the tests built on it pass without the rule.
describe("developRepository", () => {
    it("A change on the branch is the only one compared with develop, and not with main", async () => {
        const repository = developRepository(BRANCH);
        repository.commit(
            Object.fromEntries(changeFiles("own").map((file) => [file, "- [x] 1.1 Done\n"])),
        );
        repository.push();
        const lookup = { directory: repository.directory, ref: BRANCH };
        const into = (base: string): ChangeLookup => ({ ...lookup, base });

        expect(await output(repository.directory, "symbolic-ref", "refs/remotes/origin/HEAD")).toBe(
            "refs/remotes/origin/main",
        );
        expect(
            await output(
                repository.directory,
                "diff",
                "--name-only",
                "origin/main...origin/develop",
            ),
        ).toContain(DEVELOP_CODE);
        expect(await findBranchChange(isolatedGit, into("develop"))).toEqual({
            ok: true,
            value: "own",
        });
        expect(await readBranchChange(isolatedGit, into("develop"))).toMatchObject({
            ok: true,
            value: { name: "own" },
        });
        const active = await findBranchChange(isolatedGit, into("main"));
        expect(!active.ok && active.error).toContain(`${DEVELOP_ACTIVE_CHANGE}, own`);
        const any = await readBranchChange(isolatedGit, into("main"));
        expect(!any.ok && any.error).toContain(DEVELOP_ARCHIVED_CHANGE);
    });
});
