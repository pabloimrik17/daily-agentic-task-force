// The replies in the decision threads of a task's latest wrap-up round (spec work-selection, "A task
// waiting for replies in its decision threads is excluded"; design D3 of add-wrap-up-stage). The
// runner posts with the person's own account, so its hidden marker, not the author, tells its
// comments from a reply (ADR 0008).

import { parseAttemptId } from "../attempts/record.ts";
import type { ReviewThread, ThreadComment } from "../pull-request/port.ts";
import { parseMarkers } from "../publish/markers.ts";
import { isTrustedAuthor } from "../trust.ts";

const STAGE = "wrap-up";

// The wrap-up round whose decision a comment carries, or null. The marker sits on the first comment
// of a thread of its own, or on a reply in a finding's thread.
function askedIn(comment: ThreadComment): number | null {
    const rounds = parseMarkers(comment.body).flatMap((marker) => {
        const attempt = marker.kind === "decision" ? parseAttemptId(marker.attempt) : null;
        return attempt?.stage === STAGE ? [attempt.attempt] : [];
    });
    return rounds.length === 0 ? null : Math.max(...rounds);
}

// The highest round that asked anywhere, resolved threads included: it is the latest round that
// asked, so an earlier round's decision, already replied to, is not read again.
function latestRound(threads: readonly ReviewThread[]): number | null {
    const rounds = threads.flatMap(({ comments }) => comments.flatMap((c) => askedIn(c) ?? []));
    return rounds.length === 0 ? null : Math.max(...rounds);
}

// A trusted person's comment that carries no marker of the runner. A review bot is trusted by
// `isTrustedAuthor` and is no reply.
function isReply(comment: ThreadComment, isBot: (login: string) => boolean): boolean {
    const author = { login: comment.author, association: comment.association ?? null };
    return (
        parseMarkers(comment.body).length === 0 &&
        !isBot(comment.author) &&
        isTrustedAuthor(author, isBot)
    );
}

function unreplied(
    { comments }: ReviewThread,
    round: number,
    isBot: (login: string) => boolean,
): boolean {
    const asked = comments.findLastIndex((comment) => askedIn(comment) === round);
    return asked !== -1 && !comments.slice(asked + 1).some((comment) => isReply(comment, isBot));
}

// The open decision threads of the latest wrap-up round that hold no reply.
export function threadsWithoutReply(
    threads: readonly ReviewThread[],
    isBot: (login: string) => boolean,
): ReviewThread[] {
    const round = latestRound(threads);
    return round === null
        ? []
        : threads.filter((thread) => !thread.resolved && unreplied(thread, round, isBot));
}
