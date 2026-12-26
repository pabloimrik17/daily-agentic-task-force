import { basename } from "node:path";

import type { Exec } from "../exec.ts";
import type { Wait } from "../read-back.ts";
import type { RunContext } from "../runner.ts";
import { GH } from "./failures.ts";
import { forgeCalls } from "./forge-calls.ts";
import type { ForgeResolution } from "./forge.ts";
import { createForges, type Forges } from "./forges.ts";
import { gitOperations } from "./git-operations.ts";
import { gitHubPullRequests } from "./github.ts";
import type { PullRequests, PullRequestsFactory } from "./port.ts";

const refused: Exec = () => Promise.resolve({ ok: false, error: "no command was expected" });

/** The execs of `createForges`: `git` answers the origin of each directory, and nothing else runs. */
export function fakeForgeExecs(given: {
    origins?: Record<string, string>; // the URL by directory
    gh?: (directory: string) => Exec;
    git?: Exec; // the commands that do not read the remotes
}) {
    const { origins = {}, gh = () => refused, git = refused } = given;
    const reading: Exec = (args) => {
        const [, directory = "", command] = args;
        const url = origins[directory];
        if (command !== "remote") {
            return git(args);
        }
        const stdout = args.includes("get-url") ? `${url}\n` : "origin\n";
        return Promise.resolve(
            url === undefined
                ? { ok: false, error: "git failed: fatal: not a git repository" }
                : { ok: true, stdout },
        );
    };
    return { git: reading, hooked: git, ssh: refused, gh };
}

/** `pullRequests` for every directory, each one a GitHub repository of acme with no failed read. */
export function fakeForges(pullRequests: PullRequestsFactory): Forges {
    const { traits } = createForges(fakeForgeExecs({}));
    return {
        pullRequests,
        selecting: pullRequests,
        resolve: (directory): Promise<ForgeResolution> =>
            Promise.resolve({
                kind: "known",
                repository: { forge: "github", owner: "acme", name: basename(directory) },
            }),
        failureOf: () => Promise.resolve(null),
        failures: () => [],
        traits,
    };
}

/** The two entries of a run's context that reach pull requests, on one factory. */
export function forgeIo(
    pullRequests: PullRequestsFactory,
): Pick<RunContext["io"], "pullRequests" | "forges"> {
    return { pullRequests, forges: fakeForges(pullRequests) };
}

/** The GitHub adapter and the Git operations on fake execs, with no failure recorded. */
export function gitHubPort(
    execs: { gh: Exec; git: Exec; hooked: Exec; wait?: Wait },
    directory: string,
): PullRequests {
    return {
        ...gitOperations(execs, directory),
        ...gitHubPullRequests(forgeCalls({ cli: GH, exec: execs.gh }), execs.wait),
    };
}
