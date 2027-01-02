// Carries out a `push` request: pushes what this host wrote to Beads tasks that a loop dispatched.

import { pushUnpushed, type UnpushedPush } from "../beads-push/push.ts";
import { errorText } from "../update/copy.ts";
import type { AnsweringHost } from "./answering-host.ts";
import type { PushReport } from "./request-beads.ts";
import { HOST_ANSWER_SCHEMA, type AnswerTo, type PushRequest } from "./request.ts";

// Inside the 5 minutes that the loop gives the request.
const PUSH_MS = 280_000;

const DONE = { schema: HOST_ANSWER_SCHEMA, op: "push", ok: true } as const;

type Loaded = Extract<AnsweringHost["ctx"]["config"], { ok: true }>;

// `pushed` has no field for a reason. Without one, the loop would ask for the same push in each
// iteration and its report would never say why.
const reportOf = (push: UnpushedPush): PushReport => {
    if (push.outcome === "pushed" && push.uncleared !== undefined) {
        return {
            outcome: "failed",
            reason: `the push worked, but the record of it could not be written, so the next one is made again: ${push.uncleared}`,
        };
    }
    return push.outcome === "failed"
        ? { outcome: push.outcome, reason: push.reason }
        : { outcome: push.outcome };
};

const pushFrom = async (
    { config }: Loaded,
    { ctx: { io }, now }: AnsweringHost,
): Promise<AnswerTo<PushRequest>> => {
    const { beads } = config.sources;
    const end = now().getTime() + PUSH_MS;
    const sync = beads.enabled ? (io.beadsSync?.(beads, { failOnLateExit: true }) ?? null) : null;
    const pushed = await pushUnpushed(io.state, sync, () => end - now().getTime(), now);
    return { ...DONE, ...reportOf(pushed) };
};

// Called without the run lock.
export const answerPush = async (host: AnsweringHost): Promise<AnswerTo<PushRequest>> => {
    const { config: load } = host.ctx;
    if (!load.ok) {
        return { ...DONE, outcome: "failed", reason: load.error };
    }
    try {
        return await pushFrom(load, host);
    } catch (error) {
        return { ...DONE, outcome: "failed", reason: errorText(error) };
    }
};
