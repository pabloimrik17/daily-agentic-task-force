// Every reason a pull request is not settled is a line of the run's report, so each one names what is
// missing.

import type { PullRequestState, ReviewThread } from "../pull-request/port.ts";
import type { IsBot } from "../trust.ts";
import { MINUTE_MS, type BotStatus, type PullRequestChecks } from "./classify.ts";
import { roundReply, type RoundStage } from "./identify.ts";

export interface Settled {
    settled: boolean;
    reasons: string[]; // empty when settled
}

interface SettledInput {
    state: PullRequestState;
    bots: readonly BotStatus[];
    checks: PullRequestChecks;
    threads: readonly ReviewThread[];
    isBot: IsBot; // a configured review bot's login
    answerWaitMinutes: number;
    now: Date;
}

function botReason({ bot, state }: BotStatus): string[] {
    if (state.kind === "reviewing") {
        return [`${bot} is reviewing, ${state.minutesLeft} minutes left`];
    }
    return state.kind === "waiting" ? [`${bot} is waiting, ${state.minutesLeft} minutes left`] : [];
}

interface Reply {
    at: number;
    stage: RoundStage;
}

// A push resets the wait of a round that pushed nothing, because the bots then answer through their
// check runs.
function newestReply({ threads, isBot }: SettledInput, after: number): Reply | null {
    let newest: Reply | null = null;
    for (const comment of threads.flatMap(({ comments }) => comments)) {
        const at = Date.parse(comment.createdAt);
        const isNewer: boolean = at > after && (newest === null || at > newest.at);
        const reply: ReturnType<typeof roundReply> = isNewer ? roundReply(comment, isBot) : null;
        if (reply !== null) {
            newest = { at, stage: reply.stage };
        }
    }
    return newest;
}

const STAGE_NAMES: Readonly<Record<RoundStage, string>> = {
    "external-review": "external review",
    "wrap-up": "wrap-up",
};

function answerReason(input: SettledInput): string[] {
    const reply = newestReply(input, Date.parse(input.state.head.committedAt));
    if (reply === null) {
        return [];
    }
    const left = reply.at + input.answerWaitMinutes * MINUTE_MS - input.now.getTime();
    return left > 0
        ? [
              `the review bots have ${Math.ceil(left / MINUTE_MS)} minutes left to answer the last ${STAGE_NAMES[reply.stage]} reply`,
          ]
        : [];
}

export function settledOf(input: SettledInput): Settled {
    const running = input.checks.running.map(({ name }) => name);
    const reasons = [
        ...(input.state.draft ? ["the pull request is a draft"] : []),
        ...(running.length === 0 ? [] : [`checks still running: ${running.join(", ")}`]),
        ...input.bots.flatMap(botReason),
        ...answerReason(input),
    ];
    return { settled: reasons.length === 0, reasons };
}
