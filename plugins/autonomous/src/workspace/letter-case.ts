// Branch names on a disk that ignores letter case. Git keeps a ref in a file of its name, so there
// two names can be one ref, and a ref is listed under the folder that another branch made first.

import type { Exec } from "../exec.ts";
import type { FetchedBranches } from "./fetched-branches.ts";
import { gitOutput } from "./worktrees.ts";

export type Refs = ReadonlyMap<string, string>; // the commit of each ref, by its full name

const LOCAL = "refs/heads/";

export async function branchRefs(git: Exec, repository: string): Promise<Refs> {
    const args = ["for-each-ref", "--format=%(refname) %(objectname)", LOCAL];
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

export const localBranches = (refs: Refs): ReadonlyMap<string, string> =>
    new Map([...refs].map(([ref, commit]) => [ref.slice(LOCAL.length), commit]));

// The names that Git lists and that differ from `name` only in the letter case of the folder.
function inOtherFolders(refs: Refs, name: string): string[] {
    const base = name.slice(name.lastIndexOf("/") + 1);
    return [...localBranches(refs).keys()].filter(
        (other) => sameButCase(other, name) && other.endsWith(`/${base}`),
    );
}

// The commit of a local branch, also when it is listed under another spelling of its folder, unless
// GitHub has a branch of another spelling: then the one here is taken for that branch.
export async function localCommit(
    git: Exec,
    repository: string,
    refs: Refs,
    { name, fetched }: { name: string; fetched: FetchedBranches },
): Promise<string | null> {
    const listed = refs.get(LOCAL + name) ?? null;
    const isOnGitHub = [...fetched.keys()].some((other) => sameButCase(other, name));
    if (isOnGitHub || inOtherFolders(refs, name).length === 0) {
        return listed;
    }
    const found = await resolved(git, repository, [LOCAL + name]);
    return found.get(LOCAL + name) ?? listed;
}

// Whether a fast-forward to `commit` may pass over the commit that Git lists for the branch, as an old
// packed one: `commit` has all of it. One that is `by` commits behind can be the one that was read.
async function isOldCopy(
    git: Exec,
    repository: string,
    listed: string,
    { commit, by }: { commit: string; by: number },
): Promise<boolean> {
    const args = ["rev-list", "--left-right", "--count", `${listed}...${commit}`];
    const counted = await gitOutput(git, repository, args);
    const [ahead, behind] = counted.trim().split("\t").map(Number);
    return ahead === 0 && behind !== by;
}

// The other spellings by which Git lists a local branch, the one at its newest commit first. None when
// the branch is to be moved by its own name. The reading found it `by` commits behind `commit`.
export async function otherSpellings(
    git: Exec,
    repository: string,
    name: string,
    read: { commit: string; by: number },
): Promise<string[]> {
    const refs = await branchRefs(git, repository);
    const others = inOtherFolders(refs, name);
    if (others.length === 0) {
        return [];
    }
    const listed = refs.get(LOCAL + name);
    const newest = (await resolved(git, repository, [LOCAL + name])).get(LOCAL + name);
    if (newest === undefined || newest === listed) {
        return [];
    }
    if (listed !== undefined && !(await isOldCopy(git, repository, listed, read))) {
        return [];
    }
    const spelling = others.find((other) => refs.get(LOCAL + other) === newest);
    if (spelling !== undefined) {
        return [spelling, ...others.filter((other) => other !== spelling)];
    }
    if (newest !== read.commit) {
        throw new Error(`Git finds ${name} at ${newest} and lists it at another commit`);
    }
    return [];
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
