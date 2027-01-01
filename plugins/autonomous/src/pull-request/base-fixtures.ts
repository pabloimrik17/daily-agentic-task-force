import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { onTestFinished } from "vitest";

import { prState } from "../review-bots/test-fixtures.ts";
import { changeFiles, gitSync } from "../stages/test-fixtures.ts";
import type { PullRequest, PullRequestLifecycle, PullRequests } from "./port.ts";

// What `develop` holds and `main` lacks, so a comparison with `main` counts it as the branch's.
export const DEVELOP_CODE = "src/develop.ts";
export const DEVELOP_ACTIVE_CHANGE = "develop-active";
export const DEVELOP_ARCHIVED_CHANGE = "develop-archived";

const ARCHIVED_DIR = `openspec/changes/archive/2026-12-01-${DEVELOP_ARCHIVED_CHANGE}`;

const TASKS = "- [x] 1.1 Done\n";

// Repository-relative paths and their contents.
type Files = Record<string, string>;

export interface DevelopRepository {
    origin: string; // the bare repository
    directory: string; // its clone, where `origin/HEAD` is `main`, on the task's branch
    git: (...args: string[]) => void; // in `directory`
    write: (files: Files) => void; // in `directory`, left uncommitted
    commit: (files: Files, message?: string) => void; // on the task's branch, with anything else uncommitted
    push: () => void; // the task's branch
    // Commits to `develop` and pushes from another clone, so `origin/develop` is old in `directory`.
    advanceDevelop: (files: Files, message?: string) => void;
}

const writeFiles = (directory: string, files: Files): void => {
    for (const [name, content] of Object.entries(files)) {
        const file = path.join(directory, name);
        mkdirSync(path.dirname(file), { recursive: true });
        writeFileSync(file, content);
    }
};

const commitFiles = (directory: string, files: Files, message: string): void => {
    writeFiles(directory, files);
    gitSync(["-C", directory, "add", "-A"]);
    gitSync(["-C", directory, "commit", "-m", message]);
};

const seed = (directory: string, origin: string): void => {
    gitSync(["init", "--bare", "-b", "main", origin]);
    gitSync(["init", "-b", "main", directory]);
    gitSync(["-C", directory, "remote", "add", "origin", origin]);
    commitFiles(directory, { "openspec/specs/base/spec.md": "base\n" }, "base");
    gitSync(["-C", directory, "push", "origin", "main"]);
    gitSync(["-C", directory, "checkout", "-b", "develop"]);
    const active = changeFiles(DEVELOP_ACTIVE_CHANGE).map((file) => [file, TASKS]);
    commitFiles(
        directory,
        {
            [DEVELOP_CODE]: "one\ntwo\nthree\n",
            ...(Object.fromEntries(active) as Files),
            [`${ARCHIVED_DIR}/proposal.md`]: "proposal\n",
            [`${ARCHIVED_DIR}/tasks.md`]: TASKS,
        },
        "develop",
    );
    gitSync(["-C", directory, "push", "origin", "develop"]);
};

// A repository whose default branch is `main` and whose work integrates on `develop`, with `branch`
// cut from `develop`: it has no commit of its own and is not pushed. Removed after the test.
export const developRepository = (branch: string): DevelopRepository => {
    const root = mkdtempSync(path.join(tmpdir(), "autonomous-develop-"));
    onTestFinished(async () => rm(root, { recursive: true, force: true }));
    const origin = path.join(root, "origin.git");
    const elsewhere = path.join(root, "elsewhere");
    const directory = path.join(root, "clone");
    seed(elsewhere, origin);
    gitSync(["clone", origin, directory]);
    const git = (...args: string[]): void => {
        gitSync(["-C", directory, ...args]);
    };
    git("checkout", "--no-track", "-b", branch, "origin/develop");
    return {
        origin,
        directory,
        git,
        write: (files): void => {
            writeFiles(directory, files);
        },
        commit: (files, message = "work"): void => {
            commitFiles(directory, files, message);
        },
        push: (): void => {
            git("push", "-u", "origin", branch);
        },
        advanceDevelop: (files, message = "advance develop"): void => {
            commitFiles(elsewhere, files, message);
            gitSync(["-C", elsewhere, "push", "origin", "develop"]);
        },
    };
};

export const PULL_REQUEST: PullRequest = {
    number: 7,
    url: "https://github.com/demo/repo/pull/7",
    title: "T",
};

// The port's reads behind the base branch, where `main` is the default branch: the one pull request
// of any branch is into `base`, and as the port does, `find` gives it only while it is open.
export const pullRequestInto = (
    base: string,
    state: PullRequestLifecycle = "OPEN",
): Pick<PullRequests, "find" | "state" | "defaultBranch"> => ({
    find: async () => Promise.resolve({ ok: true, value: state === "OPEN" ? PULL_REQUEST : null }),
    state: async () => Promise.resolve({ ok: true, value: prState({ base, state }) }),
    defaultBranch: async () => Promise.resolve({ ok: true, value: "main" }),
});
