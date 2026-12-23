// Carries out a `discard` request: this host's own discard mode, for the attempt of the launch.

import {
    DISCARD_SCHEMA,
    discardAttempt,
    type DiscardReport,
    unconfiguredDiscard,
    withDefaults,
} from "../attempts/discard.ts";
import { attemptOfLaunch } from "../attempts/record.ts";
import { listRecords } from "../attempts/state.ts";
import type { AnsweringHost } from "./answering-host.ts";
import { type AnswerTo, type DiscardRequest, HOST_ANSWER_SCHEMA } from "./request.ts";

// Called with the run lock held.
export async function answerDiscard(
    request: DiscardRequest,
    host: AnsweringHost,
): Promise<AnswerTo<DiscardRequest>> {
    const report = await discard(request, host);
    return { schema: HOST_ANSWER_SCHEMA, op: "discard", ok: true, outcome: "reported", report };
}

async function discard(
    { launch, releaseWorkspace }: DiscardRequest,
    { ctx, now }: AnsweringHost,
): Promise<DiscardReport> {
    const { config: load, io } = ctx;
    if (!load.ok) {
        return unconfiguredDiscard(load.path, load.error, ctx.now);
    }
    const { config, defaulted } = load;
    const made = attemptOfLaunch(await listRecords(io.state), launch);
    if (made === null) {
        return withDefaults(notFound(launch, ctx.now), defaulted);
    }
    const deps = {
        state: io.state,
        sessions: io.sessions(config),
        workspace: io.workspace(config),
        trackers: io.trackers(config),
        pullRequests: io.pullRequests,
        now,
    };
    const args = { ...ctx.args, discard: made.id, releaseWorkspace };
    return withDefaults(await discardAttempt(args, deps, ctx.now), defaulted);
}

// The discard mode only knows attempts by their id, which a launch that made none does not have.
function notFound(launch: string, startedAt: Date): DiscardReport {
    return {
        schema: DISCARD_SCHEMA,
        startedAt: startedAt.toISOString(),
        outcome: "not-evaluable",
        attempt: null,
        task: null,
        found: [],
        removed: { session: false, taken: false, workspace: false },
        reasons: [`attempt of launch ${launch} not found`],
        notes: [],
    };
}
