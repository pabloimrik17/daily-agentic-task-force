// What became of the attempts the loop dispatched: each host's answer brings its pointers up to date
// and closes those no longer open. A pointer that stays open keeps its slot and its task.

import {
    OPEN_STATES,
    parseAttemptId,
    taskKey,
    type AttemptId,
    type AttemptState,
    type TaskKey,
} from "../attempts/record.ts";
import type { ReconciledAttempt } from "../attempts/reconcile.ts";
import type { PushReport } from "../hosts/request-beads.ts";
import type { LaunchStatus } from "../hosts/request-status.ts";
import type { Result } from "../result.ts";
import type { RunContext } from "../runner.ts";
import type { StageId } from "../stages/stage.ts";
import type { HostPush } from "./host-push.ts";
import { byHost, type IterationHost, type StatusReply } from "./iteration-hosts.ts";
import { openPointers, readPointers, updatePointer, type Pointer } from "./pointers.ts";

// An attempt as `reconcile` left it, here or on another host. Ids repeat across hosts, so an attempt
// is known by its id and its host.
export interface HeldAttempt extends ReconciledAttempt {
    host?: string; // absent for an attempt of this machine
}

export interface Dispatched {
    launch: string;
    task: TaskKey;
    stage: StageId;
    attempt: AttemptId | null; // null until the host named it
    state: AttemptState | null; // as the host last answered; `completed` while its cleanup is owed
    needsHuman: boolean; // false when the host was not heard
    error?: string; // why its host could not reconcile it, or finish its cleanup, in this run
}

interface Silence {
    kind: "not-asked" | Exclude<StatusReply["kind"], "answered">;
    reason: string;
}

export interface FollowedHost {
    host: string;
    unanswered: Silence | null; // why nothing is known of its attempts in this run
    asRecorded?: true; // another run held its run lock, so it reconciled nothing
    errors: string[]; // of attempts it could not reconcile
    notes: string[]; // of launches with no attempt to report
    open: Dispatched[]; // still open once this run had followed them
}

export interface Followed {
    attempts: HeldAttempt[];
    hosts: FollowedHost[]; // the ones that held an open attempt when the run began
    failures: string[]; // of pointers that could not be saved
    pushes: HostPush[]; // of the hosts asked that had Beads writes to push
    ownPush?: PushReport; // of this machine, when the iteration began with one to make
}

type FollowedPart = Omit<Followed, "pushes" | "ownPush">;

// The launch of an attempt not known yet goes by its task and stage.
export function dispatchedName({ attempt, task, stage }: Dispatched): string {
    return attempt ?? `${task} ${stage}`;
}

function dispatchedOf(pointer: Pointer, needsHuman = false): Dispatched {
    const { launch, task, stage, attempt, state } = pointer;
    return { launch, task: taskKey(task.source, task.id), stage, attempt, state, needsHuman };
}

interface Settled {
    pointer: Pointer; // as it is on disk now
    attempt?: HeldAttempt;
    needsHuman?: boolean;
    error?: string;
    note?: string;
    failure?: string;
}

function errorOf(pointer: Pointer, status: LaunchStatus | undefined): Pick<Dispatched, "error"> {
    if (status?.kind !== "attempt" || !isOfPointer(status.attempt.id, pointer)) {
        return {};
    }
    // A session or a `taken` that could not be removed is no error there, only the detail.
    const error = status.error ?? (status.cleanupPending ? status.attempt.detail : null);
    return error === null ? {} : { error };
}

type Changes = Parameters<typeof updatePointer>[2];

// A pointer that cannot be saved stays as it was, open, so nothing else can launch its task, and the
// host answers the same again in the next iteration, which then tells it.
async function save(
    state: string,
    pointer: Pointer,
    changes: Changes,
    told: Omit<Settled, "pointer">,
): Promise<Settled> {
    if (Object.keys(changes).length === 0) {
        return { pointer, ...told };
    }
    try {
        return { pointer: await updatePointer(state, pointer.launch, changes), ...told };
    } catch (error) {
        const { code, message } = error as NodeJS.ErrnoException;
        const name = dispatchedName(dispatchedOf(pointer));
        const failure = `the pointer to ${name} on ${pointer.host} cannot be saved: ${code ?? message}`;
        return { pointer, failure };
    }
}

type Answered = Extract<LaunchStatus, { kind: "attempt" }>;

function isOfPointer(id: AttemptId, { attempt, task, stage }: Pointer): boolean {
    const parsed = parseAttemptId(id);
    return (
        (attempt === null || attempt === id) &&
        parsed?.stage === stage &&
        parsed.task.source === task.source &&
        parsed.task.id === task.id
    );
}

function changesOf(pointer: Pointer, { attempt, cleanupPending, session }: Answered): Changes {
    const isOpen = OPEN_STATES.includes(attempt.state) || cleanupPending;
    return {
        ...(pointer.attempt === null && { attempt: attempt.id }),
        ...(session && !pointer.session && { session: true }),
        ...(pointer.state !== attempt.state && { state: attempt.state }),
        ...(!isOpen && { open: false }),
    };
}

// The state the loop knew. A run of a person there, or a call whose answer was lost, may have moved
// the attempt before this call: its end would then never be told. Only a started attempt completes.
function stateBefore(
    { state: known }: Pointer,
    { before, state }: ReconciledAttempt,
): AttemptState {
    if (before !== state || known === state) {
        return before;
    }
    return state === "completed" || state === "retained" ? "started" : (known ?? before);
}

async function settleAttempt(
    state: string,
    host: string,
    pointer: Pointer,
    answered: Answered,
): Promise<Settled> {
    const { attempt, error } = answered;
    if (!isOfPointer(attempt.id, pointer)) {
        const name = dispatchedName(dispatchedOf(pointer));
        return {
            pointer,
            error: `${host}: answered ${attempt.id} for the launch of ${name}`,
        };
    }
    const { session } = attempt;
    return save(state, pointer, changesOf(pointer, answered), {
        attempt: { ...attempt, before: stateBefore(pointer, attempt), host },
        needsHuman: session?.state === "open" && session.needsHuman,
        ...(error !== null && { error: `${host}: ${attempt.id}: ${error}` }),
    });
}

async function settle(
    state: string,
    host: string,
    pointer: Pointer,
    status: LaunchStatus | undefined,
): Promise<Settled> {
    const name = dispatchedName(dispatchedOf(pointer));
    switch (status?.kind) {
        case "attempt": {
            return settleAttempt(state, host, pointer, status);
        }
        case "none": {
            return save(
                state,
                pointer,
                { open: false },
                { note: `${host} has no attempt for the launch of ${name}` },
            );
        }
        default: {
            return {
                pointer,
                note: `${host} cannot tell yet whether it launched ${name}`,
            };
        }
    }
}

function silent(host: string, pointers: readonly Pointer[], unanswered: Silence): FollowedPart {
    const open = pointers.map((pointer) => dispatchedOf(pointer));
    return {
        attempts: [],
        hosts: [{ host, unanswered, errors: [], notes: [], open }],
        failures: [],
    };
}

const given = <T>(values: readonly (T | undefined)[]): T[] =>
    values.filter((value) => value !== undefined);

async function followHost(state: string, host: IterationHost): Promise<FollowedPart> {
    const { label, pointers } = host;
    const reply = await host.status;
    if (reply === null || pointers.length === 0) {
        return { attempts: [], hosts: [], failures: [] };
    }
    if (reply.kind !== "answered") {
        const { kind, reason } = reply;
        return silent(label, pointers, { kind, reason });
    }
    const answers = new Map(reply.answer.launches.map((status) => [status.launch, status]));
    const settled = await Promise.all(
        pointers.map(async (pointer) => settle(state, label, pointer, answers.get(pointer.launch))),
    );
    return {
        attempts: given(settled.map(({ attempt }) => attempt)),
        hosts: [
            {
                host: label,
                unanswered: null,
                ...(reply.answer.tasks === null && { asRecorded: true as const }),
                errors: given(settled.map(({ error }) => error)),
                notes: given(settled.map(({ note }) => note)),
                open: settled
                    .filter(({ pointer }) => pointer.open)
                    .map(({ pointer, needsHuman }) => ({
                        ...dispatchedOf(pointer, needsHuman),
                        ...errorOf(pointer, answers.get(pointer.launch)),
                    })),
            },
        ],
        failures: given(settled.map(({ failure }) => failure)),
    };
}

function merged(parts: readonly FollowedPart[]): FollowedPart {
    return {
        attempts: parts.flatMap(({ attempts }) => attempts),
        hosts: parts.flatMap(({ hosts }) => hosts),
        failures: parts.flatMap(({ failures }) => failures),
    };
}

// Waits for every host asked and for its push, one with no attempt included: the later steps need its
// answer, and the pull of Beads what it pushed. So with this machine's own push, which decides where a
// Beads task can go. A run that asks none only says what the pointers hold.
export async function followDispatched(ctx: RunContext): Promise<Result<Followed>> {
    const { state } = ctx.io;
    if (ctx.hosts !== undefined) {
        const [parts, pushes, own] = await Promise.all([
            Promise.all(ctx.hosts.map(async (host) => followHost(state, host))),
            Promise.all(ctx.hosts.map(async ({ push }) => push)),
            ctx.ownPush?.again,
        ]);
        const sent = given(pushes.map((push) => push ?? undefined));
        return {
            ok: true,
            value: { ...merged(parts), pushes: sent, ...(own !== undefined && { ownPush: own }) },
        };
    }
    const read = await readPointers(state);
    if (!read.ok) {
        return read;
    }
    const parts = byHost(openPointers(read.value)).map(({ label, pointers }) =>
        silent(label, pointers, {
            kind: "not-asked",
            reason: "only an iteration of the loop with --apply asks a host",
        }),
    );
    return { ok: true, value: { ...merged(parts), pushes: [] } };
}
