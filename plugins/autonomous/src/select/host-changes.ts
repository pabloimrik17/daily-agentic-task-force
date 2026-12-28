// What the other hosts changed in their tasks while they answered a `status`: a merge made by hand
// they finished, or failed to, and a draft they marked ready for review. Each is told once, whatever
// this machine makes of the task.

import { taskKey, type TaskRef } from "../attempts/record.ts";
import type { IterationHost } from "../dispatch/iteration-hosts.ts";
import type { HostExclusion, HostTask } from "../hosts/request-host-task.ts";
import type { Excluded, MarkedReady, SelectData } from "./types.ts";

type Of<R extends HostExclusion["reason"]> = Extract<HostExclusion, { reason: R }>;

interface Change<E> extends Pick<HostTask, "task" | "scope"> {
    host: string;
    exclusion: E;
}

type Merge = Change<Of<"merged">>;
type MarkedDraft = Change<Of<"waiting-for-review-bots">>; // its wait's draft is `marked-ready`

export type HostChange = Merge | MarkedDraft;

const isMarked = (change: HostChange): change is MarkedDraft =>
    change.exclusion.reason === "waiting-for-review-bots";

const sameTaskAs =
    (task: TaskRef) =>
    ({ source, id }: TaskRef): boolean =>
        taskKey(source, id) === taskKey(task.source, task.id);

const about = (task: TaskRef) => (told: { task: TaskRef }) => sameTaskAs(task)(told.task);

function changeOn(host: string, { task, scope, check }: HostTask): HostChange[] {
    if (check.kind !== "excluded") {
        return [];
    }
    const { exclusion } = check;
    if (exclusion.reason === "merged") {
        return [{ host, task, scope, exclusion }];
    }
    return exclusion.reason === "waiting-for-review-bots" && exclusion.wait.draft === "marked-ready"
        ? [{ host, task, scope, exclusion }]
        : [];
}

interface Answered {
    label: string;
    tasks: readonly HostTask[];
}

// From the answers themselves, so those of a host that is out or no longer listed count too. One
// that checked no task is not among them.
async function answersOf(hosts: readonly IterationHost[]): Promise<Answered[]> {
    const replies = await Promise.all(
        hosts.map(async ({ label, status }) => ({ label, reply: await status })),
    );
    return replies.flatMap(({ label, reply }) =>
        reply?.kind === "answered" && reply.answer.tasks !== null
            ? [{ label, tasks: reply.answer.tasks }]
            : [],
    );
}

// The host did not read the task: its tracker failed, or its configuration leaves the task out.
const isUnread = ({ check }: HostTask) =>
    check.kind === "unreadable" ||
    (check.kind === "excluded" && check.exclusion.reason === "repository");

// A merge the host read again as anything else is no longer so, and neither is a failed finish that
// it no longer tries.
function stillMerged(merge: Merge, now: HostTask | undefined, isAnswered: boolean): HostChange[] {
    const doesStand =
        now === undefined ? !isAnswered || merge.exclusion.retry !== true : isUnread(now);
    return doesStand ? [merge] : [];
}

// With the wait as the host sees it now: what it was when the draft was marked is out of date.
function stillMarked(marked: MarkedDraft, now: HostTask | undefined): MarkedDraft {
    const waits =
        now?.check.kind === "excluded" && now.check.exclusion.reason === "waiting-for-review-bots"
            ? now.check.exclusion.wait
            : {
                  pullRequest: marked.exclusion.wait.pullRequest,
                  bots: [],
                  running: [],
                  reasons: [],
              };
    return {
        ...marked,
        exclusion: { ...marked.exclusion, wait: { ...waits, draft: "marked-ready" } },
    };
}

function standing(change: HostChange, answers: readonly Answered[]): HostChange[] {
    const answer = answers.find(({ label }) => label.toLowerCase() === change.host.toLowerCase());
    const now = answer?.tasks.find(about(change.task));
    return isMarked(change)
        ? [stillMarked(change, now)]
        : stillMerged(change, now, answer !== undefined);
}

// Those of this iteration's answers, then the ones `kept` from earlier iterations, unless an answer
// has a later word on the task.
export async function hostChanges(
    hosts: readonly IterationHost[] = [],
    kept: readonly HostChange[] = [],
): Promise<HostChange[]> {
    const answers = await answersOf(hosts);
    const changes = answers.flatMap(({ label, tasks }) =>
        tasks.flatMap((told) => changeOn(label, told)),
    );
    const earlier = kept.filter(({ task }) => !changes.some(about(task)));
    return [...changes, ...earlier.flatMap((change) => standing(change, answers))];
}

function lineOf(change: HostChange): Excluded {
    const { host, scope } = change;
    const { source, id, title } = change.task;
    const line = { source, id, title, stuck: false, scope };
    return isMarked(change)
        ? {
              ...line,
              reason: change.exclusion.reason,
              detail: null,
              wait: change.exclusion.wait,
              host,
          }
        : { ...line, reason: "merged", detail: `${host}: ${change.exclusion.detail}` };
}

// The changes of the tasks that have no line of their own.
export function withoutLine(changes: readonly HostChange[], lines: readonly TaskRef[]): Excluded[] {
    return changes.filter(({ task }) => !lines.some(sameTaskAs(task))).map(lineOf);
}

type Line = TaskRef & { host?: string; markedReady?: MarkedReady };

export function tellMarked(data: SelectData, changes: readonly HostChange[]): SelectData {
    const marked = changes.filter(isMarked);
    if (marked.length === 0) {
        return data;
    }
    // A line with a `host` tells it already.
    const told = <T extends Line>(line: T): T => {
        const draft = marked.find(({ task }) => sameTaskAs(task)(line));
        if (draft === undefined || line.host !== undefined) {
            return line;
        }
        const { pullRequest } = draft.exclusion.wait;
        return { ...line, markedReady: { host: draft.host, pullRequest } };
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

// The changes that an iteration did not tell. `data`: its select step's, if it ran.
export function untold(changes: readonly HostChange[], data: SelectData | undefined): HostChange[] {
    if (data === undefined) {
        return [...changes];
    }
    const { candidates, setAside, excluded } = data;
    const lines: (Line & { reason?: string })[] = [...candidates, ...setAside, ...excluded];
    return changes.filter((change) => {
        const own = lines.filter(sameTaskAs(change.task));
        return isMarked(change)
            ? own.every(({ host, markedReady }) => (host ?? markedReady) === undefined)
            : own.every(({ reason }) => reason !== "merged");
    });
}
