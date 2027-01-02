import { homedir } from "node:os";

import {
    answeringSteps,
    applyAnswers,
    renderAnswersJson,
    renderAnswersText,
    unconfiguredAnswers,
} from "./answer-mode.ts";
import { parseArgs, USAGE, type MappingAnswer, type RunArgs } from "./args.ts";
import {
    DISCARD_SCHEMA,
    discardAttempt,
    renderDiscardJson,
    renderDiscardText,
    unconfiguredDiscard,
    withDefaults,
    type DiscardReport,
    type ToldDiscard,
} from "./attempts/discard.ts";
import { launchStep } from "./attempts/launch.ts";
import { atOnce, withLock, type Acquire } from "./attempts/lock.ts";
import { lockWhenFree, type LockWaitOptions } from "./attempts/lock-wait.ts";
import { reconcileStep } from "./attempts/reconcile.ts";
import type { AttemptId, TaskRef } from "./attempts/record.ts";
import { resolveStateDir } from "./attempts/state.ts";
import { PRINT_TIMEOUT_MS } from "./claude-print.ts";
import { beadsPullStep, doesPullBeads } from "./beads-pull/step.ts";
import { notingTrackers, type Reader } from "./beads-push/noting-trackers.ts";
import { pushLine, pushUnpushed, type UnpushedPush } from "./beads-push/push.ts";
import { capacityStep } from "./capacity/step.ts";
import { runClose } from "./close/close.ts";
import {
    renderCloseJson,
    renderCloseText,
    unconfiguredClose,
    type CloseRequest,
} from "./close/report.ts";
import { loadConfig, type ConfigLoad } from "./config.ts";
import { cliContext } from "./context/cli.ts";
import type { ContextReaderFactory } from "./context/types.ts";
import { pushOwed, renderHosted, type Asking, type HostedReport } from "./dispatch/ask-for.ts";
import { discardOnHost } from "./dispatch/discard.ts";
import { answeringOnHost, transitionOnHost } from "./dispatch/transition.ts";
import { askHosts, listedOthers, ownLabels } from "./dispatch/iteration-hosts.ts";
import { dispatchStep, doesDispatch } from "./dispatch/step.ts";
import { CLI_TIMEOUT_MS, execCommand, WATCHDOG_GRACE_MS, type Exec } from "./exec.ts";
import {
    bootstrapLabels,
    renderBootstrapJson,
    renderBootstrapText,
    unconfiguredBootstrap,
} from "./label-contract/bootstrap.ts";
import { answerHostRequest } from "./hosts/answer.ts";
import { askHost } from "./hosts/ask.ts";
import { ownComputer } from "./hosts/computer.ts";
import type { HostContract } from "./hosts/contract.ts";
import { readHostStatus } from "./hosts/host-status.ts";
import { hostRunner } from "./hosts/inventory.ts";
import { rexHostContract } from "./hosts/rex.ts";
import { claudeJudgement, type JudgementExec } from "./label-triage/judgement.ts";
import {
    renderTriageQuestionsJson,
    renderTriageQuestionsSkipped,
    renderTriageQuestionsText,
    runTriageQuestions,
    unconfiguredTriageQuestions,
} from "./label-triage/questions-mode.ts";
import { LABEL_TRIAGE } from "./label-triage/question-id.ts";
import { labelTriageStep } from "./label-triage/step.ts";
import {
    renderTriagePushJson,
    renderTriagePushText,
    runTriagePush,
} from "./label-triage/triage-push.ts";
import { recordUnpushedAnswers } from "./label-triage/unpushed.ts";
import { runLog } from "./logbook/logbook.ts";
import { renderLogJson, renderLogText, unconfiguredLog } from "./logbook/report.ts";
import {
    cliBeadsSync,
    type BeadsSync,
    type BeadsSyncFactory,
} from "./label-triage/trackers/beads-sync.ts";
import { cliTrackers } from "./label-triage/trackers/cli.ts";
import type { TrackerFactory } from "./label-triage/trackers/tracker.ts";
import {
    ownMarketplace,
    rememberedHosts,
    rememberingAsk,
    type HostMemory,
    type LoopHosts,
} from "./loop/host-inventory.ts";
import { intervalMs, updateCheckMinutes } from "./loop/interval.ts";
import { loopFlags } from "./loop/loop-args.ts";
import { runLoop, type LoopIo, type LoopUpdate } from "./loop/loop.ts";
import { launchedLine } from "./loop/notices.ts";
import { ownPush } from "./loop/own-beads-push.ts";
import { restartLoop, type RestartIo } from "./loop/restart.ts";
import { sleep, stopOnSignals, type Wait } from "./loop/signals.ts";
import { observeSteps } from "./loop/step-observer.ts";
import { stopLoop } from "./loop/stop.ts";
import { taskLoopEnd, taskLoopWaitMs, type TaskLoopMemory } from "./loop/task-loop-end.ts";
import { loopDir, taskLoopDir } from "./loop/task-loops.ts";
import { localeFromEnv, timeFormatter } from "./loop/time.ts";
import { waitForNotices } from "./loop/wait-notices.ts";
import { runPersist } from "./persist/persist.ts";
import { runPublish } from "./publish/publish.ts";
import { renderPublishJson, renderPublishText, unconfiguredPublish } from "./publish/report.ts";
import { updateWalkthrough } from "./publish/walkthrough.ts";
import { renderPersistJson, renderPersistText, unconfiguredPersist } from "./persist/report.ts";
import { runQaComment } from "./qa-comment/mode.ts";
import {
    renderQaCommentJson,
    renderQaCommentText,
    unconfiguredQaComment,
} from "./qa-comment/report.ts";
import { ghPullRequests } from "./pull-request/github.ts";
import { runPullRequest } from "./pull-request/mode.ts";
import type { PullRequestsFactory } from "./pull-request/port.ts";
import {
    renderPullRequestJson,
    renderPullRequestText,
    unconfiguredPullRequest,
} from "./pull-request/report.ts";
import { execOpenUsage, openUsageSource } from "./quota-gate/openusage.ts";
import type { QuotaSource } from "./quota-gate/source.ts";
import { quotaGateStep } from "./quota-gate/step.ts";
import {
    buildReport,
    exitCodeFor,
    renderJson,
    renderText,
    runUpdate,
    USAGE_EXIT_CODE,
    type RunReport,
} from "./report.ts";
import { runSteps, type RunContext, type Step, type StepResult } from "./runner.ts";
import { claudeSelection } from "./select/compare.ts";
import { cliWork } from "./select/readers/cli.ts";
import { hostChanges, untold } from "./select/host-changes.ts";
import { selectStep } from "./select/step.ts";
import type { SelectData, SelectionExec, WorkReaderFactory } from "./select/types.ts";
import type { SessionResolverFactory } from "./sessions/manager.ts";
import { ADVICE_TIMEOUT_MS } from "./sessions/advice.ts";
import { NAMING_TIMEOUT_MS } from "./sessions/naming.ts";
import { sharedSessionResolver } from "./sessions/registry.ts";
import { localTeammatesIo } from "./stages/implement/codex-teammates.ts";
import {
    applyStateMappings,
    renderStateMappingsJson,
    renderStateMappingsText,
    unconfiguredStateMappings,
} from "./state-mapping/mode.ts";
import { transitionHandler } from "./transition/answer.ts";
import {
    renderReturnJson,
    renderReturnText,
    runReturn,
    unconfiguredReturn,
} from "./transition/return.ts";
import {
    renderTransitionJson,
    renderTransitionText,
    runTransition,
    unconfiguredTransition,
} from "./transition/mode.ts";
import {
    checkForUpdate,
    offCheck,
    rootHeldLine,
    skippedCheck,
    withRootHolds,
} from "./update/check.ts";
import { OWN_COPY_DIR, readOrphanedAt, readRunningVersion } from "./update/copy.ts";
import { renderUpdateJson, renderUpdateText } from "./update/report.ts";
import type { UpdateCheck, UpdateCheckOptions } from "./update/types.ts";
import type { WorkspaceManagerFactory } from "./workspace/manager.ts";
import { worktrunkWorkspace } from "./workspace/worktrunk.ts";

const STEPS: readonly Step[] = [
    reconcileStep,
    capacityStep,
    quotaGateStep,
    beadsPullStep,
    selectStep,
    dispatchStep,
    launchStep,
    labelTriageStep,
];

// Spec stage-sessions, "Supplied task": with --task, triage and selection are
// skipped and launch takes the supplied task.
const SUPPLIED_TASK_STEPS: ReadonlySet<string> = new Set([
    "reconcile",
    "capacity",
    "quota-gate",
    "beads-pull",
    "launch",
]);

export interface MainDeps {
    now: () => Date;
    env: Record<string, string | undefined>;
    quota: QuotaSource;
    login: Exec;
    trackers: TrackerFactory;
    beadsSync?: BeadsSyncFactory; // absent, nothing is pulled or pushed
    judgement: JudgementExec;
    chezmoi: Exec;
    work: WorkReaderFactory;
    selection: SelectionExec;
    sessions: SessionResolverFactory; // the selected manager for launch, the record's for the rest
    workspace: WorkspaceManagerFactory;
    naming: Exec;
    advice: Exec; // claude, bounded to the advice time limit
    pullRequests: PullRequestsFactory;
    context: ContextReaderFactory;
    openspec: Exec;
    // `openspec` finds its root from its working directory and has no flag to name another.
    openspecIn: (directory: string) => Exec;
    git: Exec; // run with `-C <directory>`
    // Omit in tests to avoid probing the host's PATH and local model caches.
    openusage?: Exec;
    plannotatorIn: (directory: string) => Exec; // `plannotator` reads git from its working directory
    stdout: (text: string) => void;
    stderr: (text: string) => void;
    wait: Wait; // the loop's interval and the polls of --notices and --stop-loop
    stopSignal: () => AbortSignal; // the loop's stop request
    signalLoop: (pid: number) => void; // the one SIGTERM of --stop-loop and --restart-loop; throws like process.kill
    claude: Exec; // the update check's `claude plugin` calls, with their output kept on a non-zero exit
    // The same calls with their own timeout, for the deadline of --update-check, of a run by hand
    // that waited for the run lock and of a push that follows a command on another host; absent,
    // `claude`, `judgement` and `selection`.
    claudeWithin?: (timeoutMs: number) => Exec;
    judgementWithin?: (timeoutMs: number) => JudgementExec;
    selectionWithin?: (timeoutMs: number) => SelectionExec;
    copyDir: string; // the plugin directory of the copy that runs
    sh?: Exec; // reads the loop's own computer for the host inventory; absent, it is not known
    hostContract?: HostContract; // the host inventory's calls on the listed hosts; absent, the loop makes no inventory
    steps?: readonly Step[];
}

// Design D5: the whole --update-check mode ends within 9 minutes of its start, inside the Bash
// tool's 10-minute limit with a minute to spare, and starts `claude plugin update` only with 30 s
// left. A run by hand that waited for the run lock has the same deadline (spec stage-sessions,
// "Time limit of a run started by hand that waited").
const DEADLINE_MS = 9 * 60_000;
const INSTALL_MIN_MS = 30_000;

const deadlineFrom = (start: Date) => new Date(start.getTime() + DEADLINE_MS);

// Without --apply, --loop is one dry iteration: a run with the limits enforced.
const isLooping = (args: RunArgs) => args.loop && args.apply;

// The machine that sent a request asks for the push itself, and a loop's process does not end: in
// both, the record stays for the loop that dispatched the work.
const doesPushAtEnd = (args: RunArgs): boolean =>
    args.hostRequest === undefined && !isLooping(args);

// A `sync` of null is Beads not enabled, or no sync wired.
const beadsSource = (
    dependencies: MainDeps,
    options?: Parameters<BeadsSyncFactory>[1],
): { ok: true; sync: BeadsSync | null } | { ok: false; error: string } => {
    const load = loadConfig(dependencies.env);
    if (!load.ok) {
        return { ok: false, error: load.error };
    }
    const { beads } = load.config.sources;
    return {
        ok: true,
        sync: beads.enabled ? (dependencies.beadsSync?.(beads, options) ?? null) : null,
    };
};

const pushBy = async (deadline: number, dependencies: MainDeps): Promise<UnpushedPush> => {
    const left = (): number => deadline - dependencies.now().getTime();
    // bd can exit 0 on its time limit, and a push cut short must not clear the record.
    const beads = beadsSource(dependencies, { failOnLateExit: true });
    return beads.ok
        ? await pushUnpushed(resolveStateDir(dependencies.env), beads.sync, left, dependencies.now)
        : { outcome: "failed", reason: beads.error };
};

const pushWritten = async (startedAt: Date, dependencies: MainDeps): Promise<UnpushedPush> => {
    const deadline = deadlineFrom(startedAt).getTime() - WATCHDOG_GRACE_MS;
    try {
        return await pushBy(deadline, dependencies);
    } catch (error) {
        return { outcome: "failed", reason: Error.isError(error) ? error.message : String(error) };
    }
};

// After the report, which a command stopped during the push has then already given. It changes no
// exit code: what the command wrote stands.
const pushAtEnd = async (
    startedAt: Date,
    dependencies: MainDeps,
    reader: Reader,
): Promise<void> => {
    const line = pushLine(await pushWritten(startedAt, dependencies), reader);
    if (line !== null) {
        dependencies.stderr(line);
    }
};

const exitCodeOf = async (args: RunArgs, dependencies: MainDeps): Promise<number> => {
    const steps = dependencies.steps ?? STEPS;
    try {
        return await dispatch(args, steps, dependencies);
    } catch (error) {
        dependencies.stderr(
            `autonomous run failed: ${Error.isError(error) ? error.message : String(error)}`,
        );
        return USAGE_EXIT_CODE;
    }
};

export async function main(argv: readonly string[], given: MainDeps): Promise<number> {
    const parsed = parseArgs(argv);
    if (!parsed.ok) {
        given.stderr(`${parsed.error}\n${USAGE}`);
        return USAGE_EXIT_CODE;
    }

    const startedAt = given.now();
    const { trackers, wrote, reader } = notingTrackers(
        given.trackers,
        resolveStateDir(given.env),
        given.now,
    );
    const dependencies = { ...given, trackers };
    const code = await exitCodeOf(parsed.args, dependencies);
    if (wrote() && doesPushAtEnd(parsed.args)) {
        await pushAtEnd(startedAt, dependencies, reader());
    }
    return code;
}

async function dispatch(
    args: RunArgs,
    steps: readonly Step[],
    dependencies: MainDeps,
): Promise<number> {
    if (args.bootstrapLabels) {
        return runBootstrap(args, dependencies);
    }
    if (args.triageQuestions) {
        return runTriageQuestionsMode(args, dependencies);
    }
    if (args.triagePush === true) {
        return runTriagePushMode(args, dependencies);
    }
    if (args.transition !== undefined) {
        return runTransitionMode(args.transition, args, dependencies);
    }
    if (args.persist !== undefined) {
        return runPersistMode(args.persist, args, dependencies);
    }
    if (args.pullRequest !== undefined) {
        return runPullRequestMode(args.pullRequest, args, dependencies);
    }
    if (args.log !== undefined) {
        return runLogMode(args.log, args, dependencies);
    }
    if (args.publish !== undefined) {
        return runPublishMode(args.publish, args, dependencies);
    }
    return dispatchRest(args, steps, dependencies);
}

async function dispatchRest(
    args: RunArgs,
    steps: readonly Step[],
    dependencies: MainDeps,
): Promise<number> {
    if (args.stateMappings !== undefined) {
        return runStateMappingMode(args.stateMappings, args, dependencies);
    }
    if (args.qaComment !== undefined) {
        return runQaCommentMode(args.qaComment, args, dependencies);
    }
    if (args.return !== undefined) {
        return runReturnMode(args.return, args, dependencies);
    }
    const close = closeRequest(args);
    if (close !== null) {
        return runCloseMode(close, args, dependencies);
    }
    if (args.answers.length > 0) {
        return runAnswers(args, steps, dependencies);
    }
    if (args.discard !== undefined) {
        return runDiscard(args, dependencies);
    }
    if (args.updateCheck) {
        return runUpdateCheckMode(args, dependencies);
    }
    return dispatchHost(args, steps, dependencies);
}

// The modes the loop of another machine runs here.
async function dispatchHost(
    args: RunArgs,
    steps: readonly Step[],
    dependencies: MainDeps,
): Promise<number> {
    if (args.hostStatus === true) {
        return runHostStatusMode(dependencies);
    }
    if (args.hostRequest !== undefined) {
        return runHostRequestMode(args.hostRequest, args, dependencies);
    }
    return dispatchLoop(args, steps, dependencies);
}

async function dispatchLoop(
    args: RunArgs,
    steps: readonly Step[],
    dependencies: MainDeps,
): Promise<number> {
    if (args.notices !== undefined) {
        return runNoticesMode(args.notices, args.task, dependencies);
    }
    if (args.stopLoop) {
        return runStopLoopMode(args.task, dependencies);
    }
    if (args.restartLoop) {
        return runRestartLoopMode(args, dependencies);
    }
    if (isLooping(args)) {
        return runLoopMode(args, steps, dependencies);
    }
    return runPipeline(args, steps, dependencies);
}

type RunLimit = NonNullable<RunContext["limit"]>;

// Spec stage-sessions, "The wait for the run lock": iterations, runs by hand and discards.
const RUN_LOCK_WAIT_MS = 5 * 60_000;

const BY_HAND = "a run started by hand";
const UPDATE_CHECK = "an update check";

type RunLockWait = Omit<LockWaitOptions, "limitMs"> & { limitMs?: number };

const waiting =
    (dependencies: MainDeps, options: RunLockWait): Acquire =>
    async (state) =>
        lockWhenFree(state, dependencies, { limitMs: RUN_LOCK_WAIT_MS, ...options });

// How a check takes the run lock, at once unless told otherwise, and reaches `claude`: the
// --update-check mode waits for the lock, and it and a run by hand that waited bound the calls by
// their deadline.
interface CheckBounds {
    acquire?: Acquire;
    claude: Exec;
    timeToInstall?: () => boolean;
}

// Spec update-check, "The cadence setting": 0 turns every check off. Design D5: a check with
// --apply installs, so it holds the run lock, unless its caller already holds it. An off or
// refused check still reports the pending holds of its root (design D8).
async function updateCheck(
    dependencies: MainDeps,
    options: UpdateCheckOptions,
    isRunLockHeld = false,
    refused = async (error: string) => skippedCheck(dependencies.copyDir, error),
    within: CheckBounds = { claude: dependencies.claude },
): Promise<UpdateCheck> {
    const state = resolveStateDir(dependencies.env);
    if (updateCheckMinutes(loadConfig(dependencies.env)) === 0) {
        return withRootHolds(await offCheck(dependencies.copyDir), state, options);
    }
    const check = async () =>
        checkForUpdate(
            {
                claude: within.claude,
                timeToInstall: within.timeToInstall,
                copyDir: dependencies.copyDir,
                state,
            },
            options,
        );
    return !options.apply || isRunLockHeld
        ? check()
        : withLock(state, within.acquire ?? atOnce(UPDATE_CHECK), check, async ({ error }) =>
              withRootHolds(await refused(error), state, options),
          );
}

const APPLY_CHECK: UpdateCheckOptions = { apply: true, accept: [] };

const UPDATE_CHECK_LOCK_WAIT_MS = 8 * 60_000;

// Each call gets what is left before the deadline, at most `limitMs`; none starts after it.
function before<Request extends unknown[], Answer>(
    { deadline, now }: Pick<RunLimit, "deadline" | "now">,
    limitMs: number,
    within: (timeoutMs: number) => (...request: Request) => Promise<Answer>,
): (...request: Request) => Promise<Answer | { ok: false; error: string }> {
    return async (...request) => {
        const left = deadline.getTime() - now().getTime();
        return left <= 0
            ? Promise.resolve({ ok: false, error: "claude not run: the run's 9 minutes ran out" })
            : within(Math.min(left, limitMs))(...request);
    };
}

function checkBefore(
    dependencies: MainDeps,
    limit: Pick<RunLimit, "deadline" | "now">,
): CheckBounds {
    return {
        claude: before(
            limit,
            CLI_TIMEOUT_MS,
            (ms) => dependencies.claudeWithin?.(ms) ?? dependencies.claude,
        ),
        timeToInstall: () => limit.deadline.getTime() - limit.now().getTime() >= INSTALL_MIN_MS,
    };
}

// The model calls of label-triage and select. Those of the launch, the naming and the advice, are
// not bounded by the deadline (design A14 of bulk-detail-reads-and-run-lock-wait): they run while
// `launch` plans, before its one check of the time left (design D9).
function modelCalls(
    dependencies: MainDeps,
    limit: RunLimit | undefined,
): Pick<RunContext["io"], "judgement" | "selection"> {
    const { judgement, selection } = dependencies;
    if (limit === undefined) {
        return { judgement, selection };
    }
    return {
        judgement: before(
            limit,
            PRINT_TIMEOUT_MS,
            (ms) => dependencies.judgementWithin?.(ms) ?? judgement,
        ),
        selection: before(
            limit,
            PRINT_TIMEOUT_MS,
            (ms) => dependencies.selectionWithin?.(ms) ?? selection,
        ),
    };
}

// Spec update-check, "The update check mode": exits 0 whatever the check found. It waits for the
// run lock, so a check asked during an iteration still runs and carries the installed copy's hold,
// and it ends before the Bash tool's timeout.
async function runUpdateCheckMode(args: RunArgs, dependencies: MainDeps): Promise<number> {
    const options = { apply: args.apply, accept: args.acceptHold ?? [] };
    const check = await updateCheck(dependencies, options, false, undefined, {
        ...checkBefore(dependencies, {
            deadline: deadlineFrom(dependencies.now()),
            now: dependencies.now,
        }),
        acquire: waiting(dependencies, {
            heldAs: UPDATE_CHECK,
            limitMs: UPDATE_CHECK_LOCK_WAIT_MS,
        }),
    });
    dependencies.stdout(args.json ? renderUpdateJson(check) : renderUpdateText(check));
    return 0;
}

// Spec host-inventory, "The host status mode": one JSON object about this machine, exit 0 whatever
// it reports. It takes no run lock, runs no update check, reads no tracker and writes no state.
// A copy whose own version cannot be read has no object to print, so it fails like a crashed run.
async function runHostStatusMode(dependencies: MainDeps): Promise<number> {
    const version = await readRunningVersion(dependencies.copyDir);
    if (!version.ok) {
        dependencies.stderr(`host status: the plugin version could not be read: ${version.error}`);
        return USAGE_EXIT_CODE;
    }
    const status = await readHostStatus({
        version: version.value,
        login: dependencies.login,
        chezmoi: dependencies.chezmoi,
        quota: dependencies.quota,
        now: dependencies.now(),
    });
    dependencies.stdout(JSON.stringify(status));
    return 0;
}

// One JSON answer and exit 0, whatever the request or the host's state. An operation runs as a run
// with --apply would, and takes the run lock itself when it needs it.
async function runHostRequestMode(
    given: string,
    args: RunArgs,
    dependencies: MainDeps,
): Promise<number> {
    const load = loadConfig(dependencies.env);
    const applying = { ...args, apply: true };
    const answer = await answerHostRequest(given, {
        ctx: context(
            applying,
            dependencies.now(),
            load,
            resolveStateDir(dependencies.env),
            dependencies,
            undefined,
        ),
        now: dependencies.now,
        copyDir: dependencies.copyDir,
        openspecIn: dependencies.openspecIn,
    });
    dependencies.stdout(JSON.stringify(answer));
    return 0;
}

// Design D3: the start check runs in the pipeline mode only, in the run's lock section.
async function runPipeline(
    args: RunArgs,
    steps: readonly Step[],
    dependencies: MainDeps,
): Promise<number> {
    const { held, refused } = pipeline(args, tellLaunch(steps, dependencies), dependencies, true);
    const report = await withLock(
        resolveStateDir(dependencies.env),
        waiting(dependencies, { heldAs: BY_HAND }),
        async ({ waited }) => held(waited === true),
        ({ error }) => refused(error),
    );
    dependencies.stdout(args.json ? renderJson(report) : renderText(report, steps));
    return exitCodeFor(report.outcome);
}

// The report is printed once every step has ended, so a run cut during the triage would leave its
// launch untold. Only here: the loop's notices tell a launch.
function tellLaunch(steps: readonly Step[], dependencies: MainDeps): readonly Step[] {
    return steps.map((step) =>
        step.id === LABEL_TRIAGE
            ? {
                  ...step,
                  async run(ctx) {
                      const launched = launchedLine({ steps: [...ctx.results] });
                      if (launched !== null) {
                          dependencies.stderr(`${launched} · ${LABEL_TRIAGE} follows`);
                      }
                      return step.run(ctx);
                  },
              }
            : step,
    );
}

type AskedHosts = Pick<RunContext, "hosts" | "askHost" | "ownHosts" | "ownPush" | "keptChanges">;

interface AsksHosts {
    ask: (load: ConfigLoad, state: string) => Promise<AskedHosts>;
    ended: (asked: AskedHosts, results: readonly StepResult[]) => Promise<void>;
}

// One run from now on: its report once it holds the run lock, with a deadline when `limited`, and
// its report when it was refused.
interface Pipeline {
    held: (shouldLimit: boolean) => Promise<RunReport>;
    refused: (error: string) => RunReport;
}

// The steps run on the copy that runs whatever the check found; a failed check changes nothing.
// Their present is the time the lock was taken, and the report's start is the run's (spec
// stage-sessions, "The clock of a run that waited").
function pipeline(
    args: RunArgs,
    steps: readonly Step[],
    dependencies: MainDeps,
    wasUpdateChecked = false,
    others?: AsksHosts,
): Pipeline {
    const startedAt = dependencies.now();
    const load = loadConfig(dependencies.env);
    const defaulted = load.ok ? load.defaulted : [];
    const state = resolveStateDir(dependencies.env);
    const uncheckedUpdate = wasUpdateChecked ? { update: null } : {};
    return {
        held: async (limited) => {
            const lockedAt = dependencies.now();
            const limit = limited ? limitOf(startedAt, lockedAt, dependencies) : undefined;
            const bounds = limit && checkBefore(dependencies, limit);
            const check = wasUpdateChecked
                ? await updateCheck(
                      dependencies,
                      { apply: args.apply, accept: [] },
                      true,
                      undefined,
                      bounds,
                  )
                : null;
            const ctx = context(args, lockedAt, load, state, dependencies, limit);
            const asked = (await others?.ask(load, state)) ?? {};
            const run = await runSteps(stepsFor(steps, ctx), { ...ctx, ...asked });
            await others?.ended(asked, run.results);
            const report = buildReport(startedAt, run, args, defaulted);
            return check === null ? report : { ...report, update: runUpdate(check) };
        },
        refused: (error) => {
            const none = { results: [], questions: [], outcome: "not-evaluable" as const };
            return {
                ...buildReport(startedAt, none, args, defaulted),
                lock: { error },
                ...uncheckedUpdate,
            };
        },
    };
}

const limitOf = (startedAt: Date, lockedAt: Date, dependencies: MainDeps): RunLimit => ({
    deadline: deadlineFrom(startedAt),
    waitedMs: lockedAt.getTime() - startedAt.getTime(),
    now: dependencies.now,
});

// null when a stop ended the wait for the run lock (spec autonomous-loop, "A stop during the wait
// for the run lock"); the stop reaches nothing after it. An iteration that waited has no deadline.
async function iterationReport(
    { held, refused }: Pipeline,
    dependencies: MainDeps,
    wait: RunLockWait,
): Promise<RunReport | null> {
    return withLock<RunReport | null>(
        resolveStateDir(dependencies.env),
        waiting(dependencies, wait),
        async () => held(false),
        ({ error, stopped }) => (stopped === true ? null : refused(error)),
    );
}

// Design D5: a check that finds the run lock held did not run, and the loop tries again.
async function loopUpdateCheck(dependencies: MainDeps, heldAs: string): Promise<LoopUpdate> {
    return withLock<LoopUpdate>(
        resolveStateDir(dependencies.env),
        atOnce(heldAs),
        async () => ({ ran: true, check: await updateCheck(dependencies, APPLY_CHECK, true) }),
        ({ error }) => ({ ran: false, reason: error }),
    );
}

// Design D8: the held text of the holds the loop's own copy declares and this machine has not
// accepted, else null; a file read, as for an off check.
async function startHold(dependencies: MainDeps): Promise<string | null> {
    const own = await offCheck(dependencies.copyDir);
    const check = await withRootHolds(own, resolveStateDir(dependencies.env), {
        apply: false,
        accept: [],
    });
    return check.holds.length > 0 ? rootHeldLine(check) : null;
}

// Design D5: every iteration is a run with the limits enforced and no handoff, and no update
// check: the loop runs its own between iterations. Design D8: a copy with a pending hold runs no
// iteration, so a start whose update check timed out cannot pass it.
async function runLoopMode(
    args: RunArgs,
    steps: readonly Step[],
    dependencies: MainDeps,
): Promise<number> {
    const held = await startHold(dependencies);
    if (held !== null) {
        dependencies.stderr(held);
        dependencies.stderr("loop not started: run /autonomous:loop --apply to answer its hold");
        return exitCodeFor("not-evaluable");
    }
    const iterationArgs = { ...args, noHandoff: true };
    const heldAs = `the ${args.task === undefined ? "loop" : taskLoopName(args.task)}`;
    const version = await readRunningVersion(dependencies.copyDir);
    const running = version.ok ? version.value : null;
    const hosts = args.task === undefined ? loopHosts(dependencies) : undefined;
    const io: LoopIo = {
        state: resolveStateDir(dependencies.env),
        json: args.json,
        now: dependencies.now,
        wait: dependencies.wait,
        stopSignal: dependencies.stopSignal,
        iterate: async (observer, stop, onBusy, memory) =>
            iterationReport(
                pipeline(
                    iterationArgs,
                    observeSteps(steps, observer, dependencies.now),
                    dependencies,
                    false,
                    hosts && asksHosts(iterationArgs, hosts, memory, running, dependencies),
                ),
                dependencies,
                { heldAs, stop, onBusy },
            ),
        render: (report) => renderText(report, steps),
        intervalMs: () => intervalMs(args, loadConfig(dependencies.env)),
        formatTime: timeFormatter(localeFromEnv(dependencies.env)),
        stdout: dependencies.stdout,
        stderr: dependencies.stderr,
        args: loopFlags(args),
        root: dependencies.copyDir,
        version: running,
        updateMinutes: () => updateCheckMinutes(loadConfig(dependencies.env)),
        updateCheck: async () => loopUpdateCheck(dependencies, heldAs),
        orphanedAt: async () => readOrphanedAt(dependencies.copyDir),
    };
    return runLoop(
        args.task === undefined ? { ...io, hosts } : taskLoopIo(io, args.task, dependencies),
    );
}

const ownBeads = (dependencies: MainDeps): Parameters<typeof ownPush>[1] => ({
    source: () => beadsSource(dependencies, { failOnLateExit: true }),
    state: resolveStateDir(dependencies.env),
    now: dependencies.now,
});

// With no configuration no step runs, so no host is asked. With no other host listed, this machine owes
// none of them a push.
function asksHosts(
    args: RunArgs,
    { contract, runner, marketplace }: LoopHosts,
    memory: HostMemory,
    version: string | null,
    dependencies: MainDeps,
): AsksHosts {
    const asker = { contract, runner, marketplace, version, inventory: memory.hostInventory };
    return {
        async ask(load, state) {
            const { keptChanges, hostInventory } = memory;
            const ownHosts = ownLabels(load.ok ? load.config.hosts : [], hostInventory ?? []);
            const hosts = load.ok ? await askHosts(asker, load, args, state) : undefined;
            if (hosts === undefined || !load.ok) {
                return { keptChanges, ownHosts };
            }
            const hasOthers = listedOthers(load.config.hosts, ownHosts).length > 0;
            return {
                keptChanges,
                ownHosts,
                hosts: rememberedHosts(memory, hosts),
                askHost: rememberingAsk(memory, async (label, request) =>
                    askHost(asker, label, request),
                ),
                ownPush: ownPush(memory, ownBeads(dependencies), hasOthers),
            };
        },
        async ended({ hosts, keptChanges }, results) {
            const select = results.find(({ step }) => step === selectStep.id);
            memory.keptChanges = untold(
                await hostChanges(hosts, keptChanges),
                select?.data as SelectData | undefined,
            );
        },
    };
}

// Design D7 of add-host-inventory: the listed hosts are read at each inventory, and a
// configuration that does not load lists none, as the shipped default does. The marketplace is
// the one the update check follows.
function loopHosts(dependencies: MainDeps): LoopHosts | undefined {
    const { hostContract: contract, sh } = dependencies;
    if (contract === undefined) {
        return undefined;
    }
    return {
        listed: () => {
            const load = loadConfig(dependencies.env);
            return load.ok ? load.config.hosts : [];
        },
        marketplace: async () => ownMarketplace(dependencies.claude, dependencies.copyDir),
        runner: hostRunner(dependencies.env),
        contract,
        ...(sh !== undefined && { own: async () => ownComputer(sh) }),
    };
}

const taskLoopName = ({ source, id }: TaskRef) => `task loop of ${source}:${id}`;

// Design D1 of add-task-loop: a task loop is the loop's driver with the loop files in its own
// directory, its iterations against the shared state directory, the reason its task can no longer
// advance (D3, with D4's memory, one per process), a minute's wait after a held run lock (D6) and
// a holder named after its task.
function taskLoopIo(io: LoopIo, task: TaskRef, dependencies: MainDeps): LoopIo {
    const memory: TaskLoopMemory = { unreadable: false };
    return {
        ...io,
        state: taskLoopDir(resolveStateDir(dependencies.env), task),
        ended: (report) => taskLoopEnd(report, task, memory),
        waitAfter: (report) => taskLoopWaitMs(report, io.intervalMs()),
        holder: taskLoopName(task),
    };
}

// Design D8: reads only the loop's files, so it needs no configuration and takes no lock. With a
// task, the files of that task's task loop (design D2 of add-task-loop).
async function runNoticesMode(
    seen: number,
    task: TaskRef | undefined,
    dependencies: MainDeps,
): Promise<number> {
    return waitForNotices(seen, {
        state: loopDir(resolveStateDir(dependencies.env), task),
        now: dependencies.now,
        wait: dependencies.wait,
        stdout: dependencies.stdout,
    });
}

// Spec autonomous-loop, "Stopping the loop" (design D7): reads only the loop's files and
// signals its owner, so it needs no configuration and takes no lock. With a task, only that
// task's task loop is signalled (spec task-loop, "Stopping a task loop").
async function runStopLoopMode(task: TaskRef | undefined, dependencies: MainDeps): Promise<number> {
    return stopLoop({
        state: loopDir(resolveStateDir(dependencies.env), task),
        now: dependencies.now,
        wait: dependencies.wait,
        stdout: dependencies.stdout,
        stderr: dependencies.stderr,
        signal: dependencies.signalLoop,
    });
}

// Spec autonomous-loop, "Restarting the loop" (design D9): like --stop-loop it reads the loop's
// files and signals the owner; its update check holds the run lock. With a task, it restarts that
// task's task loop from its own directory and recorded arguments (design D8 of add-task-loop).
async function runRestartLoopMode(args: RunArgs, dependencies: MainDeps): Promise<number> {
    const { apply, force, json, grills, parallel, interval, sessionManager, task } = args;
    const state = resolveStateDir(dependencies.env);
    return restartLoop({
        state: loopDir(state, task),
        stateDir: state,
        now: dependencies.now,
        wait: dependencies.wait,
        stdout: dependencies.stdout,
        stderr: dependencies.stderr,
        signal: dependencies.signalLoop,
        given: { apply, force, json, grills, parallel, interval, sessionManager, task },
        ...restartChecks(dependencies),
    });
}

// Design D9: a check that found the run lock held, during an iteration, runs again once the
// loop has ended, so the start line names the installed copy.
function restartChecks(
    dependencies: MainDeps,
): Pick<RestartIo, "updateCheck" | "recheck" | "recheckDue"> {
    let isLockHeld = false;
    const refused = async (error: string) => {
        isLockHeld = true;
        return skippedCheck(dependencies.copyDir, error);
    };
    return {
        updateCheck: async () => updateCheck(dependencies, APPLY_CHECK, false, refused),
        recheck: async () =>
            isLockHeld ? updateCheck(dependencies, APPLY_CHECK) : Promise.resolve(null),
        recheckDue: () => isLockHeld,
    };
}

function stepsFor(steps: readonly Step[], ctx: RunContext): readonly Step[] {
    const kept = doesPullBeads(ctx) ? steps : steps.filter((step) => step.id !== beadsPullStep.id);
    if (ctx.args.task !== undefined) {
        return kept.filter((s) => SUPPLIED_TASK_STEPS.has(s.id));
    }
    return doesDispatch(ctx) ? kept : kept.filter((s) => s.id !== dispatchStep.id);
}

function context(
    args: RunArgs,
    now: Date,
    config: ConfigLoad,
    state: string,
    dependencies: MainDeps,
    limit: RunLimit | undefined,
): RunContext {
    return {
        args,
        now,
        limit,
        config,
        results: [],
        io: {
            quota: dependencies.quota,
            login: dependencies.login,
            trackers: dependencies.trackers,
            beadsSync: dependencies.beadsSync,
            ...modelCalls(dependencies, limit),
            chezmoi: dependencies.chezmoi,
            work: dependencies.work,
            sessions: dependencies.sessions,
            workspace: dependencies.workspace,
            naming: dependencies.naming,
            advice: dependencies.advice,
            context: dependencies.context,
            pullRequests: dependencies.pullRequests,
            openspec: dependencies.openspec,
            git: dependencies.git,
            state,
            home: dependencies.env.HOME ?? homedir(),
            ...(dependencies.openusage !== undefined && {
                teammates: localTeammatesIo(dependencies.openusage, dependencies.env),
            }),
        },
    };
}

// For a mode that runs no step; null once a load failure has been printed.
function modeConfig(
    args: RunArgs,
    dependencies: MainDeps,
    unconfigured: (path: string, error: string) => string,
): Extract<ConfigLoad, { ok: true }> | null {
    const load = loadConfig(dependencies.env);
    if (load.ok) {
        return load;
    }
    dependencies.stderr(load.error);
    if (args.json) {
        dependencies.stdout(unconfigured(load.path, load.error));
    }
    return null;
}

// Design D9: the bootstrap needs the configuration and the trackers but none of
// the step machinery, and it is not gated by quota.
async function runBootstrap(args: RunArgs, dependencies: MainDeps): Promise<number> {
    const load = modeConfig(args, dependencies, (path, error) =>
        renderBootstrapJson(unconfiguredBootstrap(path, error, dependencies.now())),
    );
    if (load === null) {
        return exitCodeFor("not-evaluable");
    }
    const { config } = load;
    const report = await bootstrapLabels(dependencies.trackers(config), config, dependencies.now());
    dependencies.stdout(args.json ? renderBootstrapJson(report) : renderBootstrapText(report));
    return exitCodeFor(report.outcome);
}

// Design D7: like the bootstrap it needs the configuration and the trackers; it reads no
// attempt and writes no task, so it takes no lock, and it asks for no quota. It starts a triage
// phase: it clears the record of unpushed answers and pulls Beads.
async function runTriageQuestionsMode(args: RunArgs, dependencies: MainDeps): Promise<number> {
    const startedAt = dependencies.now();
    const load = modeConfig(args, dependencies, (path, error) =>
        renderTriageQuestionsJson(unconfiguredTriageQuestions(path, error, startedAt)),
    );
    if (load === null) {
        return exitCodeFor("not-evaluable");
    }
    const { config } = load;
    const report = await runTriageQuestions(
        {
            config,
            trackers: dependencies.trackers(config),
            state: resolveStateDir(dependencies.env),
            beadsSync: dependencies.beadsSync?.(config.sources.beads),
            task: args.task,
        },
        startedAt,
    );
    for (const line of renderTriageQuestionsSkipped(report)) {
        dependencies.stderr(line);
    }
    dependencies.stdout(
        args.json ? renderTriageQuestionsJson(report) : renderTriageQuestionsText(report),
    );
    return exitCodeFor(report.outcome);
}

// Design D6: the triage push reads the record of unpushed answers first and the configuration
// only when there is something to push; it runs no step, takes no lock and asks for no quota.
// Beads not enabled, or no sync wired, leaves nothing to push to, as a database with no remote.
async function runTriagePushMode(args: RunArgs, dependencies: MainDeps): Promise<number> {
    const report = await runTriagePush(
        {
            state: resolveStateDir(dependencies.env),
            beads: () => beadsSource(dependencies),
            stderr: dependencies.stderr,
        },
        dependencies.now(),
    );
    dependencies.stdout(args.json ? renderTriagePushJson(report) : renderTriagePushText(report));
    return exitCodeFor(report.outcome === "failed" ? "not-evaluable" : "advance");
}

// Handoff design D3: answer mode, like the bootstrap, needs the configuration
// and the trackers but runs no step, no quota gate and no judgement.
async function runAnswers(
    args: RunArgs,
    steps: readonly Step[],
    dependencies: MainDeps,
): Promise<number> {
    const startedAt = dependencies.now();
    const load = modeConfig(args, dependencies, (path, error) =>
        renderAnswersJson(unconfiguredAnswers(path, error, startedAt)),
    );
    if (load === null) {
        return exitCodeFor("not-evaluable");
    }
    const { config } = load;
    const ctx = { config, trackers: dependencies.trackers(config) };
    const tools = {
        git: dependencies.git,
        openspecIn: dependencies.openspecIn,
        pullRequests: dependencies.pullRequests,
        bots: config.review.external.bots,
    };
    const state = resolveStateDir(dependencies.env);
    const handlers = [
        ...answeringSteps(steps),
        answeringOnHost(transitionHandler(state, tools), asking(dependencies, startedAt)),
    ];
    const report = await applyAnswers(handlers, args.answers, ctx, startedAt);
    await recordUnpushedAnswers(report.answers, state, dependencies.now(), dependencies.stderr);
    dependencies.stdout(args.json ? renderAnswersJson(report) : renderAnswersText(report));
    return exitCodeFor(report.outcome);
}

// Like answer mode it runs no step and rewrites only the configuration file, never an attempt,
// so it takes no run lock.
async function runStateMappingMode(
    answers: readonly MappingAnswer[],
    args: RunArgs,
    dependencies: MainDeps,
): Promise<number> {
    const startedAt = dependencies.now();
    const load = modeConfig(args, dependencies, (path, error) =>
        renderStateMappingsJson(unconfiguredStateMappings(path, error, startedAt)),
    );
    if (load === null) {
        return exitCodeFor("not-evaluable");
    }
    const { config, path } = load;
    const mappingDependencies = {
        config,
        trackers: dependencies.trackers(config),
        path,
        home: dependencies.env.HOME ?? homedir(),
    };
    const report = await applyStateMappings(answers, mappingDependencies, startedAt);
    dependencies.stdout(
        args.json ? renderStateMappingsJson(report) : renderStateMappingsText(report),
    );
    return exitCodeFor(report.outcome);
}

// Like answer mode, transition mode runs no step and takes no run lock: it and its answer only
// read the attempts, to find a grill-me attempt still waiting for its persistence receipt.
async function runTransitionMode(
    ref: TaskRef,
    args: RunArgs,
    dependencies: MainDeps,
): Promise<number> {
    const startedAt = dependencies.now();
    const load = modeConfig(args, dependencies, (path, error) =>
        renderTransitionJson(unconfiguredTransition(path, error, startedAt)),
    );
    if (load === null) {
        return exitCodeFor("not-evaluable");
    }
    const { config } = load;
    const transitionDependencies = {
        config,
        trackers: dependencies.trackers(config),
        state: resolveStateDir(dependencies.env),
        git: dependencies.git,
        openspecIn: dependencies.openspecIn,
        pullRequests: dependencies.pullRequests,
        bots: config.review.external.bots,
    };
    const asked = asking(dependencies, startedAt);
    const hosted = await transitionOnHost(ref, args.from, asked, startedAt);
    if (hosted !== null) {
        const told = await pushOwed(hosted, asked);
        return printHosted(told, args, dependencies, renderTransitionText);
    }
    const report = await runTransition(ref, transitionDependencies, startedAt, args.from);
    dependencies.stdout(args.json ? renderTransitionJson(report) : renderTransitionText(report));
    return exitCodeFor(report.outcome);
}

// Persist mode runs no step and takes no run lock. It writes a new file beside the
// attempt record, never the record, and a periodic run holding the lock must not fail the
// session of the human waiting on it.
async function runPersistMode(
    attempt: AttemptId,
    args: RunArgs,
    dependencies: MainDeps,
): Promise<number> {
    const startedAt = dependencies.now();
    const load = modeConfig(args, dependencies, (path, error) =>
        renderPersistJson(unconfiguredPersist(attempt, path, error, startedAt)),
    );
    if (load === null) {
        return exitCodeFor("not-evaluable");
    }
    const { config } = load;
    const persistDependencies = {
        config,
        trackers: dependencies.trackers(config),
        state: resolveStateDir(dependencies.env),
    };
    const report = await runPersist(attempt, persistDependencies, startedAt);
    dependencies.stdout(args.json ? renderPersistJson(report) : renderPersistText(report));
    return exitCodeFor(report.outcome);
}

// No run lock: the only state it writes is the cover beside the attempt record.
async function runPullRequestMode(
    attempt: AttemptId,
    args: RunArgs,
    dependencies: MainDeps,
): Promise<number> {
    const startedAt = dependencies.now();
    const load = modeConfig(args, dependencies, (path, error) =>
        renderPullRequestJson(unconfiguredPullRequest(attempt, path, error, startedAt)),
    );
    if (load === null) {
        return exitCodeFor("not-evaluable");
    }
    const { config } = load;
    const pullRequestDependencies = {
        config,
        state: resolveStateDir(dependencies.env),
        work: dependencies.work(config),
        pullRequests: dependencies.pullRequests,
    };
    const report = await runPullRequest(attempt, args.title, pullRequestDependencies, startedAt);
    dependencies.stdout(args.json ? renderPullRequestJson(report) : renderPullRequestText(report));
    return exitCodeFor(report.outcome);
}

// No run lock: it writes only the entry and its receipt beside the attempt record, never the
// record.
async function runLogMode(
    attempt: AttemptId,
    args: RunArgs,
    dependencies: MainDeps,
): Promise<number> {
    const startedAt = dependencies.now();
    const load = modeConfig(args, dependencies, (path, error) =>
        renderLogJson(unconfiguredLog(attempt, path, error, startedAt)),
    );
    if (load === null) {
        return exitCodeFor("not-evaluable");
    }
    const { config } = load;
    const logDependencies = {
        config,
        state: resolveStateDir(dependencies.env),
        trackers: dependencies.trackers(config),
        pullRequests: dependencies.pullRequests,
        home: dependencies.env.HOME ?? homedir(),
    };
    const report = await runLog(attempt, logDependencies, startedAt);
    dependencies.stdout(args.json ? renderLogJson(report) : renderLogText(report));
    return exitCodeFor(report.outcome);
}

// Design D6 of add-code-review-stage: no run lock, as persist and log modes; it writes only the
// receipt and the walkthrough beside the attempt record, never the record.
async function runPublishMode(
    attempt: AttemptId,
    args: RunArgs,
    dependencies: MainDeps,
): Promise<number> {
    const startedAt = dependencies.now();
    const load = modeConfig(args, dependencies, (path, error) =>
        renderPublishJson(unconfiguredPublish(attempt, path, error, startedAt)),
    );
    if (load === null) {
        return exitCodeFor("not-evaluable");
    }
    const publishDependencies = {
        config: load.config,
        state: resolveStateDir(dependencies.env),
        trackers: dependencies.trackers(load.config),
        pullRequests: dependencies.pullRequests,
        git: dependencies.git,
        plannotatorIn: dependencies.plannotatorIn,
        walkthrough: updateWalkthrough,
    };
    const report = await runPublish(attempt, publishDependencies, startedAt);
    dependencies.stdout(args.json ? renderPublishJson(report) : renderPublishText(report));
    return exitCodeFor(report.outcome);
}

// Design D6 of add-qa-stage: no run lock, as publish mode; it writes only the comment's body and
// its receipt beside the attempt record, never the record.
async function runQaCommentMode(
    attempt: AttemptId,
    args: RunArgs,
    dependencies: MainDeps,
): Promise<number> {
    const startedAt = dependencies.now();
    const load = modeConfig(args, dependencies, (path, error) =>
        renderQaCommentJson(unconfiguredQaComment(attempt, path, error, startedAt)),
    );
    if (load === null) {
        return exitCodeFor("not-evaluable");
    }
    const qaCommentDependencies = {
        config: load.config,
        state: resolveStateDir(dependencies.env),
        pullRequests: dependencies.pullRequests,
        git: dependencies.git,
        home: dependencies.env.HOME ?? homedir(),
    };
    const report = await runQaComment(attempt, qaCommentDependencies, startedAt);
    dependencies.stdout(args.json ? renderQaCommentJson(report) : renderQaCommentText(report));
    return exitCodeFor(report.outcome);
}

// No run lock, as transition mode: beside the attempt it writes only the transition record, never the
// record; the rest are the task's stage labels and mapped state, and the labels of its pull request,
// with any label its repository lacks.
async function runReturnMode(
    attempt: AttemptId,
    args: RunArgs,
    dependencies: MainDeps,
): Promise<number> {
    const startedAt = dependencies.now();
    const load = modeConfig(args, dependencies, (path, error) =>
        renderReturnJson(unconfiguredReturn(attempt, path, error, startedAt)),
    );
    if (load === null) {
        return exitCodeFor("not-evaluable");
    }
    const { config } = load;
    const returnDependencies = {
        config,
        trackers: dependencies.trackers(config),
        state: resolveStateDir(dependencies.env),
        pullRequests: dependencies.pullRequests,
        now: dependencies.now,
    };
    const report = await runReturn(attempt, returnDependencies, startedAt);
    dependencies.stdout(args.json ? renderReturnJson(report) : renderReturnText(report));
    return exitCodeFor(report.outcome);
}

// The usage checks make --as and --reason present with --close.
function closeRequest(args: RunArgs): CloseRequest | null {
    const { close, as, reason, link } = args;
    return close === undefined || as === undefined || reason === undefined
        ? null
        : { attempt: close, as, reason, link };
}

// No run lock, as persist mode: it writes only the comment's
// body beside the attempt record, never the record.
async function runCloseMode(
    close: CloseRequest,
    args: RunArgs,
    dependencies: MainDeps,
): Promise<number> {
    const startedAt = dependencies.now();
    const load = modeConfig(args, dependencies, (path, error) =>
        renderCloseJson(unconfiguredClose(close, path, error, startedAt)),
    );
    if (load === null) {
        return exitCodeFor("not-evaluable");
    }
    const { config } = load;
    const closeDependencies = {
        config,
        trackers: dependencies.trackers(config),
        state: resolveStateDir(dependencies.env),
    };
    const report = await runClose(close, closeDependencies, startedAt);
    dependencies.stdout(args.json ? renderCloseJson(report) : renderCloseText(report));
    return exitCodeFor(report.outcome);
}

// Design D11: discard mode, like answer mode, runs no step; unlike it, it
// rewrites an attempt, so it holds the run lock.
async function runDiscard(args: RunArgs, dependencies: MainDeps): Promise<number> {
    const startedAt = dependencies.now();
    const load = modeConfig(args, dependencies, (path, error) =>
        renderDiscardJson(unconfiguredDiscard(path, error, startedAt)),
    );
    if (load === null) {
        return exitCodeFor("not-evaluable");
    }
    const { config, defaulted } = load;
    const state = resolveStateDir(dependencies.env);
    const print = (done: ToldDiscard) => {
        const report = withDefaults(done, defaulted);
        dependencies.stdout(args.json ? renderDiscardJson(report) : renderDiscardText(report));
        return exitCodeFor(report.outcome);
    };
    const asked = asking(dependencies, startedAt);
    const done = await withLock<HostedReport<ToldDiscard>>(
        state,
        waiting(dependencies, { heldAs: "a discard" }),
        async () => {
            const { discard = "", releaseWorkspace } = args;
            const hosted = await discardOnHost(discard, releaseWorkspace, asked, startedAt);
            if (hosted !== null) {
                return hosted;
            }
            const discardDependencies = {
                state,
                sessions: dependencies.sessions(config),
                workspace: dependencies.workspace(config),
                trackers: dependencies.trackers(config),
                now: dependencies.now,
                pullRequests: dependencies.pullRequests,
            };
            return {
                host: null,
                report: await discardAttempt(args, discardDependencies, startedAt),
            };
        },
        ({ error }) => ({ host: null, report: lockedDiscard(error, startedAt) }),
    );
    return done.host === null
        ? print(done.report)
        : printHosted(await pushOwed(done, asked), args, dependencies, renderDiscardText);
}

// How a person's run reaches the host of a task. It has no inventory, and what finds the host's
// runner is read only once a host is asked. The push that may follow has what is left of the
// command's 9 minutes, and finding the runner counts in it. Only the stop of a call at its limit and
// Rex's cleanup on the host can run past them: the minute left before the Bash tool's limit is for
// those.
function asking(dependencies: MainDeps, startedAt: Date): Asking {
    return {
        left: () => deadlineFrom(startedAt).getTime() - dependencies.now().getTime(),
        state: resolveStateDir(dependencies.env),
        ask: async (label, request, limitMs) => {
            const contract = dependencies.hostContract;
            if (contract === undefined) {
                const reason = `${label}: this run cannot reach another host`;
                return { kind: "failed", reason, started: false };
            }
            const version = await readRunningVersion(dependencies.copyDir);
            const claude =
                limitMs === undefined
                    ? dependencies.claude
                    : (dependencies.claudeWithin?.(Math.min(limitMs, CLI_TIMEOUT_MS)) ??
                      dependencies.claude);
            const asker = {
                contract,
                runner: hostRunner(dependencies.env),
                inventory: null,
                marketplace: async () => ownMarketplace(claude, dependencies.copyDir),
                version: version.ok ? version.value : null,
            };
            return askHost(asker, label, request, limitMs);
        },
    };
}

// As in a local run, a configuration that does not load is told on the error output: the text of a
// report does not hold it.
function printHosted<
    T extends { outcome: "advance" | "not-evaluable"; config?: { error?: string } },
>(
    hosted: HostedReport<T>,
    args: RunArgs,
    dependencies: MainDeps,
    renderText: (report: T) => string,
): number {
    const { host, report } = hosted;
    if (report.config?.error !== undefined) {
        dependencies.stderr(`${host}: ${report.config.error}`);
    }
    dependencies.stdout(renderHosted(hosted, args.json, renderText));
    return exitCodeFor(report.outcome);
}

function lockedDiscard(error: string, startedAt: Date): DiscardReport {
    return {
        schema: DISCARD_SCHEMA,
        startedAt: startedAt.toISOString(),
        outcome: "not-evaluable",
        attempt: null,
        task: null,
        found: [],
        removed: { session: false, taken: false, workspace: false },
        reasons: [error],
        notes: [],
    };
}

// In a loop, loop.notices is the record and the console a copy, so a closed reader
// (`--loop --apply | head -1`) must not end it; any other output error still does.
function ignoreClosedReader(error: NodeJS.ErrnoException): void {
    if (error.code !== "EPIPE") {
        throw error;
    }
}

export function adviceExec(): Exec {
    return execCommand("claude", ADVICE_TIMEOUT_MS);
}

function guardLoopOutput(argv: readonly string[]): void {
    const parsed = parseArgs(argv);
    if (parsed.ok && isLooping(parsed.args)) {
        process.stdout.on("error", ignoreClosedReader);
    }
}

if (import.meta.main) {
    guardLoopOutput(process.argv.slice(2));
    process.exitCode = await main(process.argv.slice(2), {
        now: () => new Date(),
        env: process.env,
        quota: openUsageSource(execOpenUsage),
        // Exit 1 is the answer for "no login", so its output is kept.
        login: execCommand("claude", CLI_TIMEOUT_MS, { keepOutputOnExit: true }),
        trackers: cliTrackers,
        beadsSync: cliBeadsSync,
        judgement: claudeJudgement(execCommand("claude", PRINT_TIMEOUT_MS)),
        chezmoi: execCommand("chezmoi"),
        work: cliWork,
        selection: claudeSelection(execCommand("claude", PRINT_TIMEOUT_MS)),
        sessions: sharedSessionResolver(),
        workspace: worktrunkWorkspace,
        naming: execCommand("claude", NAMING_TIMEOUT_MS),
        advice: adviceExec(),
        pullRequests: ghPullRequests,
        context: cliContext,
        openspec: execCommand("openspec"),
        openspecIn: (directory) => execCommand("openspec", CLI_TIMEOUT_MS, { cwd: directory }),
        git: execCommand("git"),
        openusage: execOpenUsage,
        plannotatorIn: (directory) =>
            execCommand("plannotator", CLI_TIMEOUT_MS, { cwd: directory }),
        stdout: (text) => process.stdout.write(`${text}\n`),
        stderr: (text) => process.stderr.write(`${text}\n`),
        wait: sleep,
        stopSignal: stopOnSignals,
        signalLoop: (pid) => process.kill(pid, "SIGTERM"),
        claude: execCommand("claude", CLI_TIMEOUT_MS, { keepOutputOnExit: true }),
        claudeWithin: (ms) => execCommand("claude", ms, { keepOutputOnExit: true }),
        judgementWithin: (ms) => claudeJudgement(execCommand("claude", ms)),
        selectionWithin: (ms) => claudeSelection(execCommand("claude", ms)),
        copyDir: OWN_COPY_DIR,
        sh: execCommand("sh", CLI_TIMEOUT_MS),
        hostContract: rexHostContract((ms) => execCommand("rex", ms)),
    });
}
