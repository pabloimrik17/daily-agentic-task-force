// The branches the last fetch in a directory took from `origin`, read from FETCH_HEAD. It has the
// names and commits as GitHub gave them, where a disk that ignores letter case can store two names
// as one ref, or a name under the spelling of another.

import { readFile } from "node:fs/promises";

import type { Exec } from "../exec.ts";
import { gitOutput } from "./worktrees.ts";

export type FetchedBranches = ReadonlyMap<string, string>; // the commit of each branch, by its name

// A branch name can hold quotes, but no space.
const BRANCH_LINE = /^([\da-f]{40}|[\da-f]{64})\t(?:not-for-merge)?\tbranch '([^ \t]+)' of (.+)$/;

// FETCH_HEAD has the URL without its credentials, its last slashes and its `.git`.
function bareUrl(url: string): string {
    return url.replace(/^([a-z][\w+.-]*:\/\/)?[^/]*@/i, "$1").replace(/(?:\/|\.git)+$/, "");
}

function branchesFrom(origin: string, fetchHead: string): FetchedBranches {
    const branches = new Map<string, string>();
    for (const line of fetchHead.split("\n")) {
        const [, commit, name, url] = BRANCH_LINE.exec(line) ?? [];
        if (commit !== undefined && name !== undefined && bareUrl(url ?? "") === bareUrl(origin)) {
            branches.set(name, commit);
        }
    }
    return branches;
}

// Any other fetch in the directory overwrites FETCH_HEAD, so a branch it does not name may still be
// on GitHub, and the lines of another remote are left out. What cannot be read names no branch.
export async function lastFetched(git: Exec, directory: string): Promise<FetchedBranches> {
    try {
        const args = ["rev-parse", "--path-format=absolute", "--git-path", "FETCH_HEAD"];
        const path = (await gitOutput(git, directory, args)).trim();
        const fetchHead = await readFile(path, "utf8");
        const origin = await gitOutput(git, directory, ["remote", "get-url", "origin"]);
        return branchesFrom(origin.trim(), fetchHead);
    } catch {
        return new Map();
    }
}
