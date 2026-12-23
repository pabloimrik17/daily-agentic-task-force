// The detail lines of a host that holds open attempts and stops answering, or answers again: one of
// each, with nothing in between.

import type { ReconcileData } from "../attempts/reconcile.ts";
import type { RunReport } from "../report.ts";
import { DETAIL, shortDetail } from "./notices.ts";

type FollowedHost = NonNullable<ReconcileData["hosts"]>[number];
type Silence = NonNullable<FollowedHost["unanswered"]>;

// The hosts told as silent, by label in lower case, since host labels are unique ignoring case.
export type SilentHosts = ReadonlySet<string>;

const keyOf = ({ host }: FollowedHost) => host.toLowerCase();

function silentLine({ host, open }: FollowedHost, { kind, reason }: Silence): string {
    const what = kind === "unreachable" ? "unreachable" : "cannot be read";
    const cause = reason.startsWith(`${host}: `) ? reason.slice(host.length + 2) : reason;
    const kept =
        open.length === 1
            ? "its 1 attempt keeps its slot"
            : `its ${open.length} attempts keep their slots`;
    return `${DETAIL}⌂ ${host} ${what}: ${shortDetail(cause)} · ${kept}`;
}

// A host that holds no attempt any more is forgotten, unless `reconcile` could not tell.
export function silentHostNotices(
    report: RunReport,
    before: SilentHosts,
): { notices: string[]; silent: SilentHosts } {
    const reconcile = report.steps.find(({ step }) => step === "reconcile");
    const hosts = (reconcile?.data as ReconcileData | null | undefined)?.hosts ?? [];
    const silent = new Set(
        reconcile?.outcome === "advance"
            ? hosts.map(keyOf).filter((key) => before.has(key))
            : before,
    );
    const notices: string[] = [];
    for (const each of hosts) {
        const { host, unanswered } = each;
        const key = keyOf(each);
        if (unanswered === null) {
            if (silent.delete(key)) {
                notices.push(`${DETAIL}⌂ ${host} answers again`);
            }
        } else if (unanswered.kind !== "not-asked" && !silent.has(key)) {
            silent.add(key);
            notices.push(silentLine(each, unanswered));
        }
    }
    return { notices, silent };
}
