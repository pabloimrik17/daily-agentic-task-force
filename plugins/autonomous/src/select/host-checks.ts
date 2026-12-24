// What the other hosts change in the exclusions of a task: an attempt open on one of them, the host
// that holds its earlier attempts, and whether any host can take it now.

import { type AttemptRecord, taskKey, type TaskRef } from "../attempts/record.ts";
import type { Scope } from "../config.ts";
import {
    eligibleHosts,
    iterationScopes,
    type HostEligibility,
    refusalText,
    sameHost,
    someHasRepository,
} from "../dispatch/eligible.ts";
import type { AnsweredHost } from "../dispatch/host-entries.ts";
import { firstInOrder } from "../dispatch/order.ts";
import { type HostRef, openPointers, type Pointer, taskHost } from "../dispatch/pointers.ts";
import type { HostExclusion, HostTask } from "../hosts/request-host-task.ts";
import type { ExclusionVerdict } from "./excluded.ts";
import { acceptedScopes } from "./machine-scope.ts";
import type { Candidate, Excluded } from "./types.ts";

type Refusal = HostEligibility["refused"][number];
type Unit = Pick<Candidate, "task" | "stage">;

// What an iteration of the loop knows of where a task can go.
export interface Dispatching {
    hosts: readonly AnsweredHost[]; // this machine first
    open: (host: HostRef) => number; // the attempts of this loop open on it
}

export interface HostChecks {
    // An attempt this machine's loop dispatched and that is still open.
    openAttempt(task: TaskRef): ExclusionVerdict | null;
    // What the host of the task's attempts says of it, in place of this machine's own checks: null
    // inside when nothing stops it there. Null when this machine makes the checks.
    held(unit: Unit): { exclusion: ExclusionVerdict | null } | null;
    // The task has no host, and one that is in has its repository.
    repositorySomewhere(unit: Unit): boolean;
    // Dispatch would send the task to another host, which then checks its prerequisites.
    leaves(unit: Unit): boolean;
    // No host can take the task; null while one can, and in a run that does not dispatch.
    unplaced(unit: Unit): ExclusionVerdict | null;
    // The tasks merged by hand that a host finished before the trackers were read, which no longer
    // list them.
    finishedElsewhere(listed: readonly TaskRef[]): Excluded[];
    scopes: (machine: Scope) => readonly Scope[];
    hostEligibility(unit: Unit): HostEligibility | null; // null in a run that does not dispatch
}

const sameTask = (a: TaskRef, b: TaskRef) => a.source === b.source && a.id === b.id;

const hostOut = (detail: string): ExclusionVerdict => ({ reason: "host-out", detail });

const loopOnly = (label: string) =>
    hostOut(`the task's attempts are on ${label}, and only the loop with --apply launches there`);

function openOn({ attempt, host, stage, state, task }: Pointer): ExclusionVerdict {
    if (attempt === null) {
        const name = `${taskKey(task.source, task.id)} ${stage}`;
        return {
            reason: "open-attempt",
            detail: `the launch of ${name} on ${host} is not settled yet`,
        };
    }
    const pendingCleanup = state === "completed";
    const now = pendingCleanup ? "completed with a pending cleanup" : (state ?? "open");
    return {
        reason: "open-attempt",
        detail: `attempt ${attempt} is ${now} on ${host}`,
        ...(state === null ? {} : { attempt: { id: attempt, state, pendingCleanup } }),
    };
}

// The exclusions about the host's own disk, and a draft it marked ready, name it.
function excludedThere(label: string, exclusion: HostExclusion): ExclusionVerdict {
    switch (exclusion.reason) {
        case "repository":
        case "repository-prerequisites":
        case "merged":
            return { ...exclusion, detail: `${label}: ${exclusion.detail}` };
        case "waiting-for-review-bots":
            return exclusion.wait.draft === "marked-ready"
                ? { ...exclusion, host: label }
                : exclusion;
        default:
            return exclusion;
    }
}

// The host is in and answered. What it could not check waits for the next iteration.
function answeredFor(
    { task, stage }: Unit,
    label: string,
    tasks: AnsweredHost["tasks"],
    refused: Refusal | undefined,
): ExclusionVerdict | null {
    if (tasks === null) {
        return hostOut(`${label} checked no task: another run there held its run lock`);
    }
    const told = tasks.find((each) => sameTask(each.task, task));
    if (told?.check.kind === "unreadable") {
        return hostOut(`${label} cannot check the task: ${told.check.error}`);
    }
    if (refused?.reason === "repository") {
        return { reason: "repository", detail: refusalText(refused) };
    }
    return told === undefined
        ? hostOut(`${label} does not offer the task in this iteration`)
        : checkedThere(label, stage, told);
}

function checkedThere(
    label: string,
    stage: Unit["stage"],
    told: HostTask,
): ExclusionVerdict | null {
    const exclusion = told.check.kind === "excluded" ? told.check.exclusion : null;
    // Whatever the stage: the host's configuration may leave the task out, and then it reads none.
    if (exclusion?.reason === "repository") {
        return excludedThere(label, exclusion);
    }
    if (told.stage !== stage) {
        return hostOut(`${label} checked the task for ${told.stage}, and it is now in ${stage}`);
    }
    return exclusion === null ? null : excludedThere(label, exclusion);
}

function mergedOn(label: string, { task, scope, check }: HostTask): Excluded[] {
    if (check.kind !== "excluded" || check.exclusion.reason !== "merged") {
        return [];
    }
    const { source, id, title } = task;
    const { reason, detail } = check.exclusion;
    return [{ source, id, title, reason, detail: `${label}: ${detail}`, stuck: false, scope }];
}

type Judged = Omit<HostChecks, "openAttempt">;
type HolderOf = (task: TaskRef) => HostRef | null;

function staying(holderOf: HolderOf): Judged {
    return {
        held({ task }) {
            const holder = holderOf(task);
            return holder?.kind === "host" ? { exclusion: loopOnly(holder.label) } : null;
        },
        repositorySomewhere: () => false,
        leaves: () => false,
        unplaced: () => null,
        finishedElsewhere: () => [],
        scopes: acceptedScopes,
        hostEligibility: () => null,
    };
}

function going({ hosts, open }: Dispatching, holderOf: HolderOf): Judged {
    const hostEligibility = ({ task, stage }: Unit) =>
        eligibleHosts(task, stage, holderOf(task), hosts);
    return {
        held(unit) {
            const holder = holderOf(unit.task);
            if (holder === null) {
                return null;
            }
            const refused = hostEligibility(unit).refused.find(({ host }) =>
                sameHost(host, holder),
            );
            if (refused?.out === true) {
                return { exclusion: hostOut(refusalText(refused)) };
            }
            if (holder.kind === "local") {
                return null;
            }
            const tasks = hosts.find(({ host }) => sameHost(host, holder))?.tasks ?? null;
            return { exclusion: answeredFor(unit, holder.label, tasks, refused) };
        },
        repositorySomewhere: ({ task }) =>
            holderOf(task) === null && someHasRepository(task, hosts),
        leaves: (unit) => firstInOrder(hostEligibility(unit).able, open)?.kind === "host",
        unplaced(unit) {
            const { able, refused } = hostEligibility(unit);
            // With this machine alone, its own checks say it all.
            if (able.length > 0 || hosts.length === 1) {
                return null;
            }
            const unmet = refused.filter(({ reason }) => reason === "prerequisites");
            return unmet.length > 0
                ? { reason: "prerequisites", detail: unmet.map(refusalText).join("; ") }
                : { reason: "no-host", detail: refused.map(refusalText).join("; ") };
        },
        finishedElsewhere: (listed) =>
            hosts.flatMap(({ host, tasks }) =>
                host.kind === "local" || tasks === null
                    ? []
                    : tasks
                          .filter(({ task }) => !listed.some((each) => sameTask(each, task)))
                          .flatMap((told) => mergedOn(host.label, told)),
            ),
        scopes: (machine) => iterationScopes(machine, hosts),
        hostEligibility,
    };
}

// `dispatching`: null in a run that launches nothing on another host.
export function hostChecks(
    records: readonly AttemptRecord[],
    pointers: readonly Pointer[],
    dispatching: Dispatching | null,
): HostChecks {
    const open = openPointers(pointers);
    const holderOf: HolderOf = (task) => taskHost(task, records, pointers);
    return {
        openAttempt(task) {
            const pointer = open.find((each) => sameTask(each.task, task));
            return pointer === undefined ? null : openOn(pointer);
        },
        ...(dispatching === null ? staying(holderOf) : going(dispatching, holderOf)),
    };
}
