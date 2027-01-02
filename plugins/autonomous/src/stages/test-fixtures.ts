import { execFile, execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { describe, expect, it, onTestFinished } from "vitest";

import { ATTEMPT_SCHEMA, type AttemptId, type AttemptRecord } from "../attempts/record.ts";
import { attemptDir } from "../attempts/state.ts";
import { fakeSessions, fakeWorkspace, resolverOf } from "../attempts/test-fixtures.ts";
import { emptyContext } from "../context/shared.ts";
import type { ContextReader, TaskContext } from "../context/types.ts";
import { toExecResult, type Exec } from "../exec.ts";
import type { AutonomyLabel } from "../label-contract/contract.ts";
import { config, trackers } from "../label-triage/test-fixtures.ts";
import type {
    CheckRun,
    PullRequest,
    PullRequests,
    PullRequestState,
    Review,
    ReviewThread,
} from "../pull-request/port.ts";
import type { Result } from "../result.ts";
import type { RunContext } from "../runner.ts";
import { fakeReader, selectContext, workTask } from "../select/test-fixtures.ts";
import type { StageName, WorkTask } from "../select/types.ts";
import type { SessionSpec } from "../sessions/manager.ts";
import { SKILLS_PLUGIN } from "./grill-me/prompt.ts";
import { STAGES } from "./registry.ts";
import type { Stage, StageEnv, StageId, StagePromptInput } from "./stage.ts";
import { TEAMMATES_CONTEXT_KEY, type Teammates } from "./teammates.ts";

const GIT_TIMEOUT_MS = 120_000;

// The environment of every git process a test starts. A git hook (the pre-push that runs these
// tests) hands its children GIT_DIR and friends, and they would send the test's git calls to the
// real repository instead of the temporary one; so every GIT_ variable is dropped, and only the
// settings below, which also keep the machine's git configuration (signing, hooks) out, are set.
// With that configuration out, git would start a detached `git maintenance run --auto` after a
// commit or push; it holds `objects/maintenance.lock` while a test lists or clones the repository,
// so auto-maintenance and auto-gc are switched off for every process.
const isolatedGitEnv: NodeJS.ProcessEnv = {
    ...Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith("GIT_"))),
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_COUNT: "2",
    GIT_CONFIG_KEY_0: "maintenance.auto",
    GIT_CONFIG_VALUE_0: "false",
    GIT_CONFIG_KEY_1: "gc.auto",
    GIT_CONFIG_VALUE_1: "0",
    GIT_AUTHOR_NAME: "t",
    GIT_AUTHOR_EMAIL: "t@example.com",
    GIT_COMMITTER_NAME: "t",
    GIT_COMMITTER_EMAIL: "t@example.com",
};

export function gitSync(args: readonly string[], cwd?: string): void {
    execFileSync("git", [...args], { cwd, env: isolatedGitEnv, stdio: "pipe" });
}

// The git `Exec` a test hands to code under test, which would otherwise inherit process.env.
export const isolatedGit: Exec = async (args, input) =>
    new Promise((resolve) => {
        const child = execFile(
            "git",
            args,
            { env: isolatedGitEnv, timeout: GIT_TIMEOUT_MS },
            (error, stdout, stderr) => {
                resolve(toExecResult("git", GIT_TIMEOUT_MS, error, stdout, stderr));
            },
        );
        if (input === undefined) {
            return;
        }

        // As execCommand: an exit before the input is drained is reported by the callback.
        child.stdin?.on("error", () => {});
        child.stdin?.end(input);
    });

// A stage environment whose readers reject: a stage that ignores them never notices, and a test
// of one that reads replaces the reader it needs.
export function stageEnv(overrides: Partial<StageEnv> = {}): StageEnv {
    const unused = async () => Promise.reject(new Error("this stage environment reads nothing"));
    return {
        tool: "claude",
        home: "/unused/home",
        task: workTask(),
        repository: "/unused/repository",
        branch: "feature/DOT-109-stage-sessions",
        readers: {
            // For the obsolescence check: a task never grilled, created before `now` below.
            context: {
                source: "linear",
                read: async () =>
                    Promise.resolve({
                        ok: true,
                        value: { ...emptyContext(), createdAt: "2026-11-20T00:00:00Z" },
                    }),
            },
            pullRequests: new Proxy({} as StageEnv["readers"]["pullRequests"], {
                get: () => unused,
            }),
            openspec: unused,
            git: unused,
        },
        obsolescence: { config: config().obsolescence, now: new Date("2026-12-04T12:00:00Z") },
        ...overrides,
    };
}

export function unlagged(
    readers: StageEnv["readers"] = stageEnv().readers,
    found: Awaited<ReturnType<PullRequests["findAny"]>> = { ok: true, value: null },
): StageEnv["readers"] {
    const findAny = async () => Promise.resolve(found);
    const pullRequests = new Proxy(readers.pullRequests, {
        get: (target, name, receiver) =>
            name === "findAny" ? findAny : (Reflect.get(target, name, receiver) as unknown),
    });
    return { ...readers, git: async () => Promise.resolve({ ok: true, stdout: "" }), pullRequests };
}

// The temporary directories a test makes, all removed by `removeAll` after it.
export interface TemporaryDirectories {
    make: (name: string) => string;
    track: (directory: string) => string;
    removeAll: () => Promise<void>;
}

export function temporaryDirectories(prefix: string): TemporaryDirectories {
    let made: string[] = [];
    const track = (directory: string) => {
        made.push(directory);
        return directory;
    };
    return {
        make: (name) => track(mkdtempSync(join(tmpdir(), `${prefix}-${name}-`))),
        track,
        removeAll: async () => {
            await Promise.all(made.map(async (dir) => rm(dir, { recursive: true, force: true })));
            made = [];
        },
    };
}

function put(file: string, content = "x\n"): void {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, content);
}

function git(directory: string, ...args: string[]): void {
    gitSync(["-C", directory, ...args]);
}

// A repository whose origin's `main` holds an OpenSpec root, checked out on `branch`, which adds
// `files` in one commit: what proposal preparation leaves behind.
export function repositoryAdding(
    { directory, origin, branch }: { directory: string; origin: string; branch: string },
    files: readonly string[],
): string {
    git(origin, "init", "--bare", "-b", "main");
    git(directory, "init", "-b", "main");
    git(directory, "remote", "add", "origin", origin);
    put(join(directory, "openspec", "specs", "base", "spec.md"));
    git(directory, "add", "openspec");
    git(directory, "commit", "-m", "base");
    git(directory, "push", "-u", "origin", "main");
    git(directory, "checkout", "-b", branch);
    for (const file of files) {
        put(join(directory, file));
        git(directory, "add", file);
    }
    git(directory, "commit", "-m", "propose");
    return directory;
}

export const changeFiles = (name: string): string[] => [
    `openspec/changes/${name}/proposal.md`,
    `openspec/changes/${name}/tasks.md`,
];

export type WorkflowForm = "skill" | "linked skill" | "command";

// How the repository provides one workflow, by its skill and its command without `/opsx:`;
// OpenSpec 2.0 links the skill from `.agents/skills/`.
export function provideWorkflow(
    repository: string,
    { skill, command }: { skill: string; command: string },
    form: WorkflowForm,
): void {
    if (form === "command") {
        put(join(repository, ".claude", "commands", "opsx", `${command}.md`));
        return;
    }
    if (form === "skill") {
        put(join(repository, ".claude", "skills", skill, "SKILL.md"));
        return;
    }
    put(join(repository, ".agents", "skills", skill, "SKILL.md"));
    mkdirSync(join(repository, ".claude", "skills"), { recursive: true });
    symlinkSync(
        join("..", "..", ".agents", "skills", skill),
        join(repository, ".claude", "skills", skill),
    );
}

// The handoff skill, with `body`, where the run finds it: the plugin registry and the install
// path it names.
export function installHandoff(home: string, body: string): string {
    const plugins = join(home, ".claude", "plugins");
    const installPath = join(plugins, "cache", "mattpocock", SKILLS_PLUGIN, "1");
    put(
        join(installPath, "skills", "productivity", "handoff", "SKILL.md"),
        `---\nname: handoff\ndescription: handoff skill\n---\n\n${body}\n`,
    );
    put(
        join(plugins, "installed_plugins.json"),
        JSON.stringify({
            version: 2,
            plugins: { [`${SKILLS_PLUGIN}@mattpocock`]: [{ scope: "user", installPath }] },
        }),
    );
    return home;
}

// What external review reads of a pull request; by default it is not a draft, has no check run
// and no review.
interface ExternalFacts {
    state?: Result<PullRequestState>;
    checkRuns?: Result<CheckRun[]>;
    reviews?: Result<Review[]>;
}

const READY_STATE: PullRequestState = {
    state: "OPEN",
    mergeStateStatus: "CLEAN",
    draft: false,
    mergeQueue: false,
    base: "main",
    head: { sha: "0ddba11", committedAt: "2026-01-01T00:00:00Z" },
    readyAt: null,
};

// Readers that log each call to `calls`; git runs for real, the others answer as told: no
// context, `pullRequest` for the branch, `main` as the default branch, `threads` for the pull
// request's review threads, and `external` for what external review reads.
export function loggingReaders(
    calls: string[],
    pullRequest: PullRequest | null,
    threads: Result<ReviewThread[]> = { ok: true, value: [] },
    external: ExternalFacts = {},
): StageEnv["readers"] {
    const context: ContextReader = {
        source: "linear",
        read: async ({ id }) => {
            calls.push(`context:${id}`);
            return Promise.resolve({ ok: true, value: emptyContext() });
        },
    };
    const pullRequests: Partial<PullRequests> = {
        find: async (branch) => {
            calls.push(`find:${branch}`);
            return Promise.resolve({ ok: true, value: pullRequest });
        },
        // The ready to merge stage's merge guards look the branch's pull request up in any state.
        findAny: async (branch) => {
            calls.push(`findAny:${branch}`);
            return Promise.resolve({
                ok: true,
                value: pullRequest === null ? null : { ...pullRequest, state: "OPEN" },
            });
        },
        defaultBranch: async () => {
            calls.push("defaultBranch");
            return Promise.resolve({ ok: true, value: "main" });
        },
        threads: async (number) => {
            calls.push(`threads:${number}`);
            return Promise.resolve(threads);
        },
        state: async (number) => {
            calls.push(`state:${number}`);
            return Promise.resolve(external.state ?? { ok: true, value: READY_STATE });
        },
        ready: async (number) => {
            calls.push(`ready:${number}`);
            return Promise.resolve({ ok: true, value: undefined });
        },
        checkRuns: async (sha) => {
            calls.push(`checkRuns:${sha}`);
            return Promise.resolve(external.checkRuns ?? { ok: true, value: [] });
        },
        checkSuites: async () => Promise.resolve({ ok: true, value: [] }),
        reviews: async (number) => {
            calls.push(`reviews:${number}`);
            return Promise.resolve(external.reviews ?? { ok: true, value: [] });
        },
        dismiss: async (number, review) => {
            calls.push(`dismiss:${number}:${review}`);
            return Promise.resolve({ ok: true, value: undefined });
        },
    };
    return {
        context,
        pullRequests: pullRequests as PullRequests,
        openspec: async (args) => {
            calls.push(`openspec ${args.join(" ")}`);
            return Promise.resolve({ ok: true, stdout: "2.0.0\n" });
        },
        git: async (args) => {
            calls.push(`git ${args.slice(2, 3).join(" ")}`);
            return isolatedGit(args);
        },
    };
}

export interface SelectedLaunch {
    calls: string[];
    task: WorkTask; // a Linear task in the project Dotfiles
    stage: StageName;
    autonomy: AutonomyLabel;
    root: string; // the workspace root, holding the repository `dotfiles`
    state: string;
    home: string;
    worktree: string; // the path the workspace manager prepares
    readers: StageEnv["readers"];
    specs: SessionSpec[]; // every session the launch creates
}

function selected({ task, stage, autonomy }: SelectedLaunch) {
    return {
        source: task.source,
        id: task.id,
        title: task.title,
        stage,
        autonomy,
        scope: "personal",
        explanation: "The only candidate.",
    };
}

// A run context whose select step chose the task alone, for launch to start its attempt.
export function selectedLaunch(setup: SelectedLaunch): RunContext {
    const { calls, task, root, state, home, worktree, readers, specs } = setup;
    const base = selectContext({
        calls,
        readers: [
            fakeReader("linear", [task], calls, {
                details: { [task.id]: { project: "Dotfiles" } },
            }),
        ],
        config: { ...config(), workspace: { root } },
        results: [
            {
                step: "select",
                tier: "code",
                outcome: "advance",
                reasons: [],
                data: {
                    machineScope: "personal",
                    selected: selected(setup),
                    candidates: [],
                    setAside: [],
                    excluded: [],
                    readyToClose: [],
                    comparison: null,
                },
            },
        ],
        args: { apply: true },
    });
    return {
        ...base,
        io: {
            ...base.io,
            trackers: () => trackers(calls, { linear: [task] }),
            sessions: () =>
                resolverOf(
                    fakeSessions({
                        calls,
                        placement: async () => Promise.resolve({ ok: true, value: "Dotfiles" }),
                        create: async (spec) => {
                            specs.push(spec);
                            return Promise.resolve({
                                ok: true,
                                value: { id: "5f0c1d2e3a4b5c6d", group: "Dotfiles" },
                            });
                        },
                        start: async () => Promise.resolve({ ok: true, value: undefined }),
                    }),
                ),
            workspace: () =>
                fakeWorkspace({
                    prepare: async () =>
                        Promise.resolve({ ok: true, value: { path: worktree, created: true } }),
                }),
            naming: async () => Promise.resolve({ ok: false, error: "no naming in this test" }),
            advice: async () => Promise.resolve({ ok: false, error: "no advice in this test" }),
            context: () => ({
                beads: readers.context,
                github: readers.context,
                linear: readers.context,
            }),
            pullRequests: () => readers.pullRequests,
            openspec: readers.openspec,
            git: readers.git,
            state,
            home,
        },
    };
}

// The text of one numbered prompt section, up to the next one or the result marker.
export function promptSection(text: string, title: string): string {
    const start = text.search(new RegExp(String.raw`^### \d+\. ${title}$`, "m"));
    expect(start, title).toBeGreaterThanOrEqual(0);
    const rest = text.slice(start + 1);
    return rest.slice(0, rest.search(/^(?:### \d+\. |## Result marker)/m));
}

export function recommendationCases(text: string): string[] {
    const { index } = /^- `stage`: the stage of the session that comes next:$/m.exec(text) ?? {};
    expect(index, "the recommendation's stages").toBeDefined();
    const [, ...lines] = text.slice(index).split("\n");
    const end = lines.findIndex((line) => !line.startsWith("    - "));
    return lines.slice(0, end).map((line) => line.slice("    - ".length));
}

export function recommendationStep(target: string, attempt: AttemptId): string[] {
    return [
        `Beside it, write your recommendation for ${target} to \`${attemptDir("/state", attempt)}/recommendation.json\``,
        `\`/autonomous:run --apply --persist ${attempt}\``,
        "If it refuses the recommendation, settle that first",
    ];
}

export const PERSIST_FAILED: Record<AutonomyLabel, string> = {
    AFK: 'If it exits non-zero for any other reason, do not run the transition: treat it as a blocker: follow the section "If you are blocked"',
    HITL: "If it exits non-zero for any other reason, do not run the transition: tell the human what it reported",
};

// Only the implementation stage may act on a Codex offer. Other stages must ignore it.
export function withOfferedCodex(input: StagePromptInput): StagePromptInput {
    const teammates: Teammates = {
        codex: { offered: true, reason: "offered: a paid plan from OpenUsage" },
        catalogue: {
            claude: [{ model: "opus", efforts: ["low", "high"] }],
            codex: [{ model: "gpt-5.5", efforts: ["low", "high"] }],
        },
    };
    return {
        ...input,
        context: { ...input.context, [TEAMMATES_CONTEXT_KEY]: JSON.stringify(teammates) },
    };
}

export function expectClaudeOnlyOrchestration(
    text: string,
    { each, ends }: { each: string; ends: string },
): void {
    const body = promptSection(text, "Orchestration").split("\n").slice(2).join("\n").trimEnd();

    expect(body).toBe(
        [
            "You are the orchestrator: you plan the work, delegate it to teammates, review what they hand back, and commit it. Every teammate is a Claude agent you start from this session.",
            "",
            `- Delegate the work to as many teammates as you see fit, each on ${each}.`,
            "- Give each teammate the model and the effort level its block needs. You may set any model and any effort level for a teammate, from the cheapest up, not only levels near your own. No block should cost more than it needs: choose the cheapest that does it well.",
            `- Keep your own context under about 30% until ${ends}: leave the reading, the writing and the checking to teammates, and keep for yourself the plan, the review of their work and the commits.`,
        ].join("\n"),
    );
    expect(text).not.toMatch(/codex/i);
    expect(text).not.toContain("A teammate accepts these models and efforts");
}

// Whether every needle is found, each after the one before it.
export function isInOrder(text: string, needles: readonly string[]): boolean {
    let from = 0;
    for (const needle of needles) {
        const at = text.indexOf(needle, from);
        if (at === -1) {
            return false;
        }
        from = at + needle.length;
    }
    return true;
}

// An attempt record of a stage, started, in a worktree of the task's branch.
export function startedAttempt(
    id: AttemptId,
    stage: StageId,
    attempt: number,
    branch: string,
): AttemptRecord {
    return {
        schema: ATTEMPT_SCHEMA,
        id,
        task: { source: "linear", id: "DOT-121", title: "Read GitHub blockers" },
        stage,
        attempt,
        state: "started",
        history: [{ state: "started", at: "2026-11-25T10:00:00Z" }],
        taken: { added: "2026-11-25T10:00:00Z", removed: null },
        workspace: {
            manager: "worktrunk",
            repository: "/home/me/WebstormProjects/repo",
            inferredFrom: "project",
            branch,
            path: `/home/me/WebstormProjects/repo-worktrees/${branch.replaceAll("/", "-")}`,
        },
        session: null,
        observed: null,
        cleanup: null,
        retained: null,
        agentArgs: null,
        named: false,
        advice: null,
    };
}

// A finding thread on `pullRequest` whose first comment carries `marker`.
export function findingThread(
    pullRequest: PullRequest,
    id: string,
    marker: string,
    overrides: Partial<ReviewThread> = {},
): ReviewThread {
    return {
        id,
        path: "src/a.ts",
        subjectType: "LINE",
        line: 42,
        startLine: 40,
        side: "RIGHT",
        resolved: false,
        outdated: false,
        comments: [
            {
                id: `${id}-1`,
                body: `issue: Finding ${id}.\n\nStatus: open\n${marker}`,
                url: `${pullRequest.url}#discussion_${id}`,
                author: "demo-user",
                createdAt: "2026-11-25T10:00:00Z",
            },
        ],
        ...overrides,
    };
}

// A test of a declared stage this build does not implement takes `id` out of the registry for that
// test alone; the registry is restored in its order once the test finishes.
export function withoutImplementation(id: StageId): void {
    const stages = STAGES as Map<StageId, Stage>;
    const registered = [...stages];
    stages.delete(id);
    onTestFinished(() => {
        stages.clear();
        for (const [key, stage] of registered) {
            stages.set(key, stage);
        }
    });
}

const LEFT_OUT_URL = "https://github.com/demo/left-out/issues/7";

// The GitHub reader's note.
const leftOutNote = (count: number): string =>
    count === 1
        ? "github: 1 comment by an author who is not the repository's owner, a member or a collaborator was left out"
        : `github: ${count} comments by authors who are not the repository's owner, members or collaborators were left out`;

// What the GitHub reader gives for an issue with `comments` comments left out.
const leftOutContext = (comments: number): TaskContext => ({
    ...emptyContext(),
    leftOut: comments === 0 ? null : { comments, url: LEFT_OUT_URL },
    notes: [
        "github: dependencies were not read",
        ...(comments === 0 ? [] : [leftOutNote(comments)]),
    ],
});

// The line about comments left out, in the Context section of a stage with an autonomy.
export const describeLeftOutLine = (
    prompt: (autonomy: AutonomyLabel, context: TaskContext) => string,
): void => {
    describe("comments left out of the Context section", () => {
        it.each([
            [1, "1 comment was left out"],
            [2, "2 comments were left out"],
        ])("HITL: tells the human about %i, with the issue's URL", (count, said) => {
            const body = promptSection(prompt("HITL", leftOutContext(count)), "Context");

            expect(
                isInOrder(body, [
                    said,
                    "When you first ask the human for anything, tell them how many, separately from the briefing",
                    LEFT_OUT_URL,
                    "their own material",
                    "#### Not read",
                    leftOutNote(count),
                ]),
            ).toBe(true);
        });

        it.each<[AutonomyLabel, number]>([
            ["AFK", 2],
            ["HITL", 0],
        ])("%s with %i left out: says nothing to tell a human", (autonomy, count) => {
            const text = prompt(autonomy, leftOutContext(count));

            const body = promptSection(text, "Context");
            expect(body).toContain("#### Not read");
            if (count === 0) {
                expect(body).not.toContain("comments by authors who are not");
            } else {
                expect(body).toContain(leftOutNote(count));
            }
            expect(text).not.toContain("left out of this section");
            expect(text).not.toContain(LEFT_OUT_URL);
        });

        it.each<AutonomyLabel>(["AFK", "HITL"])(
            "%s: tells the agent not to read them itself",
            (autonomy) => {
                const [some, none] = [2, 0].map((count) => prompt(autonomy, leftOutContext(count)));
                const unchanged = new Set(none?.split("\n"));
                const gained = some?.split("\n").filter((line) => !unchanged.has(line)) ?? [];

                expect(gained.join("\n")).toMatch(
                    /(?:do not|don't|never|must not|may not) [^.]*(?:read|open|fetch|look|quote|retrieve|seek)/i,
                );
            },
        );

        it.each<AutonomyLabel>(["AFK", "HITL"])(
            "%s: says a stage summary may be among them",
            (autonomy) => {
                const [some, none] = [2, 0].map((count) => prompt(autonomy, leftOutContext(count)));
                const unchanged = new Set(none?.split("\n"));
                const gained = some?.split("\n").filter((line) => !unchanged.has(line)) ?? [];

                expect(gained.join("\n")).toMatch(
                    /summar[^.]*(?: may | might | could |missing|absent|left out)|(?: may | might | could |missing|absent|left out)[^.]*summar/i,
                );
            },
        );

        it("HITL: places the notice before the briefing", () => {
            const body = promptSection(prompt("HITL", leftOutContext(2)), "Context");

            expect(body).toMatch(
                /(?:before|ahead of) [^.]*briefing|briefing[^.]* (?:before|ahead|earlier|precede)/i,
            );
        });
    });
};
