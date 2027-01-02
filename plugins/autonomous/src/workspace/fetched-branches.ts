// The branches that a fetch of all of them took from GitHub, read from its own output. It has the
// names and commits as GitHub gave them, as long as no other refspec writes into origin: the fetch
// has `--refmap=` for that. A disk that ignores letter case can store two names as one ref, or a name
// under the spelling of another, and another fetch in the same clone overwrites FETCH_HEAD and the
// refs of origin, but not this.

export type FetchedBranches = ReadonlyMap<string, string>; // the commit of each branch, by its name

// Of `--porcelain --verbose`: <flag> <old commit> <new commit> <ref>, where "-" is a removed ref.
const LINE = /^[^-] [\da-f]+ ([\da-f]+) refs\/remotes\/origin\/([^ ]+)$/;

// "!" is a ref that Git did not update. Only the output of a fetch that failed has one.
const REJECTED = /^! [\da-f]+ [\da-f]+ ([^ ]+)$/;

export const rejectedRefs = (printed: string): string[] =>
    printed.split("\n").flatMap((line) => REJECTED.exec(line)?.[1] ?? []);

export function branchesIn(printed: string): FetchedBranches {
    return new Map(
        printed.split("\n").flatMap((line) => {
            const [, commit, name] = LINE.exec(line) ?? [];
            return commit === undefined || name === undefined ? [] : [[name, commit] as const];
        }),
    );
}
