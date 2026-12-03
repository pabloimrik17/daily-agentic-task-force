// A person's standing request for changes (spec work-selection, "A task waiting for a person's
// review is excluded"; design D2 of add-wrap-up-stage). Provisional: it stands in for the wrap-up
// report's open items until that report (task 4.2) lands, which should replace `openBesides`.

import type { PullRequestChecks } from "../review-bots/classify.ts";
import type { Review, ReviewThread, ThreadComment } from "../pull-request/port.ts";
import { bareLogin, roundReply } from "../review-bots/identify.ts";
import { isTrustedAuthor } from "../trust.ts";

type IsBot = (login: string) => boolean;

// Merge states of a pull request that cannot merge as it is: a conflict with the base, or behind it.
const CONFLICTING = ["DIRTY", "BEHIND"];

function latestReviews(reviews: readonly Review[]): Review[] {
    const latest = new Map<string, Review>();
    for (const review of reviews.filter(({ state }) => state !== "PENDING")) {
        latest.set(bareLogin(review.author), review);
    }
    return [...latest.values()].filter(({ state }) => state === "CHANGES_REQUESTED");
}

// The persons whose latest review requests changes, in the order of their reviews.
export function requestingPersons(reviews: readonly Review[], isBot: IsBot): string[] {
    return latestReviews(reviews)
        .filter(({ author, association }) => {
            const trusted = { login: author, association: association ?? null };
            return !isBot(author) && isTrustedAuthor(trusted, isBot);
        })
        .map(({ author }) => author);
}

const trusted = ({ author, association }: ThreadComment, isBot: IsBot) =>
    isTrustedAuthor({ login: author, association: association ?? null }, isBot);

// A thread is answered when the last comment of a trusted author is a reply of a round (spec
// review-bots, "Threads accounted for in the report of a wrap-up"). Only a wrap-up round's reply
// answers a person's thread: a person's unresolved thread is reported whoever replied, and it is the
// wrap-up round's own answer that leaves the person to review again. One that asks a decision is
// open here, and selection waits for its reply first.
function answered({ comments }: ReviewThread, isBot: IsBot): boolean {
    const [first] = comments;
    const last = comments.findLast((comment) => trusted(comment, isBot));
    if (first === undefined || last === undefined) {
        return false;
    }
    const stages = isBot(first.author) ? undefined : (["wrap-up"] as const);
    return roundReply(last.body, stages) !== null;
}

// An unresolved thread nobody answered, whoever started it: a thread of an untrusted author keeps
// the report from being quiet.
function opened(thread: ReviewThread, isBot: IsBot): boolean {
    return !thread.resolved && !answered(thread, isBot);
}

export interface OpenInput {
    threads: readonly ReviewThread[];
    checks: PullRequestChecks;
    mergeState: string;
}

// Whether anything but the persons' requests is open: a thread nobody answered, a failed check or
// a conflict with the base. A review bot's request for changes is not, once its threads are
// answered or resolved.
export function openBesides(input: OpenInput, isBot: IsBot): boolean {
    return (
        input.checks.failed.length > 0 ||
        CONFLICTING.includes(input.mergeState) ||
        input.threads.some((thread) => opened(thread, isBot))
    );
}
