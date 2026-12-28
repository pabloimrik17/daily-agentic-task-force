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

describe("the lagging stage label with an unstaged submodule change and ignore=all", () => {
    const directories = temporaryDirectories("lagging-er2-f3");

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

    function repositoryWithMovedSubmodule(ignore: (directory: string) => void): string {
        const library = directories.make("library");
        gitSync(["init", "-q", library]);
        gitSync(["-C", library, "config", "user.email", "t@example.com"]);
        gitSync(["-C", library, "config", "user.name", "t"]);
        gitSync(["-C", library, "commit", "-q", "--allow-empty", "-m", "one"]);
        gitSync(["-C", library, "commit", "-q", "--allow-empty", "-m", "two"]);
        const directory = repositoryAdding(
            {
                directory: directories.make("repo"),
                origin: directories.make("origin"),
                branch: BRANCH,
            },
            changeFiles("add-x"),
        );
        gitSync([
            "-C",
            directory,
            "-c",
            "protocol.file.allow=always",
            "submodule",
            "add",
            library,
            "vendor",
        ]);
        gitSync(["-C", directory, "commit", "-q", "-m", "add submodule"]);
        gitSync(["-C", directory, "push", "-q", "origin", `${BRANCH}:main`]);
        gitSync(["-C", `${directory}/vendor`, "checkout", "-q", "HEAD~1"]);
        ignore(directory);
        return directory;
    }

    it("control: lags on the moved submodule when no ignore setting is configured", async () => {
        const directory = repositoryWithMovedSubmodule(() => undefined);

        const result = await laggingLabel(environment(directory), "proposal");

        expect(result).toMatchObject({ ok: false });
        expect(JSON.stringify(result)).toContain("vendor");
    });

    it("lags when diff.ignoreSubmodules=all hides a moved submodule", async () => {
        const directory = repositoryWithMovedSubmodule((repository) => {
            gitSync(["-C", repository, "config", "diff.ignoreSubmodules", "all"]);
        });

        const result = await laggingLabel(environment(directory), "proposal");

        expect(result).toMatchObject({ ok: false });
        expect(JSON.stringify(result)).toContain("vendor");
    });

    it("lags when submodule.vendor.ignore=all hides a moved submodule", async () => {
        const directory = repositoryWithMovedSubmodule((repository) => {
            gitSync(["-C", repository, "config", "submodule.vendor.ignore", "all"]);
        });

        const result = await laggingLabel(environment(directory), "proposal");

        expect(result).toMatchObject({ ok: false });
        expect(JSON.stringify(result)).toContain("vendor");
    });
});
