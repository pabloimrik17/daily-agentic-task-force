// Ordered exclusions (work-selection, design D3): the first check that applies wins. Only tasks
// surviving the inexpensive checks need detail.

import { holdingAttempt, holdingReason, type HoldingAttempt } from "../attempts/open-attempt.ts";
import { taskKey, type AttemptRecord } from "../attempts/record.ts";
import type { AutonomousConfig, Scope } from "../config.ts";
import { NO_LOOP_LABEL, TAKEN_LABEL, TRIAGE_LABEL } from "../label-contract/contract.ts";
import { detect, isComplete } from "../label-contract/detect.ts";
import type { TrackerResult } from "../label-triage/trackers/tracker.ts";
import type { MergeVerdict } from "../merge/wait.ts";
import type { Forges } from "../pull-request/forges.ts";
import { forgeSupport } from "../stages/forge-support.ts";
import { STAGES } from "../stages/registry.ts";
import { isStageId, type RepositoryPrerequisites, type StageId } from "../stages/stage.ts";
import { inferRepository } from "../workspace/infer.ts";
import { excludedTask, scopeOf, type ExclusionVerdict } from "./excluded.ts";
import type { MergeLookup } from "./forge-failures.ts";
import type { HostChecks } from "./host-checks.ts";
import { acceptedScopes } from "./machine-scope.ts";
import { isSupported, nextStage } from "./stage.ts";
import type { LiveTaskLoop } from "../loop/task-loops.ts";
import type {
    Candidate,
    Excluded,
    Exclusion,
    SelectData,
    StageName,
    WorkReader,
    WorkTask,
} from "./types.ts";
import type { ReviewBotsCheck, WrapUpCheck } from "./wait.ts";

// `records` and `workspace` are given by the select step only: `launch` keeps its own checks for
// them, with their own reasons and order (design D5). A task loop's launch gives `records` for a
// closed task alone, so an attempt that still holds it keeps it from being finished.
interface CandidateDependencies {
    config: AutonomousConfig;
    details: WorkReader["details"]; // called once, for the tasks the listing alone does not exclude
    stage?: StageId; // supplied by `--stage`: the next stage's support is not checked
    full?: SlotsFull; // set only in a loop iteration; absent, no task is excluded for a slot
    records?: readonly AttemptRecord[]; // absent, no task is excluded for an open attempt
    workspace?: RepositoryChecks; // absent, no task is excluded for its repository
    // Set by `launch` alone, which has no `workspace`: whether the repository's forge is known and
    // supports the stage, asked before the stage's waits, which would read that forge.
    support?: (found: Candidate) => Promise<ExclusionVerdict | null>;
    // Set by the select step and a task loop's launch (design D7 of add-task-loop); a manual run's
    // launch, and so a supplied task outside a task loop, never waits for them.
    wait?: ReviewBotsCheck;
    wrapUp?: WrapUpCheck; // a task in wrap-up waiting for replies or for a person's review
    merge?: MergeLookup; // likewise: a ready-to-merge task merged by hand, or asked later
    // Set only by the select step, so launch never excludes for it (design D5 of add-task-loop).
    followed?: readonly LiveTaskLoop[];
    // Judges the task as if it lacked no-loop; absent, the label excludes.
    named?: boolean;
    hosts?: HostChecks; // absent, no other host is taken into account
    machineScope?: Scope; // launch omits this to check the repository before rejecting a scope
}

export interface RepositoryChecks {
    repositories: readonly string[];
    prerequisites: (stage: StageName, repository: string) => Promise<RepositoryPrerequisites>;
}

const HOLDS: RepositoryPrerequisites = { ok: true };

export const repositoryChecks = (
    repositories: readonly string[],
    forges: Forges,
): RepositoryChecks => {
    const checked = new Map<string, Promise<RepositoryPrerequisites>>();
    return {
        repositories,
        async prerequisites(stage, repository) {
            const key = JSON.stringify([stage, repository]);
            const known = checked.get(key) ?? checkRepository(stage, repository, forges);
            checked.set(key, known);
            return known;
        },
    };
};

// The forge first, as `launch` checks it, so both give a task the same reason. Remotes that Git cannot
// read are left to the stage's own prerequisites, so they hold back their task alone (design D13 of
// choose-forge-per-repository).
async function checkRepository(
    stage: StageName,
    repository: string,
    forges: Forges,
): Promise<RepositoryPrerequisites> {
    const found = isStageId(stage) ? STAGES.get(stage) : undefined;
    if (found === undefined) {
        return HOLDS;
    }
    const support = await forgeSupport(forges, found.id, repository);
    return support.ok || support.unreadable === true
        ? ((await found.repositoryPrerequisites?.(repository)) ?? HOLDS)
        : support;
}

export interface SlotsFull {
    grill: boolean;
    work: boolean;
    merge: boolean;
}

interface Selection {
    candidates: Candidate[];
    excluded: Excluded[];
    readyToClose: SelectData["readyToClose"];
    // Closed tasks whose merge could not be looked up, with why; absent: none. `select` says nothing
    // of them, and a task loop's `launch` must not take its task for finished.
    leftOut?: Excluded[];
}

type Check = (task: WorkTask, dependencies: CandidateDependencies) => ExclusionVerdict | null;

// Classification (spec work-selection): every group present, or autonomy deferred
// while the stage is grill-me. The detail names the groups that are missing or in conflict, so a
// task loop's stop line needs no second read (design D3 of add-task-loop).
const classification: Check = (task, { config }) => {
    const { groups } = detect(task, config.sources[task.source]);
    const lacking = Object.entries(groups)
        .filter(([, state]) => !isComplete(state))
        .map(([group]) => group);
    return lacking.length === 0 ? null : { reason: "classification", detail: lacking.join(", ") };
};

// The next stage's label, when the task has one, names the stage with no implementation (design
// D3 of add-task-loop).
function unsupported(task: WorkTask): ExclusionVerdict {
    const stage = nextStage(task.labels);
    return stage === null
        ? { reason: "unsupported-stage" }
        : { reason: "unsupported-stage", detail: stage };
}

// A task without a next stage cannot pass classification, but would count as unsupported.
const unsupportedStage: Check = (task, dependencies) => {
    const stage = nextStage(task.labels);
    const isStageSupported =
        dependencies.stage !== undefined || (stage !== null && isSupported(stage));
    return isStageSupported ? null : unsupported(task);
};

const when =
    (
        reason: Exclusion,
        isApplicable: (task: WorkTask, dependencies: CandidateDependencies) => boolean,
    ): Check =>
    (task, dependencies) =>
        isApplicable(task, dependencies) ? { reason } : null;

// A retained attempt keeps `taken`, so the open attempt comes first, or it would never be stuck.
const openAttempt: Check = (task, { records, hosts }) => {
    const attempt: HoldingAttempt | null =
        records === undefined ? null : holdingAttempt(records, task);
    return attempt === null
        ? (hosts?.openAttempt(task) ?? null)
        : { reason: "open-attempt", detail: holdingReason(attempt), attempt };
};

// Design D5 of add-task-loop: a task a live task loop follows is left to it, named by its pid.
const followed: Check = (task, dependencies) => {
    const key = taskKey(task.source, task.id);
    const loop = dependencies.followed?.find((live) => live.task === key);
    return loop === undefined ? null : { reason: "task-loop", detail: `pid ${loop.pid}` };
};

// The open blockers name what the task waits for (design D3 of add-task-loop).
const blocked: Check = (task) =>
    task.blockedBy.length > 0 ? { reason: "blocked", detail: task.blockedBy.join(", ") } : null;

const BEFORE_DETAIL: readonly Check[] = [
    classification,
    followed,
    openAttempt,
    when("taken", (task) => task.labels.includes(TAKEN_LABEL)),
    when("triage-me", (task) => task.labels.includes(TRIAGE_LABEL)),
    when("no-loop", (task, { named }) => named !== true && task.labels.includes(NO_LOOP_LABEL)),
    unsupportedStage,
    blocked,
];

function exclusionBeforeDetail(
    task: WorkTask,
    dependencies: CandidateDependencies,
): ExclusionVerdict | null {
    for (const check of BEFORE_DETAIL) {
        const found = check(task, dependencies);
        if (found !== null) {
            return found;
        }
    }
    return null;
}

function hasOpenChild(task: WorkTask): boolean {
    return task.children !== null && task.children.length > 0;
}

// A parent in `proposal` is split once it ever had a child, closed or not; a grill of a task
// whose children are all closed was reopened on purpose.
function isSplit(task: WorkTask): boolean {
    return (
        hasOpenChild(task) || (nextStage(task.labels) === "proposal" && (task.childCount ?? 0) > 0)
    );
}

// Null when the task has no next stage, which classification rules out.
function candidate(task: WorkTask): Candidate | null {
    const stage = nextStage(task.labels);
    if (stage === null) {
        return null;
    }
    const autonomy = task.labels.includes("AFK")
        ? "AFK"
        : task.labels.includes("HITL")
          ? "HITL"
          : null;
    return { task, scope: scopeOf(task), autonomy, stage };
}

// The slot kind of a stage (spec slot-limits): grill-me takes a grill slot, ready-to-merge a merge
// slot, any other a work slot.
function hasNoFreeSlot({ stage }: Candidate, { full }: CandidateDependencies): boolean {
    if (full === undefined) {
        return false;
    }
    return stage === "grill-me" ? full.grill : stage === "ready-to-merge" ? full.merge : full.work;
}

type Verdict = { found: Candidate } | (ExclusionVerdict & { readyToClose?: boolean });

// A repository that is not here may be on another host.
const notInferred = (
    { task, stage }: Candidate,
    reason: string,
    { hosts, config }: Pick<CandidateDependencies, "hosts" | "config">,
): ExclusionVerdict | null => {
    if (hosts?.repositorySomewhere({ task, stage }) === true) {
        return null;
    }
    const elsewhere = hosts?.maybeRepository({ task, stage }, config.hosts) ?? [];
    return { reason: "repository", detail: [reason, ...elsewhere].join("; ") };
};

// Repository after split (design D2): a Linear task's project is known only after details().
// A prerequisite that cannot be read is an error, not an exclusion (design D8), except from
// `support`, which gives an unreadable read as an exclusion that `launch` turns into its own wait.
async function repositoryExclusion(
    found: Candidate,
    { workspace, support, hosts, config }: CandidateDependencies,
): Promise<TrackerResult<ExclusionVerdict | null>> {
    const { task, stage } = found;
    if (workspace === undefined) {
        return { ok: true, value: (await support?.(found)) ?? null };
    }
    const inferred = inferRepository(task, workspace.repositories);
    if (!inferred.ok) {
        return { ok: true, value: notInferred(found, inferred.reason, { hosts, config }) };
    }
    if (hosts?.leaves({ task, stage }) === true) {
        return { ok: true, value: null };
    }
    const held = await workspace.prerequisites(stage, inferred.repository);
    if (held.ok) {
        return { ok: true, value: null };
    }
    return held.unreadable === true
        ? { ok: false, error: held.reason }
        : { ok: true, value: { reason: "repository-prerequisites", detail: held.reason } };
}

// Design D5: after split and the repository checks, so only a task that would otherwise be a
// candidate pays the GitHub reads. A task in wrap-up waits for them as in external review.
const WAITING_STAGES: ReadonlySet<StageName> = new Set(["external-review", "wrap-up"]);

async function reviewBotsWait(
    { task, stage }: Candidate,
    { wait }: CandidateDependencies,
): Promise<ExclusionVerdict | null> {
    return WAITING_STAGES.has(stage) && wait !== undefined ? wait(task, stage) : null;
}

// Design D7, D9: a ready-to-merge task merged by hand, then one asked later. A read that failed is
// an error, as the repository checks' are, unless the lookup says what sets the task aside.
async function mergeExclusion(
    { task, stage }: Pick<Candidate, "task" | "stage">,
    { merge }: CandidateDependencies,
): Promise<TrackerResult<ExclusionVerdict | null>> {
    if (stage !== "ready-to-merge" || merge === undefined) {
        return { ok: true, value: null };
    }
    const verdict = await merge(task);
    if (verdict.ok) {
        return { ok: true, value: mergeVerdict(verdict.value) };
    }
    return verdict.setAside === undefined ? verdict : { ok: true, value: verdict.setAside };
}

function mergeVerdict(verdict: MergeVerdict | null): ExclusionVerdict | null {
    if (verdict === null) {
        return null;
    }
    return verdict.kind === "merged"
        ? { reason: "merged", detail: verdict.detail, retry: verdict.retry }
        : { reason: "asked-later", until: verdict.until.toISOString() };
}

async function wrapUpExclusion(
    { task, stage }: Candidate,
    { wrapUp }: CandidateDependencies,
): Promise<ExclusionVerdict | null> {
    return stage === "wrap-up" && wrapUp !== undefined ? wrapUp(task) : null;
}

// Only a task that would otherwise be a candidate pays the reads.
async function stageWait(
    found: Candidate,
    dependencies: CandidateDependencies,
): Promise<TrackerResult<ExclusionVerdict | null>> {
    const person = await wrapUpExclusion(found, dependencies);
    if (person !== null) {
        return { ok: true, value: person };
    }
    const bots = await reviewBotsWait(found, dependencies);
    return bots === null ? mergeExclusion(found, dependencies) : { ok: true, value: bots };
}

// The open subtasks a split names, so a task loop's stop line needs no second read (design D3 of
// add-task-loop); a parent whose subtasks are all closed names none.
function splitVerdict(task: WorkTask): Verdict {
    if (!hasOpenChild(task)) {
        return { reason: "split", readyToClose: true };
    }
    const detail = task.children!.map((child) => `${task.source}:${child}`).join(", ");
    return { reason: "split", detail, readyToClose: false };
}

// The checks of the task's repository and earlier attempts, made on the host that holds them.
async function hostOrOwnChecks(
    found: Candidate,
    dependencies: CandidateDependencies,
): Promise<TrackerResult<ExclusionVerdict | null>> {
    const held = dependencies.hosts?.held(found) ?? null;
    if (held !== null) {
        return { ok: true, value: held.exclusion };
    }
    const repository = await repositoryExclusion(found, dependencies);
    return repository.ok && repository.value === null ? stageWait(found, dependencies) : repository;
}

async function afterDetail(
    task: WorkTask,
    dependencies: CandidateDependencies,
): Promise<TrackerResult<Verdict>> {
    if (isSplit(task)) {
        return { ok: true, value: splitVerdict(task) };
    }
    const found = candidate(task);
    if (found === null) {
        return { ok: true, value: unsupported(task) };
    }
    const checked = await hostOrOwnChecks(found, dependencies);
    if (!checked.ok) {
        return checked;
    }
    const excluded = checked.value ?? dependencies.hosts?.unplaced(found) ?? null;
    if (excluded !== null) {
        return { ok: true, value: excluded };
    }
    if (hasNoFreeSlot(found, dependencies)) {
        return { ok: true, value: { reason: "no-free-slot" } };
    }
    return {
        ok: true,
        value: isAccepted(found, dependencies) ? { found } : { reason: "scope-not-accepted" },
    };
}

// Check scope last so it never masks another exclusion.
function isAccepted({ scope }: Candidate, { machineScope, hosts }: CandidateDependencies): boolean {
    const scopesOf = hosts?.scopes ?? acceptedScopes;
    return machineScope === undefined || scopesOf(machineScope).includes(scope);
}

// What the listing alone says of an open task: excluded, or in need of its detail. A task that needs
// it although no-loop excludes it keeps that exclusion, which stands unless it was merged by hand.
type Listed =
    | { needsDetail: false; excluded: ExclusionVerdict }
    | { needsDetail: true; excluded: ExclusionVerdict | null };

function judgeListing(task: WorkTask, dependencies: CandidateDependencies): Listed {
    const excluded = exclusionBeforeDetail(task, dependencies);
    return excluded === null || canBeMerged(task, excluded, dependencies)
        ? { needsDetail: true, excluded }
        : { needsDetail: false, excluded };
}

// A no-loop task in ready-to-merge that nothing else excludes is judged as if named. A launch sets
// `merge` only when named (a task loop always names its task), and a named task is never excluded as
// no-loop, so a launch pays no read for this.
function canBeMerged(
    task: WorkTask,
    excluded: ExclusionVerdict,
    dependencies: CandidateDependencies,
): boolean {
    return (
        excluded.reason === "no-loop" &&
        dependencies.merge !== undefined &&
        nextStage(task.labels) === "ready-to-merge" &&
        exclusionBeforeDetail(task, { ...dependencies, named: true }) === null
    );
}

async function judgeDetailed(
    detailed: WorkTask,
    excluded: ExclusionVerdict | null,
    dependencies: CandidateDependencies,
): Promise<TrackerResult<Verdict>> {
    const verdict = await afterDetail(detailed, dependencies);
    if (!verdict.ok || excluded === null) {
        return verdict;
    }
    const isMerged = "reason" in verdict.value && verdict.value.reason === "merged";
    return isMerged ? verdict : { ok: true, value: excluded };
}

function file(selection: Selection, task: WorkTask, verdict: Verdict): void {
    if ("found" in verdict) {
        selection.candidates.push(verdict.found);
        return;
    }
    if (task.closed && verdict.reason !== "merged") {
        (selection.leftOut ??= []).push(excludedTask(task, verdict));
        return;
    }
    if (verdict.readyToClose === true) {
        selection.readyToClose.push({ source: task.source, id: task.id, title: task.title });
    }
    selection.excluded.push(excludedTask(task, verdict));
}

// The host that holds a task makes its lookup, so there is no failed one to tell here.
const mergedThere = ({
    exclusion,
}: {
    exclusion: ExclusionVerdict | null;
}): ExclusionVerdict | null => (exclusion?.reason === "merged" ? exclusion : null);

// A closed task is listed only while it carries `ready-to-merge`: only the merged-by-hand rule looks
// at it, so a finish whose label removal failed after the close is tried again. Any other verdict
// leaves it out, as a closed task always was. So does an attempt that still holds the task, as it
// excludes an open one: its session's repeated answer finishes the task, and reconcile removes the
// workspace the session runs in. A task a live task loop follows is left to it, which finishes the
// merge by hand itself (design D5 of add-task-loop). A lookup that failed is told to `file`, which
// keeps it out of the exclusions.
async function judgeClosed(
    task: WorkTask,
    dependencies: CandidateDependencies,
): Promise<TrackerResult<Verdict | null>> {
    if (openAttempt(task, dependencies) !== null || followed(task, dependencies) !== null) {
        return { ok: true, value: null };
    }
    const unit = { task, stage: "ready-to-merge" } as const;
    const held = dependencies.hosts?.held(unit) ?? null;
    if (held !== null) {
        return { ok: true, value: mergedThere(held) };
    }
    const verdict = await mergeExclusion(unit, dependencies);
    if (!verdict.ok) {
        return verdict;
    }
    return { ok: true, value: verdict.value?.reason === "asked-later" ? null : verdict.value };
}

// The detailed task of each task given; no task makes no call.
async function readDetails(
    tasks: readonly WorkTask[],
    { details }: CandidateDependencies,
): Promise<TrackerResult<Map<WorkTask, WorkTask>>> {
    if (tasks.length === 0) {
        return { ok: true, value: new Map() };
    }
    const read = await details(tasks);
    return read.ok
        ? { ok: true, value: new Map(tasks.map((task, index) => [task, read.value[index]!])) }
        : read;
}

// Two passes (design D3): the checks on the listing alone, then the verdicts with the details read
// in one call. Every detail is read before the first merge by hand is finished, so a failed read
// leaves nothing written.
export async function selectCandidates(
    tasks: readonly WorkTask[],
    dependencies: CandidateDependencies,
): Promise<TrackerResult<Selection>> {
    const judged = tasks.map((task) => ({
        task,
        listed: task.closed ? null : judgeListing(task, dependencies),
    }));
    const needed = judged.filter(({ listed }) => listed?.needsDetail === true);
    const read = await readDetails(
        needed.map(({ task }) => task),
        dependencies,
    );
    if (!read.ok) {
        return read;
    }
    const verdictOf = async (
        task: WorkTask,
        listed: Listed | null,
    ): Promise<TrackerResult<Verdict | null>> => {
        if (listed === null) {
            return judgeClosed(task, dependencies);
        }
        return listed.needsDetail
            ? judgeDetailed(read.value.get(task)!, listed.excluded, dependencies)
            : { ok: true, value: listed.excluded };
    };
    const selection: Selection = { candidates: [], excluded: [], readyToClose: [] };
    for (const { task, listed } of judged) {
        const verdict = await verdictOf(task, listed);
        if (!verdict.ok) {
            return verdict;
        }
        if (verdict.value !== null) {
            file(selection, task, verdict.value);
        }
    }
    return { ok: true, value: selection };
}
