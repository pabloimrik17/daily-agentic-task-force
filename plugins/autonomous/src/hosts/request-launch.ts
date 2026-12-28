// What a host answers to a `launch` request it could do its part of.

import type { LaunchData } from "../attempts/launch.ts";
import { type Json, ParseError, string } from "../validate.ts";
import {
    field,
    list,
    nullable,
    only,
    ROOT,
    shape,
    type ValueReader,
    valuesOf,
} from "./request-json.ts";
import { attemptIdOf, attemptState } from "./request-task.ts";

type LaunchedAttempt = NonNullable<LaunchData["attempt"]>;

// The check that stopped it. A repository missing on the host is the host's own failure, and a
// request has no deadline of the host's to run out of.
type HostWait = Exclude<NonNullable<LaunchData["waited"]>, "repository" | "no-time-left">;

export type LaunchReport =
    // `warnings`: what the launch could not do without failing for it, and how it got the branch
    // from GitHub when it did. The name stays although not all of it warns: the two hosts may run
    // different versions, and the strict parser below accepts no other field.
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

export function launchReport(root: Json): LaunchReport {
    const outcome = launchOutcome(root, "outcome", ROOT);
    switch (outcome) {
        case "launched":
            only(root, ["ok", "outcome", "attempt", "warnings"]);
            return {
                outcome,
                attempt: field(launchedAttempt)(root, "attempt", ROOT),
                warnings: list(text)(root, "warnings", ROOT),
            };
        case "waits":
            only(root, ["ok", "outcome", "waited", "reason"]);
            return {
                outcome,
                waited: hostWait(root, "waited", ROOT),
                reason: string(root, "reason", ROOT),
            };
        case "busy":
            only(root, ["ok", "outcome"]);
            return { outcome };
    }
}
