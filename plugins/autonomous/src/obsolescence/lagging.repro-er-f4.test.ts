import { afterEach, describe, expect, it } from "vitest";

import type { PullRequests } from "../pull-request/port.ts";
import {
    changeFiles,
    gitSync,
    isolatedGit,
    repositoryAdding,
    stageEnv,
    temporaryDirectories,
    tipOf,
} from "../stages/test-fixtures.ts";
import { plannedCommit, readBranch } from "../workspace/branch.ts";
import { laggingLabel } from "./lagging.ts";

const BRANCH = "feature/DOT-179-read-blockers";

describe("repro er-f4: the lagging check in a single-branch clone", () => {
    const directories = temporaryDirectories("lagging-er-f4");

    afterEach(() => directories.removeAll());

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

        const reading = await readBranch(isolatedGit, {
            repository: clone,
            task: { id: "DOT-179", title: "Read blockers" },
            recorded: null,
        });
        const commit = reading.ok ? plannedCommit(reading.plan) : null;
        const base = stageEnv();
        const pullRequests = {
            defaultBranch: () => Promise.resolve({ ok: true, value: "main" }),
            findAny: () => Promise.resolve({ ok: true, value: null }),
        } as unknown as PullRequests;
        const env = stageEnv({
            repository: clone,
            branch: BRANCH,
            commit,
            readers: { ...base.readers, git: isolatedGit, pullRequests },
        });

        expect(commit).toBe(tipOf(clone, BRANCH));
        expect(await laggingLabel(env, "proposal")).toEqual({ ok: true, value: {} });
    });
});
