import { afterEach, describe, expect, it, vi, type Mock } from "vitest";

import type { Exec } from "../exec.ts";
import {
    changeFiles,
    gitSync,
    isolatedGit,
    repositoryAdding,
    temporaryDirectories,
} from "../stages/test-fixtures.ts";
import { gitOperations } from "./git-operations.ts";
import type { GitOperations } from "./port.ts";

const DIR = "/work/tree";

const setup = (
    result: Awaited<ReturnType<Exec>>,
): {
    git: Mock<Exec>;
    hooked: Mock<Exec>;
    operations: GitOperations;
} => {
    const git = vi.fn<Exec>().mockResolvedValue(result);
    const hooked = vi.fn<Exec>().mockResolvedValue(result);
    return { git, hooked, operations: gitOperations({ git, hooked }, DIR) };
};

describe("fetchBase", () => {
    it("fetches the base from origin, on the exec that runs no hooks", async () => {
        const { git, hooked, operations } = setup({ ok: true, stdout: "" });

        expect(await operations.fetchBase("main")).toEqual({ ok: true, value: undefined });
        expect(git).toHaveBeenCalledExactlyOnceWith(["-C", DIR, "fetch", "origin", "main"]);
        expect(hooked).not.toHaveBeenCalled();
    });

    it("names the command when it fails", async () => {
        const { operations } = setup({ ok: false, error: "git failed: no network" });

        expect(await operations.fetchBase("main")).toEqual({
            ok: false,
            error: "git fetch origin main: git failed: no network",
        });
    });
});

it("shows no user information of a URL that a failed command quotes", async () => {
    const quoted = "https://someone:s3cret@example.com/acme/widgets.git";
    const { operations } = setup({ ok: false, error: `git failed: cannot reach ${quoted}` });

    expect(await operations.push("feature/x")).toEqual({
        ok: false,
        error: "git push -u origin feature/x: git failed: cannot reach https://example.com/acme/widgets.git",
    });
});

describe("the Git operations on a real repository", () => {
    const directories = temporaryDirectories("git-operations");

    afterEach(async () => directories.removeAll());

    it("counts, lists and pushes the commits of the branch", async () => {
        const branch = "feature/x";
        const origin = directories.make("origin");
        const repository = repositoryAdding(
            { directory: directories.make("repo"), origin, branch },
            changeFiles("add-x"),
        );
        const operations = gitOperations({ git: isolatedGit, hooked: isolatedGit }, repository);
        const before = await operations.ahead("main");

        expect(before).toMatchObject({ ok: true });
        expect(await operations.emptyCommit("chore: empty")).toEqual({
            ok: true,
            value: undefined,
        });
        const ahead = before.ok ? before.value + 1 : 0;
        expect(await operations.ahead("main")).toEqual({ ok: true, value: ahead });
        const commits = await operations.commitsSince("main", "2000-01-01T00:00:00Z");
        expect(commits.ok && commits.value).toHaveLength(ahead);
        expect(await operations.push(branch)).toEqual({ ok: true, value: undefined });
        gitSync(["-C", repository, "rev-parse", `refs/remotes/origin/${branch}`]);
    });

    it("fails to fetch a base that origin does not have", async () => {
        const repository = repositoryAdding(
            {
                directory: directories.make("repo"),
                origin: directories.make("origin"),
                branch: "feature/x",
            },
            changeFiles("add-x"),
        );
        const operations = gitOperations({ git: isolatedGit, hooked: isolatedGit }, repository);

        expect(await operations.fetchBase("absent")).toMatchObject({ ok: false });
    });
});
