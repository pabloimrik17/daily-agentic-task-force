// One task of a Bitbucket repository, from grill-me to the end of verify, through the entry point
// each stage uses. Git is real and local; `twg`, the tracker and the sessions keep what they are given.

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, expect, it } from "vitest";

import { attemptId, type AttemptId } from "./attempts/record.ts";
import { RESULT_SCHEMA } from "./attempts/result.ts";
import {
    attemptDir,
    definitionPath,
    listRecords,
    logbookEntryPath,
    logbookReceiptPath,
    promptPath,
    resultPath,
    stageSummaryPath,
} from "./attempts/state.ts";
import { fakeSessions, fakeWorkspace, resolverOf } from "./attempts/test-fixtures.ts";
import { emptyContext } from "./context/shared.ts";
import type { ContextReader } from "./context/types.ts";
import type { Exec, ExecResult } from "./exec.ts";
import { config, trackers } from "./label-triage/test-fixtures.ts";
import type { AuthoredComment } from "./label-triage/trackers/cli-json.ts";
import type { Tracker } from "./label-triage/trackers/tracker.ts";
import { DEFINITION, SUMMARY } from "./persist/test-fixtures.ts";
import type { HeldRepository } from "./pull-request/contract.ts";
import { createForges } from "./pull-request/forges.ts";
import { fakeTwg } from "./pull-request/test-fixtures.ts";
import { openUsageSource } from "./quota-gate/openusage.ts";
import {
    ANA,
    fakeExec,
    fakeLogin,
    limits,
    NOW,
    provider,
    session,
    weekly,
} from "./quota-gate/test-fixtures.ts";
import { main, type MainDeps as MainDependencies } from "./run.ts";
import { fakeChezmoi, workTask } from "./select/test-fixtures.ts";
import type { WorkReader, WorkTask } from "./select/types.ts";
import type { Observed, SessionManager } from "./sessions/manager.ts";
import { countTasks } from "./stages/openspec-change.ts";
import type { StageId } from "./stages/stage.ts";
import {
    changeFiles,
    gitSync,
    installHandoff,
    isolatedGit,
    provideWorkflow,
    temporaryDirectories,
} from "./stages/test-fixtures.ts";

const directories = temporaryDirectories("bitbucket-task");
afterEach(async () => directories.removeAll());

const ORIGIN = "https://bitbucket.org/acme/scratch.git";
const ID = "scratch-1";
const TASK = `beads:${ID}`;
const BRANCH = `feature/${ID}-add-widgets`;
const TITLE = "feat: add widgets";
const CHANGE = "add-widgets";
const [PROPOSAL = "", TASKS = ""] = changeFiles(CHANGE);

const attemptOf = (stage: StageId, number = 1): AttemptId =>
    attemptId({ source: "beads", id: ID }, stage, number);

const put = (file: string, text: string): void => {
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, text);
};

// A clone whose origin is on Bitbucket. Its fetches and pushes go to a bare repository beside it, by
// a setting of those commands alone: with it, `git remote get-url` would answer the local path. No
// other protocol is allowed, so a command that misses it fails before it reaches the network.
const bitbucketClone = (root: string): { repository: string; bare: string; git: Exec } => {
    const bare = directories.make("origin");
    const repository = path.join(root, "scratch");
    mkdirSync(repository);
    gitSync(["init", "--bare", "-b", "main", bare]);
    gitSync(["init", "-b", "main", repository]);
    put(path.join(repository, "openspec", "specs", "base", "spec.md"), "x\n");
    for (const [skill, command] of [
        ["openspec-propose", "propose"],
        ["openspec-apply-change", "apply"],
        ["openspec-update-change", "update"],
        ["openspec-verify-change", "verify"],
    ] as const) {
        provideWorkflow(repository, { skill, command }, "skill");
    }
    gitSync(["-C", repository, "add", "."]);
    gitSync(["-C", repository, "commit", "-m", "chore: start"]);
    gitSync(["-C", repository, "remote", "add", "origin", ORIGIN]);
    gitSync(["-C", repository, "push", bare, "main"]);

    const local = ["-c", "protocol.allow=never", "-c", "protocol.file.allow=always"];
    const redirect = ["-c", `url.${bare}.insteadOf=${ORIGIN}`];
    const git: Exec = async (args, input) => {
        const isRemote = args.includes("fetch") || args.includes("push");
        return isolatedGit([...local, ...(isRemote ? redirect : []), ...args], input);
    };
    return { repository, bare, git };
};

// The task as its tracker holds it, whichever reader asks.
const done = async (): Promise<{ ok: true; value: undefined }> =>
    Promise.resolve({ ok: true as const, value: undefined });

const trackedTask = (
    now: () => Date,
): {
    tracker: Tracker;
    reader: WorkReader;
    context: ContextReader;
    labels: () => string[];
    description: () => string | null;
} => {
    const labels = new Set(["personal", "grill-me", "scratch"]);
    const comments: AuthoredComment[] = [];
    let description: string | null = "Add the widgets.";
    const current = (): WorkTask =>
        workTask("beads", ID, [...labels], { title: "Add widgets", description });
    const tracker: Tracker = {
        ...trackers([], {}).beads,
        listTasks: async () => Promise.resolve({ ok: true, value: [current()] }),
        readTask: async () => Promise.resolve({ ok: true, value: current() }),
        addLabel: async (_id, label) => {
            labels.add(label);
            return done();
        },
        removeLabel: async (_id, label) => {
            labels.delete(label);
            return done();
        },
        updateDescription: async (_id, file) => {
            description = readFileSync(file, "utf8");
            return done();
        },
        addComment: async (_id, file) => {
            const body = readFileSync(file, "utf8");
            comments.push({ author: "someone", body, createdAt: now().toISOString() });
            return done();
        },
        readComments: async () =>
            Promise.resolve({ ok: true, value: comments.map(({ body }) => body) }),
    };
    const reader: WorkReader = {
        source: "beads",
        list: async () => Promise.resolve({ ok: true, value: [current()] }),
        details: async (tasks) => Promise.resolve({ ok: true, value: [...tasks] }),
    };
    const context: ContextReader = {
        source: "beads",
        read: async () =>
            Promise.resolve({
                ok: true,
                value: {
                    ...emptyContext(),
                    createdAt: NOW.toISOString(),
                    comments: [...comments],
                },
            }),
    };
    return {
        tracker,
        reader,
        context,
        labels: (): string[] => [...labels],
        description: (): string | null => description,
    };
};

// One session per attempt. Its agent leaves once the result marker is written.
const sessionsOf = (state: string): SessionManager & { calls: string[] } => {
    const attempts = new Map<string, AttemptId>();
    const observed = (id: string): Observed => {
        const attempt = attempts.get(id);
        const base = { busy: false, needsHuman: false, agentSessionId: null };
        if (attempt === undefined) {
            return { ...base, state: "gone", status: "not found" };
        }
        return existsSync(resultPath(attemptDir(state, attempt)))
            ? { ...base, state: "exited", status: "stopped" }
            : { ...base, state: "open", status: "idle" };
    };
    let created = 0;
    return fakeSessions({
        placement: async () => Promise.resolve({ ok: true, value: "Lab" }),
        create: async ({ attempt }) => {
            created += 1;
            const id = `session-${created}`;
            attempts.set(id, attempt as AttemptId);
            return Promise.resolve({ ok: true, value: { id, group: "Lab" } });
        },
        start: async () => Promise.resolve({ ok: true, value: undefined }),
        observe: async (id) => Promise.resolve({ ok: true, value: observed(id) }),
        capture: async () => Promise.resolve({ ok: true, value: "the last lines" }),
        remove: async (id) => {
            attempts.delete(id);
            return Promise.resolve({ ok: true, value: undefined });
        },
    });
};

const homeWithSkills = (): string => {
    const home = installHandoff(directories.make("home"), "Write the handoff.");
    const plugin = path.join(
        home,
        ".claude",
        "plugins",
        "cache",
        "mattpocock",
        "mattpocock-skills",
        "1",
    );
    put(path.join(plugin, "skills", "productivity", "grill-with-docs", "SKILL.md"), "Grill.\n");
    return home;
};

const configIn = (root: string): string => {
    const base = config();
    const file = path.join(directories.make("config"), "config.json");
    put(
        file,
        JSON.stringify({
            ...base,
            sources: {
                beads: { enabled: true, directory: root },
                github: { enabled: false, repos: [] },
                linear: { enabled: false },
            },
            workspace: { root },
            runner: { ...base.runner, updateCheckMinutes: 0 },
        }),
    );
    return file;
};

// `openspec list --json`, counted from the files of the directory it runs in.
const openspecIn =
    (directory: string): Exec =>
    async () => {
        const root = path.join(directory, "openspec", "changes");
        const changes = readdirSync(root).map((name) => {
            const { total, unchecked } = countTasks(
                readFileSync(path.join(root, name, "tasks.md"), "utf8"),
            );
            return { name, completedTasks: total - unchecked, totalTasks: total };
        });
        return Promise.resolve({ ok: true, stdout: JSON.stringify({ changes }) });
    };

interface Arranged {
    run: (...argv: string[]) => Promise<{ exit: number }>;
    commit: (message: string, files: Record<string, string>) => Promise<void>;
    git: Exec;
    state: string;
    repository: string;
    bare: string;
    task: ReturnType<typeof trackedTask>;
    held: HeldRepository;
    commands: string[][];
    others: string[];
    twgDirectories: Set<string>;
}

const unused: Exec = async () => Promise.resolve({ ok: false, error: "unused" });

const scenario = (): Arranged => {
    // Outside the workspace root, where a worktree would count as one more repository.
    const root = directories.make("root");
    const state = directories.make("state");
    const worktree = path.join(directories.make("worktrees"), "scratch");
    let seconds = 0;
    const now = (): Date => {
        seconds += 1;
        return new Date(NOW.getTime() + seconds * 1000);
    };
    const { repository, bare, git } = bitbucketClone(root);
    const task = trackedTask(now);
    const sessions = sessionsOf(state);
    const held: HeldRepository = { defaultBranch: "main", pullRequests: [] };
    const { twg, commands } = fakeTwg({ "acme/scratch": held });
    const twgDirectories = new Set<string>();
    const others: string[] = []; // the commands of `gh` and `ssh`, which this task never needs
    const never =
        (cli: string): Exec =>
        async (args) => {
            others.push([cli, ...args].join(" "));
            return Promise.resolve({ ok: false, error: `${cli} was not expected` });
        };
    const quota = limits({ claude: provider({ session: session(20), weekly: weekly(30) }) });
    const out: string[] = [];
    const err: string[] = [];
    const dependencies: MainDependencies = {
        now,
        env: { AUTONOMOUS_CONFIG: configIn(root), AUTONOMOUS_STATE: state, HOME: homeWithSkills() },
        quota: openUsageSource(fakeExec(quota)),
        login: fakeLogin(ANA),
        trackers: () => ({ ...trackers([], {}), beads: task.tracker }),
        judgement: async () => Promise.resolve({ ok: false, error: "unused" }),
        chezmoi: fakeChezmoi({ machineType: "personal" }, []),
        work: () => [task.reader],
        selection: async () => Promise.resolve({ ok: false, error: "unused" }),
        sessions: () => resolverOf(sessions),
        workspace: () =>
            fakeWorkspace({
                prepare: async (from, branch) => {
                    const isCreated = !existsSync(worktree);
                    if (isCreated) {
                        gitSync(["-C", from, "worktree", "add", "-b", branch, worktree, "main"]);
                    }
                    return Promise.resolve({
                        ok: true,
                        value: { path: worktree, created: isCreated },
                    });
                },
            }),
        naming: unused,
        advice: unused,
        forges: () =>
            createForges({
                git,
                hooked: git,
                ssh: never("ssh"),
                gh: () => never("gh"),
                twg: (directory) => {
                    twgDirectories.add(directory);
                    return twg();
                },
            }),
        context: () => ({ beads: task.context, github: task.context, linear: task.context }),
        openspec: async () => Promise.resolve({ ok: true, stdout: "2.0.0\n" }),
        openspecIn,
        git,
        plannotatorIn: () => unused,
        stdout: (text) => {
            out.push(text);
        },
        stderr: (text) => {
            err.push(text);
        },
        wait: async () => Promise.reject(new Error("wait was not expected")),
        stopSignal: () => {
            const { signal } = new AbortController();
            return signal;
        },
        signalLoop: () => {
            throw new Error("no signal was expected");
        },
        claude: unused,
        copyDir: directories.make("copy"),
    };

    // One command of the runner, with its exit code beside its report.
    const run = async (...argv: string[]): Promise<{ exit: number }> => {
        out.length = 0;
        const exit = await main(["--apply", ...argv, "--json"], dependencies);
        expect(err).toEqual([]);
        expect(out).toHaveLength(1);
        return { exit, ...(JSON.parse(out[0]!) as Record<string, unknown>) };
    };

    const commit = async (message: string, files: Record<string, string>): Promise<void> => {
        for (const [file, text] of Object.entries(files)) {
            put(path.join(worktree, file), text);
        }
        gitSync(["-C", worktree, "add", ...Object.keys(files)]);
        gitSync(["-C", worktree, "commit", "-m", message]);
        const pushed = await git(["-C", worktree, "push", "origin", BRANCH]);
        expect(pushed).toMatchObject({ ok: true });
    };

    return {
        run,
        commit,
        git,
        state,
        repository,
        bare,
        task,
        held,
        commands,
        others,
        twgDirectories,
    };
};

type Scenario = ReturnType<typeof scenario>;

const named = (commands: string[][], name: string): string[][] =>
    commands.filter((args) => args.slice(1).join(" ").startsWith(name));

// The next run finalises the attempt before it and launches the stage the task is in.
const launch = async ({ run, state }: Scenario, attempt: AttemptId): Promise<void> => {
    const report = await run("--task", TASK);
    expect(report).toMatchObject({ exit: 0, outcome: "advance" });
    const { data } = (report as unknown as { steps: { step: string; data: unknown }[] }).steps.find(
        ({ step }) => step === "launch",
    )!;
    expect(data).toMatchObject({ attempt: { id: attempt, state: "started" }, branch: BRANCH });
    expect(existsSync(promptPath(attemptDir(state, attempt)))).toBe(true);
};

const persist = async ({ run, state }: Scenario, attempt: AttemptId): Promise<void> => {
    writeFileSync(stageSummaryPath(attemptDir(state, attempt)), SUMMARY);
    expect(await run("--persist", attempt)).toMatchObject({ exit: 0, reasons: [] });
};

const leave = async ({ run }: Scenario, from: StageId, to: string): Promise<void> => {
    expect(await run("--transition", TASK, "--from", from)).toMatchObject({
        exit: 0,
        applied: true,
        reasons: [],
        task: { labels: expect.arrayContaining([to]) as string[] },
    });
};

// Publishes the entry, twice, and ends the attempt.
const close = async ({ run, state, commands }: Scenario, attempt: AttemptId): Promise<void> => {
    const dir = attemptDir(state, attempt);
    const sections = ["What I did", "Decisions", "Assumptions", "Next stage"];
    writeFileSync(
        logbookEntryPath(dir),
        sections.map((name) => `### ${name}\n\nnone\n`).join("\n"),
    );
    const written = (): number => named(commands, "pull-requests comment create").length;
    const before = written();
    for (const entry of ["published", "existing"]) {
        expect(await run("--log", attempt)).toMatchObject({
            exit: 0,
            entry,
            pullRequest: { number: 1 },
            receipt: logbookReceiptPath(dir),
            reasons: [],
            notes: [],
        });
        expect(written()).toBe(before + 1);
    }
    writeFileSync(
        resultPath(dir),
        JSON.stringify({
            schema: RESULT_SCHEMA,
            attempt,
            outcome: "completed",
            summary: "Done.",
            artifacts: [],
            finishedAt: NOW.toISOString(),
        }),
    );
};

const grill = async (given: Scenario): Promise<void> => {
    const attempt = attemptOf("grill-me");
    await launch(given, attempt);
    writeFileSync(definitionPath(attemptDir(given.state, attempt)), DEFINITION);
    await persist(given, attempt);
    expect(given.task.description()).toContain("The login loops.");
    const id = `transition:${TASK}`;
    expect(await given.run("--transition", TASK)).toMatchObject({
        exit: 0,
        applied: false,
        handoff: { questions: [{ id }] },
    });
    expect(await given.run("--answer", `${id}=AFK`)).toMatchObject({
        exit: 0,
        answers: [{ status: "applied" }],
    });
    // Nothing was committed, so the branch needs an empty commit to have a pull request.
    expect(await given.run("--pull-request", attempt, "--title", TITLE)).toMatchObject({
        exit: 0,
        emptyCommit: true,
        base: "main",
        pullRequest: {
            number: 1,
            url: "https://bitbucket.org/acme/scratch/pull-requests/1",
            title: `${TITLE} (${ID})`,
            action: "opened",
        },
        reasons: [],
    });
    await close(given, attempt);
};

const propose = async (given: Scenario): Promise<void> => {
    const attempt = attemptOf("proposal");
    await launch(given, attempt);
    await given.commit("docs: propose the widgets", {
        [PROPOSAL]: "# Add widgets\n",
        [TASKS]: "- [ ] 1.1 Add the widgets\n",
    });
    expect(await given.run("--pull-request", attempt)).toMatchObject({
        exit: 0,
        pullRequest: { number: 1, action: "reused" },
        reasons: [],
    });
    await persist(given, attempt);
    await leave(given, "proposal", "implement");
    await close(given, attempt);
};

const discard = async (given: Scenario, attempt: AttemptId): Promise<void> => {
    await launch(given, attempt);
    expect(given.task.labels()).toContain("taken");
    expect(await given.run("--discard", attempt)).toMatchObject({
        exit: 0,
        outcome: "advance",
        removed: { session: true, taken: true },
        notes: [], // what stopped the entry would be here
    });
    expect(given.task.labels()).not.toContain("taken");
};

const implement = async (given: Scenario): Promise<void> => {
    const attempt = attemptOf("implement", 2);
    await launch(given, attempt);
    await persist(given, attempt);
    expect(await given.run("--transition", TASK, "--from", "implement")).toMatchObject({
        exit: 3,
        applied: false,
        reasons: [`the change ${CHANGE} has 1 of 1 task unchecked`],
    });
    await given.commit("feat: add the widgets", {
        "src/widgets.ts": "export const widgets = [];\n",
        [TASKS]: "- [x] 1.1 Add the widgets\n",
    });
    await leave(given, "implement", "verify");
    await close(given, attempt);
};

const verify = async (given: Scenario): Promise<void> => {
    const attempt = attemptOf("verify");
    await launch(given, attempt);
    await persist(given, attempt);
    await leave(given, "verify", "code-review");
    await close(given, attempt);
};

it("takes a Bitbucket task from grill-me to the end of verify, with one pull request and no gh command", async () => {
    const given = scenario();
    await grill(given);
    await propose(given);
    await discard(given, attemptOf("implement"));
    await implement(given);
    await verify(given);

    // The next run ends the last attempt, and goes no further.
    expect(await given.run("--task", TASK)).toMatchObject({
        exit: 2,
        steps: expect.arrayContaining([
            expect.objectContaining({
                step: "launch",
                outcome: "wait",
                reasons: ["code-review is not supported on Bitbucket yet"],
            }),
        ]) as unknown[],
    });
    expect(given.task.labels().toSorted()).toEqual(
        ["AFK", "by-autonomous", "code-review", "personal", "scratch"].toSorted(),
    );

    const attempts = [
        [attemptOf("grill-me"), "completed"],
        [attemptOf("proposal"), "completed"],
        [attemptOf("implement"), "discarded"],
        [attemptOf("implement", 2), "completed"],
        [attemptOf("verify"), "completed"],
    ];
    const records = await listRecords(given.state);
    expect(records.map(({ id, state }) => [id, state])).toEqual(
        attempts.toSorted(([one = ""], [other = ""]) => (one < other ? -1 : 1)),
    );

    const { commands, held } = given;
    expect(named(commands, "pull-requests create")).toHaveLength(1);
    expect(held.pullRequests).toHaveLength(1);
    const [pullRequest] = held.pullRequests;
    expect(pullRequest).toMatchObject({ branch: BRANCH, base: "main", state: "OPEN", draft: true });

    // Bitbucket would show the runner's own form of the marker, an HTML comment.
    const stored = pullRequest?.comments ?? [];
    expect(stored.map((raw) => raw.trimStart().split("\n", 1)[0])).toEqual(
        attempts.map(([id]) => `[//]: # (autonomous:logbook ${id})`),
    );
    expect(stored.join("\n")).not.toContain("<!--");
    expect(stored[2]).toContain("discarded");
    // Git dates the commits by the machine's clock, not by the run's, so the entry may count those of
    // the proposal too: only the last one is checked.
    const last = await given.git(["-C", given.bare, "log", "-1", "--format=%h", BRANCH]);
    expect(stored[3]).toContain(`\`${last.ok ? last.stdout.trim() : "no commit"}\``);

    const own = commands.filter(([first]) => first !== "--version");
    const place = "--workspace acme --repo scratch";
    expect(own.filter((args) => !args.join(" ").includes(place))).toEqual([]);
    expect([...given.twgDirectories]).toEqual([tmpdir()]);
    expect(given.others).toEqual([]);

    // The origin named Bitbucket all along, and every commit reached the repository behind it.
    const head = async (directory: string): Promise<ExecResult> =>
        given.git(["-C", directory, "rev-parse", BRANCH]);
    expect(await given.git(["-C", given.repository, "remote", "get-url", "origin"])).toEqual({
        ok: true,
        stdout: `${ORIGIN}\n`,
    });
    expect(await head(given.bare)).toEqual(await head(given.repository));
}, 60_000);
