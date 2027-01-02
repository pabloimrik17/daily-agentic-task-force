// The `push` request that follows an answer of a host with Beads writes to push.

import type { AskHost, HostReply } from "../hosts/ask.ts";
import type { PushReport } from "../hosts/request-beads.ts";
import { HOST_REQUEST_SCHEMA, type PushRequest } from "../hosts/request.ts";
import { oneLine } from "../update/install.ts";

// What became of it, `failed` when no answer says so. Its reason does not start with the host's name.
export type HostPush = { host: string } & PushReport;

const PUSH: PushRequest = { schema: HOST_REQUEST_SCHEMA, op: "push" };

const withoutHost = (host: string, reason: string): string => {
    const prefix = `${host}: `;
    return reason.startsWith(prefix) ? reason.slice(prefix.length) : reason;
};

const reportOf = (host: string, reply: HostReply<PushRequest>): PushReport => {
    if (reply.kind !== "answered") {
        return { outcome: "failed", reason: withoutHost(host, reply.reason) };
    }
    const { answer } = reply;
    return !answer.ok || answer.outcome === "failed"
        ? { outcome: "failed", reason: oneLine(answer.reason) }
        : { outcome: answer.outcome };
};

export const askPush = async (ask: AskHost, host: string, limitMs?: number): Promise<PushReport> =>
    reportOf(host, await ask(host, PUSH, limitMs));

// A report names only a push that failed: the work it follows stands either way.
export const pushFailures = (pushes: readonly HostPush[]): string[] =>
    pushes
        .filter((push) => push.outcome === "failed")
        .map(({ host, reason }) => `${host} cannot push Beads: ${reason}`);
