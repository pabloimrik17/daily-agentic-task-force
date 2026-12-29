import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import type { Exec, ExecResult } from "../exec.ts";
import { gitOperations } from "../pull-request/git-operations.ts";
import type {
    PullRequest,
    PullRequestLifecycle,
    PullRequests,
    PullRequestSummary,
} from "../pull-request/port.ts";
import type { Result } from "../result.ts";
import {
    changeFiles,
    gitSync,
    isolatedGit,
    repositoryAdding,
    stageEnv,
    temporaryDirectories,
} from "../stages/test-fixtures.ts";
import { laggingLabel } from "./lagging.ts";

const BRANCH = "feature/DOT-179-read-blockers";
const REPOSITORY = "/unused/repository";
const WORKSPACE = "/unused/workspace";

const PULL_REQUEST: PullRequest = {
    number: 7,
    url: "https://github.com/acme/dotfiles/pull/7",
    title: "Read blockers",
};

interface Facts {
    branch?: boolean;
    committed?: string[];
    workspace?: "present" | "prunable" | "none";
    uncommitted?: string[]; // `git status --porcelain` entries, without the NUL
    pullRequest?: PullRequestLifecycle | "none";
    draft?: boolean;
    failing?: string; // the git subcommand that fails
    findAny?: Result<null>;
    defaultBranch?: Result<string>;
    summary?: Result<PullRequestSummary>;
}

const ok = (stdout: string): ExecResult => ({ ok: true, stdout });

function worktrees({ workspace = "none" }: Facts): string {
    const main = ["worktree /unused/repository", "HEAD 0ddba11", "branch refs/heads/main"];
    const task = [`worktree ${WORKSPACE}`, "HEAD 0ddba11", `branch refs/heads/${BRANCH}`];
    const gone =
        workspace === "prunable" ? ["prunable gitdir file points to non-existent location"] : [];
    const blocks = workspace === "none" ? [main] : [main, [...task, ...gone]];
    return blocks.map((fields) => `${fields.join("\0")}\0`).join("\0");
}

function answers(facts: Facts): Record<string, string> {
    return {
        "for-each-ref": facts.branch === true ? `refs/heads/${BRANCH}\n` : "",
        diff: (facts.committed ?? []).map((path) => `${path}\0`).join(""),
        worktree: worktrees(facts),
        status: (facts.uncommitted ?? []).map((entry) => `${entry}\0`).join(""),
    };
}

function fakeGit(facts: Facts, calls: string[]): Exec {
    const answer = answers(facts);
    return async (args) => {
        const [, directory, command = ""] = args;
        calls.push(`git ${directory} ${args.slice(2).join(" ")}`);
        return command === facts.failing
            ? Promise.resolve({ ok: false, error: "git failed: fatal: bad object" })
            : Promise.resolve(ok(answer[command] ?? ""));
    };
}

function lookup(facts: Facts): Result<(PullRequest & { state: PullRequestLifecycle }) | null> {
    const state = facts.pullRequest ?? "none";
    return (
        facts.findAny ?? { ok: true, value: state === "none" ? null : { ...PULL_REQUEST, state } }
    );
}

const fakePullRequests = (
    facts: Facts,
    calls: string[],
    git: Exec,
    repository = REPOSITORY,
): PullRequests => {
    const port: Partial<PullRequests> = {
        defaultBranch: async () => {
            calls.push("defaultBranch");
            return Promise.resolve(facts.defaultBranch ?? { ok: true, value: "main" });
        },
        findAny: async (branch) => {
            calls.push(`findAny ${branch}`);
            return Promise.resolve(lookup(facts));
        },
        summary: async (number) => {
            calls.push(`summary ${number}`);
            const draft = facts.draft ?? true;
            const value = { state: "OPEN" as const, draft, base: "main", head: "0ddba11" };
            return Promise.resolve(facts.summary ?? { ok: true, value });
        },
        ...gitOperations({ git, hooked: git }, repository),
    };
    return port as PullRequests;
};

function check(facts: Facts, stage: "grill-me" | "proposal" = "proposal") {
    const calls: string[] = [];
    const git = fakeGit(facts, calls);
    const base = stageEnv();
    const env = stageEnv({
        repository: REPOSITORY,
        branch: BRANCH,
        readers: {
            ...base.readers,
            git,
            pullRequests: fakePullRequests(facts, calls, git),
        },
    });
    return { calls, result: laggingLabel(env, stage) };
}

const errorOf = (found: Awaited<ReturnType<typeof laggingLabel>>) => (found.ok ? "" : found.error);

describe("A lagging stage label", () => {
    it("Code committed: a commit on the branch changing src/index.ts lags", async () => {
        const { result } = check({
            branch: true,
            committed: ["openspec/changes/x/tasks.md", "src/index.ts"],
        });

        expect(await result).toEqual({
            ok: false,
            error: `the stage label proposal lags: the branch ${BRANCH} changes src/index.ts, outside glossaries, ADRs and OpenSpec files`,
        });
    });

    it("compares the branch from where it leaves the default branch, with renames split", async () => {
        const { calls, result } = check({ branch: true, committed: ["src/index.ts"] });
        await result;

        expect(calls).toContain(
            `git ${REPOSITORY} diff --name-only -z --no-renames --ignore-submodules=none origin/main...refs/heads/${BRANCH}`,
        );
    });

    it("Code left uncommitted: an uncommitted change to src/index.ts in the workspace lags", async () => {
        const { calls, result } = check({
            branch: true,
            workspace: "present",
            uncommitted: [" M src/index.ts"],
        });

        expect(await result).toEqual({
            ok: false,
            error: `the stage label proposal lags: the workspace of ${BRANCH} has uncommitted changes to src/index.ts, outside glossaries, ADRs and OpenSpec files`,
        });
        expect(calls).toContain(
            `git ${WORKSPACE} status --porcelain=v1 -z --no-renames --untracked-files=all --ignore-submodules=none`,
        );
    });

    it("an untracked file git does not ignore lags, named on its own", async () => {
        const { result } = check({ workspace: "present", uncommitted: ["?? notes/todo.md"] });

        expect(errorOf(await result)).toContain("notes/todo.md");
    });

    it("Grill documentation only: glossary and ADR commits with a draft pull request do not lag", async () => {
        const { calls, result } = check(
            {
                branch: true,
                committed: ["GLOSSARY.md", "docs/adr/0014-x.md"],
                pullRequest: "OPEN",
                draft: true,
            },
            "grill-me",
        );

        expect(await result).toEqual({ ok: true, value: {} });
        expect(calls).toContain("summary 7");
    });

    it("allows glossaries and context maps at any depth and ADRs under any docs/adr/", async () => {
        const { result } = check({
            branch: true,
            committed: [
                "packages/web/CONTEXT.md",
                "packages/web/CONTEXT-MAP.md",
                "GLOSSARY-MAP.md",
                "plugins/autonomous/docs/adr/0014-x.md",
            ],
        });

        expect(await result).toEqual({ ok: true, value: {} });
    });

    it("Partial proposal: commits only under openspec/changes/ do not lag", async () => {
        const { result } = check({
            branch: true,
            committed: ["openspec/changes/add-x/proposal.md", "openspec/changes/add-x/tasks.md"],
            workspace: "present",
            uncommitted: ["?? openspec/changes/add-x/design.md"],
        });

        expect(await result).toEqual({ ok: true, value: {} });
    });

    it("Pull request ready for review: lags, naming the pull request and its state", async () => {
        const { result } = check({ branch: true, pullRequest: "OPEN", draft: false }, "grill-me");

        expect(await result).toEqual({
            ok: false,
            error: `the stage label grill-me lags: the pull request ${PULL_REQUEST.url} from ${BRANCH} is ready for review`,
        });
    });

    it("a merged pull request lags, and its state needs no second read", async () => {
        const { calls, result } = check({ pullRequest: "MERGED" }, "grill-me");

        expect(await result).toEqual({
            ok: false,
            error: `the stage label grill-me lags: the pull request ${PULL_REQUEST.url} from ${BRANCH} is merged`,
        });
        expect(calls).not.toContain("summary 7");
    });

    it("a closed pull request does not lag", async () => {
        const { result } = check({ pullRequest: "CLOSED" });

        expect(await result).toEqual({ ok: true, value: {} });
    });

    it("No branch: no branch and no workspace do not lag, with no diff, status or default branch read", async () => {
        const { calls, result } = check({});

        expect(await result).toEqual({ ok: true, value: {} });
        expect(calls).toEqual([
            `git ${REPOSITORY} for-each-ref --format=%(refname) refs/heads/${BRANCH}`,
            `git ${REPOSITORY} worktree list --porcelain -z`,
            `findAny ${BRANCH}`,
        ]);
    });

    it("a workspace git marks prunable is gone, so its status is not read", async () => {
        const { calls, result } = check({ workspace: "prunable" });

        expect(await result).toEqual({ ok: true, value: {} });
        expect(calls.some((call) => call.includes(" status "))).toBe(false);
    });

    it("stops at the first finding: a lagging branch reads neither the workspace nor the pull request", async () => {
        const { calls, result } = check({
            branch: true,
            committed: ["src/index.ts"],
            pullRequest: "MERGED",
        });
        await result;

        expect(calls.some((call) => call.includes("worktree") || call.startsWith("findAny"))).toBe(
            false,
        );
    });
});

describe("A lagging stage label makes the task stuck", () => {
    it("DOT-179's case: an implementation committed on the branch fails naming proposal and the files found", async () => {
        const committed = [
            "src/a.ts",
            "src/b.ts",
            "src/c.ts",
            "src/d.ts",
            "src/e.ts",
            "src/f.ts",
            "src/g.ts",
        ];
        const { result } = check({ branch: true, committed: [...committed, "GLOSSARY.md"] });
        const found = await result;

        expect(found).toEqual({
            ok: false,
            error: `the stage label proposal lags: the branch ${BRANCH} changes src/a.ts, src/b.ts, src/c.ts, src/d.ts, src/e.ts and 2 more, outside glossaries, ADRs and OpenSpec files`,
        });
        expect(found).not.toHaveProperty("unreadable");
    });

    it("Branch cannot be read: fails as unreadable, naming the command", async () => {
        const { result } = check({ branch: true, failing: "diff" });

        expect(await result).toEqual({
            ok: false,
            error: `cannot run \`git diff --name-only -z --no-renames --ignore-submodules=none origin/main...refs/heads/${BRANCH}\` in ${REPOSITORY}: git failed: fatal: bad object`,
            unreadable: true,
        });
    });

    it("fails as unreadable when the branch lookup itself fails", async () => {
        const { result } = check({ failing: "for-each-ref" });

        const found = await result;

        expect(found).toMatchObject({ ok: false, unreadable: true });
        expect(errorOf(found)).toContain("`git for-each-ref --format=%(refname)");
    });

    it("fails as unreadable when the default branch cannot be read, before any fetch", async () => {
        const { calls, result } = check({
            branch: true,
            defaultBranch: { ok: false, error: "gh repo view failed: HTTP 502" },
        });

        expect(await result).toEqual({
            ok: false,
            error: `cannot read the default branch of ${REPOSITORY}: gh repo view failed: HTTP 502`,
            unreadable: true,
        });
        expect(calls.some((call) => call.includes(" fetch "))).toBe(false);
    });

    it("fails as unreadable when the fetch of the default branch fails, naming the command", async () => {
        const { calls, result } = check({ branch: true, failing: "fetch" });

        expect(await result).toEqual({
            ok: false,
            error: `cannot run \`git fetch origin +refs/heads/main:refs/remotes/origin/main\` in ${REPOSITORY}: git failed: fatal: bad object`,
            unreadable: true,
        });
        expect(calls.some((call) => call.includes(" diff "))).toBe(false);
    });

    it("fails as unreadable when the state of the pull request cannot be read", async () => {
        const { result } = check({
            pullRequest: "OPEN",
            summary: { ok: false, error: "gh pr view 7 failed: HTTP 502" },
        });

        expect(await result).toEqual({
            ok: false,
            error: `cannot read the state of ${PULL_REQUEST.url}: gh pr view 7 failed: HTTP 502`,
            unreadable: true,
        });
    });

    it("fails as unreadable when the workspace's status cannot be read", async () => {
        const { result } = check({ workspace: "present", failing: "status" });

        const found = await result;

        expect(found).toMatchObject({ ok: false, unreadable: true });
        expect(errorOf(found)).toContain(`in ${WORKSPACE}: git failed`);
    });

    it("fails as unreadable when gh cannot look up the pull requests", async () => {
        const { result } = check({
            findAny: { ok: false, error: "gh pr list --head x --state all failed: HTTP 502" },
        });

        expect(await result).toEqual({
            ok: false,
            error: `cannot look up the pull requests of ${BRANCH}: gh pr list --head x --state all failed: HTTP 502`,
            unreadable: true,
        });
    });
});

describe("the lagging stage label on a real repository", () => {
    const directories = temporaryDirectories("lagging");

    afterEach(async () => directories.removeAll());

    it("reads a workspace's uncommitted and untracked files through git worktree list", async () => {
        const repository = repositoryAdding(
            {
                directory: directories.make("repo"),
                origin: directories.make("origin"),
                branch: BRANCH,
            },
            changeFiles("add-x"),
        );
        gitSync(["-C", repository, "checkout", "main"]);
        const workspace = join(directories.make("worktrees"), "x");
        gitSync(["-C", repository, "worktree", "add", workspace, BRANCH]);
        writeFileSync(join(workspace, "openspec", "changes", "add-x", "tasks.md"), "- [x] done\n");
        mkdirSync(join(workspace, "docs", "adr"), { recursive: true });
        writeFileSync(join(workspace, "docs", "adr", "0001-x.md"), "x\n");
        mkdirSync(join(workspace, "src"));
        writeFileSync(join(workspace, "src", "index.ts"), "x\n");
        const base = stageEnv();
        const pullRequests = fakePullRequests({}, [], isolatedGit, repository);
        const env = stageEnv({
            repository,
            branch: BRANCH,
            readers: { ...base.readers, git: isolatedGit, pullRequests },
        });

        expect(await laggingLabel(env, "proposal")).toEqual({
            ok: false,
            error: `the stage label proposal lags: the workspace of ${BRANCH} has uncommitted changes to src/index.ts, outside glossaries, ADRs and OpenSpec files`,
        });
    });
});
