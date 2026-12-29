import { stageEnv } from "../attempts/stage-env.ts";
import { taskKey, type AttemptRecord } from "../attempts/record.ts";
import type { AutonomousConfig } from "../config.ts";
import { UNREAD_FORGE, UNREAD_ONCE, type StuckEntry } from "../loop/files.ts";
import type { RunContext } from "../runner.ts";
import { STAGES } from "../stages/registry.ts";
import { isStageId, type Stage, type StagePrerequisites } from "../stages/stage.ts";
import { inferRepository } from "../workspace/infer.ts";
import { excludedTask } from "./excluded.ts";
import { setAsideReached, type Kept } from "./forge-failures.ts";
import type { HostChecks } from "./host-checks.ts";
import type { Candidate, Excluded, Exclusion, Unreadable } from "./types.ts";

// The task keys `loop.stuck` holds: those excluded for their prerequisites, those whose
// prerequisites could not be read, whether or not a task was excluded for it yet, and those whose
// read met a forge failure. The last stay apart: a local read of theirs that fails is a first one.
export interface Remembered {
    failed: ReadonlySet<string>;
    unreadable: ReadonlySet<string>;
    forge: ReadonlySet<string>;
}

export function rememberedTasks(entries: readonly StuckEntry[]): Remembered {
    const tasks = (...exclusions: string[]) =>
        new Set(
            entries.filter(({ exclusion }) => exclusions.includes(exclusion)).map((e) => e.task),
        );
    return {
        failed: tasks("prerequisites"),
        unreadable: tasks(UNREAD_ONCE, UNREADABLE),
        forge: tasks(UNREAD_FORGE),
    };
}

export interface PrerequisiteEnv {
    io: RunContext["io"];
    now: Date; // the run's clock, which the external review's prerequisites read
    config: AutonomousConfig;
    records: readonly AttemptRecord[];
    repositories: readonly string[];
    remembered: Remembered; // empty outside an iteration of the loop
    hosts: Pick<HostChecks, "leaves">;
}

const messageOf = (error: unknown) => (Error.isError(error) ? error.message : String(error));

type Checked =
    | { kind: "hold" }
    | { kind: "forge" }
    | { kind: "failed" | "unreadable"; reason: string };

function verdict(ready: StagePrerequisites): Checked {
    if (ready.ok) {
        return { kind: "hold" };
    }
    return { kind: ready.unreadable === true ? "unreadable" : "failed", reason: ready.reason };
}

// A check that throws could not read what it needs.
const read = async (
    { io, now, config, records }: PrerequisiteEnv,
    found: Stage,
    { task, stage }: Candidate,
    repository: string,
): Promise<Checked> => {
    try {
        return verdict(
            await found.prerequisites(stageEnv({ io, now }, config, task, repository, records)),
        );
    } catch (error) {
        return {
            kind: "unreadable",
            reason: `the ${stage} prerequisites of ${task.source}:${task.id} cannot be read: ${messageOf(error)}`,
        };
    }
};

// A candidate passed the stage and repository checks, so a stage or repository missing here means
// there is nothing to check. The host that a task goes to checks them there. Any read that failed in
// a repository with a forge failure counts as that failure, since each of its forge reads would fail
// too.
const check = async (env: PrerequisiteEnv, candidate: Candidate): Promise<Checked> => {
    const { task, stage } = candidate;
    if (env.hosts.leaves({ task, stage })) {
        return { kind: "hold" };
    }
    const found = isStageId(stage) ? STAGES.get(stage) : undefined;
    const inferred = inferRepository(task, env.repositories);
    if (found === undefined || !inferred.ok) {
        return { kind: "hold" };
    }
    const { repository } = inferred;
    const checked = await read(env, found, candidate, repository);
    return checked.kind === "unreadable" && (await env.io.forges.failureOf(repository)) !== null
        ? { kind: "forge" }
        : checked;
};

// Design D9: while a read of the whole machine fails, every task would be excluded in turn; past
// this many at once the step is not evaluable instead. The loop has the same limit for each host.
export const MAX_UNREADABLE = 3;

const UNREADABLE: Exclusion = "unreadable-prerequisites";

function unreadableCount(excluded: readonly Excluded[]): number {
    return excluded.filter(({ reason }) => reason === UNREADABLE).length;
}

export type Judged =
    | { kind: "hold" }
    | { kind: "forge" } // a read of the task met a forge failure
    | { kind: "excluded"; excluded: Excluded }
    | { kind: "unreadable"; unreadable: Unreadable };

// Design D8 and D9: prerequisites that cannot be read make the step not evaluable the first
// time, so a problem of the whole machine excludes nothing; a task remembered for it is excluded
// instead, so one task cannot hold the loop.
export async function judgePrerequisites(
    env: PrerequisiteEnv,
    candidate: Candidate,
    excluded: readonly Excluded[], // the tasks this run already excluded
): Promise<Judged> {
    const checked = await check(env, candidate);
    if (checked.kind === "hold" || checked.kind === "forge") {
        return checked;
    }
    const { task } = candidate;
    const { reason: detail } = checked;
    if (checked.kind === "failed") {
        return {
            kind: "excluded",
            excluded: excludedTask(task, { reason: "prerequisites", detail }),
        };
    }
    const isRemembered = env.remembered.unreadable.has(taskKey(task.source, task.id));
    return isRemembered && unreadableCount(excluded) < MAX_UNREADABLE
        ? { kind: "excluded", excluded: excludedTask(task, { reason: UNREADABLE, detail }) }
        : { kind: "unreadable", unreadable: { source: task.source, id: task.id, reason: detail } };
}

/** What is left once `judged` excludes `found`, or a forge failure every task it sets aside. */
export const afterJudged = async (
    { io, repositories, hosts }: PrerequisiteEnv,
    kept: Kept,
    found: Candidate,
    judged: Exclude<Judged, { kind: "unreadable" }>,
): Promise<Kept> => {
    if (judged.kind === "hold") {
        return kept;
    }
    if (judged.kind === "excluded") {
        return {
            candidates: kept.candidates.filter((candidate) => candidate !== found),
            excluded: [...kept.excluded, judged.excluded],
        };
    }
    const reach = { forges: io.forges, repositories, leaves: hosts.leaves };
    const { candidates, excluded } = await setAsideReached(kept.candidates, reach, found);
    return { candidates, excluded: [...kept.excluded, ...excluded] };
};

// A read that ends the step keeps what was excluded before it.
type Dropped =
    | { ok: true; value: Kept }
    | { ok: false; unreadable: Unreadable; excluded: Excluded[] };

// Design D6: a remembered task is checked before the comparison, so it costs no comparison while
// its prerequisites still fail or still cannot be read. One that a forge failure already reached
// is not checked: a lasting failure costs one read an iteration.
export async function dropRemembered(
    env: PrerequisiteEnv,
    candidates: readonly Candidate[],
): Promise<Dropped> {
    const { failed, unreadable, forge } = env.remembered;
    const remembered = candidates.filter(({ task }) => {
        const key = taskKey(task.source, task.id);
        return failed.has(key) || unreadable.has(key) || forge.has(key);
    });
    let kept: Kept = { candidates: [...candidates], excluded: [] };
    for (const found of remembered) {
        if (!kept.candidates.includes(found)) {
            continue;
        }
        const judged = await judgePrerequisites(env, found, kept.excluded);
        if (judged.kind === "unreadable") {
            return { ok: false, unreadable: judged.unreadable, excluded: kept.excluded };
        }
        kept = await afterJudged(env, kept, found, judged);
    }
    return { ok: true, value: kept };
}
