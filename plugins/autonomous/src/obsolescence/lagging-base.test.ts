import { describe, expect, it, vi } from "vitest";

import {
    DEVELOP_CODE,
    developRepository,
    PULL_REQUEST,
    pullRequestInto,
    type DevelopRepository,
} from "../pull-request/base-fixtures.ts";
import type { PullRequests } from "../pull-request/port.ts";
import { prState } from "../review-bots/test-fixtures.ts";
import { isolatedGit, stageEnv } from "../stages/test-fixtures.ts";
import { laggingLabel } from "./lagging.ts";

const BRANCH = "feature/DOT-179-read-blockers";

const draftInto = (base: string): Partial<PullRequests> => ({
    ...pullRequestInto(base),
    findAny: async () => Promise.resolve({ ok: true, value: { ...PULL_REQUEST, state: "OPEN" } }),
    state: async () => Promise.resolve({ ok: true, value: prState({ base, draft: true }) }),
});

// A branch cut from `develop` that holds one ADR.
const adrBranch = (): DevelopRepository => {
    const repository = developRepository(BRANCH);
    repository.commit({ "docs/adr/0001-x.md": "x\n" });
    return repository;
};

const lag = async (
    { directory }: DevelopRepository,
    pullRequests: Partial<PullRequests>,
): ReturnType<typeof laggingLabel> => {
    const base = stageEnv();
    const env = stageEnv({
        repository: directory,
        branch: BRANCH,
        readers: {
            ...base.readers,
            git: isolatedGit,
            pullRequests: pullRequests as PullRequests,
        },
    });
    return laggingLabel(env, "proposal");
};

describe("the lagging stage label of a branch whose pull request targets develop", () => {
    it("does not lag on what develop holds and main lacks", async () => {
        expect(await lag(adrBranch(), draftInto("develop"))).toEqual({ ok: true, value: {} });
    });

    it("lags on a code commit of the branch, naming only that file", async () => {
        const repository = adrBranch();
        repository.commit({ "src/index.ts": "x\n" });

        expect(await lag(repository, draftInto("develop"))).toEqual({
            ok: false,
            error: `the stage label proposal lags: the branch ${BRANCH} changes src/index.ts, outside glossaries, ADRs and OpenSpec files`,
        });
    });

    it("compares with main once the branch has no open pull request", async () => {
        const closed: Partial<PullRequests> = {
            ...pullRequestInto("develop", "CLOSED"),
            findAny: async () => Promise.resolve({ ok: true, value: null }),
        };

        expect(await lag(adrBranch(), closed)).toMatchObject({
            ok: false,
            error: expect.stringContaining(DEVELOP_CODE) as unknown,
        });
    });

    it("is unreadable when the pull request cannot be read, and main is not used", async () => {
        const defaultBranch = vi.fn(pullRequestInto("develop").defaultBranch);
        const pullRequests: Partial<PullRequests> = {
            ...draftInto("develop"),
            find: async () => Promise.resolve({ ok: false, error: "gh pr list failed: HTTP 502" }),
            defaultBranch,
        };

        expect(await lag(adrBranch(), pullRequests)).toEqual({
            ok: false,
            error: `cannot read the base branch of ${BRANCH}: gh pr list failed: HTTP 502`,
            unreadable: true,
        });
        expect(defaultBranch).not.toHaveBeenCalled();
    });

    it("is unreadable when the base cannot be fetched", async () => {
        const result = await lag(adrBranch(), draftInto("gone"));

        expect(result).toMatchObject({ ok: false, unreadable: true });
        expect(result).toHaveProperty(
            "error",
            expect.stringContaining("cannot fetch gone from origin: "),
        );
    });
});
