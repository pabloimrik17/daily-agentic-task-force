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

describe("repro er-f4: the lagging check in a single-branch clone", () => {
    const directories = temporaryDirectories("lagging-er-f4");

    afterEach(async () => directories.removeAll());

    it("reads the branch of a single-branch clone through a fetched origin/main", async () => {
        const source = repositoryAdding(
            {
                directory: directories.make("source"),
                origin: directories.make("origin"),
                branch: BRANCH,
            },
            changeFiles("add-x"),
        );
        gitSync(["-C", source, "push", "origin", BRANCH]);
        const bare = await isolatedGit(["-C", source, "remote", "get-url", "origin"]);
        if (!bare.ok) {
            throw new Error(bare.error);
        }
        const clone = directories.make("clone");
        gitSync(["clone", "--single-branch", "--branch", BRANCH, bare.stdout.trim(), clone]);

        const base = stageEnv();
        const pullRequests = {
            defaultBranch: async () => Promise.resolve({ ok: true, value: "main" }),
            findAny: async () => Promise.resolve({ ok: true, value: null }),
            ...gitOperations({ git: isolatedGit, hooked: isolatedGit }, clone),
        } as unknown as PullRequests;
        const env = stageEnv({
            repository: clone,
            branch: BRANCH,
            readers: { ...base.readers, git: isolatedGit, pullRequests },
        });

        expect(await laggingLabel(env, "proposal")).toEqual({ ok: true, value: {} });
    });
});
