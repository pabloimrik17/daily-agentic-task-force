// Carrying out a person's decision in a wrap-up, and the threads of authors who are not trusted
// (spec finding-threads, "A trusted person's reply carries out the decision", "A decision made in an
// HITL session", "A thread of an untrusted author" and "A wrap-up answers the threads it accounts
// for"; design D3 of add-wrap-up-stage). Read from the pull request's threads before anything is
// posted, so a record at fault publishes nothing.

import { parseAttemptId } from "../attempts/record.ts";
import type { ReviewThread, ThreadComment } from "../pull-request/port.ts";
import type { Result } from "../result.ts";
import {
    adoptedIn,
    type IsBot,
    isReply,
    optionOf,
    trustedComment,
} from "../review-bots/decisions.ts";
import { botOf } from "../review-bots/identify.ts";
import type { ReviewBot } from "../review-bots/types.ts";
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

// Who started a thread: the runner (its marker on a trusted comment), a review bot, a trusted
// person (a human reviewer), or an author who is not trusted, whose thread a trusted person may
// have adopted.
type Starter = "runner" | "bot" | "person" | "untrusted" | "adopted";

function starterOf(thread: ReviewThread, isBot: IsBot): Starter {
    const first = thread.comments[0];
    if (first === undefined || !trustedComment(first, isBot)) {
        return adoptedIn(thread, isBot) === null ? "untrusted" : "adopted";
    }
    if (threadMarker(first.body) !== null) {
        return "runner";
    }
    return isBot(first.author) ? "bot" : "person";
}

const urlOf = (thread: ReviewThread) => thread.comments[0]?.url ?? thread.id;

const offersAdopt = ({ decision, decided }: RecordEntry) =>
    decided?.option === ADOPT || decision?.options.some(({ word }) => word === ADOPT) === true;

// Left to the person with exactly `adopt` and `dismiss`, or carrying a decision of one of them.
function untrustedLink({ decision, decided }: RecordEntry): boolean {
    const words = decision?.options.map(({ word }) => word).sort() ?? [];
    return (
        (words.length === UNTRUSTED_WORDS.length &&
            words.every((w, i) => w === UNTRUSTED_WORDS[i])) ||
        (decided !== undefined && UNTRUSTED_WORDS.includes(decided.option))
    );
}

// An entry that refutes, dismisses or defers a finding.
const setsAside = (entry: RecordEntry) =>
    entry.kind === "finding" &&
    (entry.refutation.outcome === "refuted" ||
        entry.destination === "dismiss" ||
        entry.destination === "defer");

const leftOrCarried = ({ decision, decided }: RecordEntry) =>
    decision !== undefined || decided !== undefined;

const setAsideAlone = (entry: RecordEntry, thread: ReviewThread) =>
    setsAside(entry) && !leftOrCarried(entry)
        ? [
              `$.entries[${entry.id}] refutes, dismisses or defers a human reviewer's finding (${urlOf(thread)}): carry out a trusted person's decision or leave it to the person`,
          ]
        : [];

// An untrusted author's thread is linked only to put adopt and dismiss to the person or to carry out
// a trusted person's choice; once adopted, its finding is a human reviewer's, answered as any other:
// set aside only on a person's decision.
function untrustedFaults(entry: RecordEntry, thread: ReviewThread, adopted: boolean): string[] {
    const at = `$.entries[${entry.id}]`;
    if (adopted && !untrustedLink(entry) && !offersAdopt(entry)) {
        return setAsideAlone(entry, thread);
    }
    if (!untrustedLink(entry)) {
        return [
            `${at} links the thread ${urlOf(thread)} of an author who is not trusted: leave it to the person with the options adopt and dismiss, or carry out a trusted person's decision`,
        ];
    }
    return entry.decided?.option === ADOPT && setsAside(entry)
        ? [
              `${at} refutes, dismisses or defers the finding a trusted person adopted (${urlOf(thread)}): leave the decision to the person`,
          ]
        : [];
}

// What the thread's starter allows the entry linked to it.
function starterFaults(entry: RecordEntry, thread: ReviewThread, starter: Starter): string[] {
    const at = `$.entries[${entry.id}]`;
    if (starter === "untrusted" || starter === "adopted") {
        return untrustedFaults(entry, thread, starter === "adopted");
    }
    if (offersAdopt(entry)) {
        return [`${at}: adopt is only for the thread of an author who is not trusted`];
    }
    return starter === "person" ? setAsideAlone(entry, thread) : [];
}

// The decision a comment puts to the person, with its reply words when the marker lists them.
function askedWords(comment: ThreadComment): readonly string[] | null {
    const marker = parseMarkers(comment.body).find((item) => item.kind === "decision");
    return marker?.kind === "decision" ? (marker.options ?? []) : null;
}

// Spec finding-threads, "A trusted person's reply carries out the decision": the named reply is
// in the thread after a decision, is a trusted person's, and starts with the option chosen.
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
        .map(askedWords)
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
    // A thread the pull request does not hold fails the plan, which names it.
    return entry.thread === null && offersAdopt(entry)
        ? [`$.entries[${entry.id}]: adopt is only for the thread of an author who is not trusted`]
        : [];
}

// Spec finding-threads, "A decision made in an HITL session": refused for any other autonomy.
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

// Every fault of a wrap-up record's decisions and links; none for another stage.
export async function decidedFaults(input: DecidedInput): Promise<string[]> {
    if (parseAttemptId(input.attempt)?.stage !== STAGE) {
        return [];
    }
    const isBot: IsBot = (login) => botOf(login, input.bots) !== null;
    return [
        ...input.entries.flatMap((entry) => entryFaults(input, entry, isBot)),
        ...(await sessionFaults(input)),
    ];
}

const words = (text: string) => text.split(/\s+/u).filter(Boolean).join(" ");

// The reason a carried-out decision gives: the rest of the person's reply, or the record's reason
// when the reply gives none or the decision was made in the session.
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

// A dismissal or a settled doubt the person decided accounts for the finding, so its thread is
// resolved with the person's reason; a fix or a follow-up is answered as the entry's state says,
// and an adopted thread as any finding of `human`.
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
