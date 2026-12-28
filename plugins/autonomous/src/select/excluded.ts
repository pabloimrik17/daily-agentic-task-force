import type { HoldingAttempt } from "../attempts/open-attempt.ts";
import type { Scope } from "../config.ts";
import type { Excluded, Exclusion, ReviewBotsWait, SetAsideFailure, WorkTask } from "./types.ts";

const STUCK: ReadonlySet<Exclusion> = new Set([
    "repository",
    "repository-prerequisites",
    "prerequisites",
    "unreadable-prerequisites",
]);

// Spec work-selection, "Stuck tasks": a retained attempt waits for a person, a running one does not.
export function isStuck(reason: Exclusion, attempt: HoldingAttempt | null): boolean {
    return STUCK.has(reason) || (reason === "open-attempt" && attempt?.state === "retained");
}

// The scope of a classified task, which carries exactly one scope label.
export function scopeOf(task: WorkTask): Scope {
    return task.labels.includes("work") ? "work" : "personal";
}

export interface ExclusionVerdict {
    reason: Exclusion;
    detail?: string;
    attempt?: HoldingAttempt;
    wait?: ReviewBotsWait;
    host?: string;
    elsewhere?: true;
    until?: string;
    retry?: true;
    failure?: SetAsideFailure;
}

export function excludedTask(
    task: WorkTask,
    { reason, detail, attempt, wait, host, elsewhere, until, retry, failure }: ExclusionVerdict,
): Excluded {
    const excluded: Excluded = {
        source: task.source,
        id: task.id,
        title: task.title,
        reason,
        detail: detail ?? null,
        stuck: isStuck(reason, attempt ?? null),
        scope: reason === "classification" ? null : scopeOf(task),
    };
    return {
        ...excluded,
        ...(wait !== undefined && { wait }),
        ...(host !== undefined && { host }),
        ...(elsewhere !== undefined && { elsewhere }),
        ...(until !== undefined && { until }),
        ...(retry !== undefined && { retry }),
        ...(failure !== undefined && { failure }),
    };
}
