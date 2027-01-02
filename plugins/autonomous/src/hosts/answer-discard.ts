// Carries out a `discard` request: this host's own discard mode, for the attempt of the launch.

import {
    DISCARD_SCHEMA,
    discardAttempt,
    unconfiguredDiscard,
    withDefaults,
    type DiscardReport,
} from "../attempts/discard.ts";
import { attemptOfLaunch } from "../attempts/record.ts";
import { attemptDir, listRecords, readRecord, recordPath } from "../attempts/state.ts";
import type { AnsweringHost } from "./answering-host.ts";
import {
    HOST_ANSWER_SCHEMA,
    type AnswerTo,
    type BeforeWrites,
    type DiscardRequest,
} from "./request.ts";

// Called with the run lock held.
export async function answerDiscard(
    request: DiscardRequest,
    host: AnsweringHost,
): Promise<BeforeWrites<AnswerTo<DiscardRequest>>> {
    const done = await discard(request, host);
    return { schema: HOST_ANSWER_SCHEMA, op: "discard", ok: true, outcome: "reported", ...done };
}

async function discard(
    { launch, releaseWorkspace }: DiscardRequest,
    { ctx, now }: AnsweringHost,
): Promise<{ session: boolean; report: DiscardReport }> {
    const { config: load, io } = ctx;
    if (!load.ok) {
        return { session: false, report: unconfiguredDiscard(load.path, load.error, ctx.now) };
    }
    const { config, defaulted } = load;
    const made = attemptOfLaunch(await listRecords(io.state), launch);
    if (made === null) {
        return { session: false, report: withDefaults(notFound(launch, ctx.now), defaulted) };
    }
    const dependencies = {
        state: io.state,
        sessions: io.sessions(config),
        workspace: io.workspace(config),
        trackers: io.trackers(config),
        pullRequests: io.pullRequests,
        now,
    };
    const args = { ...ctx.args, discard: made.id, releaseWorkspace };
    const report = withDefaults(await discardAttempt(args, dependencies, ctx.now), defaulted);
    // Of the attempt, as `status` tells it: this discard may have found its session already gone,
    // or found one that the launch had not recorded.
    const { session } = await readRecord(recordPath(attemptDir(io.state, made.id)));
    return { session: (session?.id ?? null) !== null, report };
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
