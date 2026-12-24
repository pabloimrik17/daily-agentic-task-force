// The drafts that the other hosts marked ready for review while they answered this iteration's
// `status`: each is told once, whatever this machine makes of the task.

import { taskKey, type TaskRef } from "../attempts/record.ts";
import type { IterationHost } from "../dispatch/iteration-hosts.ts";
import type { HostTask } from "../hosts/request-host-task.ts";
import type { Excluded, MarkedReady, ReviewBotsWait, SelectData } from "./types.ts";

export interface MarkedDraft extends Pick<HostTask, "task" | "scope"> {
    host: string;
    wait: ReviewBotsWait;
}

// From the answers themselves, so those of a host that is out or no longer listed count too.
export async function markedDrafts(hosts: readonly IterationHost[] = []): Promise<MarkedDraft[]> {
    const answers = await Promise.all(
        hosts.map(async ({ label, status }) => ({ label, reply: await status })),
    );
    return answers.flatMap(({ label, reply }) =>
        reply?.kind === "answered"
            ? (reply.answer.tasks ?? []).flatMap((told) => markedOn(label, told))
            : [],
    );
}

function markedOn(host: string, { task, scope, check }: HostTask): MarkedDraft[] {
    return check.kind === "excluded" &&
        check.exclusion.reason === "waiting-for-review-bots" &&
        check.exclusion.wait.draft === "marked-ready"
        ? [{ host, task, scope, wait: check.exclusion.wait }]
        : [];
}

const isOf =
    (task: TaskRef) =>
    ({ source, id }: TaskRef): boolean =>
        taskKey(source, id) === taskKey(task.source, task.id);

// The marked drafts of the tasks that have no line of their own.
export function withoutLine(marked: readonly MarkedDraft[], lines: readonly TaskRef[]): Excluded[] {
    return marked
        .filter(({ task }) => !lines.some(isOf(task)))
        .map(({ host, task: { source, id, title }, scope, wait }) => ({
            source,
            id,
            title,
            reason: "waiting-for-review-bots",
            detail: null,
            stuck: false,
            scope,
            wait,
            host,
        }));
}

type Line = TaskRef & { host?: string; markedReady?: MarkedReady };

export function tellMarked(data: SelectData, marked: readonly MarkedDraft[]): SelectData {
    if (marked.length === 0) {
        return data;
    }
    // A line with a `host` tells it already.
    const told = <T extends Line>(line: T): T => {
        const draft = marked.find(({ task }) => isOf(task)(line));
        return draft === undefined || line.host !== undefined
            ? line
            : { ...line, markedReady: { host: draft.host, pullRequest: draft.wait.pullRequest } };
    };
    const { candidates, setAside, excluded } = data;
    const lines = [...candidates, ...setAside, ...excluded];
    return {
        ...data,
        candidates: candidates.map(told),
        setAside: setAside.map(told),
        excluded: [...excluded.map(told), ...withoutLine(marked, lines)],
    };
}
