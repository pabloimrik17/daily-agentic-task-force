// The host's side of the exchange: carries out one request and always has an answer, since the loop
// can tell nothing from a call that printed none.

import { readFile } from "node:fs/promises";

import { atOnce, withLock } from "../attempts/lock.ts";
import { isUnpushed } from "./answer-beads.ts";
import { answerCompare } from "./answer-compare.ts";
import { answerDiscard } from "./answer-discard.ts";
import { answerLaunch } from "./answer-launch.ts";
import { answerPush } from "./answer-push.ts";
import { answerStatus } from "./answer-status.ts";
import { answerTransition } from "./answer-transition.ts";
import type { AnsweringHost } from "./answering-host.ts";
import {
    failedAnswer,
    HOST_ANSWER_SCHEMA,
    parseHostRequest,
    type BeforeWrites,
    type DiscardAnswer,
    type FailedAnswer,
    type HostAnswer,
    type HostRequest,
    type LaunchAnswer,
    type TransitionAnswer,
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

// A failure says nothing of Beads: the next `status` does.
const withWrites = async (
    answer: BeforeWrites<LaunchAnswer | DiscardAnswer | TransitionAnswer> | FailedAnswer,
    { ctx }: AnsweringHost,
): Promise<HostAnswer> =>
    answer.ok ? { ...answer, beads: { unpushed: await isUnpushed(ctx.io.state) } } : answer;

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
            const answer = await locked(
                request,
                host,
                async () => answerLaunch(request, host),
                () => ({ ...busy, op: request.op }),
            );
            return withWrites(answer, host);
        }
        case "discard": {
            const answer = await locked(
                request,
                host,
                async () => answerDiscard(request, host),
                () => ({ ...busy, op: request.op }),
            );
            return withWrites(answer, host);
        }
        case "transition": {
            return withWrites(await answerTransition(request, host), host);
        }
        case "compare": {
            return answerCompare(request, host);
        }
        case "push": {
            return answerPush(host);
        }
    }
}

// Who a run refused by a request's lock is told of. A discard is a person's, on the loop's machine.
const heldAs = (op: HostRequest["op"]) =>
    op === "discard" ? "a discard" : "the loop of another machine";

// Takes the lock at once: the loop has its own time limits for a host, and asks again. `busy` only
// when another run holds the run lock: a lock that cannot be taken at all is this host's failure,
// and would never free itself.
async function locked<A extends { ok: boolean }>(
    { op }: HostRequest,
    { ctx }: AnsweringHost,
    held: () => Promise<A>,
    busy: () => A | Promise<A>,
): Promise<A | FailedAnswer> {
    return withLock(ctx.io.state, atOnce(heldAs(op)), held, async (refusal) =>
        refusal.held === null ? failedAnswer(op, refusal.error) : busy(),
    );
}
