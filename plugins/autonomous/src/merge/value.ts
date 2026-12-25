// The values of the merge question (spec ready-to-merge-stage, "The merge question"; design D4 and
// D6): `merge@<head commit>`, which brings back the commit the human saw, and `later`.

export const LATER = "later";

const MERGE = "merge@";

// A full sha, or an abbreviation of one; sha-256 repositories have 64 hex digits.
const SHA = /^[0-9a-f]{7,64}$/;

export const mergeValue = (head: string) => `${MERGE}${head}`;

// The head commit a `merge@<head>` value names, or null for any other value.
export function answeredHead(value: string): string | null {
    const head = value.startsWith(MERGE) ? value.slice(MERGE.length) : "";
    return SHA.test(head) ? head : null;
}

export function isMergeAnswer(value: string): boolean {
    return value === LATER || answeredHead(value) !== null;
}
