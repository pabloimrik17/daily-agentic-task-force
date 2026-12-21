// A person's standing request for changes. The persons and what else is open come from the wrap-up
// report, so selection waits exactly when a round holds nothing but those requests.

import type { Review } from "../pull-request/port.ts";
import type { IsBot } from "../review-bots/decisions.ts";
import {
    buildWrapUpReport,
    personRequests,
    type WrapUpInput,
} from "../review-bots/wrap-up-report.ts";

export function requestingPersons(reviews: readonly Review[], isBot: IsBot): string[] {
    return personRequests(reviews, isBot).map(({ author }) => author);
}

// Whether anything but the persons' requests is open: a finding, a decision, an untrusted author's
// thread, a failed check or a conflict with the base. A review bot's request for changes is not,
// once its threads are answered or resolved, nor a person's thread a wrap-up round answered while
// that person's request stands.
export function hasOpenBesidesRequests(input: WrapUpInput): boolean {
    return buildWrapUpReport(input).openBesidesRequests;
}
