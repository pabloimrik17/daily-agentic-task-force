// The operations of the port by name, to answer all of them the same way.

import type { Result } from "../result.ts";
import type { CorePullRequests, ForgePullRequests, ReviewAndMerge } from "./port.ts";

// The record makes the compiler refuse an operation of the port that is missing here.
const namesOf = <K extends string>(names: Record<K, true>): K[] => Object.keys(names) as K[];

export const CORE_OPERATIONS = namesOf<keyof CorePullRequests>({
    defaultBranch: true,
    find: true,
    findAny: true,
    summary: true,
    open: true,
    edit: true,
    ready: true,
    comment: true,
    comments: true,
});

export const REVIEW_OPERATIONS = namesOf<keyof ReviewAndMerge>({
    addLabels: true,
    commentAttached: true,
    checkAttach: true,
    commentRecords: true,
    ownerPlan: true,
    threads: true,
    pendingReview: true,
    review: true,
    reply: true,
    resolve: true,
    unresolve: true,
    state: true,
    merge: true,
    checkRuns: true,
    checkSuites: true,
    reviews: true,
    dismiss: true,
});

type Operation = (...args: unknown[]) => Promise<Result<unknown>>;

/** Runs the operation `name` of `port` with the arguments that its caller gave. */
export const perform = async (
    port: ForgePullRequests,
    name: keyof ForgePullRequests,
    args: unknown[],
): Promise<Result<unknown>> => (port[name] as Operation)(...args);

/** The operations `names`, each one answered by `answer`. */
export const answeredBy = <K extends keyof ForgePullRequests>(
    names: readonly K[],
    answer: (name: K, args: unknown[]) => Result<unknown> | Promise<Result<unknown>>,
): Pick<ForgePullRequests, K> => {
    const operations = names.map((name) => [
        name,
        async (...args: unknown[]): Promise<Result<unknown>> => answer(name, args),
    ]);
    return Object.fromEntries(operations) as Pick<ForgePullRequests, K>;
};
