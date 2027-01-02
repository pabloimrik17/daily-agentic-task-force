// What an iteration of the loop gives selection about the hosts: which ones there are, this machine
// among them, and where a comparison runs.

import { BEADS_PULL, type BeadsPullData } from "../beads-pull/result.ts";
import type { Scope } from "../config.ts";
import { askFor, type Asking } from "../dispatch/ask-for.ts";
import { isSameHost, type HostEntry } from "../dispatch/eligible.ts";
import { hostEntries } from "../dispatch/host-entries.ts";
import { ownPushText } from "../dispatch/host-push.ts";
import { listedOthers } from "../dispatch/iteration-hosts.ts";
import { firstInOrder, openAttempts } from "../dispatch/order.ts";
import { HOST_REQUEST_SCHEMA } from "../hosts/request.ts";
import type { QuotaGateData } from "../quota-gate/step.ts";
import type { RunContext, StepOutcome } from "../runner.ts";
import type { Dispatching, HostChecks } from "./host-checks.ts";
import type { Candidate, SelectionExec } from "./types.ts";

// This machine's own, which the step's outcome is not once a host has quota.
function localQuota({ results }: RunContext): StepOutcome {
    const gate = results.find(({ step }) => step === "quota-gate");
    return (gate?.data as QuotaGateData | undefined)?.local ?? gate?.outcome ?? "advance";
}

// Why another host would not read a Beads task as this machine does. A failed pull needs no word here:
// the step then reads no Beads task.
const beadsHere = ({ results, ownPush }: RunContext): string | null => {
    const pull = results.find(({ step }) => step === BEADS_PULL)?.data as BeadsPullData | undefined;
    if (pull?.result === "no-remote") {
        return "this machine has no Beads remote";
    }
    const failure = ownPush?.failure() ?? null;
    return failure === null ? null : ownPushText(failure);
};

// Null in a run that launches only here: a dry iteration, a task loop and a run outside the loop.
export async function dispatchingOf(
    ctx: RunContext,
    machineScope: Scope,
    repositories: readonly string[],
): Promise<Dispatching | null> {
    const { loop, apply, task } = ctx.args;
    if (ctx.hosts === undefined && !(loop && apply && task === undefined)) {
        return null;
    }
    const listed = listedOthers(ctx.config.ok ? ctx.config.config.hosts : [], ctx.ownHosts);
    const local: NonNullable<HostEntry["status"]> = {
        scope: { ok: true, scope: machineScope },
        quota: { outcome: localQuota(ctx), reason: "" },
        repositories: { ok: true, names: [...repositories] },
    };
    const hosts = await hostEntries(ctx.hosts ?? [], listed, local, beadsHere(ctx));
    return { hosts, open: openAttempts(ctx.results) };
}

export interface Comparison {
    selection: SelectionExec;
    host?: string; // absent when this machine compares
}

function hostSelection(ask: Asking["ask"], host: string): SelectionExec {
    return async (request) => {
        const asked = await askFor(ask, host, {
            schema: HOST_REQUEST_SCHEMA,
            op: "compare",
            ...request,
        });
        return asked.ok
            ? { ok: true, answer: asked.answer.answer }
            : { ok: false, error: asked.reasons.join(": ") };
    };
}

const NOWHERE: Comparison = {
    // eslint-disable-next-line @typescript-eslint/require-await -- a Comparison is async; this one answers without asking a host
    selection: async () => ({ ok: false, error: "no host with quota can compare the candidates" }),
};

// Without quota here, a host that can take some of the candidates compares them, so none of them
// reaches a host that does not accept its scope.
export function comparisonOf(
    ctx: RunContext,
    dispatching: Dispatching | null,
    { hostEligibility }: Pick<HostChecks, "hostEligibility">,
): (candidates: readonly Candidate[]) => Comparison {
    if (dispatching === null || localQuota(ctx) === "advance") {
        return () => ({ selection: ctx.io.selection });
    }
    return (candidates) => {
        const able = candidates.flatMap((candidate) => hostEligibility(candidate)?.able ?? []);
        const hosts = dispatching.hosts
            .map(({ host }) => host)
            .filter((host) => able.some((each) => isSameHost(each, host)));
        const chosen = firstInOrder(hosts, dispatching.open);
        return chosen?.kind === "host" && ctx.askHost !== undefined
            ? { selection: hostSelection(ctx.askHost, chosen.label), host: chosen.label }
            : NOWHERE;
    };
}
