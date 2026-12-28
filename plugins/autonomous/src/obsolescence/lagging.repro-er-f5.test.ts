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

const BRANCH = "feature/DOT-199-add-the-obsolescence-check";
const GITLINK = "160000,1111111111111111111111111111111111111111,vendor/lib";

describe("the lagging stage label with diff.ignoreSubmodules=all configured", () => {
    const directories = temporaryDirectories("lagging-er-f5");

    afterEach(async () => directories.removeAll());

    function environment(repository: string) {
        const base = stageEnv();
        const pullRequests = {
            defaultBranch: async () => Promise.resolve({ ok: true, value: "main" }),
            findAny: async () => Promise.resolve({ ok: true, value: null }),
            ...gitOperations({ git: isolatedGit, hooked: isolatedGit }, repository),
        } as unknown as PullRequests;
        return stageEnv({
            repository,
            branch: BRANCH,
            readers: { ...base.readers, git: isolatedGit, pullRequests },
        });
    }

    function repository(): string {
        const directory = repositoryAdding(
            {
                directory: directories.make("repo"),
                origin: directories.make("origin"),
                branch: BRANCH,
            },
            changeFiles("add-x"),
        );
        gitSync(["-C", directory, "config", "diff.ignoreSubmodules", "all"]);
        return directory;
    }

    it("lags a branch that commits a gitlink outside the allowlist", async () => {
        const directory = repository();
        gitSync(["-C", directory, "update-index", "--add", "--cacheinfo", GITLINK]);
        gitSync(["-C", directory, "commit", "-m", "bump submodule"]);

        const result = await laggingLabel(environment(directory), "proposal");

        expect(result).toMatchObject({ ok: false });
    });
});
