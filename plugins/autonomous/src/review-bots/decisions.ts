// The runner posts with the person's own account, so between that account's comments its hidden marker
// tells its own from a reply (ADR 0008). Whose markers count: src/trust.ts.

import { parseAttemptId } from "../attempts/record.ts";
import type { ReviewThread, ThreadComment } from "../pull-request/port.ts";
import { parseMarkers, type Marker } from "../publish/markers.ts";
import { isTrustedAuthor, type IsBot } from "../trust.ts";
import { roundReply } from "./identify.ts";

const STAGE = "wrap-up";

type DecisionMarker = Extract<Marker, { kind: "decision" }>;

// The marker sits on the first comment of a thread of its own, or on a reply in a finding's thread.
function decisionMarker(
    comment: ThreadComment,
    isBot: IsBot,
): { marker: DecisionMarker; round: number } | null {
    let found: { marker: DecisionMarker; round: number } | null = null;
    for (const marker of parseMarkers(comment, isBot)) {
        if (marker.kind !== "decision") {
            continue;
        }
        const attempt = parseAttemptId(marker.attempt);
        if (attempt?.stage === STAGE && (found === null || attempt.attempt > found.round)) {
            found = { marker, round: attempt.attempt };
        }
    }
    return found;
}

const askedIn = (comment: ThreadComment, isBot: IsBot): number | null =>
    decisionMarker(comment, isBot)?.round ?? null;

// The highest round that asked anywhere, resolved threads included: it is the latest round that
// asked, so an earlier round's decision, already replied to, is not read again.
function latestRound(threads: readonly ReviewThread[], isBot: IsBot): number | null {
    const rounds = threads.flatMap(({ comments }) =>
        comments.flatMap((c) => askedIn(c, isBot) ?? []),
    );
    return rounds.length === 0 ? null : Math.max(...rounds);
}

// GitHub's association is absent for an author it gives none, who is not trusted.
export function isTrustedComment(
    { author, association }: Pick<ThreadComment, "author" | "association">,
    isBot: IsBot,
): boolean {
    return isTrustedAuthor({ login: author, association: association ?? null }, isBot);
}

// A comment is read when its author is trusted or its marker counts; any other only ever gives its link.
export const isReadComment = (comment: ThreadComment, isBot: IsBot): boolean =>
    isTrustedComment(comment, isBot) || parseMarkers(comment, isBot).length > 0;

export const readComments = ({ comments }: ReviewThread, isBot: IsBot): ThreadComment[] =>
    comments.filter((comment) => isReadComment(comment, isBot));

// The links of the unresolved threads whose first comment is not read: a stranger's.
export const leftOutThreadLinks = (threads: readonly ReviewThread[], isBot: IsBot): string[] =>
    threads
        .filter(({ resolved }) => !resolved)
        .flatMap(({ comments }) => comments.slice(0, 1))
        .flatMap((first) => (isReadComment(first, isBot) ? [] : first.url));

export const leftOutLinks = ({ comments }: ReviewThread, isBot: IsBot): string[] =>
    comments.flatMap((comment) => (isReadComment(comment, isBot) ? [] : comment.url));

// A review bot is trusted by `isTrustedAuthor` yet is no reply.
export function isReply(comment: ThreadComment, isBot: IsBot): boolean {
    return (
        parseMarkers(comment, isBot).length === 0 &&
        !isBot(comment.author) &&
        isTrustedComment(comment, isBot)
    );
}

function isUnreplied({ comments }: ReviewThread, round: number, isBot: IsBot): boolean {
    const asked = comments.findLastIndex((comment) => askedIn(comment, isBot) === round);
    return asked !== -1 && comments.slice(asked + 1).every((comment) => !isReply(comment, isBot));
}

export function threadsWithoutReply(
    threads: readonly ReviewThread[],
    isBot: IsBot,
): ReviewThread[] {
    const round = latestRound(threads, isBot);
    return round === null
        ? []
        : threads.filter((thread) => !thread.resolved && isUnreplied(thread, round, isBot));
}

export interface Decided {
    attempt: string; // the round that asked
    finding: string; // the entry it asked on
    options: readonly string[]; // the reply words the decision lists
    reply: ThreadComment; // the latest reply of a trusted person: the decision
}

// The thread's latest decision with its latest reply, or null: when the thread holds no decision,
// no reply follows it, or a round answered after it, which carried it out or put it again.
export function decidedIn({ comments }: ReviewThread, isBot: IsBot): Decided | null {
    const asked = comments.findLastIndex((comment) => askedIn(comment, isBot) !== null);
    const comment = comments[asked];
    const found = comment === undefined ? null : decisionMarker(comment, isBot);
    const after = comments.slice(asked + 1);
    if (found === null || after.some((later) => roundReply(later, isBot) !== null)) {
        return null;
    }
    const reply = after.findLast((comment) => isReply(comment, isBot));
    return reply === undefined
        ? null
        : {
              attempt: found.marker.attempt,
              finding: found.marker.finding,
              options: found.marker.options ?? [],
              reply,
          };
}

const ADOPT = "adopt";

// The trusted reply that adopted an untrusted author's thread, picking `adopt` among a decision's
// options: the thread stays adopted after a round answers it.
export function adoptedIn({ comments }: ReviewThread, isBot: IsBot): ThreadComment | null {
    let isOffered = false;
    for (const comment of comments) {
        isOffered ||= decisionMarker(comment, isBot)?.marker.options?.includes(ADOPT) === true;
        if (
            isOffered &&
            isReply(comment, isBot) &&
            optionOf(comment.body, [ADOPT]).option !== null
        ) {
            return comment;
        }
    }
    return null;
}

// The option a reply's first word names, null when the decision lists no such word, so it is put
// again, and the rest of the reply as its reason.
export function optionOf(
    reply: string,
    options: readonly string[],
): { option: string | null; reason: string } {
    const text = reply.trim();
    const word = /^\S*/u.exec(text)?.[0] ?? "";
    return { option: options.includes(word) ? word : null, reason: text.slice(word.length).trim() };
}
