// What a person's run on the loop's machine shares when it asks another host to do its part, and
// how it prints the report that comes back.

import type { AskHost } from "../hosts/ask.ts";
import type { PushReport, UnpushedWrites } from "../hosts/request-beads.ts";
import type { AnswerTo, HostRequest } from "../hosts/request.ts";
import { askPush } from "./host-push.ts";

export interface Asking {
    state: string;
    ask: AskHost;
    left?: () => number; // the milliseconds the command has left; absent, it has no limit of its own
}

type ToldPush = PushReport | { outcome: "not sent"; reason: string };

export interface HostedReport<T> {
    host: string | null; // null: no host was asked
    report: T;
    push?: ToldPush; // what became of the host's Beads writes; absent when its answer told of none
    isPushOwed?: true; // its answer told of some, and no push was asked for yet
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

const NO_TIME_LEFT: ToldPush = {
    outcome: "not sent",
    reason: "this command has no time left, and the loop's next iteration asks for it",
};

// The push is given at most what is left of the command's time, so that the report is still printed.
export const pushOn = async (host: string, { ask, left }: Asking): Promise<ToldPush> => {
    const limitMs = left?.();
    return limitMs !== undefined && limitMs <= 0 ? NO_TIME_LEFT : askPush(ask, host, limitMs);
};

export const owedBy = ({
    beads,
}: {
    beads: UnpushedWrites;
}): Pick<HostedReport<unknown>, "isPushOwed"> => (beads.unpushed ? { isPushOwed: true } : {});

// Called without the run lock, which a push does not need and an iteration waits for.
export const pushOwed = async <T>(
    hosted: HostedReport<T>,
    asking: Asking,
): Promise<HostedReport<T>> => {
    const { host, report, isPushOwed } = hosted;
    return isPushOwed === true && host !== null
        ? { host, report, push: await pushOn(host, asking) }
        : hosted;
};

export const pushText = (push: ToldPush): string =>
    ["Beads push", push.outcome, ...("reason" in push ? [push.reason] : [])].join(": ");

// The report as the local mode prints it, with the host and its push after its first line or as
// more fields.
export function renderHosted<T extends object>(
    { host, report, push }: HostedReport<T>,
    isJson: boolean,
    renderText: (report: T) => string,
): string {
    if (isJson) {
        return JSON.stringify(host === null ? report : { ...report, host, push }, null, 2);
    }
    const [title, ...rest] = renderText(report).split("\n");
    const told = push === undefined ? [] : [pushText(push)];
    return [title, ...(host === null ? [] : [`host: ${host}`]), ...told, ...rest].join("\n");
}
