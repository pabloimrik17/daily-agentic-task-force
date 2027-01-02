// What publish mode does differently for a QA (spec finding-threads, "A QA accounts for the threads
// addressed to it", "A QA resolves the threads addressed to it that it accounts for" and "A linked
// entry that is not published is answered"): the open threads a code review passed on to QA, which
// carry a `for=qa` marker that counts, are each answered by an entry naming the scenario that tried them, and resolved
// when that entry accounts for them. A flaky scenario's failure was seen once, so its thread stays
// open, its reply naming the proposed follow-up task.

import { parseAttemptId } from "../attempts/record.ts";
import type { ReviewThread } from "../pull-request/port.ts";
import type { IsBot } from "../trust.ts";
import { threadMarker } from "./markers.ts";
import type { Published, ThreadState } from "./outcome.ts";
import type { RecordEntry } from "./record.ts";

const QA = "qa";

const urlOf = (thread: ReviewThread) => thread.comments[0]?.url ?? thread.id;

const isAddressedToQa = (thread: ReviewThread, isBot: IsBot): boolean =>
    threadMarker(thread.comments[0], isBot)?.for === QA;

function unlinked(entries: readonly RecordEntry[], threads: readonly ReviewThread[]): string[] {
    return threads
        .filter((thread) => !thread.resolved && entries.every((item) => item.thread !== thread.id))
        .map(
            (thread) =>
                `the thread ${urlOf(thread)} is addressed to QA and no entry of the record links to it: link the entry of the scenario that tried it`,
        );
}

// What an entry linked to a thread addressed to QA lacks: the scenario that tried it, and a flaky
// scenario's proposed follow-up task, which only the entry's scenario holds. The reply names it when
// the entry is refuted and published as `none`; a surviving finding deferred while its scenario
// ended flaky is answered with its own proposed task, the scenario's still proposed beside it.
function linkedFault({ id, scenario }: RecordEntry, url: string): string[] {
    if (scenario === undefined) {
        return [
            `$.entries[${id}].scenario is missing: the entry linked to the thread ${url}, addressed to QA, must name the scenario that tried it`,
        ];
    }
    return scenario.verdict === "flaky" && scenario.followUp === undefined
        ? [
              `$.entries[${id}].scenario.followUp is missing: the entry linked to the thread ${url}, addressed to QA, has the flaky scenario ${scenario.id}: name its proposed follow-up task, as qa.json's finding.followUp names it`,
          ]
        : [];
}

function unaccounted(entries: readonly RecordEntry[], threads: readonly ReviewThread[]): string[] {
    return entries.flatMap((entry) => {
        const linked = threads.find((item) => item.id === entry.thread);
        return linked === undefined ? [] : linkedFault(entry, urlOf(linked));
    });
}

// Why a QA's record cannot be published as it stands; empty for any other stage's record.
export function unaccountedForQa(
    attempt: string,
    entries: readonly RecordEntry[],
    threads: readonly ReviewThread[],
    isBot: IsBot,
): string[] {
    if (parseAttemptId(attempt)?.stage !== QA) {
        return [];
    }
    const addressed = threads.filter((thread) => isAddressedToQa(thread, isBot));
    return [...unlinked(entries, addressed), ...unaccounted(entries, addressed)];
}

// A refuted finding whose scenario ended flaky: its failure was seen once and not repeated.
function wasSeenOnce(entry: RecordEntry): boolean {
    return (
        entry.kind === "finding" &&
        entry.refutation.outcome === "refuted" &&
        entry.scenario?.verdict === "flaky"
    );
}

// Resolved when the entry is refuted, its scenario having passed, or dismissed; open for a doubt
// and for a flaky scenario's finding, as for a finding deferred to a follow-up task only proposed.
function stateFor(entry: RecordEntry): ThreadState {
    const isAccountedFor =
        entry.kind === "finding" &&
        !wasSeenOnce(entry) &&
        ((entry.refutation.outcome === "refuted" && entry.scenario?.verdict === "passed") ||
            entry.destination === "dismiss");
    return isAccountedFor ? "resolved" : "open";
}

// A flaky scenario's status names its proposed follow-up task, as a deferred finding's does.
function statusFor(entry: RecordEntry, status: string): string {
    const followUp = wasSeenOnce(entry) ? entry.scenario?.followUp : undefined;
    return followUp === undefined ? status : `flaky, deferred: follow-up proposed, "${followUp}"`;
}

// An entry not published resolves the thread addressed to QA it answers when it accounts for it,
// and leaves it open otherwise.
export function answeredForQa(
    entry: RecordEntry,
    published: Published,
    target: { kind: "thread"; thread: ReviewThread } | { kind: "new" },
    isBot: IsBot,
): Published {
    return published.state === "kept" &&
        target.kind === "thread" &&
        isAddressedToQa(target.thread, isBot)
        ? { ...published, state: stateFor(entry), status: statusFor(entry, published.status) }
        : published;
}

// What a reply in a thread addressed to QA opens with: the scenario that tried it and its verdict.
export function scenarioLead(
    { scenario }: RecordEntry,
    thread: ReviewThread,
    isBot: IsBot,
): string | null {
    return scenario !== undefined && isAddressedToQa(thread, isBot)
        ? `Scenario ${scenario.id}: ${scenario.verdict}`
        : null;
}
