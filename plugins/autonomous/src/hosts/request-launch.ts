// What a host answers to a `launch` request it could do its part of.

import type { LaunchData } from "../attempts/launch.ts";
import { ParseError, string, type Json } from "../validate.ts";
import {
    field,
    list,
    nullable,
    only,
    ROOT,
    shape,
    valuesOf,
    type ValueReader,
} from "./request-json.ts";
import { attemptIdOf, attemptState } from "./request-task.ts";

type LaunchedAttempt = NonNullable<LaunchData["attempt"]>;

// The check that stopped it. A repository missing on the host is the host's own failure, and a
// request has no deadline of the host's to run out of.
type HostWait = Exclude<NonNullable<LaunchData["waited"]>, "repository" | "no-time-left">;

export type LaunchReport =
    // `warnings`: what the launch could not do without failing for it.
    | { outcome: "launched"; attempt: LaunchedAttempt; warnings: string[] }
    | { outcome: "waits"; waited: HostWait; reason: string }
    | { outcome: "busy" }; // another run holds the host's run lock

const launchOutcome = valuesOf<LaunchReport["outcome"]>({
    launched: true,
    waits: true,
    busy: true,
});

const hostWait = valuesOf<HostWait>({
    "not-open": true,
    excluded: true,
    "no-implementation": true,
    prerequisites: true,
    "unreadable-prerequisites": true,
    taken: true,
    "open-attempt": true,
    "stage-moved": true,
    "beads-pull": true,
});

const launchedAttempt: ValueReader<LaunchedAttempt> = (value, path) => {
    const root = shape<LaunchedAttempt>(value, path, { id: true, state: true, session: true });
    return {
        id: field(attemptIdOf)(root, "id", path),
        state: attemptState(root, "state", path),
        session: nullable(string)(root, "session", path),
    };
};

const text: ValueReader<string> = (value, path) => {
    if (typeof value !== "string") {
        throw new ParseError(`${path} must be a string`);
    }
    return value;
};

// `beads`, which every outcome has, is the caller's to read.
export function launchReport(root: Json): LaunchReport {
    const outcome = launchOutcome(root, "outcome", ROOT);
    switch (outcome) {
        case "launched": {
            only(root, ["ok", "outcome", "attempt", "warnings", "beads"]);
            return {
                outcome,
                attempt: field(launchedAttempt)(root, "attempt", ROOT),
                warnings: list(text)(root, "warnings", ROOT),
            };
        }
        case "waits": {
            only(root, ["ok", "outcome", "waited", "reason", "beads"]);
            return {
                outcome,
                waited: hostWait(root, "waited", ROOT),
                reason: string(root, "reason", ROOT),
            };
        }
        case "busy": {
            only(root, ["ok", "outcome", "beads"]);
            return { outcome };
        }
    }
}
