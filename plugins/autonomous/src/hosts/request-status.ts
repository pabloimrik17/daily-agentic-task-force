// What a host answers to a `status` request: itself, the attempts of the launches the loop asks
// about, and the tasks it holds with no attempt open.

import type { ReconciledAttempt } from "../attempts/reconcile.ts";
import { isStageLabel, type StageLabel } from "../label-contract/contract.ts";
import type { StepOutcome } from "../runner.ts";
import type { SessionManagerName } from "../sessions/names.ts";
import {
    isFieldTrue,
    object,
    optional,
    ParseError,
    rejectUnknownKeys,
    string,
    stringArray,
    type Json,
} from "../validate.ts";
import type { HostStatus } from "./host-status.ts";
import { beadsStatus, type BeadsStatus } from "./request-beads.ts";
import { hostTask, type HostTask } from "./request-host-task.ts";
import {
    field,
    filled,
    guarded,
    list,
    nullable,
    present,
    shape,
    valuesOf,
    type ValueReader,
} from "./request-json.ts";
import { attemptIdOf, attemptState, scope } from "./request-task.ts";

export interface StatusReport {
    version: string;
    scope: HostStatus["scope"];
    quota: HostStatus["quota"];
    beads: BeadsStatus;
    // The directory names under the host's workspace root, as repository inference compares them.
    repositories: { ok: true; names: string[] } | { ok: false; reason: string };
    launches: LaunchStatus[]; // one per launch the request names
    tasks: HostTask[] | null; // null when another run held the run lock, so none was checked
}

// `unknown`: the host has no attempt yet, but the holder of its run lock may be launching it.
export type LaunchStatus =
    | {
          launch: string; // the launch's identifier
          kind: "attempt";
          attempt: ReconciledAttempt; // as its record stands when the run lock was held
          // The attempt is completed and its cleanup still owed, whatever `action` says: a read
          // that failed or a held lock leaves the action `none`, and the attempt keeps its slot.
          cleanupPending: boolean;
          error: string | null; // why it could not be reconciled
          session: boolean; // whether a session was ever created for it, gone or not
      }
    | { launch: string; kind: "none" }
    | { launch: string; kind: "unknown" };

const text = nullable(string);

// `requested`: every launch the request names is answered once, and no other.
export function statusReport(root: Json, path: string, requested: readonly string[]): StatusReport {
    const launches = list(launchStatus)(root, "launches", path);
    const answered = launches.map(({ launch }) => launch).sort();
    if (JSON.stringify(answered) !== JSON.stringify([...requested].sort())) {
        throw new ParseError(`${path}.launches does not answer the launches of the request`);
    }
    return {
        version: filled(root, "version", path),
        scope: field(scopeCheck)(root, "scope", path),
        quota: field(quota)(root, "quota", path),
        beads: field(beadsStatus)(root, "beads", path),
        repositories: field(repositories)(root, "repositories", path),
        launches,
        tasks: nullable(list(hostTask))(root, "tasks", path),
    };
}

// `{ ok: true, <value> }` or `{ ok: false, reason }`: the reason, or null for the caller to read on.
function checked(value: unknown, path: string, key: string): { root: Json; reason: string | null } {
    const root = object(value, path);
    const isOk = isFieldTrue(root, "ok", path);
    rejectUnknownKeys(root, ["ok", isOk ? key : "reason"], path);
    return { root, reason: isOk ? null : string(root, "reason", path) };
}

const scopeCheck: ValueReader<HostStatus["scope"]> = (value, path) => {
    const { root, reason } = checked(value, path, "scope");
    return reason === null
        ? { ok: true, scope: scope(root, "scope", path) }
        : { ok: false, reason };
};

const repositories: ValueReader<StatusReport["repositories"]> = (value, path) => {
    const { root, reason } = checked(value, path, "names");
    return reason === null
        ? { ok: true, names: stringArray(root, "names", path) }
        : { ok: false, reason };
};

const outcome = valuesOf<StepOutcome>({ advance: true, wait: true, "not-evaluable": true });

const quota: ValueReader<HostStatus["quota"]> = (value, path) => {
    const root = shape<HostStatus["quota"]>(value, path, { outcome: true, reason: true });
    return { outcome: outcome(root, "outcome", path), reason: string(root, "reason", path) };
};

const launchKind = valuesOf<LaunchStatus["kind"]>({ attempt: true, none: true, unknown: true });

const launchStatus: ValueReader<LaunchStatus> = (value, path) => {
    const root = object(value, path);
    const launch = filled(root, "launch", path);
    const kind = launchKind(root, "kind", path);
    if (kind !== "attempt") {
        rejectUnknownKeys(root, ["launch", "kind"], path);
        return { launch, kind };
    }
    rejectUnknownKeys(
        root,
        ["launch", "kind", "attempt", "cleanupPending", "error", "session"],
        path,
    );
    return {
        launch,
        kind,
        attempt: field(reconciledAttempt)(root, "attempt", path),
        cleanupPending: isFieldTrue(root, "cleanupPending", path),
        error: text(root, "error", path),
        session: isFieldTrue(root, "session", path),
    };
};

const manager = valuesOf<SessionManagerName>({ rex: true, aoe: true });

const action = valuesOf<ReconciledAttempt["action"]>({
    none: true,
    adopted: true,
    aborted: true,
    ambiguous: true,
    started: true,
    observed: true,
    completing: true,
    finalised: true,
    retained: true,
    "cleanup-pending": true,
    "cleanup-cleared": true,
});

const stageNow = guarded(
    (value): value is StageLabel | "closed" => value === "closed" || isStageLabel(value),
    "a stage label or closed",
);

const reconciledAttempt: ValueReader<ReconciledAttempt> = (value, path) => {
    const root = shape<ReconciledAttempt>(value, path, {
        id: true,
        manager: true,
        before: true,
        state: true,
        session: true,
        marker: true,
        action: true,
        detail: true,
        stageNow: true,
        qa: true,
    });
    return present({
        id: field(attemptIdOf)(root, "id", path),
        manager: optional(root, "manager", path, manager),
        before: attemptState(root, "before", path),
        state: attemptState(root, "state", path),
        session: nullable(field(session))(root, "session", path),
        marker: nullable(field(marker))(root, "marker", path),
        action: action(root, "action", path),
        detail: text(root, "detail", path),
        stageNow: nullable(stageNow)(root, "stageNow", path),
        qa: optional(root, "qa", path, string),
    });
};

type Session = NonNullable<ReconciledAttempt["session"]>;

const sessionState = valuesOf<Session["state"]>({ open: true, exited: true, gone: true });

const session: ValueReader<Session> = (value, path) => {
    const root = shape<Session>(value, path, {
        state: true,
        status: true,
        busy: true,
        needsHuman: true,
    });
    return {
        state: sessionState(root, "state", path),
        status: string(root, "status", path),
        busy: isFieldTrue(root, "busy", path),
        needsHuman: isFieldTrue(root, "needsHuman", path),
    };
};

const marker: ValueReader<NonNullable<ReconciledAttempt["marker"]>> = (value, path) => {
    const root = object(value, path);
    if (isFieldTrue(root, "ok", path)) {
        rejectUnknownKeys(root, ["ok"], path);
        return { ok: true };
    }
    rejectUnknownKeys(root, ["ok", "reason"], path);
    return { ok: false, reason: string(root, "reason", path) };
};
