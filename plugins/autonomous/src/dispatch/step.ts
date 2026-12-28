// The dispatch step: which host runs the unit `select` chose, among those that can take it. It
// reads what this machine keeps of the task, writes nothing and calls no host.

import { taskKey, type TaskKey } from "../attempts/record.ts";
import { listRecords } from "../attempts/state.ts";
import type { AutonomousConfig } from "../config.ts";
import { plural } from "../label-triage/render.ts";
import type { RunContext, Step, StepResult } from "../runner.ts";
import type { SelectData, SelectedUnit } from "../select/types.ts";
import { errorText } from "../update/copy.ts";
import { isSameHost, refusalText, type HostEligibility } from "./eligible.ts";
import { listedOthers } from "./iteration-hosts.ts";
import { firstInOrder, openAttempts } from "./order.ts";
import { readPointers, taskHost, type HostRef } from "./pointers.ts";

export interface DispatchData {
    task: TaskKey | null;
    host: HostRef | null; // the chosen one
    why: string | null;
    others: { host: HostRef; why: string }[]; // each `why` names its host
}

const DISPATCH = "dispatch";

const LOCAL: HostRef = { kind: "local" };

// Why a dry iteration decides nothing about the other hosts.
export const ONLY_WITH_APPLY = "the other hosts are asked only with --apply";

// An iteration of the loop, a dry one included, with hosts listed.
export function doesDispatch({ args, config }: Pick<RunContext, "args" | "config">): boolean {
    return args.loop && args.task === undefined && config.ok && config.config.hosts.length > 0;
}

const EMPTY: DispatchData = { task: null, host: null, why: null, others: [] };

function result(
    outcome: StepResult["outcome"],
    reasons: string[],
    data: DispatchData,
): StepResult<DispatchData> {
    return { step: DISPATCH, tier: "code", outcome, reasons, data };
}

const nameOf = (host: HostRef) => (host.kind === "local" ? "this machine" : host.label);

// The local host, then the listed ones as the configuration lists them.
function turnOf(listed: AutonomousConfig["hosts"]): (host: HostRef) => number {
    return (host) => {
        if (host.kind === "local") {
            return -1;
        }
        const index = listed.findIndex(({ label }) => isSameHost(host, { kind: "host", label }));
        return index === -1 ? listed.length : index;
    };
}

type Open = (host: HostRef) => number;

const attempts = (count: number) => `${plural(count, "open attempt")} of this loop`;

function whyChosen(
    chosen: HostRef,
    others: readonly HostRef[],
    open: Open,
    isHeld: boolean,
): string {
    const isLocal = chosen.kind === "local";
    if (isHeld) {
        return `its earlier attempts are ${isLocal ? "here" : "there"}`;
    }
    if (others.length === 0) {
        return "no other host can take it";
    }
    return others.every((host) => open(host) > open(chosen))
        ? `it has the fewest open attempts of this loop, ${open(chosen)}`
        : `no other host has fewer than its ${attempts(open(chosen))}, and ${isLocal ? "this machine" : "the first listed"} wins a tie`;
}

type Others = DispatchData["others"];

const ownMachines = (labels: readonly string[] = []): Others =>
    labels.map((label) => ({
        host: { kind: "host", label },
        why: `${label} is this machine, which is never listed`,
    }));

// Two labels of one computer are told once: by the later one, or by the first when the later was
// chosen.
function withComputers(others: Others, chosen: HostRef | null, hosts: RunContext["hosts"]): Others {
    const firstOf = (host: HostRef): HostRef => {
        const listed = hosts?.find(({ label }) => isSameHost(host, { kind: "host", label }));
        const computer = listed?.inventory?.computer;
        return typeof computer === "object" ? { kind: "host", label: computer.sameAs } : host;
    };
    return others.map(({ host, why }) => {
        const first = firstOf(host);
        const twin = isSameHost(first, host) ? chosen : first;
        return twin === null || isSameHost(twin, host) || !isSameHost(firstOf(twin), first)
            ? { host, why }
            : { host, why: `${why}; it is the same computer as ${nameOf(twin)}` };
    });
}

function chooseHost(
    selected: SelectedUnit,
    hostEligibility: HostEligibility,
    { open, turn }: { open: Open; turn: (host: HostRef) => number },
    isHeld: boolean,
    { hosts, ownHosts }: Pick<RunContext, "hosts" | "ownHosts">,
): StepResult<DispatchData> {
    const task = taskKey(selected.source, selected.id);
    const able = hostEligibility.able.toSorted((a, b) => turn(a) - turn(b));
    const chosen = firstInOrder(able, open);
    const passed = able.filter((host) => host !== chosen);
    const refusedOrPassed: Others = [
        ...passed.map((host) => ({
            host,
            why: `${nameOf(host)} can take it, with ${attempts(open(host))}`,
        })),
        ...hostEligibility.refused.map((refusal) => ({
            host: refusal.host,
            why: refusalText(refusal),
        })),
    ];
    const others = [
        ...withComputers(refusedOrPassed, chosen, hosts),
        ...ownMachines(ownHosts),
    ].sort((a, b) => turn(a.host) - turn(b.host));
    if (chosen === null) {
        const reasons = [`no host can take ${task}`, ...others.map(({ why }) => why)];
        return result("wait", reasons, { ...EMPTY, task, others });
    }
    const why = whyChosen(chosen, passed, open, isHeld);
    const reason = `${task} goes to ${nameOf(chosen)} because ${why}`;
    return result("advance", [reason], { task, host: chosen, why, others });
}

// Whether another host would take the task is not known, so the step sends it nowhere.
function notAsked(selected: SelectedUnit, listed: AutonomousConfig["hosts"]) {
    const task = taskKey(selected.source, selected.id);
    const others = listed.map(({ label }) => ({
        host: { kind: "host", label } as const,
        why: `${label} was not asked`,
    }));
    const reason = `${ONLY_WITH_APPLY}, so a dry iteration cannot say where ${task} would go`;
    return result("advance", [reason], { ...EMPTY, task, others });
}

// Hosts listed since the last inventory, or none but this machine: `select` had only this machine
// to choose for.
function onlyHere(
    selected: SelectedUnit,
    listed: AutonomousConfig["hosts"],
    ownHosts: RunContext["ownHosts"],
): StepResult<DispatchData> {
    const task = taskKey(selected.source, selected.id);
    const rest = listedOthers(listed, ownHosts);
    const why =
        rest.length === 0 ? "no other host is listed" : "no inventory has the listed hosts yet";
    const reason = `${task} goes to ${nameOf(LOCAL)} because ${why}`;
    const notYet = rest.map(({ label }) => {
        const host = { kind: "host", label } as const;
        const refusal = {
            host,
            out: true,
            reason: "not in the inventory yet",
            detail: null,
        } as const;
        return { host, why: refusalText(refusal) };
    });
    const turn = turnOf(listed);
    const others = [...notYet, ...ownMachines(ownHosts)].sort(
        (a, b) => turn(a.host) - turn(b.host),
    );
    return result("advance", [reason], { task, host: LOCAL, why, others });
}

function dataOf<D>(ctx: RunContext, step: string): D | null {
    return (ctx.results.find((done) => done.step === step)?.data as D | null | undefined) ?? null;
}

async function hasHost(ctx: RunContext, selected: SelectedUnit): Promise<boolean> {
    const { state } = ctx.io;
    const pointers = await readPointers(state);
    if (!pointers.ok) {
        throw new Error(pointers.error);
    }
    return taskHost(selected, await listRecords(state), pointers.value) !== null;
}

async function place(
    ctx: RunContext,
    selected: SelectedUnit,
    hostEligibility: HostEligibility | undefined,
    listed: AutonomousConfig["hosts"],
): Promise<StepResult<DispatchData>> {
    if (hostEligibility === undefined) {
        return result("not-evaluable", ["select did not say which hosts can take the task"], EMPTY);
    }
    if (dataOf(ctx, "capacity") === null) {
        return result("not-evaluable", ["the capacity step has not run"], EMPTY);
    }
    try {
        const held = await hasHost(ctx, selected);
        const order = { open: openAttempts(ctx.results), turn: turnOf(listed) };
        return chooseHost(selected, hostEligibility, order, held, ctx);
    } catch (error) {
        return result("not-evaluable", [errorText(error)], EMPTY);
    }
}

export const dispatchStep: Step<DispatchData> = {
    id: DISPATCH,
    async run(ctx) {
        if (!ctx.config.ok) {
            return result("not-evaluable", [ctx.config.error], EMPTY);
        }
        const { hosts } = ctx.config.config;
        const { selected = null, hostEligibility } = dataOf<SelectData>(ctx, "select") ?? {};
        if (selected === null) {
            return result("not-evaluable", ["select chose no task"], EMPTY);
        }
        if (!ctx.args.apply) {
            return notAsked(selected, hosts);
        }
        const inventoried = ctx.hosts?.some(({ inventory }) => inventory !== null) ?? false;
        return inventoried
            ? place(ctx, selected, hostEligibility, hosts)
            : onlyHere(selected, hosts, ctx.ownHosts);
    },
    render: ({ step, outcome, tier, reasons, data }) =>
        [
            `[${step}] ${outcome} (${tier})`,
            ...(data.task === null ? [] : [`  task   ${data.task}`]),
            ...(data.host === null ? [] : [`  host   ${nameOf(data.host)}`]),
            ...(data.others.length === 0 ? [] : ["  not chosen:"]),
            ...data.others.map(({ why }) => `    - ${why}`),
            "  reasons:",
            ...reasons.map((reason) => `    - ${reason}`),
        ].join("\n"),
};

// Where the unit goes; null unless the step sent this very task somewhere.
export function dispatchedTo(
    results: RunContext["results"],
    selected: { source: SelectedUnit["source"]; id: string },
): HostRef | null {
    const dispatch = results.find(({ step }) => step === DISPATCH);
    const data = dispatch?.outcome === "advance" ? (dispatch.data as DispatchData) : null;
    return data?.task === taskKey(selected.source, selected.id) ? data.host : null;
}
