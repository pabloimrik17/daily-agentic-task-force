// The select step (spec work-selection): every read fails closed, and a failed
// or rejected comparison makes the step not evaluable with no fallback order.
// It writes only with --apply (it marks an external-review draft ready and
// finishes a ready-to-merge task whose pull request was merged: close, remove
// the label, remove a clean workspace) and never contributes questions.

import type { AttemptRecord } from "../attempts/record.ts";
import { listRecords } from "../attempts/state.ts";
import type { HostEligibility } from "../dispatch/eligible.ts";
import { readPointers } from "../dispatch/pointers.ts";
import type { CapacityData } from "../capacity/step.ts";
import type { AutonomousConfig, Scope, SelectionConfig } from "../config.ts";
import { NO_LOOP_LABEL } from "../label-contract/contract.ts";
import { plural } from "../label-triage/render.ts";
import type { TrackerResult } from "../label-triage/trackers/tracker.ts";
import { readStuck } from "../loop/files.ts";
import { liveTaskLoops, type TaskLoops } from "../loop/task-loops.ts";
import { mergeCheck } from "../merge/wait.ts";
import type { PullRequestsFactory } from "../pull-request/port.ts";
import type { Result } from "../result.ts";
import type { RunContext, Step, StepResult, StepTier } from "../runner.ts";
import { listRepositories } from "../workspace/infer.ts";
import { repositoryChecks, selectCandidates, type SlotsFull } from "./candidates.ts";
import { choose } from "./compare.ts";
import { comparisonOf, dispatchingOf, type Comparison } from "./dispatching.ts";
import {
    mergeLookup,
    setAsideReached,
    withForgeFailures,
    type Kept,
    type MergeLookup,
} from "./forge-failures.ts";
import { hostChanges, tellMarked, withoutLine, type HostChange } from "./host-changes.ts";
import { hostChecks, type HostChecks } from "./host-checks.ts";
import { readMachineScope } from "./machine-scope.ts";
import {
    afterJudged,
    dropRemembered,
    judgePrerequisites,
    rememberedTasks,
    type Judged,
    type PrerequisiteEnv,
} from "./prerequisites.ts";
import { byReason, renderSelect } from "./render.ts";
import { splitForChoice, type ChoiceSplit } from "./stage.ts";
import type {
    Candidate,
    Excluded,
    SelectData,
    SelectedUnit,
    Unreadable,
    WorkReader,
    WorkTask,
} from "./types.ts";
import { reviewBotsCheck, wrapUpCheck, type ReviewBotsCheck, type WrapUpCheck } from "./wait.ts";

const SELECT = "select";

// The chosen tasks whose prerequisites one run checks (design D4). One whose read met a forge
// failure is not counted: each of those leaves fewer repositories to choose from.
const MAX_CHOICES = 4;

const EMPTY: SelectData = {
    machineScope: null,
    selected: null,
    candidates: [],
    setAside: [],
    excluded: [],
    readyToClose: [],
    comparison: null,
    unreadable: null,
};

function result(
    outcome: StepResult["outcome"],
    reasons: string[],
    data: SelectData,
    tier: StepTier = "code",
): StepResult<SelectData> {
    return { step: SELECT, tier, outcome, reasons, data };
}

export const selectStep: Step<SelectData> = {
    id: SELECT,
    async run(ctx) {
        const changes = await hostChanges(ctx.hosts, ctx.keptChanges);
        const found = await evaluate(ctx, changes);
        const data = tellMarked(found.data, changes);
        return { ...found, data: withForgeFailures(data, ctx.io.forges.failures()) };
    },
    render: renderSelect,
};

async function evaluate(
    ctx: RunContext,
    changes: readonly HostChange[],
): Promise<StepResult<SelectData>> {
    if (!ctx.config.ok) {
        return result("not-evaluable", [ctx.config.error], EMPTY);
    }
    const { config } = ctx.config;

    // Design D5: the machine scope comes before any tracker, so a misconfigured
    // machine fails fast and builds no reader.
    const scope = await readMachineScope(ctx.io.chezmoi);
    if (!scope.ok) {
        return result("not-evaluable", [scope.error], EMPTY);
    }
    const read = await readTasks(ctx.io.work(config));
    const known = { ...EMPTY, machineScope: scope.scope };
    if (!read.ok) {
        return result("not-evaluable", [read.error], known);
    }
    // Named as soon as the tasks are read, so a later failure still carries them.
    const withNoLoop = { ...known, noLoop: noLoopOf(read.value.tasks) };
    return selectAmong(ctx, config, scope.scope, { ...read.value, changes }, withNoLoop);
}

// Only an iteration of the loop binds the slots, and only when `capacity` could tell; an iteration
// of a task loop does not (design D6 of add-task-loop).
export function slots(ctx: RunContext): { full?: SlotsFull } {
    const capacity = ctx.results.find((r) => r.step === "capacity")?.data as
        | CapacityData
        | null
        | undefined;
    const bound = ctx.args.loop && ctx.args.task === undefined;
    if (!bound || capacity === null || capacity === undefined) {
        return {};
    }
    return {
        full: {
            grill: capacity.grill.full,
            work: capacity.work.full,
            merge: capacity.merge.full,
        },
    };
}

// A read error carries the command; the source in front of it names the
// tracker, as label-triage does.
function inSource<T>(source: WorkReader["source"], read: TrackerResult<T>): TrackerResult<T> {
    return read.ok ? read : { ok: false, error: `${source}: ${read.error}` };
}

// Lists every reader in order and returns the tasks with a `details` that splits its
// tasks by source.
async function readTasks(readers: WorkReader[]): Promise<
    TrackerResult<{
        tasks: WorkTask[];
        details: WorkReader["details"];
    }>
> {
    const tasks: WorkTask[] = [];
    for (const reader of readers) {
        const listed = inSource(reader.source, await reader.list());
        if (!listed.ok) {
            return listed;
        }
        tasks.push(...listed.value);
    }
    return {
        ok: true,
        value: { tasks, details: async (given) => detailsBySource(readers, given) },
    };
}

// One call per source with a task to detail, in the readers' order, and none for the others; the
// first failure ends the read. The detailed tasks come back in the order given.
async function detailsBySource(
    readers: readonly WorkReader[],
    tasks: readonly WorkTask[],
): Promise<TrackerResult<WorkTask[]>> {
    const detailed = new Map<WorkTask, WorkTask>();
    for (const reader of readers) {
        const own = tasks.filter((task) => task.source === reader.source);
        if (own.length === 0) {
            continue;
        }
        const read = inSource(reader.source, await reader.details(own));
        if (!read.ok) {
            return read;
        }
        own.forEach((task, index) => detailed.set(task, read.value[index]!));
    }
    return { ok: true, value: tasks.map((task) => detailed.get(task)!) };
}

function noLoopOf(tasks: readonly WorkTask[]): NonNullable<SelectData["noLoop"]> {
    return tasks
        .filter((task) => !task.closed && task.labels.includes(NO_LOOP_LABEL))
        .map(({ source, id, title }) => ({ source, id, title }));
}

function summary({ task, scope, stage }: Candidate): SelectData["candidates"][number] {
    return { source: task.source, id: task.id, title: task.title, scope, stage };
}

function waitReasons(excluded: readonly Excluded[]): string[] {
    const reasons = byReason(excluded).map((group) => `${group.tasks.length} ${group.name}`);
    return reasons.length > 0 ? reasons : ["no open task"];
}

type Tasks = Extract<Awaited<ReturnType<typeof readTasks>>, { ok: true }>["value"];

const messageOf = (error: unknown) => (Error.isError(error) ? error.message : String(error));

// In this step a read of a forge or a repository that already failed is not made again.
const selecting = (io: RunContext["io"]): RunContext["io"] => ({
    ...io,
    pullRequests: io.forges.selecting,
});

interface Checks extends PrerequisiteEnv {
    hosts: HostChecks;
    comparison: (candidates: readonly Candidate[]) => Comparison;
}

// `loop.stuck` is read only in a loop iteration: it belongs to the running loop (design D6). The
// pointers are read here, after `reconcile` closed those whose attempt ended.
async function readChecks(
    ctx: RunContext,
    config: AutonomousConfig,
    machineScope: Scope,
): Promise<Result<Checks>> {
    try {
        const records = await listRecords(ctx.io.state);
        const repositories = await listRepositories(config.workspace.root);
        const remembered = rememberedTasks(ctx.args.loop ? await readStuck(ctx.io.state) : []);
        const pointers = await readPointers(ctx.io.state);
        if (!pointers.ok) {
            return pointers;
        }
        const dispatching = await dispatchingOf(ctx, machineScope, repositories);
        const hosts = hostChecks(records, pointers.value, dispatching, ctx.ownHosts);
        const comparison = comparisonOf(ctx, dispatching, hosts);
        const { now } = ctx;
        return {
            ok: true,
            value: {
                io: selecting(ctx.io),
                now,
                config,
                records,
                repositories,
                remembered,
                hosts,
                comparison,
            },
        };
    } catch (error) {
        return { ok: false, error: messageOf(error) };
    }
}

// The loop's effective interval is the flag, which only a loop has, over the file's.
function mergeCheckOf(
    ctx: RunContext,
    config: AutonomousConfig,
    records: readonly AttemptRecord[],
    factory: PullRequestsFactory,
): MergeLookup {
    const checkWith = (pullRequests: PullRequestsFactory) =>
        mergeCheck({
            state: ctx.io.state,
            records,
            now: ctx.now,
            askAgainIterations: config.merge.askAgainIterations,
            intervalMinutes: ctx.args.interval ?? config.runner.intervalMinutes,
            apply: ctx.args.apply,
            pullRequests,
            git: ctx.io.git,
            tracker: (source) => ctx.io.trackers(config)[source],
        });
    return mergeLookup(checkWith, factory, ctx.io.forges);
}

// Design D7 of add-task-loop: the review-bots and merge checks of select, which a task loop's
// launch also passes, with wrap-up's waits on a person. Each reads through `pullRequests`.
export function stageWaitChecks(
    ctx: RunContext,
    config: AutonomousConfig,
    records: readonly AttemptRecord[],
    pullRequests: PullRequestsFactory,
): { wait: ReviewBotsCheck; wrapUp: WrapUpCheck; merge: MergeLookup } {
    const { failureOf } = ctx.io.forges;
    return {
        wait: reviewBotsCheck({
            config: config.review.external,
            state: ctx.io.state,
            pullRequests,
            failureOf,
            apply: ctx.args.apply,
            now: ctx.now,
        }),
        wrapUp: wrapUpCheck({
            bots: config.review.external.bots,
            state: ctx.io.state,
            pullRequests,
            failureOf,
        }),
        merge: mergeCheckOf(ctx, config, records, pullRequests),
    };
}

// A task loop that cannot be read excludes nothing and is named in the data (design D5 of
// add-task-loop); none leaves the data as it was.
function withUnreadable(data: SelectData, { unreadable }: TaskLoops): SelectData {
    return unreadable.length === 0 ? data : { ...data, taskLoopsUnreadable: unreadable };
}

async function selectAmong(
    ctx: RunContext,
    config: AutonomousConfig,
    machineScope: Scope,
    { tasks, details, changes }: Tasks & { changes: readonly HostChange[] },
    given: SelectData,
): Promise<StepResult<SelectData>> {
    const loops = await liveTaskLoops(ctx.io.state);
    const own = withUnreadable(given, loops);
    const read = await readChecks(ctx, config, machineScope);
    if (!read.ok) {
        return result("not-evaluable", [read.error], own);
    }
    const known =
        ctx.hosts === undefined
            ? own
            : { ...own, acceptedScopes: read.value.hosts.scopes(machineScope) };
    const found = await selectCandidates(tasks, {
        config,
        details,
        followed: loops.live,
        hosts: read.value.hosts,
        machineScope,
        ...slots(ctx),
        records: read.value.records,
        workspace: repositoryChecks(read.value.repositories, ctx.io.forges),
        ...stageWaitChecks(ctx, config, read.value.records, ctx.io.forges.selecting),
    });
    if (!found.ok) {
        return result("not-evaluable", [found.error], known);
    }
    // A failure met while the candidates were found may reach those found before it.
    const { repositories, hosts } = read.value;
    const reach = { forges: ctx.io.forges, repositories, leaves: hosts.leaves };
    const usable = await setAsideReached(found.value.candidates, reach);
    const kept = await dropRemembered(read.value, usable.candidates);
    const dropped = kept.ok ? kept.value.excluded : kept.excluded;
    const judged = [...found.value.excluded, ...usable.excluded, ...dropped];
    const { readyToClose } = found.value;
    if (!kept.ok) {
        // The changes of other hosts with no line here are left for an iteration that can tell them.
        const { unreadable } = kept;
        const data = { ...known, excluded: judged, readyToClose, unreadable };
        return result("not-evaluable", [unreadable.reason], data);
    }
    const lines = [...judged, ...kept.value.candidates.map(({ task }) => task)];
    const excluded = [...judged, ...withoutLine(changes, lines)];
    const data = { ...known, excluded, readyToClose };
    const election = {
        machineScope,
        settings: config.selection,
        env: read.value,
        placed: ctx.hosts !== undefined,
    };
    return kept.value.candidates.length === 0
        ? result("wait", waitReasons(excluded), data)
        : elect(kept.value.candidates, election, data);
}

interface Election {
    machineScope: Scope;
    settings: SelectionConfig;
    env: Checks;
    placed: boolean; // the data says where the selected unit can go
}

// `host`: the other host that compares when there is something to compare.
type Round = { split: ChoiceSplit<Candidate>; tier: StepTier; host?: string } & (
    | { kind: "selected"; selected: SelectedUnit; hostEligibility: HostEligibility | null }
    | { kind: "failed"; chosen: Candidate; judged: Exclude<Judged, { kind: "unreadable" }> }
    | { kind: "broken"; error: string; unreadable?: Unreadable }
);

async function round(
    remaining: readonly Candidate[],
    election: Election,
    excluded: readonly Excluded[],
): Promise<Round> {
    const { machineScope, settings, env, placed } = election;
    // A failed prerequisite may have removed the last work candidate.
    const split = splitForChoice(remaining, env.hosts.scopes(machineScope));
    const { selection, host } = env.comparison(split.kept);
    const chosen = await choose(split.kept, machineScope, settings, selection);
    if (!chosen.ok) {
        return { split, tier: chosen.tier, host, kind: "broken", error: chosen.error };
    }
    const { selected, tier } = chosen;
    const candidate = split.kept.find(
        ({ task }) => task.source === selected.source && task.id === selected.id,
    )!; // validateSelection accepts only a candidate
    const judged = await judgePrerequisites(env, candidate, excluded);
    if (judged.kind === "unreadable") {
        const { unreadable } = judged;
        return { split, tier, host, kind: "broken", error: unreadable.reason, unreadable };
    }
    if (judged.kind !== "hold") {
        return { split, tier, host, kind: "failed", chosen: candidate, judged };
    }
    const hostEligibility = placed ? env.hosts.hostEligibility(candidate) : null;
    return { split, tier, host, kind: "selected", selected, hostEligibility };
}

async function elect(
    candidates: readonly Candidate[],
    election: Election,
    data: SelectData,
): Promise<StepResult<SelectData>> {
    let kept: Kept = { candidates: [...candidates], excluded: [] };
    let failures = 0;
    let tier: StepTier = "code";
    let tiers = election.env.hosts.scopes(election.machineScope);
    while (kept.candidates.length > 0 && failures < MAX_CHOICES) {
        const next = await round(kept.candidates, election, [...data.excluded, ...kept.excluded]);
        tier = next.tier === "llm" ? "llm" : tier;
        if (next.kind !== "failed") {
            const { settings } = election;
            const outcome = { data, dropped: kept.excluded, tier, settings, host: next.host };
            return ended(next, outcome);
        }
        kept = await afterJudged(election.env, kept, next.chosen, next.judged);
        failures += next.judged.kind === "excluded" ? 1 : 0;
        tiers = [next.chosen.scope];
    }
    const split = splitForChoice(kept.candidates, tiers);
    const dropped = kept.excluded;
    const reasons = [...choicesFailed(failures), ...waitReasons([...data.excluded, ...dropped])];
    return result(
        "wait",
        reasons,
        outcomeData({ data, dropped, tier, settings: election.settings }, split),
        tier,
    );
}

interface Outcome {
    data: SelectData;
    dropped: readonly Excluded[];
    tier: StepTier;
    settings: SelectionConfig;
    host?: string; // the other host that compared, when the tier is `llm`
}

function outcomeData(
    { data, dropped, tier, settings: { model, effort }, host }: Outcome,
    { kept, setAside }: ChoiceSplit<Candidate>,
): SelectData {
    const comparison = { model, effort, ...(host !== undefined && { host }) };
    return {
        ...data,
        candidates: kept.map(summary),
        setAside: setAside.map(({ candidate, reason }) => ({ ...summary(candidate), reason })),
        excluded: [...data.excluded, ...dropped],
        comparison: tier === "llm" ? comparison : null,
    };
}

function ended(next: Exclude<Round, { kind: "failed" }>, outcome: Outcome): StepResult<SelectData> {
    const data = outcomeData(outcome, next.split);
    if (next.kind === "broken") {
        const unreadable = next.unreadable ?? null;
        return result("not-evaluable", [next.error], { ...data, unreadable }, outcome.tier);
    }
    const { selected, hostEligibility } = next;
    const placed = hostEligibility === null ? {} : { hostEligibility };
    const reason = `selected ${selected.source} → ${selected.id} for ${selected.stage}, from ${plural(next.split.kept.length, "candidate")}`;
    return result("advance", [reason], { ...data, selected, ...placed }, outcome.tier);
}

const choicesFailed = (count: number): string[] => {
    if (count === 0) {
        return [];
    }
    return [
        count === 1
            ? "1 choice failed its prerequisites"
            : `${count} choices failed their prerequisites`,
    ];
};
