// The decision threads of wrap-up rounds (spec review-bots, "Decision threads in the report of a
// wrap-up"; spec work-selection, "A task waiting for replies in its decision threads is excluded";
// design D3 of add-wrap-up-stage). The runner posts with the person's own account, so its hidden
// marker, not the author, tells its comments from a reply (ADR 0008).

import { parseAttemptId } from "../attempts/record.ts";
import type { ReviewThread, ThreadComment } from "../pull-request/port.ts";
import { type Marker, parseMarkers } from "../publish/markers.ts";
import { isTrustedAuthor } from "../trust.ts";
import { roundReply } from "./identify.ts";

const STAGE = "wrap-up";

export type IsBot = (login: string) => boolean;

type DecisionMarker = Extract<Marker, { kind: "decision" }>;

// The wrap-up decision a comment carries, of its highest round, or null. The marker sits on the
// first comment of a thread of its own, or on a reply in a finding's thread.
function decisionMarker(comment: ThreadComment): { marker: DecisionMarker; round: number } | null {
    let found: { marker: DecisionMarker; round: number } | null = null;
    for (const marker of parseMarkers(comment.body)) {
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

function askedIn(comment: ThreadComment): number | null {
    return decisionMarker(comment)?.round ?? null;
}

// The highest round that asked anywhere, resolved threads included: it is the latest round that
// asked, so an earlier round's decision, already replied to, is not read again.
function latestRound(threads: readonly ReviewThread[]): number | null {
    const rounds = threads.flatMap(({ comments }) => comments.flatMap((c) => askedIn(c) ?? []));
    return rounds.length === 0 ? null : Math.max(...rounds);
}

// Whether the comment's author is trusted (spec review-bots, "Trusted authors"). GitHub's
// association is absent for an author it gives none, who is not trusted.
export function trustedComment(
    { author, association }: Pick<ThreadComment, "author" | "association">,
    isBot: IsBot,
): boolean {
    return isTrustedAuthor({ login: author, association: association ?? null }, isBot);
}

// A trusted person's comment that carries no marker of the runner. A review bot is trusted by
// `isTrustedAuthor` and is no reply.
export function isReply(comment: ThreadComment, isBot: IsBot): boolean {
    return (
        parseMarkers(comment.body).length === 0 &&
        !isBot(comment.author) &&
        trustedComment(comment, isBot)
    );
}

function unreplied({ comments }: ReviewThread, round: number, isBot: IsBot): boolean {
    const asked = comments.findLastIndex((comment) => askedIn(comment) === round);
    return asked !== -1 && !comments.slice(asked + 1).some((comment) => isReply(comment, isBot));
}

// The open decision threads of the latest wrap-up round that hold no reply.
export function threadsWithoutReply(
    threads: readonly ReviewThread[],
    isBot: IsBot,
): ReviewThread[] {
    const round = latestRound(threads);
    return round === null
        ? []
        : threads.filter((thread) => !thread.resolved && unreplied(thread, round, isBot));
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
    const asked = comments.findLastIndex((comment) => askedIn(comment) !== null);
    const comment = comments[asked];
    const found = comment === undefined ? null : decisionMarker(comment);
    const after = comments.slice(asked + 1);
    if (found === null || after.some(({ body }) => roundReply(body) !== null)) {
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
    let offered = false;
    for (const comment of comments) {
        offered ||= decisionMarker(comment)?.marker.options?.includes(ADOPT) === true;
        if (offered && isReply(comment, isBot) && optionOf(comment.body, [ADOPT]).option !== null) {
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
