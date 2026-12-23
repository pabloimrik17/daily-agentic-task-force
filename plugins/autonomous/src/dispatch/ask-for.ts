// What a person's run on the loop's machine shares when it asks another host to do its part, and
// how it prints the report that comes back.

import type { HostReply } from "../hosts/ask.ts";
import type { AnswerTo, HostRequest } from "../hosts/request.ts";

type AskHost = <R extends HostRequest>(label: string, request: R) => Promise<HostReply<R>>;

export interface Asking {
    state: string;
    ask: AskHost;
}

export interface HostedReport<T> {
    host: string | null; // null: no host was asked
    report: T;
}

type Done<R extends HostRequest> = Extract<AnswerTo<R>, { ok: true }>;

// Every reason names the host.
export async function askFor<R extends HostRequest>(
    ask: AskHost,
    host: string,
    request: R,
): Promise<{ ok: true; answer: Done<R> } | { ok: false; reasons: string[] }> {
    const reply = await ask(host, request);
    if (reply.kind === "unreachable") {
        return { ok: false, reasons: [`${host} could not be reached`, reply.reason] };
    }
    if (reply.kind !== "answered") {
        return { ok: false, reasons: [reply.reason] };
    }
    const { answer } = reply;
    return answer.ok
        ? { ok: true, answer: answer as Done<R> }
        : { ok: false, reasons: [`${host}: ${answer.reason}`] };
}

// The report as the local mode prints it, with the host after its first line or as one more field.
export function renderHosted<T extends object>(
    { host, report }: HostedReport<T>,
    json: boolean,
    renderText: (report: T) => string,
): string {
    if (json) {
        return JSON.stringify(host === null ? report : { ...report, host }, null, 2);
    }
    const [title, ...rest] = renderText(report).split("\n");
    return [title, ...(host === null ? [] : [`host: ${host}`]), ...rest].join("\n");
}
