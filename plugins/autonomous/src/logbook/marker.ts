// GitHub does not show this first line of an entry: it ties a comment to its attempt, so neither
// log mode nor discard publishes a second entry for one.

import type { AttemptId } from "../attempts/record.ts";
import type { PullRequestComment } from "../pull-request/port.ts";
import { isMarkerAuthor } from "../trust.ts";

export const LOGGED_SCHEMA = "autonomous.logged.v1";

export function logbookMarker(attempt: AttemptId): string {
    return `<!-- autonomous:logbook ${attempt} -->`;
}

// Only a comment whose marker counts is an entry: a stranger can copy the line.
export function hasEntry(
    comments: readonly PullRequestComment[],
    attempt: AttemptId,
    isBot: (login: string) => boolean,
): boolean {
    const marker = logbookMarker(attempt);
    return comments.some(
        ({ author: login, association, isOwn, body }) =>
            body.trimStart().startsWith(marker) &&
            isMarkerAuthor({ login, association: association ?? null, isOwn }, isBot),
    );
}
