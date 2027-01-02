import type { Answer, RunArgs } from "./args.ts";
import type { AutonomousConfig, ConfigLoad } from "./config.ts";
import type { ContextReaderFactory } from "./context/types.ts";
import type { Asking } from "./dispatch/ask-for.ts";
import type { OwnPush } from "./dispatch/host-push.ts";
import type { IterationHost } from "./dispatch/iteration-hosts.ts";
import type { HostChange } from "./select/host-changes.ts";
import type { Exec } from "./exec.ts";
import type { JudgementExec } from "./label-triage/judgement.ts";
import type { BeadsSyncFactory } from "./label-triage/trackers/beads-sync.ts";
import type { TrackerFactory, Trackers } from "./label-triage/trackers/tracker.ts";
import type { PullRequestsFactory } from "./pull-request/port.ts";
import type { QuotaSource } from "./quota-gate/source.ts";
import type { SelectionExec, WorkReaderFactory } from "./select/types.ts";
import type { SessionResolverFactory } from "./sessions/manager.ts";
import type { TeammatesIo } from "./stages/stage.ts";
import type { WorkspaceManagerFactory } from "./workspace/manager.ts";

// Provisional contract (design D2): expected to change as further steps land.

export type StepOutcome = "advance" | "wait" | "not-evaluable";

export type StepTier = "code" | "jev" | "llm";

// A question for the human (handoff design D1), composed entirely by the step
// that contributes it. The command passes it on verbatim and only maps the
// chosen labels back to their values.
export interface HandoffOption {
    label: string;
    value: string | null; // null: no answer for now, never passed back
    description: string;
}

export interface HandoffQuestion {
    id: string; // "<step>:<target>", opaque to the command
    step: string;
    header: string; // at most 12 characters
    question: string;
    options: HandoffOption[]; // 2 to 4; one with a null value, except the merge question, whose Later is `later`
    multiSelect: boolean;
}

export interface StepResult<D = unknown> {
    step: string;
    tier: StepTier;
    outcome: StepOutcome;
    reasons: string[];
    data: D;
    questions?: HandoffQuestion[]; // moved into RunResult.questions by runSteps
}

export interface RunContext {
    args: RunArgs;
    now: Date;
    // Set only for a run started by hand that waited for the run lock (design D9 of
    // bulk-detail-reads-and-run-lock-wait); absent, nothing is bounded. Its `now` is the live
    // clock: the `now` above is the time the lock was taken.
    limit?: { deadline: Date; waitedMs: number; now: () => Date };
    config: ConfigLoad;
    results: readonly StepResult[]; // the steps that already ran, in order (design D1)
    // The other hosts, asked when the iteration began. Set only by an iteration of the loop with
    // --apply that has a host to know about: absent, the run asks no host.
    hosts?: readonly IterationHost[];
    askHost?: Asking["ask"]; // one request to one of them; set only beside `hosts`
    ownPush?: OwnPush; // before a Beads launch on one of them; set only beside `hosts`
    ownHosts?: readonly string[]; // the labels listed that are this machine itself
    // What they changed in earlier iterations of the loop that no `select` told.
    keptChanges?: readonly HostChange[];
    io: {
        quota: QuotaSource;
        login: Exec; // claude, asked which account it is logged in as
        trackers: TrackerFactory;
        beadsSync?: BeadsSyncFactory; // for the `beads-pull` step; absent, the run has none
        judgement: JudgementExec;
        chezmoi: Exec;
        work: WorkReaderFactory;
        selection: SelectionExec;
        sessions: SessionResolverFactory;
        workspace: WorkspaceManagerFactory;
        naming: Exec; // claude, bounded to the naming time limit
        advice: Exec; // claude, bounded to the advice time limit
        context: ContextReaderFactory;
        pullRequests: PullRequestsFactory;
        openspec: Exec;
        git: Exec; // run with `-C <directory>`
        state: string; // the resolved state directory
        home: string; // the home directory, where stage prerequisites look for installed tools
        teammates?: TeammatesIo;
    };
}

export type AnswerStatus = "applied" | "skipped" | "rejected" | "failed";

export interface AnswerRecord {
    id: string;
    labels: string[];
    status: AnswerStatus;
    detail: string;
}

export interface AnswerContext {
    config: AutonomousConfig;
    trackers: Trackers;
}

/* eslint-disable @typescript-eslint/method-signature-style -- method signatures are compared bivariantly, so Step<X> stays assignable to Step<unknown> */
export interface Step<D = unknown> {
    id: string;
    // The earlier steps whose non-advance does not stop this one.
    runsDespite?: readonly string[];
    run(ctx: RunContext): Promise<StepResult<D>>;
    render(result: StepResult<D>): string;
    // Answer mode (design D3): validates and applies the answers to this step's
    // own questions, one record per answer.
    answer?(answers: readonly Answer[], ctx: AnswerContext): Promise<AnswerRecord[]>;
}
/* eslint-enable @typescript-eslint/method-signature-style */

export interface RunResult {
    results: StepResult[];
    questions: HandoffQuestion[]; // every executed step's, in step order
    outcome: StepOutcome;
}

export async function runSteps(steps: readonly Step[], ctx: RunContext): Promise<RunResult> {
    const results: StepResult[] = [];
    const questions: HandoffQuestion[] = [];
    const stopped: StepResult[] = []; // the results that did not advance
    for (const step of steps) {
        if (stopped.some((result) => !step.runsDespite?.includes(result.step))) {
            continue;
        }
        const { questions: contributed = [], ...result } = await step.run({
            ...ctx,
            results: [...results],
        });
        results.push(result);
        questions.push(...contributed);
        if (result.outcome !== "advance") {
            stopped.push(result);
        }
    }
    return { results, questions, outcome: stopped[0]?.outcome ?? "advance" };
}
