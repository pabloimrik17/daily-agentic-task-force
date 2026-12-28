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

interface NotDone {
    ok: false;
    reasons: string[];
    mayHaveDone: boolean; // no answer says what the host did
}

// Every reason names the host.
export async function askFor<R extends HostRequest>(
    ask: AskHost,
    host: string,
    request: R,
): Promise<NotDone | { ok: true; answer: Done<R> }> {
    const reply = await ask(host, request);
    if (reply.kind !== "answered") {
        const unreachable = reply.kind === "unreachable" ? [`${host} could not be reached`] : [];
        return {
            ok: false,
            reasons: [...unreachable, reply.reason],
            mayHaveDone: reply.started !== false,
        };
    }
    const { answer } = reply;
    return answer.ok
        ? { ok: true, answer: answer as Done<R> }
        : { ok: false, reasons: [`${host}: ${answer.reason}`], mayHaveDone: false };
}

// The report as the local mode prints it, with the host after its first line or as one more field.
export function renderHosted<T extends object>(
    { host, report }: HostedReport<T>,
    isJson: boolean,
    renderText: (report: T) => string,
): string {
    if (isJson) {
        return JSON.stringify(host === null ? report : { ...report, host }, null, 2);
    }
    const [title, ...rest] = renderText(report).split("\n");
    return [title, ...(host === null ? [] : [`host: ${host}`]), ...rest].join("\n");
}
