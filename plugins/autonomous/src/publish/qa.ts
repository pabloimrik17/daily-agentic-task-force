// What publish mode does differently for a QA (spec finding-threads, "A QA accounts for the threads
// addressed to it", "A QA resolves the threads addressed to it that it accounts for" and "A linked
// entry that is not published is answered"): the open threads a code review passed on to QA, which
// carry `for=qa`, are each answered by an entry naming the scenario that tried them, and resolved
// when that entry accounts for them.

import { parseAttemptId } from "../attempts/record.ts";
import type { ReviewThread } from "../pull-request/port.ts";
import { threadMarker } from "./markers.ts";
import type { Published } from "./outcome.ts";
import type { RecordEntry } from "./record.ts";

const QA = "qa";

const urlOf = (thread: ReviewThread) => thread.comments[0]?.url ?? thread.id;

function addressedToQa(thread: ReviewThread): boolean {
    return threadMarker(thread.comments[0]?.body ?? "")?.for === QA;
}

function unlinked(entries: readonly RecordEntry[], threads: readonly ReviewThread[]): string[] {
    return threads
        .filter((thread) => !thread.resolved && !entries.some((item) => item.thread === thread.id))
        .map(
            (thread) =>
                `the thread ${urlOf(thread)} is addressed to QA and no entry of the record links to it: link the entry of the scenario that tried it`,
        );
}

function unnamed(entries: readonly RecordEntry[], threads: readonly ReviewThread[]): string[] {
    return entries.flatMap(({ id, thread, scenario }) => {
        const linked = threads.find((item) => item.id === thread);
        return linked === undefined || scenario !== undefined
            ? []
            : [
                  `$.entries[${id}].scenario is missing: the entry linked to the thread ${urlOf(linked)}, addressed to QA, must name the scenario that tried it`,
              ];
    });
}

// Why a QA's record cannot be published as it stands; empty for any other stage's record.
export function unaccountedForQa(
    attempt: string,
    entries: readonly RecordEntry[],
    threads: readonly ReviewThread[],
): string[] {
    if (parseAttemptId(attempt)?.stage !== QA) {
        return [];
    }
    const addressed = threads.filter(addressedToQa);
    return [...unlinked(entries, addressed), ...unnamed(entries, addressed)];
}

// An entry not published resolves the thread addressed to QA it answers when it is refuted, its
// scenario having passed, or dismissed, and leaves it open when it is a doubt.
export function answeredForQa(
    entry: RecordEntry,
    published: Published,
    target: { kind: "thread"; thread: ReviewThread } | { kind: "new" },
): Published {
    if (published.state !== "kept" || target.kind !== "thread" || !addressedToQa(target.thread)) {
        return published;
    }
    const accounted =
        entry.kind === "finding" &&
        (entry.refutation.outcome === "refuted" || entry.destination === "dismiss");
    return { ...published, state: accounted ? "resolved" : "open" };
}

// What a reply in a thread addressed to QA opens with: the scenario that tried it and its verdict.
export function scenarioLead({ scenario }: RecordEntry, thread: ReviewThread): string | null {
    return scenario !== undefined && addressedToQa(thread)
        ? `Scenario ${scenario.id}: ${scenario.verdict}`
        : null;
}
