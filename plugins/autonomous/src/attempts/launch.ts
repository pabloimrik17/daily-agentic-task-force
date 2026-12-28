// The launch step (spec stage-sessions, "The launch step", "Launch sequence";
// design D9). Each action of the sequence writes the record before the next one
// depends on it, so a crash at any point leaves a record `reconcile` resolves.

import { mkdir, writeFile } from "node:fs/promises";
import { basename } from "node:path";

import type { AdvisedStage, AutonomousConfig, Scope, Source } from "../config.ts";
import type { Tracker } from "../label-triage/trackers/tracker.ts";
import { labelCheckFor } from "../label-triage/write.ts";
import { launchElsewhere } from "../dispatch/launch-elsewhere.ts";
import { readPointers } from "../dispatch/pointers.ts";
import { dispatchedTo, doesDispatch, ONLY_WITH_APPLY } from "../dispatch/step.ts";
import type { Result } from "../result.ts";
import type { RunContext, Step, StepResult } from "../runner.ts";
import { isInTaskLoop } from "../loop/task-loops.ts";
import { selectCandidates } from "../select/candidates.ts";
import { excludedTask, scopeOf, type ExclusionVerdict } from "../select/excluded.ts";
import { hostChecks, type HostChecks } from "../select/host-checks.ts";
import { acceptedScopes, readMachineScope } from "../select/machine-scope.ts";
import { nextStage } from "../select/stage.ts";
import { slots, stageWaitChecks } from "../select/step.ts";
import type {
    Candidate,
    Excluded,
    Exclusion,
    SelectData,
    WorkReader,
    WorkTask,
} from "../select/types.ts";
import {
    ADVICE_TIMEOUT_MS,
    adviceArgs,
    adviseSession,
    isAdvisedStage,
    type AdviceInputs,
} from "../sessions/advice.ts";
import { readAdviceInputs } from "../sessions/advice-inputs.ts";
import type { SessionManager } from "../sessions/manager.ts";
import type { SessionManagerName } from "../sessions/names.ts";
import { nameSession, type Naming } from "../sessions/naming.ts";
import { selectedManager } from "../sessions/registry.ts";
import { BY_AUTONOMOUS_LABEL, type StageLabel } from "../label-contract/contract.ts";
import { forgeSupport } from "../stages/forge-support.ts";
import { CHANGE_KEY } from "../stages/openspec-stage.ts";
import { STAGES } from "../stages/registry.ts";
import {
    isStageId,
    type Stage,
    type StageContext,
    type StageId,
    type StagePrerequisites,
} from "../stages/stage.ts";
import { inferRepository, listRepositories } from "../workspace/infer.ts";
import { exclusionName, renderLaunch } from "./launch-render.ts";
import { holdingAttempt, holdingReason } from "./open-attempt.ts";
import {
    findRecommendation,
    keptRecommendation,
    NO_RECOMMENDATION,
    receivedFile,
    type KeptRecommendation,
    type Lookup,
    type ReceivedRecommendation,
} from "./received.ts";
import {
    ATTEMPT_SCHEMA,
    attemptId,
    type AttemptAdvice,
    type AttemptId,
    type AttemptRecord,
    type AttemptState,
    type Dispatch,
    type TaskRef,
} from "./record.ts";
import { branchOf, stageEnv } from "./stage-env.ts";
import {
    attemptDir,
    listRecords,
    nextAttempt,
    promptPath,
    receivedRecommendationPath,
    resultPath,
    writeJsonAtomic,
    writeRecord,
} from "./state.ts";
import { addLabel, addTaken, TAKEN } from "./taken.ts";

const LAUNCH = "launch";

const READY_TO_MERGE: StageLabel = "ready-to-merge";

// A unit's stage may be a stage label that is not a stage id (`ready-to-merge`).
type LaunchStage = StageId | StageLabel;

export interface LaunchData {
    task: { source: Source; id: string; title: string } | null;
    stage: LaunchStage | null;
    input: "selected" | "supplied" | null;
    excluded: Excluded | null;
    repository: { path: string; inferredFrom: string } | null;
    branch: string | null;
    manager: SessionManagerName | null;
    group: string | null; // where the manager places the session; once created, where it landed
    title: { value: string; source: "llm" | "llm-retry" | "fallback"; error: string | null } | null;
    advice: Omit<AttemptAdvice, "inputs"> | null; // null for a stage with fixed arguments, or codex
    recommendation: KeptRecommendation | null;
    agentArgs: string[] | null; // what the session is, or would be, created with
    workspace: { path: string; created: boolean } | null; // --apply only
    attempt: { id: AttemptId; state: AttemptState; session: string | null } | null; // --apply only; the record's last state
    waited?: LaunchWait; // set when a check below stopped the step with `wait`
    // The host dispatch chose; absent when it is this machine. That host reads the recommendation and
    // makes the advice, so both are null here.
    host?: string;
}

// Design D3 of add-task-loop: which check stopped `launch` with `wait`, read by a task loop's end.
type LaunchWait =
    | "not-open" // closed, not listed by its source, or its source disabled
    | "excluded" // `excluded` names the exclusion
    | "no-implementation" // `stage` has no implementation
    | "repository" // no repository inferred; the step's reason says why
    | "prerequisites" // the stage's prerequisites failed; the step's reason says why
    | "unreadable-prerequisites" // they could not be read
    | "forge-failure" // a read of the forge failed; the step's reason says why
    | "taken" // the task carries taken
    | "stage-moved" // the task is no longer in the stage another machine's loop asked for
    | "open-attempt" // an attempt of the task holds it
    | "no-time-left"; // a run started by hand that waited for the run lock; never in a loop

const EMPTY: LaunchData = {
    task: null,
    stage: null,
    input: null,
    excluded: null,
    repository: null,
    branch: null,
    manager: null,
    group: null,
    title: null,
    advice: null,
    recommendation: null,
    agentArgs: null,
    workspace: null,
    attempt: null,
};

// A failed precondition stops with `wait`, naming which one, a failed read or write with
// `not-evaluable`.
type Stop =
    | { ok: false; outcome: "wait"; reason: string; waited: LaunchWait }
    | { ok: false; outcome: "not-evaluable"; reason: string };

type Gate<T> = Stop | { ok: true; value: T };

const wait = (reason: string, waited: LaunchWait): Stop => ({
    ok: false,
    outcome: "wait",
    reason,
    waited,
});

const broken = (reason: string): Stop => ({ ok: false, outcome: "not-evaluable", reason });

const pass = <T>(value: T): Gate<T> => ({ ok: true, value });

function messageOf(error: unknown): string {
    return Error.isError(error) ? error.message : String(error);
}

interface Unit {
    source: Source;
    id: string;
    input: "selected" | "supplied";
    asked?: StageLabel; // the stage another machine's loop selected it for
}

// The unit another machine's loop selected: neither named nor chosen by a step of this run.
interface AskedUnit {
    task: TaskRef;
    stage: StageLabel;
}

interface Plan {
    task: WorkTask; // read again and detailed
    stage: Stage;
    context: StageContext;
    records: AttemptRecord[];
    repository: { path: string; inferredFrom: string };
    branch: string;
    naming: Naming;
    manager: SessionManagerName;
    group: string;
    sessions: SessionManager;
    advice: AttemptAdvice | null; // null for a stage with fixed arguments, or a codex session
    received: ReceivedRecommendation | null;
    agentArgs: string[]; // what the record keeps and the session is created with
}

type Advised = Pick<Plan, "advice" | "received" | "agentArgs">;

function tierOf(data: LaunchData): StepResult["tier"] {
    return data.title?.source === "llm" ||
        data.title?.source === "llm-retry" ||
        data.advice?.origin === "advised"
        ? "llm"
        : "code";
}

function result(
    outcome: StepResult["outcome"],
    reasons: string[],
    data: LaunchData,
): StepResult<LaunchData> {
    return { step: LAUNCH, tier: tierOf(data), outcome, reasons, data };
}

function stopped(stop: Stop, data: LaunchData): StepResult<LaunchData> {
    const waited = stop.outcome === "wait" ? { waited: stop.waited } : {};
    return result(stop.outcome, [stop.reason], { ...data, ...waited });
}

export const launchStep: Step<LaunchData> = launchStepFor(null);

// With `dispatch`, the attempt keeps which launch of another machine's loop it is. `asked` is the
// unit to launch, whatever the arguments and the earlier steps say.
export function launchStepFor(dispatch: Dispatch | null, asked?: AskedUnit): Step<LaunchData> {
    return {
        id: LAUNCH,
        run: async (ctx) => runLaunch(ctx, dispatch, asked),
        render: renderLaunch,
    };
}

const HERE = { kind: "local" } as const;
const UNASKED = { kind: "unasked" } as const; // a dry iteration's plan, with no other host asked

async function runLaunch(
    ctx: RunContext,
    dispatch: Dispatch | null,
    asked: AskedUnit | undefined,
): Promise<StepResult<LaunchData>> {
    if (!ctx.config.ok) {
        return result("not-evaluable", [ctx.config.error], EMPTY);
    }
    const unit = asked === undefined ? unitOf(ctx) : askedUnit(asked);
    if (unit === null) {
        return result("wait", ["nothing selected"], EMPTY);
    }
    const data: LaunchData = { ...EMPTY, input: unit.input };
    const host = placeOf(ctx, unit);
    if (host === null) {
        return result("wait", ["the dispatch step chose no host for the task"], data);
    }
    if (host.kind === "host") {
        return launchThere(ctx, host.label, data);
    }
    const here = await launchHere(ctx, ctx.config.config, unit, data, dispatch);
    return host.kind === "unasked"
        ? { ...here, reasons: [...here.reasons, `for this machine: ${ONLY_WITH_APPLY}`] }
        : here;
}

// Null when dispatch, which has to choose, did not.
function placeOf(ctx: RunContext, unit: Unit): ReturnType<typeof dispatchedTo> | typeof UNASKED {
    if (unit.asked !== undefined || !doesDispatch(ctx)) {
        return HERE;
    }
    return ctx.args.apply ? dispatchedTo(ctx.results, unit) : UNASKED;
}

async function launchHere(
    ctx: RunContext,
    config: AutonomousConfig,
    unit: Unit,
    data: LaunchData,
    dispatch: Dispatch | null,
): Promise<StepResult<LaunchData>> {
    const planned = await plan(ctx, config, unit, data, dispatch);
    if (!planned.ok) {
        return stopped(planned, data);
    }
    if (!ctx.args.apply) {
        return result("advance", dryRun(planned.value), data);
    }
    const late = noTimeLeft(ctx.limit);
    if (late !== null) {
        return stopped(late, data);
    }
    const launched = await launch(ctx, config, planned.value, data, dispatch);
    return launched.ok ? result("advance", launched.value, data) : stopped(launched, data);
}

// Nothing of the task is read or prepared here: its host does it all.
async function launchThere(
    ctx: RunContext,
    host: string,
    data: LaunchData,
): Promise<StepResult<LaunchData>> {
    const { source, id, title, stage } = selectedOf(ctx)!; // what dispatch placed
    const task = { source, id, title };
    const placed = { ...data, task, stage, host };
    const late = noTimeLeft(ctx.limit);
    if (late !== null) {
        return stopped(late, placed);
    }
    const launched = await launchElsewhere(ctx, host, { task, stage });
    const { outcome, reasons, attempt = null, waited } = launched;
    return result(outcome, reasons, {
        ...placed,
        attempt,
        ...(waited !== undefined && { waited }),
    });
}

function askedUnit({ task, stage }: AskedUnit): Unit {
    return { ...task, input: "selected", asked: stage };
}

const LAUNCH_MIN_MS = 2 * 60_000;

// Checked once, before the first write: a launch sequence that has started is never cut (design D9
// of bulk-detail-reads-and-run-lock-wait).
function noTimeLeft(limit: RunContext["limit"]): Stop | null {
    return limit === undefined || limit.deadline.getTime() - limit.now().getTime() >= LAUNCH_MIN_MS
        ? null
        : wait(
              `too little time left to launch: the run waited ${minutesAndSeconds(limit.waitedMs)} for the run lock; run it again`,
              "no-time-left",
          );
}

// `4 min 50 s`, without the part that is zero.
function minutesAndSeconds(ms: number): string {
    const total = Math.round(ms / 1000);
    const minutes = Math.floor(total / 60);
    const rest = total % 60;
    if (minutes === 0) {
        return `${rest} s`;
    }
    return rest === 0 ? `${minutes} min` : `${minutes} min ${rest} s`;
}

// `--task` wins: with it, label-triage and select do not run.
function unitOf(ctx: RunContext): Unit | null {
    if (ctx.args.task !== undefined) {
        return { ...ctx.args.task, input: "supplied" };
    }
    const selected = selectedOf(ctx);
    return selected === null
        ? null
        : { source: selected.source, id: selected.id, input: "selected" };
}

function selectedOf(ctx: RunContext): SelectData["selected"] {
    const select = ctx.results.find((r) => r.step === "select");
    return (select?.data as SelectData | undefined)?.selected ?? null;
}

async function plan(
    ctx: RunContext,
    config: AutonomousConfig,
    unit: Unit,
    data: LaunchData,
    dispatch: Dispatch | null,
): Promise<Gate<Plan>> {
    const read = await readUnit(ctx, config, unit, data);
    if (!read.ok) {
        return read;
    }
    const checked = await preconditions(ctx, config, read.value, data);
    if (!checked.ok) {
        return checked;
    }
    data.repository = checked.value.repository;
    const placed = await place(ctx, config, checked.value.repository.path, data);
    if (!placed.ok) {
        return placed;
    }
    const { task, stage, records } = checked.value;
    const branch = branchOf(records, task);
    // Design D1: the advice runs beside the naming, so a launch waits for the slower of the two.
    const [naming, advised] = await Promise.all([
        nameSession(ctx.io.naming, config.naming, task, stage, dispatch !== null),
        adviceFor(ctx, config, { ...checked.value, branch }),
    ]);
    Object.assign(data, {
        branch,
        title: titleOf(naming),
        advice: reportedAdvice(advised.advice),
        recommendation: keptRecommendation(advised.received),
        agentArgs: advised.agentArgs,
    });
    return pass({ ...checked.value, ...placed.value, ...advised, branch, naming });
}

// The report carries the advice without the inputs the record keeps (design D8).
function reportedAdvice(advice: AttemptAdvice | null): LaunchData["advice"] {
    if (advice === null) {
        return null;
    }
    const { model, effort, origin, reason, error } = advice;
    return { model, effort, origin, reason, error };
}

const NO_INPUTS: AdviceInputs = { tasks: null, diff: null, errors: [] };

type Planned = Pick<Plan, "task" | "stage" | "context" | "records" | "repository" | "branch">;

interface Given {
    inputs: AdviceInputs;
    received: ReceivedRecommendation | null;
}

// Each read has its own limit, so a stalled one does not lose the other's result.
async function readGiven(
    ctx: RunContext,
    { task, context, records, repository, branch }: Planned,
    stage: AdvisedStage,
): Promise<{ given: Given; failed: string | null }> {
    const limit = seconds(ADVICE_INPUTS_MS);
    const [read, lookup] = await Promise.all([
        settledInputs(
            within(
                readAdviceInputs({
                    stage,
                    repository: repository.path,
                    branch,
                    change: context[CHANGE_KEY] ?? null,
                    defaultBranch: async () => ctx.io.pullRequests(repository.path).defaultBranch(),
                    git: ctx.io.git,
                }),
                ADVICE_INPUTS_MS,
                () => ({
                    ...NO_INPUTS,
                    errors: [`reading the advice inputs timed out after ${limit} s`],
                }),
            ),
        ),
        within(lookUp(ctx.io.state, records, task, stage), ADVICE_INPUTS_MS, () => ({
            ...NO_RECOMMENDATION,
            fault: `reading the session recommendation timed out after ${limit} s`,
        })),
    ]);
    const { inputs, failed } = read;
    const errors = [...inputs.errors, ...(lookup.fault === null ? [] : [lookup.fault])];
    return { given: { inputs: { ...inputs, errors }, received: lookup.recommendation }, failed };
}

async function settledInputs(
    read: Promise<AdviceInputs>,
): Promise<{ inputs: AdviceInputs; failed: string | null }> {
    try {
        return { inputs: await read, failed: null };
    } catch (error) {
        return { inputs: NO_INPUTS, failed: messageOf(error) };
    }
}

// The message of an unexpected failure is left out, since it may name an absolute path.
async function lookUp(...request: Parameters<typeof findRecommendation>): Promise<Lookup> {
    try {
        return await findRecommendation(...request);
    } catch (error) {
        const { code, name } = error as NodeJS.ErrnoException;
        const fault = `the lookup of the session recommendation failed (${code ?? name})`;
        return { ...NO_RECOMMENDATION, fault };
    }
}

// Design D2 and D4: a stage's fixed arguments win; otherwise a `claude` session is advised and a
// `codex` one gets no flags.
async function adviceFor(
    ctx: RunContext,
    config: AutonomousConfig,
    planned: Planned,
): Promise<Advised> {
    const { task, stage } = planned;
    const tool = config.sessions.tool;
    if (stage.agentArgs !== undefined) {
        return { advice: null, received: null, agentArgs: stage.agentArgs(tool) };
    }
    if (tool !== "claude" || !isAdvisedStage(stage.id)) {
        return { advice: null, received: null, agentArgs: [] };
    }
    // Narrowed here, for the closures below.
    const stageId = stage.id;
    // Neither a disabled nor a pinned advice asks the judgement, so neither reads what it weighs.
    const { model, effort, pin } = config.advice.stages[stageId];
    const isSettled = !config.advice.enabled || pin;
    let given: Given = { inputs: NO_INPUTS, received: null };
    // The advice never blocks a launch: a read or a call that throws, or the advice running past
    // its time limit, falls back as a failed judgement does, and keeps what was read.
    const fallback = (error: string): Advised => ({
        advice: { model, effort, origin: "fallback", reason: null, error, inputs: given.inputs },
        received: given.received,
        agentArgs: adviceArgs({ model, effort }),
    });
    const advise = async (): Promise<Advised> => {
        if (!isSettled) {
            const read = await readGiven(ctx, planned, stageId);
            given = read.given;
            if (read.failed !== null) {
                return fallback(read.failed);
            }
        }
        const { inputs, received } = given;
        const { advice, agentArgs } = await adviseSession({
            stage: stageId,
            task,
            config: config.advice,
            inputs,
            recommendation: received,
            exec: ctx.io.advice,
        });
        return { advice: { ...advice, inputs }, received, agentArgs };
    };
    try {
        return await within(advise(), ADVICE_TIMEOUT_MS, () =>
            fallback(`the advice timed out after ${seconds(ADVICE_TIMEOUT_MS)} s`),
        );
    } catch (error) {
        return fallback(messageOf(error));
    }
}

// Design D5: the input reads and the judgement together stay within the judgement's own limit.
// The reads get a small share of it, so one that stalls is judged as unknown (D6) with time left.
const ADVICE_INPUTS_MS = 15_000;

const seconds = (ms: number): number => ms / 1000;

// `work`'s outcome, or `late()` once `ms` pass. Work that loses the race is not cancelled: its
// child process runs on to its own limit.
async function within<T>(work: Promise<T>, ms: number, late: () => T): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const expired = new Promise<T>((done) => {
        timer = setTimeout(() => {
            done(late());
        }, ms);
    });
    try {
        return await Promise.race([work, expired]);
    } finally {
        clearTimeout(timer);
    }
}

// The selected manager places the session from the repository directory's name and creates
// nothing. One it cannot reach stops the launch, and the other manager is never asked.
async function place(
    ctx: RunContext,
    config: AutonomousConfig,
    repository: string,
    data: LaunchData,
): Promise<Gate<Pick<Plan, "manager" | "group" | "sessions">>> {
    const manager = selectedManager(ctx.args, config);
    data.manager = manager;
    const sessions = ctx.io.sessions(config)(manager);
    const group = await sessions.placement(basename(repository));
    if (!group.ok) {
        return broken(group.error);
    }
    data.group = group.value;
    return pass({ manager, group: group.value, sessions });
}

function titleOf(naming: Naming): LaunchData["title"] {
    return { value: naming.title, source: naming.source, error: naming.error };
}

type Selection = Extract<Awaited<ReturnType<typeof selectCandidates>>, { ok: true }>["value"];

// What readUnit hands on: the records are read once, for the retained check, the stage's waits and
// the preconditions.
interface Read {
    task: WorkTask;
    stage: LaunchStage;
    records: AttemptRecord[];
    machineScope: Scope;
}

type StageWaits = Pick<
    Parameters<typeof selectCandidates>[1],
    "wait" | "wrapUp" | "merge" | "records"
>;

async function inferFor(
    root: string,
    task: WorkTask,
): Promise<Gate<{ path: string; inferredFrom: string }>> {
    let repositories: string[];
    try {
        repositories = await listRepositories(root);
    } catch (error) {
        return broken(messageOf(error));
    }
    const inferred = inferRepository(task, repositories);
    return inferred.ok
        ? pass({ path: inferred.repository, inferredFrom: inferred.inferredFrom })
        : wait(inferred.reason, "repository");
}

// A scope that cannot be read refuses nothing.
const isScopeRefused = async (ctx: RunContext, task: WorkTask): Promise<boolean> => {
    const read = await readMachineScope(ctx.io.chezmoi);
    return read.ok && !acceptedScopes(read.scope).includes(scopeOf(task));
};

// Before the stage's waits, which read the forge: an operation it lacks would read as a wait that
// never ends (design D3 of choose-forge-per-repository). A repository that is not inferred is left
// to the preconditions.
const unsupportedForge = async (
    ctx: RunContext,
    config: AutonomousConfig,
    unit: Unit,
    { task, stage }: Candidate,
): Promise<ExclusionVerdict | null> => {
    const repository = await inferFor(config.workspace.root, task);
    if (!repository.ok) {
        return null;
    }
    const { path } = repository.value;
    const held = await forgeSupport(ctx.io.forges, ctx.args.stage ?? stage, path);
    if (held.ok) {
        return null;
    }
    // The loop that asked hears of the scope first, as where the forge holds (spec host-dispatch,
    // "Scope changed on the host").
    if (unit.asked !== undefined && (await isScopeRefused(ctx, task))) {
        return { reason: "scope-not-accepted" };
    }
    const reason = held.unreadable ? "unreadable-prerequisites" : "repository-prerequisites";
    return { reason, detail: held.reason };
};

// The task read again from its tracker and passed through select's exclusions,
// so a task taken since selection, or a supplied task select would exclude,
// waits with the exclusion's name.
async function readUnit(
    ctx: RunContext,
    config: AutonomousConfig,
    unit: Unit,
    data: LaunchData,
): Promise<Gate<Read>> {
    const read = await readTask(ctx.io.work(config), unit, isInTaskLoop(ctx.args));
    if (!read.ok) {
        return read;
    }
    const { task, reader } = read.value;
    data.task = { source: task.source, id: task.id, title: task.title };
    const records = await readRecords(ctx.io.state);
    if (!records.ok) {
        return records;
    }
    const hosts = await otherHosts(ctx, unit, records.value);
    if (!hosts.ok) {
        return hosts;
    }
    const early = stageMoved(unit, task) ?? retainedFirst(unit, task, records.value, hosts.value);
    if (early !== null) {
        return early;
    }
    const waits = stageWaits(ctx, config, task, records.value);
    const checked = await selectCandidates([task], {
        config,
        details: async (listed) => reader.details(listed),
        stage: ctx.args.stage,
        named: ctx.args.task !== undefined,
        support: async (found) => unsupportedForge(ctx, config, unit, found),
        ...slots(ctx),
        ...waits,
        hosts: hosts.value,
    });
    if (!checked.ok) {
        return broken(`${unit.source}: ${checked.error}`);
    }
    const admission = admitted(ctx, task, checked.value, data);
    if (!admission.ok) {
        return admission;
    }
    const machineScope = await unitScope(ctx, unit, admission.value.task, data);
    return machineScope.ok
        ? pass({ ...admission.value, records: records.value, machineScope: machineScope.value })
        : machineScope;
}

// A launch here leaves alone a task whose attempts are on another host. One that another machine's
// loop asked for passes: that loop knows where the task is, and this machine's pointers are its own
// loop's.
async function otherHosts(
    ctx: RunContext,
    unit: Unit,
    records: readonly AttemptRecord[],
): Promise<Gate<HostChecks | undefined>> {
    if (unit.asked !== undefined) {
        return pass(undefined);
    }
    const pointers = await readPointers(ctx.io.state);
    return pointers.ok
        ? pass(hostChecks(records, pointers.value, null, ctx.ownHosts))
        : broken(pointers.error);
}

// Before the exclusions, which judge the stage the task is in now.
function stageMoved({ asked }: Unit, task: WorkTask): Stop | null {
    const stage = nextStage(task.labels);
    if (asked === undefined || stage === asked) {
        return null;
    }
    const now = stage === null ? "it has no single stage" : `it is in ${stage}`;
    return wait(`${task.source}:${task.id} is no longer in ${asked}: ${now}`, "stage-moved");
}

// Check admission first so a manual merge can finish even when chezmoi is unavailable.
async function unitScope(
    ctx: RunContext,
    unit: Unit,
    task: WorkTask,
    data: LaunchData,
): Promise<Gate<Scope>> {
    const select = ctx.results.find((r) => r.step === "select")?.data as SelectData | undefined;
    const known = unit.input === "selected" ? (select?.machineScope ?? null) : null;
    if (known !== null) {
        return pass(known);
    }
    const read = await readMachineScope(ctx.io.chezmoi);
    if (!read.ok) {
        return broken(read.error);
    }
    // Before the repository, unlike a task supplied here: the loop that asked must hear of the scope.
    return unit.asked === undefined || doesAcceptScope(read.scope, task)
        ? pass(read.scope)
        : scopeWait(task, data);
}

// A retained attempt keeps `taken`, which would exclude a supplied task first; the attempt is the
// reason (spec task-loop, "The reason to end comes from the pass"), so a run given the task and a
// task loop report the same. A running attempt keeps `taken` as the exclusion.
function retainedFirst(
    unit: Unit,
    task: WorkTask,
    records: readonly AttemptRecord[],
    hosts: HostChecks | undefined,
): Stop | null {
    if (unit.input !== "supplied") {
        return null;
    }
    const here = holdingAttempt(records, task);
    if (here !== null) {
        return here.state === "retained" ? wait(holdingReason(here), "open-attempt") : null;
    }
    // The verdict on an attempt of another host names it.
    const there = hosts?.openAttempt(task);
    return there?.attempt?.state === "retained"
        ? wait(there.detail ?? holdingReason(there.attempt), "open-attempt")
        : null;
}

// A task loop's launch waits for the review bots, for replies in decision threads and for a person's
// new review, and on a merge asked later as select does, and finishes a merge by hand; a manual run
// --task keeps none of it. A closed task is also given the records, so an attempt that still holds it is not finished under it.
function stageWaits(
    ctx: RunContext,
    config: AutonomousConfig,
    task: WorkTask,
    records: AttemptRecord[],
): StageWaits {
    if (!isInTaskLoop(ctx.args)) {
        return {};
    }
    const checks = stageWaitChecks(ctx, config, records, ctx.io.pullRequests);
    return task.closed ? { ...checks, records } : checks;
}

// The exclusions that are a failed prerequisite of the launch, each with its wait.
const FAILED_PREREQUISITES: Partial<Record<Exclusion, LaunchWait>> = {
    "repository-prerequisites": "prerequisites",
    "unreadable-prerequisites": "unreadable-prerequisites",
    "forge-failure": "forge-failure",
};

const refusal = (excluded: Excluded, stage: LaunchStage | null, data: LaunchData): Stop => {
    const waited = FAILED_PREREQUISITES[excluded.reason];
    if (waited === undefined || excluded.detail === null) {
        return excludedWait(excluded, data);
    }
    data.stage = stage;
    return wait(excluded.detail, waited);
};

// A closed task that is not finished as merged leaves no candidate and no exclusion, but it is not
// finished either while its merge cannot be looked up.
function admitted(
    ctx: RunContext,
    task: WorkTask,
    selection: Selection,
    data: LaunchData,
): Gate<Pick<Read, "task" | "stage">> {
    const [excluded] = [...selection.excluded, ...(selection.leftOut ?? [])];
    if (excluded !== undefined) {
        return refusal(excluded, ctx.args.stage ?? nextStage(task.labels), data);
    }
    const [candidate] = selection.candidates;
    if (candidate === undefined) {
        return wait(`${task.source}:${task.id} is not an open task`, "not-open");
    }
    data.stage = ctx.args.stage ?? candidate.stage;
    return pass({ task: candidate.task, stage: data.stage });
}

function excludedWait(excluded: Excluded, data: LaunchData): Stop {
    data.excluded = excluded;
    return wait(
        `${excluded.source}:${excluded.id} is excluded: ${exclusionText(excluded)}`,
        "excluded",
    );
}

const TOLD_BY_DETAIL: ReadonlySet<Exclusion> = new Set([
    "waiting-for-replies",
    "waiting-for-review",
    "open-attempt",
    "host-out",
]);

// A blocked task names its open blockers; a task that waits for a person, or whose attempts are on
// another host, gives its detail as the whole reason.
function exclusionText(excluded: Excluded): string {
    const name = exclusionName(excluded);
    if (excluded.detail === null) {
        return name;
    }
    if (excluded.reason === "blocked") {
        return `${name} by ${excluded.detail}`;
    }
    return TOLD_BY_DETAIL.has(excluded.reason) ? excluded.detail : name;
}

// In a task loop a closed task that still carries ready-to-merge goes on to the merged-by-hand
// rule, so a merge by hand is finished (design D7 of add-task-loop); any other is not open.
function isOpenFor(task: WorkTask, unit: Unit, isTaskLoop: boolean): boolean {
    return task.id === unit.id
        ? !task.closed || (isTaskLoop && task.labels.includes(READY_TO_MERGE))
        : false;
}

// A source with no reader is not enabled, so it has no open task.
async function readTask(
    readers: readonly WorkReader[],
    unit: Unit,
    isTaskLoop: boolean,
): Promise<Gate<{ task: WorkTask; reader: WorkReader }>> {
    const reader = readers.find((candidate) => candidate.source === unit.source);
    if (reader === undefined) {
        return wait(`${unit.source}:${unit.id} is not an open task`, "not-open");
    }
    const listed = await reader.list();
    if (!listed.ok) {
        return broken(`${unit.source}: ${listed.error}`);
    }
    const task = listed.value.find((candidate) => isOpenFor(candidate, unit, isTaskLoop));
    return task === undefined
        ? wait(`${unit.source}:${unit.id} is not an open task`, "not-open")
        : pass({ task, reader });
}

async function preconditions(
    ctx: RunContext,
    config: AutonomousConfig,
    read: Read,
    data: LaunchData,
): Promise<Gate<Pick<Plan, "task" | "stage" | "context" | "records" | "repository">>> {
    const { task } = read;
    const stage = isStageId(read.stage) ? STAGES.get(read.stage) : undefined;
    if (stage === undefined) {
        return wait(`stage ${read.stage} has no implementation`, "no-implementation");
    }
    const repository = await inferFor(config.workspace.root, task);
    if (!repository.ok) {
        return repository;
    }
    const refused = await scopeRefusal(ctx, read, stage, repository.value.path, data);
    if (refused !== null) {
        return refused;
    }
    const { records } = read;
    const env = stageEnv(ctx, config, task, repository.value.path, records);
    const ready = await stage.prerequisites(env);
    if (!ready.ok) {
        return unmet(ctx, repository.value.path, ready);
    }
    // Already an exclusion of readUnit; kept so the order of D2 reads here.
    if (task.labels.includes(TAKEN)) {
        return wait(`${task.source}:${task.id} carries taken`, "taken");
    }
    const open = holdingAttempt(records, task);
    if (open !== null) {
        return wait(holdingReason(open), "open-attempt");
    }
    return pass({
        task,
        stage,
        context: ready.context,
        records,
        repository: repository.value,
    });
}

// Report repository failures first so the task loop can stop instead of retrying a scope refusal.
async function scopeRefusal(
    ctx: RunContext,
    { task, machineScope }: Read,
    stage: Stage,
    repository: string,
    data: LaunchData,
): Promise<Stop | null> {
    if (doesAcceptScope(machineScope, task)) {
        return null;
    }
    const held = await stage.repositoryPrerequisites?.(repository);
    return held?.ok === false ? unmet(ctx, repository, held) : scopeWait(task, data);
}

function doesAcceptScope(machine: Scope, task: WorkTask): boolean {
    return acceptedScopes(machine).includes(scopeOf(task));
}

function scopeWait(task: WorkTask, data: LaunchData): Stop {
    return excludedWait(excludedTask(task, { reason: "scope-not-accepted" }), data);
}

const unmet = async (
    ctx: RunContext,
    repository: string,
    failed: Extract<StagePrerequisites, { ok: false }>,
): Promise<Stop> => {
    if (failed.unreadable !== true) {
        return wait(failed.reason, "prerequisites");
    }
    const failure = await ctx.io.forges.failureOf(repository);
    return failure === null
        ? wait(failed.reason, "unreadable-prerequisites")
        : wait(failure.reason, "forge-failure");
};

async function readRecords(state: string): Promise<Gate<AttemptRecord[]>> {
    try {
        return pass(await listRecords(state));
    } catch (error) {
        return broken(messageOf(error));
    }
}

function dryRun({ task, stage, repository, branch, naming, advice, agentArgs }: Plan): string[] {
    return [
        `would launch ${stage.id} for ${task.source}:${task.id} in ${repository.path} on ${branch} as "${naming.title}"`,
        naming.source === "fallback"
            ? `name from the fallback: ${naming.error}`
            : naming.source === "llm-retry"
              ? "name inferred by the LLM on the second try"
              : "name inferred by the LLM",
        ...(advice === null
            ? []
            : [`session ${agentArgs.join(" ")} from the advice (${advice.origin})`]),
    ];
}

// `record` is what each action builds on; `written` is the last one on disk,
// null until the pending record is.
interface Launching {
    plan: Plan;
    state: string;
    dir: string;
    at: string;
    tracker: Tracker;
    binary: string | null;
    record: AttemptRecord;
    written: AttemptRecord | null;
}

type Action = (launching: Launching) => Promise<Result<void>>;

const SEQUENCE: [name: string, action: Action][] = [
    ["write the pending record", async (l) => save(l, l.record)],
    ["add taken", takeTask],
    ["write the prompt", writePrompt],
    ["create the session", createSession],
    ["start the session", startSession],
];

async function launch(
    ctx: RunContext,
    config: AutonomousConfig,
    plan: Plan,
    data: LaunchData,
    dispatch: Dispatch | null,
): Promise<Gate<string[]>> {
    const prepared = await ctx.io.workspace(config).prepare(plan.repository.path, plan.branch);
    if (!prepared.ok) {
        return broken(prepared.error);
    }
    data.workspace = prepared.value;
    const launching = begin(ctx, config, plan, prepared.value.path, dispatch);
    for (const [name, action] of SEQUENCE) {
        const done = await perform(name, action, launching);
        progress(data, launching.written);
        if (!done.ok) {
            return broken(done.error);
        }
    }
    const warning = await markTask(launching);
    return pass([
        `launched ${launching.record.id} as "${plan.naming.title}" in ${prepared.value.path}`,
        ...(warning === null ? [] : [warning]),
    ]);
}

async function markTask({ plan, tracker }: Launching): Promise<string | null> {
    const { id, labels } = plan.task;
    if (labels.includes(BY_AUTONOMOUS_LABEL)) {
        return null;
    }
    const error = await markError(tracker, id);
    if (error === null) {
        return null;
    }
    const hint = (await isMissingMark(tracker, id))
        ? "; run /autonomous:run --bootstrap-labels to create it"
        : "";
    return `warning: ${BY_AUTONOMOUS_LABEL}: ${error}${hint}`;
}

async function markError(tracker: Tracker, id: string): Promise<string | null> {
    try {
        const added = await addLabel(tracker, id, BY_AUTONOMOUS_LABEL);
        return added.ok ? null : added.error;
    } catch (error) {
        return messageOf(error);
    }
}

async function isMissingMark(tracker: Tracker, id: string): Promise<boolean> {
    try {
        const check = await labelCheckFor(tracker);
        return check.ok && !check.value(BY_AUTONOMOUS_LABEL, id);
    } catch {
        return false;
    }
}

async function perform(name: string, action: Action, launching: Launching): Promise<Result<void>> {
    try {
        return await action(launching);
    } catch (error) {
        return { ok: false, error: `${name}: ${messageOf(error)}` };
    }
}

// The report follows the record on disk: its state, and the group the session landed in.
function progress(data: LaunchData, written: AttemptRecord | null): void {
    data.attempt = written === null ? null : launchedAttempt(written);
    data.group = written?.session?.group ?? data.group;
}

export function launchedAttempt(record: AttemptRecord): NonNullable<LaunchData["attempt"]> {
    return { id: record.id, state: record.state, session: record.session?.id ?? null };
}

function begin(
    ctx: RunContext,
    config: AutonomousConfig,
    plan: Plan,
    path: string,
    dispatch: Dispatch | null,
): Launching {
    const { task, stage, records, repository, branch, manager, group, naming } = plan;
    const n = nextAttempt(records, task, stage.id);
    const id = attemptId(task, stage.id, n);
    const at = ctx.now.toISOString();
    const record: AttemptRecord = {
        schema: ATTEMPT_SCHEMA,
        id,
        task: { source: task.source, id: task.id, title: task.title },
        stage: stage.id,
        attempt: n,
        state: "pending",
        history: [{ state: "pending", at }],
        taken: { added: null, removed: null },
        workspace: {
            manager: "worktrunk",
            repository: repository.path,
            inferredFrom: repository.inferredFrom,
            branch,
            path,
        },
        session: {
            manager,
            profile: config.sessions.profile,
            id: null,
            group,
            title: naming.title,
            titleSource: naming.source,
            tool: config.sessions.tool,
            agentSessionId: null,
        },
        observed: null,
        cleanup: null,
        retained: null,
        agentArgs: plan.agentArgs,
        named: ctx.args.task !== undefined,
        advice: plan.advice,
        ...(dispatch !== null && { dispatch }),
        ...(dispatch === null &&
            !ctx.args.loop &&
            ctx.args.task === undefined && { outsideLoop: true }),
    };
    const tracker = ctx.io.trackers(config)[task.source];
    return {
        plan,
        state: ctx.io.state,
        dir: attemptDir(ctx.io.state, id),
        at,
        tracker,
        binary: config.sessions.binary,
        record,
        written: null,
    };
}

async function save(launching: Launching, record: AttemptRecord): Promise<Result<void>> {
    await writeRecord(launching.state, record);
    launching.record = record;
    launching.written = record;
    return { ok: true, value: undefined };
}

function moved(record: AttemptRecord, state: AttemptState, at: string): AttemptRecord {
    return { ...record, state, history: [...record.history, { state, at }] };
}

async function takeTask(launching: Launching): Promise<Result<void>> {
    const { record, tracker, at } = launching;
    const taken = await addTaken(tracker, record.task.id);
    return taken.ok
        ? save(launching, { ...record, taken: { ...record.taken, added: at } })
        : { ok: false, error: `taken: ${taken.error}` };
}

// The prompt is text beside the record, never in the workspace.
async function writePrompt(launching: Launching): Promise<Result<void>> {
    const { plan, dir, record } = launching;
    await mkdir(dir, { recursive: true });
    const kept = keptRecommendation(plan.received);
    if (kept !== null) {
        await writeJsonAtomic(receivedRecommendationPath(dir), receivedFile(kept));
    }
    const prompt = plan.stage.prompt({
        attempt: record,
        task: plan.task,
        resultPath: resultPath(dir),
        context: plan.context,
    });
    await writeFile(promptPath(dir), prompt);
    return { ok: true, value: undefined };
}

// The manager places the session itself; the record keeps the group it landed in.
async function createSession(launching: Launching): Promise<Result<void>> {
    const { plan, dir, record, at, binary } = launching;
    const session = record.session!; // set by begin()
    const created = await plan.sessions.create({
        path: record.workspace.path,
        title: session.title,
        project: basename(plan.repository.path),
        attempt: record.id,
        tool: session.tool,
        binary,
        args: record.agentArgs!, // set by begin()
        instruction: `Read ${promptPath(dir)} and follow it.`,
    });
    if (!created.ok) {
        return created;
    }
    return save(launching, {
        ...moved(record, "created", at),
        session: { ...session, id: created.value.id, group: created.value.group },
    });
}

async function startSession(launching: Launching): Promise<Result<void>> {
    const { plan, record, at } = launching;
    const started = await plan.sessions.start(record.session!.id!);
    return started.ok ? save(launching, moved(record, "started", at)) : started;
}
