// Carrying out a person's decision in a wrap-up, and the threads of authors who are not trusted, which
// no other stage's record links. Read from the pull request's threads before anything is posted, so a
// record at fault publishes nothing.

import { parseAttemptId } from "../attempts/record.ts";
import type { ReviewThread, ThreadComment } from "../pull-request/port.ts";
import type { Result } from "../result.ts";
import { adoptedIn, isReadComment, isReply, optionOf } from "../review-bots/decisions.ts";
import { botPredicate } from "../review-bots/identify.ts";
import type { ReviewBot } from "../review-bots/types.ts";
import type { IsBot } from "../trust.ts";
import { parseMarkers, threadMarker } from "./markers.ts";
import type { Published } from "./outcome.ts";
import type { CarriedDecision, RecordEntry } from "./record.ts";

const STAGE = "wrap-up";
const HITL = "HITL";
const ADOPT = "adopt";
const UNTRUSTED_WORDS: readonly string[] = [ADOPT, "dismiss"];

export interface DecidedInput {
    attempt: string;
    entries: readonly RecordEntry[];
    threads: readonly ReviewThread[];
    bots: readonly ReviewBot[]; // review.external.bots
    // The task's autonomy label, read only for a decision made in the session.
    autonomy: () => Promise<Result<string | null>>;
}

type Starter = "runner" | "bot" | "person" | "untrusted" | "adopted";

const isUntrustedThread = ({ comments }: ReviewThread, isBot: IsBot): boolean => {
    const first = comments[0];
    return first === undefined || !isReadComment(first, isBot);
};

function starterOf(thread: ReviewThread, isBot: IsBot): Starter {
    const first = thread.comments[0];
    if (first === undefined || isUntrustedThread(thread, isBot)) {
        return adoptedIn(thread, isBot) === null ? "untrusted" : "adopted";
    }
    if (threadMarker(first, isBot) !== null) {
        return "runner";
    }
    return isBot(first.author) ? "bot" : "person";
}

const urlOf = (thread: ReviewThread) => thread.comments[0]?.url ?? thread.id;

const doesOfferAdopt = ({ decision, decided }: RecordEntry) =>
    decided?.option === ADOPT || decision?.options.some(({ word }) => word === ADOPT) === true;

function isUntrustedLink({ decision, decided }: RecordEntry): boolean {
    const words = decision?.options.map(({ word }) => word).sort() ?? [];
    return (
        (words.length === UNTRUSTED_WORDS.length &&
            words.every((w, i) => w === UNTRUSTED_WORDS[i])) ||
        (decided !== undefined && UNTRUSTED_WORDS.includes(decided.option))
    );
}

const isSetAside = (entry: RecordEntry) =>
    entry.kind === "finding" &&
    (entry.refutation.outcome === "refuted" ||
        entry.destination === "dismiss" ||
        entry.destination === "defer");

const wasLeftOrCarried = ({ decision, decided }: RecordEntry) =>
    decision !== undefined || decided !== undefined;

const setAsideAlone = (entry: RecordEntry, thread: ReviewThread) =>
    isSetAside(entry) && !wasLeftOrCarried(entry)
        ? [
              `$.entries[${entry.id}] refutes, dismisses or defers a human reviewer's finding (${urlOf(thread)}): carry out a trusted person's decision or leave it to the person`,
          ]
        : [];

// An untrusted author's thread is linked only to put adopt and dismiss to the person or to carry out
// their choice; once adopted it is answered as any finding of `human`.
function untrustedFaults(entry: RecordEntry, thread: ReviewThread, isAdopted: boolean): string[] {
    const at = `$.entries[${entry.id}]`;
    if (isAdopted && !isUntrustedLink(entry) && !doesOfferAdopt(entry)) {
        return setAsideAlone(entry, thread);
    }
    if (!isUntrustedLink(entry)) {
        return [
            `${at} links the thread ${urlOf(thread)} of an author who is not trusted: leave it to the person with the options adopt and dismiss, or carry out a trusted person's decision`,
        ];
    }
    return entry.decided?.option === ADOPT && isSetAside(entry)
        ? [
              `${at} refutes, dismisses or defers the finding a trusted person adopted (${urlOf(thread)}): leave the decision to the person`,
          ]
        : [];
}

function starterFaults(entry: RecordEntry, thread: ReviewThread, starter: Starter): string[] {
    const at = `$.entries[${entry.id}]`;
    if (starter === "untrusted" || starter === "adopted") {
        return untrustedFaults(entry, thread, starter === "adopted");
    }
    if (doesOfferAdopt(entry)) {
        return [`${at}: adopt is only for the thread of an author who is not trusted`];
    }
    return starter === "person" ? setAsideAlone(entry, thread) : [];
}

function askedWords(comment: ThreadComment, isBot: IsBot): readonly string[] | null {
    const marker = parseMarkers(comment, isBot).find((item) => item.kind === "decision");
    return marker?.kind === "decision" ? (marker.options ?? []) : null;
}

function replyFault(thread: ReviewThread, chosen: CarriedDecision, isBot: IsBot): string | null {
    if (chosen.source !== "reply") {
        return null;
    }
    const at = thread.comments.findIndex(({ url }) => url === chosen.reply);
    const reply = thread.comments[at];
    if (reply === undefined) {
        return "is not in its thread";
    }
    const asked = thread.comments
        .slice(0, at)
        .map((comment) => askedWords(comment, isBot))
        .findLast((words) => words !== null);
    if (asked === undefined || asked === null) {
        return "follows no decision in its thread";
    }
    if (!isReply(reply, isBot)) {
        return "is no trusted person's reply";
    }
    const words = asked.length === 0 ? [chosen.option] : asked;
    return optionOf(reply.body, words).option === chosen.option
        ? null
        : `does not start with the option ${chosen.option}`;
}

function linkedFaults(entry: RecordEntry, thread: ReviewThread, isBot: IsBot): string[] {
    const starter = starterOf(thread, isBot);
    const chosen = entry.decided;
    const fault = chosen === undefined ? null : replyFault(thread, chosen, isBot);
    const reply = chosen?.source === "reply" ? chosen.reply : "";
    return [
        ...starterFaults(entry, thread, starter),
        ...(fault === null ? [] : [`$.entries[${entry.id}].decided.reply ${reply} ${fault}`]),
    ];
}

function entryFaults(input: DecidedInput, entry: RecordEntry, isBot: IsBot): string[] {
    const thread = input.threads.find(({ id }) => id === entry.thread);
    if (thread !== undefined) {
        return linkedFaults(entry, thread, isBot);
    }
    return entry.thread === null && doesOfferAdopt(entry)
        ? [`$.entries[${entry.id}]: adopt is only for the thread of an author who is not trusted`]
        : [];
}

async function sessionFaults(input: DecidedInput): Promise<string[]> {
    const named = input.entries.filter(({ decided }) => decided?.source === "session");
    if (named.length === 0) {
        return [];
    }
    const autonomy = await input.autonomy();
    if (!autonomy.ok) {
        return [`a decision made in the session needs the task's autonomy: ${autonomy.error}`];
    }
    return autonomy.value === HITL
        ? []
        : named.map(
              ({ id }) =>
                  `$.entries[${id}].decided names the session, but the task is ${autonomy.value ?? "without an autonomy label"}, not HITL: only the human of an HITL session decides there`,
          );
}

// Before wrap-up no entry links to an untrusted author's thread, adopted or not: adoption is wrap-up's.
const foreignFaults = ({ entries, threads }: DecidedInput, isBot: IsBot): string[] =>
    threads
        .filter((thread) => isUntrustedThread(thread, isBot))
        .flatMap((thread) =>
            entries
                .filter((entry) => entry.thread === thread.id)
                .map(
                    ({ id }) =>
                        `$.entries[${id}] links the thread ${urlOf(thread)} of an author who is not trusted: only a wrap-up links it, so record no entry for it, or a person's own finding with no thread`,
                ),
        );

export async function decidedFaults(input: DecidedInput): Promise<string[]> {
    const isBot = botPredicate(input.bots);
    if (parseAttemptId(input.attempt)?.stage !== STAGE) {
        return foreignFaults(input, isBot);
    }
    return [
        ...input.entries.flatMap((entry) => entryFaults(input, entry, isBot)),
        ...(await sessionFaults(input)),
    ];
}

const words = (text: string) => text.split(/\s+/u).filter(Boolean).join(" ");

function reasonOf(
    entry: RecordEntry,
    chosen: CarriedDecision,
    thread: ReviewThread | null,
): string {
    const reply =
        chosen.source === "reply"
            ? thread?.comments.find(({ url }) => url === chosen.reply)
            : undefined;
    const given = reply === undefined ? "" : optionOf(reply.body, [chosen.option]).reason;
    return words(given === "" ? entry.reason : given);
}

// A dismissal or a settled doubt the person decided resolves the thread with the person's reason; a fix
// or a follow-up is answered as the entry's state says.
export function carriedOut(
    entry: RecordEntry,
    published: Published,
    thread: ReviewThread | null,
): Published {
    const chosen = entry.decided;
    if (chosen === undefined || chosen.option === ADOPT || published.state !== "kept") {
        return published;
    }
    const as = entry.kind === "doubt" ? "settled" : "dismissed";
    const reason = reasonOf(entry, chosen, thread);
    return { ...published, state: "resolved", status: `not published (${as}): ${reason}` };
}
