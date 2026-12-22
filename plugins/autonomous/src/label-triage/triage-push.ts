// Triage push mode (spec triage-sync, "Triage push mode", "Push behind the remote" and "Failed
// push only warns"): ends a triage phase by pushing the Beads database once, when answer mode
// saved a triage answer to a Beads task since the phase started. It runs no step, needs no
// quota and takes no lock (design D6). The sequence is design D3 and D8: the remote is checked
// first, one push may be retried after a pull, and a failure only warns.

import { RETRY_PULL_TIMEOUT_MS, type BeadsSync } from "./trackers/beads-sync.ts";
import { clearUnpushed, hasUnpushed } from "./unpushed.ts";

const TRIAGE_PUSH_SCHEMA = "autonomous.triage-push.v1";

const WARNING =
    "the answers are saved on this machine only; another machine may ask the same questions";

type TriagePushOutcome = "pushed" | "nothing to push" | "no remote" | "failed";

export interface TriagePushReport {
    schema: typeof TRIAGE_PUSH_SCHEMA;
    startedAt: string;
    outcome: TriagePushOutcome;
    retried: boolean; // a second push was made after a pull
    reason?: string; // only with `failed`
    warning?: string; // only with `failed`
}

// The Beads source, resolved once there is something to push: the configuration may not load,
// and a sync of `null` stands for Beads not enabled, or no sync wired.
type BeadsSource = { ok: true; sync: BeadsSync | null } | { ok: false; error: string };

export interface TriagePushDeps {
    state: string;
    beads: () => BeadsSource;
    stderr?: (text: string) => void;
}

type Report = (
    outcome: TriagePushOutcome,
    wasRetried?: boolean,
    reason?: string,
) => TriagePushReport;

export async function runTriagePush(
    dependencies: TriagePushDeps,
    startedAt: Date,
): Promise<TriagePushReport> {
    const report: Report = (outcome, wasRetried = false, reason = "unknown") => ({
        schema: TRIAGE_PUSH_SCHEMA,
        startedAt: startedAt.toISOString(),
        outcome,
        retried: wasRetried,
        ...(outcome === "failed" && { reason, warning: WARNING }),
    });
    let isUnpushed: boolean;
    try {
        isUnpushed = await hasUnpushed(dependencies.state);
    } catch (error) {
        // The record cannot be checked, so it cannot be cleared either: it stays for the next push.
        return report(
            "failed",
            false,
            `could not read the record of unpushed answers: ${Error.isError(error) ? error.message : String(error)}`,
        );
    }
    if (!isUnpushed) {
        return report("nothing to push");
    }
    // Whatever the push answers, the record is spent: the push is made once for it, never again.
    let result: TriagePushReport;
    let uncleared: string | undefined;
    try {
        result = await push(dependencies.beads(), report);
    } finally {
        uncleared = await clearFailure(dependencies.state);
    }
    if (uncleared !== undefined) {
        // The record left behind is cleared by the next phase start; it never replaces the outcome.
        dependencies.stderr?.(`the record of unpushed answers could not be cleared: ${uncleared}`);
    }
    return result;
}

async function clearFailure(state: string): Promise<string | undefined> {
    try {
        await clearUnpushed(state);
        return undefined;
    } catch (error) {
        return Error.isError(error) ? error.message : String(error);
    }
}

async function push(beads: BeadsSource, report: Report): Promise<TriagePushReport> {
    if (!beads.ok) {
        return report("failed", false, beads.error);
    }
    const { sync } = beads;
    if (sync === null) {
        return report("no remote");
    }
    const remotes = await sync.remotes();
    if (!remotes.ok) {
        return report("failed", false, remotes.error);
    }
    if (!remotes.value) {
        return report("no remote");
    }
    const first = await sync.push();
    if (first.ok) {
        return pushedOrNoRemote(first, report, false);
    }
    if (!first.behind) {
        return report("failed", false, first.error);
    }
    const pulled = await sync.pull(RETRY_PULL_TIMEOUT_MS);
    if (!pulled.ok) {
        return report("failed", false, pulled.error);
    }
    // The second push is the last, whatever it answers.
    const second = await sync.push();
    return second.ok
        ? pushedOrNoRemote(second, report, true)
        : report("failed", true, second.error);
}

// bd exits 0 without pushing when the database has no remote, so a success is not always a push.
function pushedOrNoRemote(
    result: { noRemote?: true },
    report: Report,
    wasRetried: boolean,
): TriagePushReport {
    return report(result.noRemote ? "no remote" : "pushed", wasRetried);
}

export function renderTriagePushJson(report: TriagePushReport): string {
    return JSON.stringify(report, null, 2);
}

export function renderTriagePushText(report: TriagePushReport): string {
    const wasAttempted = report.outcome === "pushed" || report.outcome === "failed";
    return [
        `triage push — started ${report.startedAt}`,
        `outcome: ${report.outcome}`,
        ...(wasAttempted ? [`retried: ${report.retried ? "yes" : "no"}`] : []),
        ...(report.reason === undefined ? [] : [`reason: ${report.reason}`]),
        ...(report.warning === undefined ? [] : [`warning: ${report.warning}`]),
    ].join("\n");
}
