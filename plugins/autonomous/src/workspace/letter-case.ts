// Branch names on a disk that ignores letter case. Git keeps a ref in a file of its name, so there
// two names can be one ref, and a ref is listed under the folder that another branch made first.

import type { Exec } from "../exec.ts";
import type { FetchedBranches } from "./fetch-head.ts";
import { gitOutput } from "./worktrees.ts";

export type Refs = ReadonlyMap<string, string>; // the commit of each ref, by its full name

const LOCAL = "refs/heads/";
const REMOTE = "refs/remotes/origin/";

export async function branchRefs(git: Exec, repository: string): Promise<Refs> {
    const args = ["for-each-ref", "--format=%(refname) %(objectname)", LOCAL, REMOTE];
    const listed = await gitOutput(git, repository, args);
    return new Map(
        listed
            .split("\n")
            .filter((line) => line !== "")
            .map((line) => line.split(" ", 2) as [string, string]),
    );
}

export const sameButCase = (one: string, other: string) =>
    one !== other && one.toLowerCase() === other.toLowerCase();

// The commit that Git gives for each of the `refs`, without those that it does not find.
async function resolved(git: Exec, repository: string, refs: string[]): Promise<Refs> {
    const args = ["cat-file", "--batch-check=%(objectname)"];
    const answers = await gitOutput(git, repository, args, refs.map((ref) => `${ref}\n`).join(""));
    const lines = answers.split("\n");
    return new Map(
        refs
            .map((ref, index) => [ref, lines[index] ?? ""] as const)
            .filter(([, answer]) => /^[\da-f]+$/.test(answer)),
    );
}

function under(refs: Refs, prefix: string): Map<string, string> {
    return new Map(
        [...refs]
            .filter(([ref]) => ref.startsWith(prefix))
            .map(([ref, commit]) => [ref.slice(prefix.length), commit]),
    );
}

export const localBranches = (refs: Refs) => under(refs, LOCAL);

// The commit of a local branch, also when it is listed under another spelling of its folder, unless
// GitHub has a branch of another spelling: then the one here is taken for that branch.
export async function localCommit(
    git: Exec,
    repository: string,
    refs: Refs,
    { name, fetched }: { name: string; fetched: FetchedBranches },
): Promise<string | null> {
    const listed = refs.get(LOCAL + name) ?? null;
    const base = name.slice(name.lastIndexOf("/") + 1);
    const isRespelt = (other: string) => sameButCase(other, name);
    const isHere = [...localBranches(refs).keys()].some(
        (other) => isRespelt(other) && other.endsWith(`/${base}`),
    );
    if (!isHere || [...fetched.keys()].some(isRespelt)) {
        return listed;
    }
    const found = await resolved(git, repository, [LOCAL + name]);
    return found.get(LOCAL + name) ?? listed;
}

// The branches of GitHub by name. The names and commits that were fetched are GitHub's own. When the
// ref of one is not at its commit, the disk keeps it under another spelling, which is no branch.
export function originBranches(refs: Refs, fetched: FetchedBranches): ReadonlyMap<string, string> {
    const misspelt = new Set(
        [...fetched]
            .filter(([name, commit]) => refs.get(REMOTE + name) !== commit)
            .map(([name]) => name.toLowerCase()),
    );
    const listed = [...under(refs, REMOTE)].filter(([name]) => !misspelt.has(name.toLowerCase()));
    return new Map([...listed, ...fetched]);
}

// Whether two spellings are one local branch: Git finds both, but does not list both. It can list
// both when one is a packed leftover, and then this does not see it.
export async function isOneBranch(
    git: Exec,
    repository: string,
    one: string,
    other: string,
): Promise<boolean> {
    const both = [LOCAL + one, LOCAL + other];
    const found = await resolved(git, repository, both);
    if (found.size < both.length) {
        return false;
    }
    const refs = await branchRefs(git, repository);
    return !both.every((ref) => refs.has(ref));
}
