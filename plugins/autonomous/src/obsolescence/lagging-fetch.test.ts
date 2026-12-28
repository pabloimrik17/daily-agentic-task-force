import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { gitOperations } from "../pull-request/git-operations.ts";
import type { PullRequests } from "../pull-request/port.ts";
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

async function read(repository: string, ...args: string[]): Promise<string> {
    const run = await isolatedGit(["-C", repository, ...args]);
    if (!run.ok) {
        throw new Error(run.error);
    }
    return run.stdout.trim();
}

describe("the lagging stage label with a stale origin ref", () => {
    const directories = temporaryDirectories("lagging-fetch");

    afterEach(async () => directories.removeAll());

    it("does not lag a branch that only merged a newer main whose origin ref is stale", async () => {
        const repository = repositoryAdding(
            {
                directory: directories.make("repo"),
                origin: directories.make("origin"),
                branch: BRANCH,
            },
            changeFiles("add-x"),
        );
        const other = directories.make("other");
        gitSync(["clone", await read(repository, "remote", "get-url", "origin"), other]);
        mkdirSync(join(other, "src"));
        writeFileSync(join(other, "src", "newer.ts"), "x\n");
        gitSync(["-C", other, "add", "src"]);
        gitSync(["-C", other, "commit", "-m", "newer main"]);
        gitSync(["-C", other, "push", "origin", "main"]);

        const stale = await read(repository, "rev-parse", "refs/remotes/origin/main");
        gitSync(["-C", repository, "fetch", "origin"]);
        gitSync(["-C", repository, "merge", "--no-edit", "origin/main"]);
        gitSync(["-C", repository, "update-ref", "refs/remotes/origin/main", stale]);

        const base = stageEnv();
        const pullRequests = {
            defaultBranch: async () => Promise.resolve({ ok: true, value: "main" }),
            findAny: async () => Promise.resolve({ ok: true, value: null }),
            ...gitOperations({ git: isolatedGit, hooked: isolatedGit }, repository),
        } as unknown as PullRequests;
        const env = stageEnv({
            repository,
            branch: BRANCH,
            readers: { ...base.readers, git: isolatedGit, pullRequests },
        });

        expect(await laggingLabel(env, "proposal")).toEqual({ ok: true, value: {} });
    });
});
