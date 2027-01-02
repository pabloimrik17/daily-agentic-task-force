// A launch on another host. The pointer is written, open, before the host is asked, and only an
// answer that nothing was launched closes it. After any other end the host may hold the attempt, so
// the pointer keeps the task and its slot until a `status` answer settles it.

import { randomUUID } from "node:crypto";

import { holdingAttempt, holdingReason } from "../attempts/open-attempt.ts";
import { taskKey, type AttemptTask } from "../attempts/record.ts";
import { listRecords } from "../attempts/state.ts";
import type { AskHost, HostReply } from "../hosts/ask.ts";
import type { PushReport } from "../hosts/request-beads.ts";
import type { LaunchReport } from "../hosts/request-launch.ts";
import { HOST_REQUEST_SCHEMA, type LaunchRequest } from "../hosts/request.ts";
import { shortHostname } from "../hosts/rex.ts";
import type { Result } from "../result.ts";
import type { RunContext } from "../runner.ts";
import type { StageName } from "../select/types.ts";
import { errorText } from "../update/copy.ts";
import { askPush, ownPushText, pushFailures, type HostPush } from "./host-push.ts";
import {
    createPointer,
    openPointers,
    readPointers,
    updatePointer,
    type Pointer,
} from "./pointers.ts";

type Launched = Extract<LaunchReport, { outcome: "launched" }>;
type Waits = Extract<LaunchReport, { outcome: "waits" }>["waited"];

type Elsewhere = { outcome: "advance" | "wait" | "not-evaluable"; reasons: string[] } & {
    attempt?: Launched["attempt"];
    waited?: Waits; // the check that stopped it, here or on the host
    push?: HostPush; // of the host's Beads writes, when its answer told of some
    ownPush?: PushReport; // of this machine's, before a Beads task
};

const broken = (...reasons: string[]): Elsewhere => ({ outcome: "not-evaluable", reasons });

// Why an attempt holds the task, on this machine or on another; null when none does.
async function holder(state: string, task: AttemptTask): Promise<Result<string | null>> {
    const pointers = await readPointers(state);
    if (!pointers.ok) {
        return pointers;
    }
    const here = holdingAttempt(await listRecords(state), task);
    if (here !== null) {
        return { ok: true, value: holdingReason(here) };
    }
    const there = openPointers(pointers.value).find(
        (pointer) => pointer.task.source === task.source && pointer.task.id === task.id,
    );
    return {
        ok: true,
        value: there === undefined ? null : `${launchName(there)} is open on ${there.host}`,
    };
}

function launchName({ attempt, task, stage }: Pointer): string {
    return attempt === null
        ? `the launch of ${taskKey(task.source, task.id)} ${stage}`
        : `attempt ${attempt}`;
}

// The reason when it cannot be saved: the pointer then stays as it was, open, for `status` to settle.
async function save(
    state: string,
    pointer: Pointer,
    changes: Parameters<typeof updatePointer>[2],
): Promise<string[]> {
    try {
        await updatePointer(state, pointer.launch, changes);
        return [];
    } catch (error) {
        const { code, message } = error as NodeJS.ErrnoException;
        return [
            `the pointer to ${launchName(pointer)} on ${pointer.host} cannot be saved: ${code ?? message}`,
        ];
    }
}

async function launched(
    state: string,
    pointer: Pointer,
    { attempt, warnings }: Launched,
): Promise<Elsewhere> {
    const failures = await save(state, pointer, {
        attempt: attempt.id,
        state: attempt.state,
        ...(attempt.session !== null && { session: true }),
    });
    const reasons = [
        `launched ${attempt.id} on ${pointer.host}`,
        ...warnings.map((warning) => `${pointer.host}: ${warning}`),
        ...failures,
    ];
    return { outcome: failures.length === 0 ? "advance" : "not-evaluable", reasons, attempt };
}

async function settle(
    state: string,
    pointer: Pointer,
    reply: HostReply<LaunchRequest>,
): Promise<Elsewhere> {
    const { host } = pointer;
    if (reply.kind !== "answered") {
        return broken(reply.reason);
    }
    const { answer } = reply;
    if (!answer.ok) {
        return broken(`${host}: ${answer.reason}`);
    }
    if (answer.outcome === "launched") {
        return launched(state, pointer, answer);
    }
    const failures = await save(state, pointer, { open: false });
    return answer.outcome === "busy"
        ? {
              outcome: "wait",
              reasons: [`${host} is busy: another run holds its run lock`, ...failures],
          }
        : {
              outcome: "wait",
              reasons: [`${host}: ${answer.reason}`, ...failures],
              waited: answer.waited,
          };
}

// An answer that is lost or a failure tells nothing of the host's writes: its next `status` does.
const withPush = async (
    settled: Elsewhere,
    ask: AskHost,
    host: string,
    reply: HostReply<LaunchRequest>,
): Promise<Elsewhere> => {
    if (reply.kind !== "answered" || !reply.answer.ok || !reply.answer.beads.unpushed) {
        return settled;
    }
    const push = { host, ...(await askPush(ask, host)) };
    return { ...settled, reasons: [...settled.reasons, ...pushFailures([push])], push };
};

interface Unit {
    task: AttemptTask;
    stage: StageName;
}

const launchOn = async (
    { io, now }: RunContext,
    askHost: AskHost,
    host: string,
    { task, stage }: Unit,
): Promise<Elsewhere> => {
    let pointer: Pointer;
    try {
        pointer = await createPointer(
            io.state,
            { host, task, stage },
            { newId: randomUUID, now: () => now },
        );
    } catch (error) {
        return broken(errorText(error));
    }
    const reply = await askHost(host, {
        schema: HOST_REQUEST_SCHEMA,
        op: "launch",
        launch: pointer.launch,
        loopMachine: shortHostname() || "unknown", // a host rejects an empty name
        task: { source: task.source, id: task.id },
        stage,
    });
    return withPush(await settle(io.state, pointer, reply), askHost, host, reply);
};

// The host checks everything else about the task itself. It reads a Beads task from the remote, so
// this machine's database goes there first.
export async function launchElsewhere(
    ctx: RunContext,
    host: string,
    unit: Unit,
): Promise<Elsewhere> {
    const { io, askHost, ownPush } = ctx;
    const { task } = unit;
    if (askHost === undefined) {
        return broken(`this run cannot ask ${host}`);
    }
    try {
        const held = await holder(io.state, task);
        if (!held.ok) {
            return broken(held.error);
        }
        if (held.value !== null) {
            return { outcome: "wait", reasons: [held.value], waited: "open-attempt" };
        }
    } catch (error) {
        return broken(errorText(error));
    }
    if (task.source !== "beads") {
        return launchOn(ctx, askHost, host, unit);
    }
    if (ownPush === undefined) {
        return broken("this run cannot push Beads");
    }
    const pushed = await ownPush.push();
    return pushed.outcome === "failed"
        ? { outcome: "wait", reasons: [ownPushText(pushed.reason)], ownPush: pushed }
        : { ...(await launchOn(ctx, askHost, host, unit)), ownPush: pushed };
}
