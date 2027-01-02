// The tasks this host holds attempts of with none open, each judged as `select` judges it here with
// --apply, so a draft it waits on is marked ready and a merge made by hand is finished.

import {
    doesHoldTask,
    isTaskRecord,
    taskKey,
    type AttemptRecord,
    type AttemptTask,
} from "../attempts/record.ts";
import { listRecords } from "../attempts/state.ts";
import type { AutonomousConfig } from "../config.ts";
import { isScope, isStageLabel } from "../label-contract/contract.ts";
import { liveTaskLoops } from "../loop/task-loops.ts";
import type { RunContext } from "../runner.ts";
import { repositoryChecks, selectCandidates } from "../select/candidates.ts";
import { nextStage } from "../select/stage.ts";
import { stageWaitChecks } from "../select/step.ts";
import type { Excluded, WorkReader, WorkTask } from "../select/types.ts";
import { errorText } from "../update/copy.ts";
import type { HostExclusion, HostTask } from "./request-host-task.ts";
import { whyNotRead } from "./why-not-read.ts";

export type Repositories = { ok: true; paths: string[] } | { ok: false; reason: string };

type Checks = Omit<Parameters<typeof selectCandidates>[1], "details">;

// Each task in review starts several `gh` processes at once.
const JUDGED_AT_ONCE = 4;

interface Asked {
    askAgainMinutes: number;
    unreadBeads: string | null; // why no Beads task may be read; null when they may
}

type Check = HostTask["check"];

const unreadable = (error: string): Check => ({ kind: "unreadable", error });

// Each one told, never left out, which the loop would take for nothing to tell. Whether it is still
// open is unknown too.
function unread(tasks: readonly AttemptTask[], error: string): HostTask[] {
    return tasks.map(({ source, id, title }) => ({
        task: { source, id, title },
        scope: null,
        stage: null,
        check: unreadable(error),
    }));
}

const isBeads = ({ source }: AttemptTask): boolean => source === "beads";

// Called with the run lock held.
export async function waitingTasks(
    ctx: RunContext,
    { askAgainMinutes, unreadBeads }: Asked,
    repositories: Promise<Repositories>,
): Promise<HostTask[]> {
    const records = await listRecords(ctx.io.state);
    const waiting = withNoneOpen(records);
    if (waiting.length === 0) {
        return [];
    }
    if (!ctx.config.ok) {
        return unread(waiting, ctx.config.error);
    }
    const { config } = ctx.config;
    const listed = waiting.filter((task) => whyNotRead(config, task) === null);
    const beads = listed.filter((task) => isBeads(task));
    const read = unreadBeads === null ? listed : listed.filter((task) => !isBeads(task));
    const leftOut = [
        ...waiting.flatMap((task) => leftOutBy(config, task, records)),
        ...(unreadBeads === null ? [] : unread(beads, unreadBeads)),
    ];
    try {
        const folders = await repositories;
        const held = { waiting: read, records, askAgainMinutes, folders };
        return [...leftOut, ...(await judgeAll(ctx, config, held))];
    } catch (error) {
        return [...leftOut, ...unread(read, errorText(error))];
    }
}

// A task that this host's configuration leaves out is not read, so its stage is the one of its
// latest attempt here, and whether it is still open is unknown.
function leftOutBy(
    config: AutonomousConfig,
    task: AttemptTask,
    records: readonly AttemptRecord[],
): HostTask[] {
    const detail = whyNotRead(config, task);
    if (detail === null) {
        return [];
    }
    const { source, id, title } = task;
    const madeAt = ({ history }: AttemptRecord) => history[0]?.at ?? "";
    const stage = records
        .filter((record) => isTaskRecord(record, task))
        .sort((a, b) => madeAt(b).localeCompare(madeAt(a)))
        .map((record) => record.stage)
        .find(isStageLabel);
    if (stage === undefined) {
        return unread([task], detail);
    }
    return [
        {
            task: { source, id, title },
            scope: null,
            stage,
            check: { kind: "excluded", exclusion: { reason: "repository", detail } },
        },
    ];
}

interface Held {
    waiting: readonly AttemptTask[];
    records: readonly AttemptRecord[];
    askAgainMinutes: number;
    folders: Repositories;
}

async function judgeAll(
    ctx: RunContext,
    config: AutonomousConfig,
    { waiting, records, askAgainMinutes, folders }: Held,
): Promise<HostTask[]> {
    const checks: Checks = {
        config,
        followed: (await liveTaskLoops(ctx.io.state)).live,
        records,
        ...(folders.ok && { workspace: repositoryChecks(folders.paths) }),
        ...waitChecks(ctx, config, askAgainMinutes, records),
    };
    const inTurn = atMost(JUDGED_AT_ONCE);
    const judgeOne: JudgeOne = async (reader, task) =>
        inTurn(async () => judge(reader, task, checks, folders));
    const readers = ctx.io.work(config);
    const judged = await Promise.all(
        [...new Set(waiting.map(({ source }) => source))].map(async (source) => {
            const tasks = waiting.filter((task) => task.source === source);
            const reader = readers.find((each) => each.source === source);
            return reader === undefined
                ? unread(tasks, `${source} is not enabled`)
                : judgeListed(reader, tasks, judgeOne);
        }),
    );
    return judged.flat();
}

// Runs each piece of work it is given, `limit` at a time and in the order they came.
function atMost(limit: number): <T>(work: () => Promise<T>) => Promise<T> {
    let free = limit;
    const queue: (() => void)[] = [];
    return async (work) => {
        if (free > 0) {
            free--;
        } else {
            await new Promise<void>((turn) => queue.push(turn));
        }
        try {
            return await work();
        } finally {
            const next = queue.shift();
            if (next === undefined) {
                free++;
            } else {
                next();
            }
        }
    };
}

// Each task once, however many attempts it had.
function withNoneOpen(records: readonly AttemptRecord[]): AttemptTask[] {
    const tasks = new Map(records.map(({ task }) => [taskKey(task.source, task.id), task]));
    return [...tasks.values()].filter((task) =>
        records.every((each) => !(isTaskRecord(each, task) && doesHoldTask(each))),
    );
}

// The wait of a merge asked later is the loop's, not this host's.
function waitChecks(
    ctx: RunContext,
    config: AutonomousConfig,
    askAgainMinutes: number,
    records: readonly AttemptRecord[],
) {
    return stageWaitChecks(
        { ...ctx, args: { ...ctx.args, interval: askAgainMinutes } },
        { ...config, merge: { ...config.merge, askAgainIterations: 1 } },
        records,
    );
}

type JudgeOne = (reader: WorkReader, task: WorkTask) => Promise<HostTask | null>;

async function judgeListed(
    reader: WorkReader,
    waiting: readonly AttemptTask[],
    judgeOne: JudgeOne,
): Promise<HostTask[]> {
    const listed = await reader.list();
    if (!listed.ok) {
        return unread(waiting, `${reader.source}: ${listed.error}`);
    }
    const held = listed.value.filter((task) => waiting.some(({ id }) => id === task.id));
    const judged = await Promise.all(held.map(async (task) => judgeOne(reader, task)));
    return judged.filter((task) => task !== null);
}

// Null when another check of `select` excludes the task before those that only this host can make:
// the loop makes it too, and `clear` would say that this host's own were made.
async function judge(
    reader: WorkReader,
    task: WorkTask,
    checks: Checks,
    folders: Repositories,
): Promise<HostTask | null> {
    const stage = nextStage(task.labels);
    if (stage === null) {
        return null;
    }
    const check = await checkOf(reader, task, checks, folders);
    const { source, id, title } = task;
    return check === null
        ? null
        : { task: { source, id, title }, scope: scopeLabel(task), stage, check };
}

function scopeLabel(task: WorkTask): HostTask["scope"] {
    const [scope, ...rest] = task.labels.filter(isScope);
    return scope !== undefined && rest.length === 0 ? scope : null;
}

async function checkOf(
    reader: WorkReader,
    task: WorkTask,
    checks: Checks,
    folders: Repositories,
): Promise<Check | null> {
    let found: Awaited<ReturnType<typeof selectCandidates>>;
    try {
        found = await selectCandidates([task], {
            ...checks,
            details: async (listed) => {
                const read = await reader.details(listed);
                return read.ok ? read : { ok: false, error: `${task.source}: ${read.error}` };
            },
        });
    } catch (error) {
        return unreadable(errorText(error));
    }
    if (!found.ok) {
        return unreadable(found.error);
    }
    const [excluded] = found.value.excluded;
    if (excluded !== undefined) {
        const exclusion = hostExclusion(excluded);
        return exclusion === null ? null : { kind: "excluded", exclusion };
    }
    if (found.value.candidates.length === 0) {
        return null;
    }
    return folders.ok ? { kind: "clear" } : unreadable(folders.reason);
}

// Each of these reasons comes with its own field.
function hostExclusion(excluded: Excluded): HostExclusion | null {
    const { reason, wait, until, retry } = excluded;
    const detail = excluded.detail ?? "";
    switch (reason) {
        case "repository":
        case "repository-prerequisites":
        case "waiting-for-replies":
        case "waiting-for-review": {
            return { reason, detail };
        }
        case "waiting-for-review-bots": {
            return { reason, wait: wait! };
        }
        case "merged": {
            return { reason, detail, retry };
        }
        case "asked-later": {
            return { reason, until: until! };
        }
        default: {
            return null;
        }
    }
}
