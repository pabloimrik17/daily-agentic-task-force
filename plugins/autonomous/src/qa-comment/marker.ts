// The hidden, versioned marker of a QA comment (spec qa-evidence, "The hidden marker of a QA
// comment"; design D6). It names the attempt and the digest of the record the comment was written
// from, so a second run finds the comment, and tells a stale one from a current one. It tells a QA
// comment from any other comment of the pull request only when it counts (src/trust.ts).

import type { PullRequestComment } from "../pull-request/port.ts";
import { isMarkerAuthor } from "../trust.ts";

export interface QaMarker {
    attempt: string;
    digest: string; // sha256 hex of the exact qa.json bytes
}

const TOKEN = /^[^\s=]+$/u;
const DIGEST = /^[0-9a-f]+$/u;
const MARKER = /^<!-- autonomous:qa v1 attempt=([^\s=]+) digest=([0-9a-f]+) -->$/u;

export function renderQaMarker({ attempt, digest }: QaMarker): string {
    if (!TOKEN.test(attempt)) {
        throw new Error(
            `a marker's attempt cannot hold whitespace or "=": ${JSON.stringify(attempt)}`,
        );
    }
    if (!DIGEST.test(digest)) {
        throw new Error(`a marker's digest must be hex: ${JSON.stringify(digest)}`);
    }
    return `<!-- autonomous:qa v1 attempt=${attempt} digest=${digest} -->`;
}

// Only the first line of the body counts: text a scenario quotes never forges a marker.
function readQaMarker(body: string): QaMarker | null {
    const [first = ""] = body.trimStart().split("\n", 1);
    const match = MARKER.exec(first.trimEnd());
    return match === null ? null : { attempt: match[1] ?? "", digest: match[2] ?? "" };
}

// Null when the comment holds no marker, or one that does not count.
export const parseQaMarker = (
    { author: login, association, isOwn, body }: PullRequestComment,
    isBot: (login: string) => boolean,
): QaMarker | null =>
    isMarkerAuthor({ login, association: association ?? null, isOwn }, isBot)
        ? readQaMarker(body)
        : null;
