import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { attemptId, type AttemptId, type AttemptRecord, type TaskRef } from "../attempts/record.ts";
import { attemptDir, receiptPath, writeJsonAtomic, writeRecord } from "../attempts/state.ts";
import { record, tempState as temporaryState } from "../attempts/test-fixtures.ts";
import type { ExecResult } from "../exec.ts";
import { LABELS } from "../label-contract/contract.ts";
import type { CheckRun, PullRequests, ReviewThread } from "../pull-request/port.ts";
import {
    digestOf,
    FINDINGS_FILE,
    PUBLISH_RECEIPT_SCHEMA,
    writePublishReceipt,
} from "../publish/receipt.ts";
import { QA_FILE, QA_RECEIPT_SCHEMA, writeQaReceipt } from "../qa-comment/receipt.ts";
import type { Result } from "../result.ts";
import { CONFIG, prState } from "../review-bots/test-fixtures.ts";
import type { GuardTools } from "./guards.ts";

export const BRANCH = "feature/DOT-110-implement-stage";

export const CHANGE = "add-implementation-stage";

const fail = (error: string): ExecResult => ({ ok: false, error });

// Guards that run no command: for a transition the guards never reach.
export const NO_TOOLS: GuardTools = {
    git: async () => Promise.resolve(fail("unused")),
    openspecIn: () => async () => Promise.resolve(fail("unused")),
    pullRequests: () => {
        throw new Error("no pull requests were expected");
    },
    bots: [],
};

export const PULL_REQUEST = 7;

// What the workspace holds; the defaults are finished work.
export interface Work {
    completed?: number;
    total?: number;
    unchecked?: string[]; // the text of each unchecked task of the change's tasks.md, as git shows it
    added?: string; // the files the branch adds under openspec/changes/, as `git diff --name-only` lists them
    status?: string; // `git status --porcelain --untracked-files=normal`
    remote?: boolean; // whether origin/<branch> exists
    ahead?: number;
    fetchError?: string;
    pullRequest?: boolean; // whether the branch has an open pull request
    draft?: boolean; // whether the pull request is still a draft
    readyError?: string; // the failure of marking the pull request ready
    checkRuns?: CheckRun[]; // the head commit's check runs
    checkRunsError?: string;
    findAnyError?: string; // the failure of looking up the branch's pull request in any state
    mergeState?: string; // GitHub's merge state, CLEAN by default
    threads?: ReviewThread[]; // the pull request's review threads
    labels?: FakeLabels; // the pull request's labels, and its repository's
}

type LabelOperation = "pullRequestLabels" | "repositoryLabels" | "createLabel" | "changeLabels";

export interface FakeLabels {
    carries: string[]; // the pull request's labels
    repository: string[];
    failures: Partial<Record<LabelOperation, string>>;
    calls: string[];
}

// A pull request with no label, in a repository that has every contract label.
export const fakeLabels = (given: Partial<FakeLabels> = {}): FakeLabels => ({
    carries: [],
    repository: [...LABELS],
    failures: {},
    calls: [],
    ...given,
});

// The label operations of the port over `labels`, which keeps what they change.
export const labelOperations = (labels: FakeLabels): Pick<PullRequests, LabelOperation> => {
    const act = async <T>(
        operation: LabelOperation,
        given: string,
        work: () => T,
    ): Promise<Result<T>> => {
        labels.calls.push(`${operation}${given}`);
        const error = labels.failures[operation];
        return Promise.resolve(
            error === undefined ? { ok: true, value: work() } : { ok: false, error },
        );
    };
    return {
        pullRequestLabels: async (number) =>
            act("pullRequestLabels", ` ${number}`, () => [...labels.carries]),
        repositoryLabels: async () => act("repositoryLabels", "", () => [...labels.repository]),
        createLabel: async (name, colour) =>
            act("createLabel", ` ${name} ${colour}`, () => {
                labels.repository.push(name);
            }),
        changeLabels: async (number, { add, remove }) =>
            act("changeLabels", ` ${number} +[${add.join(", ")}] -[${remove.join(", ")}]`, () => {
                const others = labels.carries.filter((name) => !remove.includes(name));
                labels.carries = [...others, ...add];
            }),
    };
};

const tasksFile = (unchecked: readonly string[]) =>
    ["- [x] 1.1 Done", ...unchecked.map((text) => `- [ ] ${text}`)].join("\n");

// Fake git and openspec execs that answer by their arguments and log "<command> <arguments>".
export function workTools(work: Work = {}, calls: string[] = []): GuardTools {
    const { completed = 12, total = 12, status = "", remote = true, ahead = 0 } = work;
    const git = async (args: string[]): Promise<ExecResult> => {
        calls.push(`git ${args.slice(2).join(" ")}`);
        const [verb] = args.slice(2);
        const answers: Record<string, ExecResult> = {
            fetch: work.fetchError === undefined ? { ok: true, stdout: "" } : fail(work.fetchError),
            "merge-base": { ok: true, stdout: "5ca1ab1e\n" },
            diff: { ok: true, stdout: work.added ?? `openspec/changes/${CHANGE}/proposal.md\n` },
            status: { ok: true, stdout: status },
            "rev-parse": remote ? { ok: true, stdout: "0ddba11\n" } : fail("unknown revision"),
            "rev-list": { ok: true, stdout: `${ahead}\n` },
            "ls-tree": { ok: true, stdout: `openspec/changes/${CHANGE}/tasks.md\n` },
            show: { ok: true, stdout: tasksFile(work.unchecked ?? []) },
        };
        return Promise.resolve(answers[verb ?? ""] ?? fail(`git ${verb} was not expected`));
    };
    const listing = JSON.stringify({
        changes: [{ name: CHANGE, completedTasks: completed, totalTasks: total }],
    });
    return {
        git,
        openspecIn: () => async (args) => {
            calls.push(`openspec ${args.join(" ")}`);
            return Promise.resolve({ ok: true, stdout: listing });
        },
        pullRequests: () => workPullRequests(work, calls),
        bots: CONFIG.bots,
    };
}

// A pull request that is not a draft, with no check run and no review, unless `work` says otherwise.
function workPullRequests(work: Work, calls: string[]): PullRequests {
    const answer = async <T>(error: string | undefined, value: T): Promise<Result<T>> =>
        Promise.resolve(error === undefined ? { ok: true, value } : { ok: false, error });
    return {
        defaultBranch: async () => Promise.resolve({ ok: true, value: "main" }),
        find: async (branch) => {
            calls.push(`pr find ${branch}`);
            const found = {
                number: PULL_REQUEST,
                url: "https://github.com/o/r/pull/7",
                title: "t",
            };
            return answer(undefined, work.pullRequest === false ? null : found);
        },
        findAny: async (branch) => {
            calls.push(`pr findAny ${branch}`);
            const found = {
                number: PULL_REQUEST,
                url: "https://github.com/o/r/pull/7",
                title: "t",
                state: "OPEN" as const,
            };
            return answer(work.findAnyError, work.pullRequest === false ? null : found);
        },
        state: async (number) => {
            calls.push(`pr state ${number}`);
            return answer(
                undefined,
                prState({
                    draft: work.draft ?? false,
                    mergeStateStatus: work.mergeState ?? "CLEAN",
                    head: { sha: "0ddba11", committedAt: "2026-01-01T00:00:00Z" },
                }),
            );
        },
        threads: async (number) => {
            calls.push(`pr threads ${number}`);
            return answer(undefined, work.threads ?? []);
        },
        ready: async (number) => {
            calls.push(`pr ready ${number}`);
            return answer(work.readyError, undefined);
        },
        checkRuns: async (sha) => {
            calls.push(`pr checkRuns ${sha}`);
            return answer(work.checkRunsError, work.checkRuns ?? []);
        },
        checkSuites: async () => answer(undefined, []),
        reviews: async (number) => {
            calls.push(`pr reviews ${number}`);
            return answer(undefined, []);
        },
        ...labelOperations(work.labels ?? fakeLabels()),
    } as Partial<PullRequests> as PullRequests;
}

// A state directory with one attempt of the task, whose workspace is a directory that exists. The
// attempt is completed, so it holds no task and awaits no receipt.
export async function stateWithWorkspace(
    task: TaskRef,
    overrides: Partial<AttemptRecord> = {},
): Promise<{ state: string; workspace: string }> {
    const state = temporaryState();
    const workspace = mkdtempSync(join(tmpdir(), "autonomous-workspace-"));
    const id = `${task.source}:${task.id}:implement:1` as const;
    await writeRecord(
        state,
        record({
            id,
            task: { ...task, title: "Implementation stage" },
            stage: "implement",
            state: "completed",
            workspace: {
                manager: "worktrunk",
                repository: "/w/dotfiles",
                inferredFrom: "project Dotfiles",
                branch: BRANCH,
                path: workspace,
            },
            ...overrides,
        }),
    );
    return { state, workspace };
}

export const FINDINGS = '{"schema":"autonomous.findings.v1","entries":[]}\n';

// A valid record whose one scenario passed on the head.
export const QA_RECORD = `${JSON.stringify({
    schema: "autonomous.qa.v1",
    commit: "0ddba11",
    base: "0123abc",
    scenarios: [qaScenario("passed")],
})}\n`;

// A valid QA skip.
export const QA_SKIP_RECORD = `${JSON.stringify({
    schema: "autonomous.qa.v1",
    commit: "0ddba11",
    base: "0123abc",
    scenarios: [],
    skip: { reason: "not-runnable-here", justification: [], missing: "a mobile simulator" },
})}\n`;

// A scenario of a QA record with the verdict given, run on the head with its "after"; a flaky one's
// is the capture of its failing run, beside its repeats and its follow-up task.
export function qaScenario(verdict: "passed" | "failed" | "flaky", id = "login") {
    const scenario = {
        id,
        title: "Sign in",
        source: "acceptance criterion 1",
        steps: ["Sign in"],
        expected: "The dashboard shows",
        verdict,
        ranOn: ["0ddba11"],
        evidence: [
            {
                kind: "image",
                path: "evidence/login.png",
                caption: "The dashboard",
                commit: "0ddba11",
                role: "after",
            },
        ],
        mocks: [],
    };
    if (verdict !== "flaky") {
        return scenario;
    }
    return {
        ...scenario,
        evidence: [{ ...scenario.evidence[0], failing: true }],
        repeats: { runs: 3, failed: 0 },
        finding: { followUp: "Find why sign-in fails now and then" },
    };
}

export interface Reviewed {
    persisted?: boolean; // the persistence receipt
    findings?: string | null; // the bytes of findings.json; null writes none
    published?: string | null; // the digest published.json names; null writes none
    stage?: "code-review" | "qa" | "external-review" | "wrap-up";
    attempt?: number;
    quiet?: boolean; // whether the publish receipt marks a quiet round
    // The bytes of qa.json and the digest qa-published.json names: for a qa attempt QA_RECORD and
    // its digest by default; a wrap-up attempt writes a replay only when `qa` is given, and its
    // digest by default. null writes none.
    qa?: string | null;
    commented?: string | null;
}

// A state directory with a started attempt of the task at `code-review` (or `stage`), whose
// workspace is a directory that exists. By default it is persisted, holds a record and has
// published exactly it, and a qa attempt has published the QA comment of its qa.json too.
export async function stateInReview(
    task: TaskRef,
    reviewed: Reviewed = {},
): Promise<{ state: string; workspace: string; attempt: AttemptId; dir: string }> {
    const {
        persisted = true,
        findings = FINDINGS,
        stage = "code-review",
        quiet = false,
    } = reviewed;
    const published = reviewed.published === undefined ? digestOf(FINDINGS) : reviewed.published;
    const attempt = attemptId(task, stage, reviewed.attempt ?? 1);
    const made = await stateWithWorkspace(task, {
        id: attempt,
        stage,
        attempt: reviewed.attempt ?? 1,
        state: "started",
    });
    const dir = attemptDir(made.state, attempt);
    mkdirSync(dir, { recursive: true });
    if (persisted) {
        await writeJsonAtomic(receiptPath(dir), { schema: "autonomous.persisted.v1" });
    }
    if (findings !== null) {
        writeFileSync(join(dir, FINDINGS_FILE), findings);
    }
    if (published !== null) {
        await writePublishReceipt(dir, {
            schema: PUBLISH_RECEIPT_SCHEMA,
            attempt,
            pullRequest: { number: 7, url: "https://github.com/o/r/pull/7" },
            findingsDigest: published,
            walkthroughDigest: null,
            publishedAt: "2026-11-01T09:00:00.000Z",
            ...(quiet && { quiet: true as const }),
        });
    }
    await writeComment(dir, attempt, { ...reviewed, stage });
    return { ...made, attempt, dir };
}

// A wrap-up attempt given no `qa` skipped its replay, so it wrote no qa.json.
async function writeComment(dir: string, attempt: AttemptId, reviewed: Reviewed): Promise<void> {
    if (reviewed.stage === "qa") {
        return writeQaComment(dir, attempt, reviewed);
    }
    return reviewed.stage === "wrap-up" && typeof reviewed.qa === "string"
        ? writeQaComment(dir, attempt, { commented: digestOf(reviewed.qa), ...reviewed })
        : Promise.resolve();
}

async function writeQaComment(dir: string, attempt: AttemptId, reviewed: Reviewed): Promise<void> {
    const qa = reviewed.qa === undefined ? QA_RECORD : reviewed.qa;
    const commented = reviewed.commented === undefined ? digestOf(QA_RECORD) : reviewed.commented;
    if (qa !== null) {
        writeFileSync(join(dir, QA_FILE), qa);
    }
    if (commented !== null) {
        await writeQaReceipt(dir, {
            schema: QA_RECEIPT_SCHEMA,
            attempt,
            pullRequest: { number: PULL_REQUEST, url: "https://github.com/o/r/pull/7" },
            comment: "https://github.com/o/r/pull/7#issuecomment-1",
            recordDigest: commented,
            publishedAt: "2026-11-01T09:30:00.000Z",
        });
    }
}
