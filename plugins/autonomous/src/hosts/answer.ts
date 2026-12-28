// The host's side of the exchange: carries out one request and always has an answer, since the loop
// can tell nothing from a call that printed none.

import { readFile } from "node:fs/promises";

import { atOnce, withLock } from "../attempts/lock.ts";
import { answerCompare } from "./answer-compare.ts";
import { answerDiscard } from "./answer-discard.ts";
import { answerLaunch } from "./answer-launch.ts";
import { answerStatus } from "./answer-status.ts";
import { answerTransition } from "./answer-transition.ts";
import type { AnsweringHost } from "./answering-host.ts";
import {
    failedAnswer,
    HOST_ANSWER_SCHEMA,
    parseHostRequest,
    type HostAnswer,
    type HostRequest,
} from "./request.ts";

const messageOf = (error: unknown) => (Error.isError(error) ? error.message : String(error));

// `given` is the request's JSON, or a path to it.
export async function answerHostRequest(given: string, host: AnsweringHost): Promise<HostAnswer> {
    let text: string;
    try {
        text = given.trimStart().startsWith("{") ? given : await readFile(given, "utf8");
    } catch (error) {
        return failedAnswer(null, `the request could not be read: ${messageOf(error)}`);
    }
    const parsed = parseHostRequest(text);
    switch (parsed.kind) {
        case "invalid": {
            return failedAnswer(null, `the request is malformed: ${parsed.error}`);
        }
        case "other-schema": {
            return {
                schema: HOST_ANSWER_SCHEMA,
                op: parsed.op,
                ok: false,
                reason: `this version does not read ${parsed.schema}`,
                unread: parsed.schema,
            };
        }
        case "request": {
            try {
                return await carryOut(parsed.request, host);
            } catch (error) {
                return failedAnswer(parsed.request.op, messageOf(error));
            }
        }
    }
}

async function carryOut(request: HostRequest, host: AnsweringHost): Promise<HostAnswer> {
    const busy = { schema: HOST_ANSWER_SCHEMA, ok: true, outcome: "busy" } as const;
    switch (request.op) {
        case "status": {
            return locked(
                request,
                host,
                async () => answerStatus(request, host, true),
                async () => answerStatus(request, host, false),
            );
        }
        case "launch": {
            return locked(
                request,
                host,
                async () => answerLaunch(request, host),
                () => ({ ...busy, op: request.op }),
            );
        }
        case "discard": {
            return locked(
                request,
                host,
                async () => answerDiscard(request, host),
                () => ({ ...busy, op: request.op }),
            );
        }
        case "transition": {
            return answerTransition(request, host);
        }
        case "compare": {
            return answerCompare(request, host);
        }
    }
}

// Who a run refused by a request's lock is told of. A discard is a person's, on the loop's machine.
const heldAs = (op: HostRequest["op"]) =>
    op === "discard" ? "a discard" : "the loop of another machine";

// Takes the lock at once: the loop has its own time limits for a host, and asks again. `busy` only
// when another run holds the run lock: a lock that cannot be taken at all is this host's failure,
// and would never free itself.
async function locked(
    { op }: HostRequest,
    { ctx }: AnsweringHost,
    held: () => Promise<HostAnswer>,
    busy: () => HostAnswer | Promise<HostAnswer>,
): Promise<HostAnswer> {
    return withLock(ctx.io.state, atOnce(heldAs(op)), held, async (refusal) =>
        refusal.held === null ? failedAnswer(op, refusal.error) : busy(),
    );
}
