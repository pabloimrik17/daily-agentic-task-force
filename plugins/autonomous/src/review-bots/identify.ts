// Who wrote a comment (design D2, D7): GraphQL names a bot without the `[bot]` suffix REST gives
// it, and a hidden marker, not the author, tells an external review's reply from anyone's comment.

import { parseAttemptId } from "../attempts/record.ts";
import { parseMarkers } from "../publish/markers.ts";
import type { ReviewBot } from "./types.ts";

const BOT_SUFFIX = "[bot]";

export function bareLogin(login: string): string {
    return login.endsWith(BOT_SUFFIX) ? login.slice(0, -BOT_SUFFIX.length) : login;
}

export function botOf(author: string, bots: readonly ReviewBot[]): ReviewBot | null {
    const bare = bareLogin(author);
    return bots.find(({ login }) => bareLogin(login) === bare) ?? null;
}

// The stages whose rounds answer threads with a resolution marker (design D1 of add-wrap-up-stage).
const ROUND_STAGES = ["external-review", "wrap-up"] as const;

export type RoundStage = (typeof ROUND_STAGES)[number];

export function roundStage(value: string | undefined): RoundStage | null {
    return ROUND_STAGES.find((stage) => stage === value) ?? null;
}

// The attempt of a round of one of `stages` that wrote the comment as a reply, or null.
export function roundReply(
    body: string,
    stages: readonly RoundStage[] = ROUND_STAGES,
): { attempt: string; stage: RoundStage; state: string } | null {
    for (const marker of parseMarkers(body)) {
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

// The attempt of the external review that wrote the comment as a reply, or null.
export function externalReviewReply(body: string): { attempt: string; state: string } | null {
    const reply = roundReply(body, ["external-review"]);
    return reply === null ? null : { attempt: reply.attempt, state: reply.state };
}
