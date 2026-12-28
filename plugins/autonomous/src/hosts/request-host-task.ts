// The tasks a host holds with no attempt open, and what stops each one there.

import type { AttemptTask } from "../attempts/record.ts";
import type { Scope } from "../config.ts";
import type { StageLabel } from "../label-contract/contract.ts";
import type { BotState, BotStatus } from "../review-bots/classify.ts";
import type { ReviewBotsWait } from "../select/types.ts";
import {
    number,
    object,
    optional,
    ParseError,
    rejectUnknownKeys,
    string,
    stringArray,
    type Json,
} from "../validate.ts";
import {
    field,
    isRequiredTrue,
    list,
    nullable,
    present,
    shape,
    valuesOf,
    type ValueReader,
} from "./request-json.ts";
import { attemptTask, scope, stageLabel } from "./request-task.ts";

// An open task the host holds attempts of, with none open. One it finished in this call is here
// too, so the loop can tell it.
export interface HostTask {
    task: AttemptTask;
    scope: Scope | null; // null when the task carries no single one, or could not be read
    // The one the check is for: null only when `unreadable`, the task itself unread, and the latest
    // attempt's when the host's configuration leaves the task out.
    stage: StageLabel | null;
    check:
        | { kind: "clear" } // nothing stops a launch
        | { kind: "excluded"; exclusion: HostExclusion }
        | { kind: "unreadable"; error: string }; // a read that `select` would not evaluate past
}

// The exclusions only the task's host can judge, each with what `select` reports for it.
export type HostExclusion =
    | {
          reason:
              | "repository"
              | "repository-prerequisites"
              | "waiting-for-replies"
              | "waiting-for-review";
          detail: string;
      }
    | { reason: "waiting-for-review-bots"; wait: ReviewBotsWait }
    | { reason: "merged"; detail: string; retry?: true }
    | { reason: "asked-later"; until: string }; // ISO 8601

export const hostTask: ValueReader<HostTask> = (value, path) => {
    const root = shape<HostTask>(value, path, {
        task: true,
        scope: true,
        stage: true,
        check: true,
    });
    const stage = nullable(stageLabel)(root, "stage", path);
    const check = field(taskCheck)(root, "check", path);
    if (stage === null && check.kind !== "unreadable") {
        throw new ParseError(`${path}.stage is null, but the check is ${check.kind}`);
    }
    return {
        task: field(attemptTask)(root, "task", path),
        scope: nullable(scope)(root, "scope", path),
        stage,
        check,
    };
};

const checkKind = valuesOf<HostTask["check"]["kind"]>({
    clear: true,
    excluded: true,
    unreadable: true,
});

const taskCheck: ValueReader<HostTask["check"]> = (value, path) => {
    const root = object(value, path);
    const kind = checkKind(root, "kind", path);
    switch (kind) {
        case "clear": {
            rejectUnknownKeys(root, ["kind"], path);
            return { kind };
        }
        case "excluded": {
            rejectUnknownKeys(root, ["kind", "exclusion"], path);
            return { kind, exclusion: field(hostExclusion)(root, "exclusion", path) };
        }
        case "unreadable": {
            rejectUnknownKeys(root, ["kind", "error"], path);
            return { kind, error: string(root, "error", path) };
        }
    }
};

const exclusionReason = valuesOf<HostExclusion["reason"]>({
    repository: true,
    "repository-prerequisites": true,
    "waiting-for-replies": true,
    "waiting-for-review": true,
    "waiting-for-review-bots": true,
    merged: true,
    "asked-later": true,
});

const hostExclusion: ValueReader<HostExclusion> = (value, path) => {
    const root = object(value, path);
    const reason = exclusionReason(root, "reason", path);
    switch (reason) {
        case "waiting-for-review-bots": {
            rejectUnknownKeys(root, ["reason", "wait"], path);
            return { reason, wait: field(reviewBotsWait)(root, "wait", path) };
        }
        case "merged": {
            rejectUnknownKeys(root, ["reason", "detail", "retry"], path);
            return present({
                reason,
                detail: string(root, "detail", path),
                retry: optional(root, "retry", path, isRequiredTrue),
            });
        }
        case "asked-later": {
            rejectUnknownKeys(root, ["reason", "until"], path);
            return { reason, until: time(root, "until", path) };
        }
        default: {
            rejectUnknownKeys(root, ["reason", "detail"], path);
            return { reason, detail: string(root, "detail", path) };
        }
    }
};

function time(parent: Json, key: string, path: string): string {
    const value = string(parent, key, path);
    if (Number.isNaN(Date.parse(value))) {
        throw new ParseError(`${path}.${key} is not a time`);
    }
    return value;
}

const draft = valuesOf<NonNullable<ReviewBotsWait["draft"]>>({
    "marked-ready": true,
    "left-draft": true,
});

const reviewBotsWait: ValueReader<ReviewBotsWait> = (value, path) => {
    const root = shape<ReviewBotsWait>(value, path, {
        pullRequest: true,
        draft: true,
        bots: true,
        running: true,
        reasons: true,
    });
    return {
        pullRequest: nullable(field(pullRequest))(root, "pullRequest", path),
        draft: nullable(draft)(root, "draft", path),
        bots: list(botStatus)(root, "bots", path),
        running: stringArray(root, "running", path),
        reasons: stringArray(root, "reasons", path),
    };
};

type PullRequestLink = NonNullable<ReviewBotsWait["pullRequest"]>;

const pullRequest: ValueReader<PullRequestLink> = (value, path) => {
    const root = shape<PullRequestLink>(value, path, { number: true, url: true });
    return { number: number(root, "number", path), url: string(root, "url", path) };
};

const botStatus: ValueReader<BotStatus> = (value, path) => {
    const root = shape<BotStatus>(value, path, { bot: true, state: true });
    return { bot: string(root, "bot", path), state: field(botState)(root, "state", path) };
};

const botKind = valuesOf<BotState["kind"]>({
    reported: true,
    reviewing: true,
    waiting: true,
    "not-reviewing": true,
});

const botState: ValueReader<BotState> = (value, path) => {
    const root = object(value, path);
    const kind = botKind(root, "kind", path);
    switch (kind) {
        case "reported": {
            rejectUnknownKeys(root, ["kind"], path);
            return { kind };
        }
        case "reviewing":
        case "waiting": {
            rejectUnknownKeys(root, ["kind", "minutesLeft"], path);
            return { kind, minutesLeft: number(root, "minutesLeft", path) };
        }
        case "not-reviewing": {
            rejectUnknownKeys(root, ["kind", "reason"], path);
            return { kind, reason: string(root, "reason", path) };
        }
    }
};
