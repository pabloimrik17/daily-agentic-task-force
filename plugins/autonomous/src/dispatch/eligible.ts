// Which hosts can take a task at its stage, and why each other one cannot. It reads nothing: the
// caller says what it knows of the loop's machine and of each listed host.

import type { Scope } from "../config.ts";
import type { HostState } from "../hosts/inventory.ts";
import type { StatusReport } from "../hosts/request-status.ts";
import { scopeOf } from "../select/excluded.ts";
import { acceptedScopes } from "../select/machine-scope.ts";
import type { StageName, WorkTask } from "../select/types.ts";
import { inferRepository } from "../workspace/infer.ts";
import type { taskHost } from "./pointers.ts";

type Host = NonNullable<ReturnType<typeof taskHost>>;

type OutReason =
    | Extract<HostState, { state: "out" }>["reason"]
    | "launch failed"
    | "no longer listed";

type TaskReason = "repository" | "scope" | "not the task's host" | "Beads" | "prerequisites";

type Answer = Pick<StatusReport, "scope" | "quota" | "repositories">;

// The loop's machine is one entry too: always in, with what it reads of itself as its answer.
interface HostEntry {
    host: Host;
    inventory: { state: "in" } | { state: "out"; reason: OutReason };
    status: Answer | null; // null when this iteration's call had no answer
    // The launches this host answered as waiting on a prerequisite, since the last inventory.
    waits: readonly { task: Pick<WorkTask, "source" | "id">; stage: StageName; reason: string }[];
}

// `out`: the reason is about the host, whatever the task.
type Refusal = { host: Host; detail: string | null } & (
    | { out: true; reason: OutReason | "unreachable" | "no quota" }
    | { out: false; reason: TaskReason }
);

interface Asked {
    task: WorkTask;
    stage: StageName;
    holder: Host | null;
}

type Objection = Pick<Extract<Refusal, { out: false }>, "out" | "reason" | "detail">;

type Check = (
    asked: Asked,
    host: Host,
    answer: Answer,
    waits: HostEntry["waits"],
) => Objection | null;

const against = (reason: TaskReason, detail: string | null = null): Objection => ({
    out: false,
    reason,
    detail,
});

// Host labels are unique ignoring case.
const same = (a: Host, b: Host): boolean =>
    a.kind === "local"
        ? b.kind === "local"
        : b.kind === "host" && a.label.toLowerCase() === b.label.toLowerCase();

const repository: Check = ({ task }, _host, { repositories }) => {
    if (!repositories.ok) return against("repository", repositories.reason);
    const inferred = inferRepository(task, repositories.names);
    return inferred.ok ? null : against("repository", inferred.reason);
};

const scope: Check = ({ task }, _host, { scope: read }) =>
    !read.ok || acceptedScopes(read.scope).includes(scopeOf(task))
        ? null
        : against("scope", read.scope);

const holder: Check = ({ holder: held }, host) =>
    held === null || same(held, host)
        ? null
        : against("not the task's host", held.kind === "local" ? "this machine" : held.label);

const beads: Check = ({ task }, host) =>
    task.source === "beads" && host.kind !== "local" ? against("Beads") : null;

const prerequisites: Check = ({ task, stage }, _host, _answer, waits) => {
    const waiting = waits.find(
        (wait) =>
            wait.task.source === task.source && wait.task.id === task.id && wait.stage === stage,
    );
    return waiting === undefined ? null : against("prerequisites", waiting.reason);
};

// The first that objects gives the host's one reason. The repository comes first, so that the
// caller can tell that no host has it.
const CHECKS: readonly Check[] = [repository, scope, holder, beads, prerequisites];

// The host's answer, or why the host is out. One left out for its quota is back in once an answer
// advances.
function answerOf({ inventory, status }: HostEntry): Answer | OutReason | "unreachable" {
    const held = inventory.state === "out" ? inventory.reason : null;
    if (held !== null && held !== "no quota") return held;
    if (status === null) return "unreachable";
    return held !== null && status.quota.outcome !== "advance" ? held : status;
}

function refusal(asked: Asked, entry: HostEntry): Refusal | null {
    const { host, waits } = entry;
    const answer = answerOf(entry);
    if (typeof answer === "string") {
        return { host, out: true, reason: answer, detail: null };
    }
    if (answer.quota.outcome !== "advance") {
        return { host, out: true, reason: "no quota", detail: null };
    }
    if (!answer.scope.ok) {
        return { host, out: true, reason: "scope unreadable", detail: answer.scope.reason };
    }
    for (const check of CHECKS) {
        const found = check(asked, host, answer, waits);
        if (found !== null) return { host, ...found };
    }
    return null;
}

// `hosts`: the loop's machine and each listed host; both lists of the result keep their order. A
// task's host that is not among them is no longer listed.
export function eligibleHosts(
    task: WorkTask,
    stage: StageName,
    holderOfTask: Host | null,
    hosts: readonly HostEntry[],
): { able: Host[]; refused: Refusal[] } {
    const asked = { task, stage, holder: holderOfTask };
    const able: Host[] = [];
    const refused: Refusal[] = [];
    for (const entry of hosts) {
        const found = refusal(asked, entry);
        if (found === null) able.push(entry.host);
        else refused.push(found);
    }
    if (holderOfTask !== null && !hosts.some(({ host }) => same(holderOfTask, host))) {
        refused.push({ host: holderOfTask, out: true, reason: "no longer listed", detail: null });
    }
    return { able, refused };
}

function runsWork(entry: HostEntry): boolean {
    const answer = answerOf(entry);
    return typeof answer !== "string" && answer.scope.ok && answer.scope.scope === "work";
}

// The scopes an iteration accepts, the first tier first: the loop machine's own. A host whose quota
// is spent for one iteration is still in.
export function iterationScopes(machine: Scope, hosts: readonly HostEntry[]): readonly Scope[] {
    return machine === "personal" && hosts.some(runsWork)
        ? ["personal", "work"]
        : acceptedScopes(machine);
}
