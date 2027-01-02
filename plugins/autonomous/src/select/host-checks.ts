// What the other hosts change in the exclusions of a task: an attempt open on one of them, the host
// that holds its earlier attempts, and whether any host can take it now.

import { taskKey, type AttemptRecord, type TaskRef } from "../attempts/record.ts";
import type { AutonomousConfig, Scope } from "../config.ts";
import {
    doesSomeHostHaveRepository,
    eligibleHosts,
    isSameHost,
    iterationScopes,
    maybeRepository,
    refusalText,
    type HostEligibility,
} from "../dispatch/eligible.ts";
import type { AnsweredHost } from "../dispatch/host-entries.ts";
import { firstInOrder } from "../dispatch/order.ts";
import { openPointers, taskHost, type HostRef, type Pointer } from "../dispatch/pointers.ts";
import type { HostExclusion, HostTask } from "../hosts/request-host-task.ts";
import type { ExclusionVerdict } from "./excluded.ts";
import { acceptedScopes } from "./machine-scope.ts";
import type { Candidate } from "./types.ts";

type Refusal = HostEligibility["refused"][number];
type Unit = Pick<Candidate, "task" | "stage">;

// What an iteration of the loop knows of where a task can go.
export interface Dispatching {
    hosts: readonly AnsweredHost[]; // this machine first
    open: (host: HostRef) => number; // the attempts of this loop open on it
}

export interface HostChecks {
    // An attempt this machine's loop dispatched and that is still open.
    openAttempt: (task: TaskRef) => ExclusionVerdict | null;
    // What the host of the task's attempts says of it, in place of this machine's own checks: null
    // inside when nothing stops it there. Null when this machine makes the checks.
    held: (unit: Unit) => { exclusion: ExclusionVerdict | null } | null;
    // The task has no host, and one that is in has its repository.
    repositorySomewhere: (unit: Unit) => boolean;
    // Why each host that has the task's repository, or gave no list to tell, does not count; none
    // for a task with a host.
    maybeRepository: (unit: Unit, listed: AutonomousConfig["hosts"]) => string[];
    // Dispatch would send the task to another host, which then checks its prerequisites.
    leaves: (unit: Unit) => boolean;
    // No host can take the task; null while one can, and in a run that does not dispatch.
    unplaced: (unit: Unit) => ExclusionVerdict | null;
    scopes: (machine: Scope) => readonly Scope[];
    hostEligibility: (unit: Unit) => HostEligibility | null; // null in a run that does not dispatch
}

const isSameTask = (a: TaskRef, b: TaskRef) => a.source === b.source && a.id === b.id;

const hostOut = (detail: string): ExclusionVerdict => ({ reason: "host-out", detail });

const loopOnly = (label: string) =>
    `the task's attempts are on ${label}, and only the loop with --apply launches there`;

function openOn({ attempt, host, stage, state, task }: Pointer): ExclusionVerdict {
    if (attempt === null) {
        const name = `${taskKey(task.source, task.id)} ${stage}`;
        return {
            reason: "open-attempt",
            detail: `the launch of ${name} on ${host} is not settled yet`,
            elsewhere: true,
        };
    }
    const isPendingCleanup = state === "completed";
    const now = isPendingCleanup ? "completed with a pending cleanup" : (state ?? "open");
    return {
        reason: "open-attempt",
        detail: `attempt ${attempt} is ${now} on ${host}`,
        elsewhere: true,
        ...(state !== null && {
            attempt: { id: attempt, state, pendingCleanup: isPendingCleanup },
        }),
    };
}

// The exclusions about the host's own disk, and a draft it marked ready, name it.
function excludedThere(label: string, exclusion: HostExclusion): ExclusionVerdict {
    switch (exclusion.reason) {
        case "repository":
        case "repository-prerequisites":
        case "merged": {
            return { ...exclusion, detail: `${label}: ${exclusion.detail}` };
        }
        case "waiting-for-review-bots": {
            return exclusion.wait.draft === "marked-ready"
                ? { ...exclusion, host: label }
                : exclusion;
        }
        default: {
            return exclusion;
        }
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
    const told = tasks.find((each) => isSameTask(each.task, task));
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

// A task that Beads keeps from its host is told with that, not with what the host could then not say
// of it. The run lock of the host held, or a check not made by a host that only refuses the scope, is
// told alike for every source.
const heldThere = (
    unit: Unit,
    label: string,
    tasks: AnsweredHost["tasks"],
    refused: Refusal | undefined,
    isKeptByBeads: boolean,
): ExclusionVerdict | null => {
    const verdict = answeredFor(unit, label, tasks, refused);
    if (tasks === null || unit.task.source !== "beads" || verdict?.reason !== "host-out") {
        return verdict;
    }
    if (refused?.reason === "repository") {
        return { reason: "repository", detail: refusalText(refused) };
    }
    return isKeptByBeads ? null : verdict;
};

type Judged = Omit<HostChecks, "openAttempt">;
type HolderOf = (task: TaskRef) => HostRef | null;

function staying(holderOf: HolderOf): Judged {
    return {
        held({ task }) {
            const holder = holderOf(task);
            return holder?.kind === "host" ? { exclusion: hostOut(loopOnly(holder.label)) } : null;
        },
        repositorySomewhere: () => false,
        maybeRepository: () => [],
        leaves: () => false,
        unplaced: () => null,
        scopes: acceptedScopes,
        hostEligibility: () => null,
    };
}

function going({ hosts, open }: Dispatching, holderOf: HolderOf): Judged {
    const hostEligibility = ({ task, stage }: Unit) =>
        eligibleHosts(task, stage, holderOf(task), hosts);
    const isReadDifferentlyOn = (host: HostRef, { task, stage }: Unit): boolean =>
        hosts
            .find((entry) => isSameHost(entry.host, host))
            ?.waits.some(
                (wait) => wait.differs && wait.stage === stage && isSameTask(wait.task, task),
            ) ?? false;
    return {
        held(unit) {
            const holder = holderOf(unit.task);
            if (holder === null) {
                return null;
            }
            const refused = hostEligibility(unit).refused.find(({ host }) =>
                isSameHost(host, holder),
            );
            if (refused?.out === true) {
                return { exclusion: hostOut(refusalText(refused)) };
            }
            if (holder.kind === "local") {
                return null;
            }
            const entry = hosts.find(({ host }) => isSameHost(host, holder));
            // Not read from `refused`, which gives the scope first when the host refuses both.
            const isKeptByBeads =
                typeof entry?.beads === "string" || isReadDifferentlyOn(holder, unit);
            return {
                exclusion: heldThere(
                    unit,
                    holder.label,
                    entry?.tasks ?? null,
                    refused,
                    isKeptByBeads,
                ),
            };
        },
        repositorySomewhere: ({ task }) =>
            holderOf(task) === null && doesSomeHostHaveRepository(task, hosts),
        maybeRepository: ({ task, stage }, listed) =>
            holderOf(task) === null ? maybeRepository(task, stage, hosts, listed) : [],
        leaves: (unit) => firstInOrder(hostEligibility(unit).able, open)?.kind === "host",
        unplaced(unit) {
            const { able, refused } = hostEligibility(unit);
            // With this machine alone, its own checks say it all.
            if (able.length > 0 || hosts.length === 1) {
                return null;
            }
            const unmet = refused.filter(({ reason }) => reason === "prerequisites");
            // A host that reads the task differently keeps it at no host, whatever another one lacks.
            const isReadDifferently = refused.some(
                ({ host, reason }) => reason === "Beads" && isReadDifferentlyOn(host, unit),
            );
            return !isReadDifferently && unmet.length > 0
                ? { reason: "prerequisites", detail: unmet.map(refusalText).join("; ") }
                : { reason: "no-host", detail: refused.map(refusalText).join("; ") };
        },
        scopes: (machine) => iterationScopes(machine, hosts),
        hostEligibility,
    };
}

// `own`: the labels that are this machine, so what they hold is here.
function holderIn(
    records: readonly AttemptRecord[],
    pointers: readonly Pointer[],
    own: readonly string[],
): HolderOf {
    return (task) => {
        const holder = taskHost(task, records, pointers);
        const isHere = own.some((label) => holder && isSameHost(holder, { kind: "host", label }));
        return isHere ? { kind: "local" } : holder;
    };
}

// The other machine that is the task's host, with what a run that does not dispatch says of it; null
// when the task has no host or this machine is it.
export function hostElsewhere(
    task: TaskRef,
    records: readonly AttemptRecord[],
    pointers: readonly Pointer[],
    own: readonly string[] = [],
): { host: string; detail: string } | null {
    const holder = holderIn(records, pointers, own)(task);
    return holder?.kind === "host" ? { host: holder.label, detail: loopOnly(holder.label) } : null;
}

// `dispatching`: null in a run that launches nothing on another host. `own`: as in `holderIn`.
export function hostChecks(
    records: readonly AttemptRecord[],
    pointers: readonly Pointer[],
    dispatching: Dispatching | null,
    own: readonly string[] = [],
): HostChecks {
    const open = openPointers(pointers);
    const holderOf = holderIn(records, pointers, own);
    return {
        openAttempt(task) {
            const pointer = open.find((each) => isSameTask(each.task, task));
            return pointer === undefined ? null : openOn(pointer);
        },
        ...(dispatching === null ? staying(holderOf) : going(dispatching, holderOf)),
    };
}
