// What a host answers about its Beads database.

import { isFieldTrue, object, rejectUnknownKeys, string, type Json } from "../validate.ts";
import { only, ROOT, shape, valuesOf, type ValueReader } from "./request-json.ts";

export interface UnpushedWrites {
    unpushed: boolean; // whether it has writes to dispatched tasks that no push has carried yet
}

// Whether this `status` call pulled it, or why it did not. `not checked`: another run held the run
// lock.
export type BeadsState =
    | { state: "in step" | "not enabled" | "no remote" | "not checked" }
    | { state: "failed"; reason: string };

export type BeadsStatus = BeadsState & UnpushedWrites;

export type PushReport =
    | { outcome: "pushed" | "nothing to push" }
    | { outcome: "failed"; reason: string };

export const unpushedWrites: ValueReader<UnpushedWrites> = (value, path) => {
    const root = shape<UnpushedWrites>(value, path, { unpushed: true });
    return { unpushed: isFieldTrue(root, "unpushed", path) };
};

const beadsState = valuesOf<BeadsState["state"]>({
    "in step": true,
    "not enabled": true,
    "no remote": true,
    failed: true,
    "not checked": true,
});

export const beadsStatus: ValueReader<BeadsStatus> = (value, path) => {
    const root = object(value, path);
    const state = beadsState(root, "state", path);
    const isUnpushed = isFieldTrue(root, "unpushed", path);
    if (state !== "failed") {
        rejectUnknownKeys(root, ["state", "unpushed"], path);
        return { state, unpushed: isUnpushed };
    }
    rejectUnknownKeys(root, ["state", "reason", "unpushed"], path);
    return { state, reason: string(root, "reason", path), unpushed: isUnpushed };
};

const pushOutcome = valuesOf<PushReport["outcome"]>({
    pushed: true,
    "nothing to push": true,
    failed: true,
});

export const pushReport = (root: Json): PushReport => {
    const outcome = pushOutcome(root, "outcome", ROOT);
    if (outcome !== "failed") {
        only(root, ["ok", "outcome"]);
        return { outcome };
    }
    only(root, ["ok", "outcome", "reason"]);
    return { outcome, reason: string(root, "reason", ROOT) };
};
