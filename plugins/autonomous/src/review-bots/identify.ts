// Who wrote a comment (design D2, D7): a bot's login ends in `[bot]`, which a user account of the same
// bare login lacks, and a hidden marker that counts tells an external review's reply from anyone's comment.

import { parseAttemptId } from "../attempts/record.ts";
import { parseMarkers, type MarkedComment } from "../publish/markers.ts";
import type { IsBot } from "../trust.ts";
import type { ReviewBot } from "./types.ts";

const BOT_SUFFIX = "[bot]";

export function bareLogin(login: string): string {
    return login.endsWith(BOT_SUFFIX) ? login.slice(0, -BOT_SUFFIX.length) : login;
}

// Whose text may be read as a review bot's: a login configured with `[bot]` is that bot's alone, never
// a user account's or an author's of unknown type; one configured without it is either's.
export const botOf = (author: string, bots: readonly ReviewBot[]): ReviewBot | null =>
    bots.find(({ login }) => login === author || login === bareLogin(author)) ?? null;

export const botPredicate =
    (bots: readonly ReviewBot[]): IsBot =>
    (login) =>
        botOf(login, bots) !== null;

// Whose marker never counts, for `commentRecords()` alone: it gives a bot's bare login and no type, so
// any account of that name is taken for the bot.
export const botNamePredicate =
    (bots: readonly ReviewBot[]): IsBot =>
    (login) =>
        bots.some((bot) => bareLogin(bot.login) === bareLogin(login));

const ROUND_STAGES = ["external-review", "wrap-up"] as const;

export type RoundStage = (typeof ROUND_STAGES)[number];

export function roundStage(value: string | undefined): RoundStage | null {
    return ROUND_STAGES.find((stage) => stage === value) ?? null;
}

export function roundReply(
    comment: MarkedComment,
    isBot: IsBot,
    stages: readonly RoundStage[] = ROUND_STAGES,
): { attempt: string; stage: RoundStage; state: string } | null {
    for (const marker of parseMarkers(comment, isBot)) {
        if (marker.kind !== "resolution") {
            continue;
        }
        const stage = roundStage(parseAttemptId(marker.attempt)?.stage);
        if (stage !== null && stages.includes(stage)) {
            return { attempt: marker.attempt, stage, state: marker.state };
        }
    }
    return null;
}

export function externalReviewReply(
    comment: MarkedComment,
    isBot: IsBot,
): { attempt: string; state: string } | null {
    const reply = roundReply(comment, isBot, ["external-review"]);
    return reply === null ? null : { attempt: reply.attempt, state: reply.state };
}
