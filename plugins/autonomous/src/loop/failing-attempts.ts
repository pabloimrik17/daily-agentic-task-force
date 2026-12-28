// The detail line of a dispatched attempt whose host keeps failing to reconcile it: told once, in
// the second iteration in a row that fails, and again only after one in which it was reconciled.

import type { ReconcileData } from "../attempts/reconcile.ts";
import { dispatchedName } from "../dispatch/follow.ts";
import type { RunReport } from "../report.ts";
import { DETAIL, shortDetail } from "./notices.ts";

const TOLD_AT = 2;

// The failed iterations in a row of each launch.
export type FailingAttempts = ReadonlyMap<string, number>;

export function failingAttemptNotices(
    report: RunReport,
    before: FailingAttempts,
): { notices: string[]; failing: FailingAttempts } {
    const reconcile = report.steps.find(({ step }) => step === "reconcile");
    const hosts = (reconcile?.data as ReconcileData | null | undefined)?.hosts ?? [];
    // A host that was not heard, or that reconciled nothing, says nothing of its attempts.
    const told = hosts.filter(({ unanswered, asRecorded }) => unanswered === null && !asRecorded);
    const failing = new Map(before);
    const notices: string[] = [];
    for (const { host, open } of told) {
        for (const attempt of open) {
            const { launch, error } = attempt;
            if (error === undefined) {
                failing.delete(launch);
                continue;
            }
            const count = (failing.get(launch) ?? 0) + 1;
            failing.set(launch, count);
            if (count === TOLD_AT) {
                const what = `cannot reconcile ${dispatchedName(attempt)} on ${host}`;
                notices.push(`${DETAIL}⚠ ${what}: ${shortDetail(error)} · it keeps its slot`);
            }
        }
    }
    return { notices, failing };
}
