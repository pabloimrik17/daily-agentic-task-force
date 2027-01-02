// Which hosts can take a task at its stage, and why each other one cannot. It reads nothing: the
// caller says what it knows of the loop's machine and of each listed host.

import type { Scope } from "../config.ts";
import type { HostState } from "../hosts/inventory.ts";
import type { StatusReport } from "../hosts/request-status.ts";
import { scopeOf } from "../select/excluded.ts";
import { acceptedScopes } from "../select/machine-scope.ts";
import type { StageName, WorkTask } from "../select/types.ts";
import { inferRepository } from "../workspace/infer.ts";
import type { HostRef } from "./pointers.ts";

type OutReason =
    | Extract<HostState, { state: "out" }>["reason"]
    | "cannot be read"
    | "not in the inventory yet"
    | "no longer listed";

type TaskReason = "repository" | "scope" | "not the task's host" | "Beads" | "prerequisites";

type Answer = Pick<StatusReport, "scope" | "quota" | "repositories">;

// The loop's machine is one entry too: always in, with what it reads of itself as its answer.
export interface HostEntry {
    host: HostRef;
    // `detail`: the cause, one plain line; absent or empty when none is known.
    inventory: { state: "in" } | { state: "out"; reason: OutReason; detail?: string };
    status: Answer | null; // null when this iteration's call had no answer
    // The launches this host answered as waiting on a prerequisite, since the last inventory.
    // `differs`: on nothing but its own reading of a Beads task, not open there or in another stage.
    waits: readonly {
        task: Pick<WorkTask, "source" | "id">;
        stage: StageName;
        reason: string;
        differs?: true;
    }[];
    beads: string | null; // why no Beads task can go there now; null when its Beads is in step
}

// `out`: the reason is about the host, whatever the task.
type Refusal = { host: HostRef; detail: string | null } & (
    | { out: true; reason: OutReason | "unreachable" | "no quota" }
    | { out: false; reason: TaskReason }
);

// Where a task can go: the hosts that can take it, and why each other one cannot.
export interface HostEligibility {
    able: HostRef[];
    refused: Refusal[];
}

type Out = Omit<Extract<Refusal, { out: true }>, "host">;

interface Asked {
    task: WorkTask;
    stage: StageName;
    holder: HostRef | null;
}

type Objection = Pick<Extract<Refusal, { out: false }>, "out" | "reason" | "detail">;

type Check = (asked: Asked, entry: HostEntry, answer: Answer) => Objection | null;

const against = (reason: TaskReason, detail: string | null = null): Objection => ({
    out: false,
    reason,
    detail,
});

// Host labels are unique ignoring case.
export const isSameHost = (a: HostRef, b: HostRef): boolean =>
    a.kind === "local"
        ? b.kind === "local"
        : b.kind === "host" && a.label.toLowerCase() === b.label.toLowerCase();

const repository: Check = ({ task }, _entry, { repositories }) => {
    if (!repositories.ok) return against("repository", repositories.reason);
    const inferred = inferRepository(task, repositories.names);
    return inferred.ok ? null : against("repository", inferred.reason);
};

const scope: Check = ({ task }, _entry, { scope: read }) =>
    !read.ok || acceptedScopes(read.scope).includes(scopeOf(task))
        ? null
        : against("scope", read.scope);

const holder: Check = ({ holder: held }, { host }) =>
    held === null || isSameHost(held, host)
        ? null
        : against("not the task's host", held.kind === "local" ? "this machine" : held.label);

const waitOf = (
    { task, stage }: Asked,
    { waits }: HostEntry,
    isDiffering: boolean,
): HostEntry["waits"][number] | undefined =>
    waits.find(
        (wait) =>
            wait.task.source === task.source &&
            wait.task.id === task.id &&
            wait.stage === stage &&
            (wait.differs ?? false) === isDiffering,
    );

const beads: Check = (asked, entry) => {
    if (asked.task.source !== "beads" || entry.host.kind === "local") {
        return null;
    }
    const why = entry.beads ?? waitOf(asked, entry, true)?.reason;
    return why === undefined ? null : against("Beads", why);
};

const prerequisites: Check = (asked, entry) => {
    const waiting = waitOf(asked, entry, false);
    return waiting === undefined ? null : against("prerequisites", waiting.reason);
};

// The first that objects gives the host's one reason. The repository comes first, so that the
// caller can tell that no host has it.
const CHECKS: readonly Check[] = [repository, scope, holder, beads, prerequisites];

const out = (reason: Out["reason"], detail = ""): Out => ({
    out: true,
    reason,
    detail: detail === "" ? null : detail,
});

// The host's answer, or why the host is out. One left out for its quota is back in once an answer
// advances; until then the answer, newer than the inventory, gives the cause.
function answerOf({ inventory, status }: HostEntry): Answer | Out {
    const held = inventory.state === "out" ? inventory : null;
    if (held !== null && held.reason !== "no quota") return out(held.reason, held.detail);
    if (status === null) return out("unreachable");
    return held === null || status.quota.outcome === "advance"
        ? status
        : out("no quota", status.quota.reason);
}

function refusal(asked: Asked, entry: HostEntry): Refusal | null {
    const { host } = entry;
    const answer = answerOf(entry);
    if ("out" in answer) {
        return { host, ...answer };
    }
    if (answer.quota.outcome !== "advance") {
        return { host, ...out("no quota", answer.quota.reason) };
    }
    if (!answer.scope.ok) {
        return { host, ...out("scope unreadable", answer.scope.reason) };
    }
    for (const check of CHECKS) {
        const found = check(asked, entry, answer);
        if (found !== null) return { host, ...found };
    }
    return null;
}

// `hosts`: the loop's machine and each listed host; both lists of the result keep their order. A
// task's host that is not among them is no longer listed.
export function eligibleHosts(
    task: WorkTask,
    stage: StageName,
    holderOfTask: HostRef | null,
    hosts: readonly HostEntry[],
): HostEligibility {
    const asked = { task, stage, holder: holderOfTask };
    const able: HostRef[] = [];
    const refused: Refusal[] = [];
    for (const entry of hosts) {
        const found = refusal(asked, entry);
        if (found === null) able.push(entry.host);
        else refused.push(found);
    }
    if (holderOfTask !== null && hosts.every(({ host }) => !isSameHost(holderOfTask, host))) {
        refused.push({ host: holderOfTask, out: true, reason: "no longer listed", detail: null });
    }
    return { able, refused };
}

// The scope of a host that is in, one whose quota is spent for this iteration included; null for
// one that is out.
function scopeIn(entry: HostEntry): Scope | null {
    const answer = answerOf(entry);
    return !("out" in answer) && answer.scope.ok ? answer.scope.scope : null;
}

// Whether some host that is in has exactly one repository for the task.
export function doesSomeHostHaveRepository(task: WorkTask, hosts: readonly HostEntry[]): boolean {
    return hosts.some((entry) => {
        const repositories = entry.status?.repositories;
        return (
            scopeIn(entry) !== null &&
            repositories?.ok === true &&
            inferRepository(task, repositories.names).ok
        );
    });
}

const nameOf = (host: HostRef): string => (host.kind === "local" ? "this machine" : host.label);

const OBJECTIONS: Record<TaskReason, (name: string, detail: string) => string> = {
    repository: (name, detail) => `${name}: ${detail}`,
    scope: (name, detail) => `${name} is ${detail}`,
    "not the task's host": (name, detail) => `${name}: the task's attempts are on ${detail}`,
    Beads: (name, detail) => `${name}: ${detail}`,
    prerequisites: (name, detail) => `${name}: ${detail}`,
};

// Why the host cannot take the task, naming it once: the cause may begin with its name already.
export function refusalText(refusal: Refusal): string {
    const name = nameOf(refusal.host);
    const detail = refusal.detail ?? "";
    if (!refusal.out) {
        return OBJECTIONS[refusal.reason](name, detail);
    }
    const cause = detail.startsWith(`${name}: `) ? detail.slice(name.length + 2) : detail;
    return [`${name} is out`, refusal.reason, cause].filter((part) => part !== "").join(": ");
}

// Of a task that no host that is in has the repository of: why each host that has it, or gave no
// list to tell, does not count. In the order of `listed`.
export function maybeRepository(
    task: WorkTask,
    stage: StageName,
    hosts: readonly HostEntry[],
    listed: readonly { label: string }[],
): string[] {
    const rank = ({ host }: HostEntry) =>
        listed.findIndex(({ label }) => isSameHost(host, { kind: "host", label }));
    return hosts
        .toSorted((a, b) => rank(a) - rank(b))
        .flatMap((entry) => notCounted({ task, stage, holder: null }, entry));
}

function notCounted(asked: Asked, entry: HostEntry): string[] {
    const repositories = entry.status?.repositories;
    if (repositories?.ok === false) {
        return [`${nameOf(entry.host)}'s repositories cannot be read: ${repositories.reason}`];
    }
    if (repositories !== undefined && !inferRepository(asked.task, repositories.names).ok) {
        return [];
    }
    const refused = refusal(asked, entry);
    if (refused?.out !== true) {
        return [];
    }
    // The quota's own detail changes between iterations, and a stuck task is told again with it.
    const detail = refused.reason === "no quota" ? null : refused.detail;
    return [refusalText({ ...refused, detail })];
}

// The scopes an iteration accepts, the first tier first: the loop machine's own.
export function iterationScopes(machine: Scope, hosts: readonly HostEntry[]): readonly Scope[] {
    return machine === "personal" && hosts.some((host) => scopeIn(host) === "work")
        ? ["personal", "work"]
        : acceptedScopes(machine);
}
