import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { launchStep } from "../../attempts/launch.ts";
import type { MergeReading } from "../../merge/guards.ts";
import { ATTEMPT_SCHEMA, type AttemptId, type AttemptRecord } from "../../attempts/record.ts";
import { attemptDir, promptPath } from "../../attempts/state.ts";
import { tempState as temporaryState } from "../../attempts/test-fixtures.ts";
import type { AutonomyLabel } from "../../label-contract/contract.ts";
import { task } from "../../label-triage/test-fixtures.ts";
import type { PullRequest } from "../../pull-request/port.ts";
import { CONFIG, run } from "../../review-bots/test-fixtures.ts";
import { workTask } from "../../select/test-fixtures.ts";
import type { SessionSpec } from "../../sessions/manager.ts";
import { fakeTextTrust } from "../../trust-fixtures.ts";
import type { TextTrust } from "../../trust.ts";
import { hitlTransition } from "../openspec-stage.ts";
import type { StageEnv, StagePromptInput } from "../stage.ts";
import {
    changeFiles,
    gitSync,
    loggingReaders,
    repositoryAdding,
    selectedLaunch,
    stageEnv,
    temporaryDirectories,
    TRUSTED_FACTS,
} from "../test-fixtures.ts";
import { READY_TO_MERGE_KEY, readyToMergeOf, type ReadyToMergeContext } from "./read.ts";
import { readyToMergeStage } from "./stage.ts";

const CHANGE = "add-ready-to-merge-stage";
const BRANCH = "feature/DOT-121-read-github-blockers";
const ATTEMPT: AttemptId = "linear:DOT-121:ready-to-merge:1";
// The head commit of loggingReaders' pull request.
const HEAD = "0ddba11";
const RUN_MD = join(import.meta.dirname, "../../../commands/run.md");

const PULL_REQUEST: PullRequest = {
    number: 90,
    url: "https://github.com/demo/repo/pull/90",
    title: "feat: read GitHub blockers (DOT-121)",
};

const MERGED = {
    ok: true as const,
    value: {
        state: "MERGED" as const,
        mergeStateStatus: "UNKNOWN",
        draft: false,
        mergeQueue: false,
        base: "main",
        head: { sha: HEAD, committedAt: "2026-01-01T00:00:00Z" },
        readyAt: null,
    },
};

const UNTRUSTED: TextTrust = {
    authorTrusted: false,
    description: { trusted: false, reason: "its author wrote it last" },
    title: { trusted: true },
};

const READING: MergeReading = { ...PULL_REQUEST, state: "OPEN", head: HEAD };

const workItem = (autonomy: AutonomyLabel = "AFK") =>
    workTask("linear", "DOT-121", ["personal", autonomy, "ready-to-merge"], {
        title: "Read GitHub blockers",
        description: "Read the blockers GitHub reports.",
    });

const directories = temporaryDirectories("ready-to-merge");

afterEach(async () => {
    await directories.removeAll();
});

function commitFile(repository: string, file: string, content: string): void {
    mkdirSync(dirname(join(repository, file)), { recursive: true });
    writeFileSync(join(repository, file), content);
    gitSync(["-C", repository, "add", file]);
    gitSync(["-C", repository, "commit", "-m", `add ${file}`]);
}

// The branch is pushed: the change is read on the pull request's head, `origin/<branch>`.
function repository(
    files: readonly string[] = changeFiles(CHANGE),
    directory = directories.make("repo"),
): string {
    repositoryAdding({ directory, origin: directories.make("origin"), branch: BRANCH }, files);
    gitSync(["-C", directory, "push", "-u", "origin", BRANCH]);
    return directory;
}

// A repository with no OpenSpec root, whose branch adds one source file.
function plainRepository(): string {
    const directory = directories.make("plain");
    const origin = directories.make("origin");
    gitSync(["-C", origin, "init", "--bare", "-b", "main"]);
    gitSync(["-C", directory, "init", "-b", "main"]);
    gitSync(["-C", directory, "remote", "add", "origin", origin]);
    commitFile(directory, "README.md", "x\n");
    gitSync(["-C", directory, "push", "-u", "origin", "main"]);
    gitSync(["-C", directory, "checkout", "-b", BRANCH]);
    commitFile(directory, "src/a.ts", "export {};\n");
    gitSync(["-C", directory, "push", "-u", "origin", BRANCH]);
    return directory;
}

async function prerequisites(repository_: string, env: Partial<StageEnv> = {}) {
    const calls: string[] = [];
    const ready = await readyToMergeStage.prerequisites(
        stageEnv({
            task: workItem(),
            repository: repository_,
            branch: BRANCH,
            readers: loggingReaders(calls, PULL_REQUEST),
            externalReview: { config: CONFIG, now: new Date("2026-01-01T01:00:00Z") },
            ...env,
        }),
    );
    return { ready, calls };
}

function readOf(ready: Awaited<ReturnType<typeof prerequisites>>["ready"]): ReadyToMergeContext {
    if (!ready.ok) {
        throw new Error(`expected the prerequisites to hold: ${ready.reason}`);
    }
    return readyToMergeOf(ready.context);
}

function attempt(): AttemptRecord {
    return {
        schema: ATTEMPT_SCHEMA,
        id: ATTEMPT,
        task: { source: "linear", id: "DOT-121", title: "Read GitHub blockers" },
        stage: "ready-to-merge",
        attempt: 1,
        state: "started",
        history: [{ state: "started", at: "2026-11-29T10:00:00Z" }],
        taken: { added: "2026-11-29T10:00:00Z", removed: null },
        workspace: {
            manager: "worktrunk",
            repository: "/home/me/repo",
            inferredFrom: "project",
            branch: BRANCH,
            path: "/home/me/repo-worktrees/feature-DOT-121",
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

function promptInput(autonomy: AutonomyLabel = "AFK"): StagePromptInput {
    const read: ReadyToMergeContext = {
        pullRequest: { ...READING, head: "4f2a9c1e0b7d" },
        change: {
            name: CHANGE,
            archived: false,
            dir: `openspec/changes/${CHANGE}`,
            unchecked: ["9.1 Write the README"],
        },
    };
    return {
        attempt: attempt(),
        task: workItem(autonomy),
        resultPath: `${attemptDir("/state", ATTEMPT)}/result.json`,
        context: { ...TRUSTED_FACTS, [READY_TO_MERGE_KEY]: JSON.stringify(read) },
    };
}

const prompt = (autonomy: AutonomyLabel = "AFK") => readyToMergeStage.prompt(promptInput(autonomy));

function launch(root: string, readers = loggingReaders([], PULL_REQUEST)) {
    const state = directories.track(temporaryState());
    const specs: SessionSpec[] = [];
    const ctx = selectedLaunch({
        calls: [],
        task: workItem(),
        stage: "ready-to-merge",
        autonomy: "AFK",
        root,
        state,
        home: directories.make("home"),
        worktree: directories.make("worktree"),
        readers,
        specs,
    });
    return { ctx, state, specs };
}

function launchRoot(): string {
    const root = directories.make("root");
    const repository_ = join(root, "dotfiles");
    mkdirSync(repository_);
    repository(changeFiles(CHANGE), repository_);
    return root;
}

describe("The ready to merge stage", () => {
    it("has its id and emoji, and declares no fixed arguments: its claude session is advised", () => {
        expect(readyToMergeStage.id).toBe("ready-to-merge");
        expect(readyToMergeStage.emoji).toBe("🚢");
        expect("agentArgs" in readyToMergeStage).toBe(false);
    });

    it("Launch: an AFK task whose prerequisites hold gets the attempt ready-to-merge:1 with sonnet at low effort", async () => {
        const root = launchRoot();
        const { ctx, state, specs } = launch(root);

        expect(await launchStep.run(ctx)).toMatchObject({
            outcome: "advance",
            data: { stage: "ready-to-merge", attempt: { id: ATTEMPT } },
        });
        expect(specs).toMatchObject([
            { tool: "claude", args: ["--model", "sonnet", "--effort", "low"] },
        ]);
        expect(specs[0]?.title).toMatch(/^🦾\|🌴🚢 .+ \(DOT-121\)$/);
        const written = readFileSync(promptPath(attemptDir(state, ATTEMPT)), "utf8");
        expect(written).toContain(`--transition linear:DOT-121 --from ready-to-merge`);
    });

    it("Repository without OpenSpec: no repository prerequisites, and the prerequisites hold with no change", async () => {
        expect("repositoryPrerequisites" in readyToMergeStage).toBe(false);
        const { ready } = await prerequisites(plainRepository());
        expect(readOf(ready)).toEqual({ pullRequest: READING, change: null });
    });
});

describe("Ready to merge prerequisites", () => {
    it("Guards hold: the stage can be launched, with the merge guards' reading in its context", async () => {
        const { ready, calls } = await prerequisites(repository());
        expect(readOf(ready)).toEqual({
            pullRequest: READING,
            change: {
                name: CHANGE,
                archived: false,
                dir: `openspec/changes/${CHANGE}`,
                unchecked: [],
            },
        });
        expect(calls).toEqual([
            `findAny:${BRANCH}`,
            "state:90",
            `checkRuns:${HEAD}`,
            "threads:90",
            "defaultBranch",
            "git fetch",
            "git diff",
            "git ls-tree",
            "git show",
        ]);
    });

    it("Failed check: no session is launched, and launch waits with the check's name", async () => {
        const root = launchRoot();
        const failing = loggingReaders([], PULL_REQUEST, undefined, {
            checkRuns: { ok: true, value: [run("typecheck", { conclusion: "failure" })] },
        });
        const { ctx, state, specs } = launch(root, failing);

        expect(await launchStep.run(ctx)).toMatchObject({
            outcome: "wait",
            reasons: [`the check typecheck concluded failure on ${HEAD}`],
        });
        expect(specs).toEqual([]);
        expect(readdirSync(state)).toEqual([]);
    });

    it("Pull request closed without a merge: the prerequisites fail, saying so, not as unreadable", async () => {
        const closed = {
            ok: true as const,
            value: {
                state: "CLOSED" as const,
                mergeStateStatus: "BLOCKED",
                draft: false,
                mergeQueue: false,
                base: "main",
                head: { sha: HEAD, committedAt: "2026-01-01T00:00:00Z" },
                readyAt: null,
            },
        };
        const { ready } = await prerequisites(repository(), {
            readers: loggingReaders([], PULL_REQUEST, undefined, { state: closed }),
        });
        expect(ready).toEqual({
            ok: false,
            reason: `pull request #90 of ${BRANCH} was closed without being merged`,
        });
    });

    it("fails for a branch whose pull request is already merged, naming it", async () => {
        const { ready } = await prerequisites(repository(), {
            readers: loggingReaders([], PULL_REQUEST, undefined, { state: MERGED }),
        });
        expect(ready).toEqual({
            ok: false,
            reason: `pull request #90 of ${BRANCH} is already merged`,
        });
    });

    it("Pull request already merged, text not trusted: the reason is the merged pull request, and no one's writing is read", async () => {
        const reads: string[] = [];
        const { ready } = await prerequisites(repository(), {
            readers: {
                ...loggingReaders([], PULL_REQUEST, undefined, { state: MERGED }),
                textTrust: fakeTextTrust(UNTRUSTED, reads).linear,
            },
        });
        expect(ready).toEqual({
            ok: false,
            reason: `pull request #90 of ${BRANCH} is already merged`,
        });
        expect(reads).toEqual([]);
    });

    it("Description edited by a stranger: fails once the guards hold and the change is read", async () => {
        const calls: string[] = [];
        const { ready } = await prerequisites(repository(), {
            readers: {
                ...loggingReaders(calls, PULL_REQUEST),
                textTrust: fakeTextTrust(UNTRUSTED, calls).linear,
            },
        });
        expect(ready).toMatchObject({
            ok: false,
            reason: expect.stringContaining("the description is not trusted") as string,
        });
        expect(ready).not.toHaveProperty("unreadable");
        expect(calls.slice(-2)).toEqual(["git show", "textTrust:DOT-121"]);
    });

    it("fails for a branch with no pull request", async () => {
        const { ready } = await prerequisites(repository(), { readers: loggingReaders([], null) });
        expect(ready).toEqual({ ok: false, reason: `the branch ${BRANCH} has no pull request` });
    });

    it("is unreadable when GitHub cannot be read", async () => {
        const { ready } = await prerequisites(repository(), {
            readers: loggingReaders([], PULL_REQUEST, undefined, {
                state: { ok: false, error: "gh failed: offline" },
            }),
        });
        expect(ready).toEqual({
            ok: false,
            reason: "cannot read the state of pull request #90: gh failed: offline",
            unreadable: true,
        });
    });

    it("is unreadable when the default branch cannot be read", async () => {
        const repository_ = repository();
        const readers = loggingReaders([], PULL_REQUEST);
        const pullRequests = {
            ...readers.pullRequests,
            defaultBranch: async () =>
                Promise.resolve({ ok: false as const, error: "gh failed: HTTP 502" }),
        };
        const { ready } = await prerequisites(repository_, {
            readers: { ...readers, pullRequests },
        });
        expect(ready).toEqual({
            ok: false,
            reason: `cannot read the default branch of ${repository_}: gh failed: HTTP 502`,
            unreadable: true,
        });
    });

    it("is unreadable when the change's tasks.md cannot be shown", async () => {
        const readers = loggingReaders([], PULL_REQUEST);
        const git: StageEnv["readers"]["git"] = async (args) =>
            args[2] === "show"
                ? Promise.resolve({ ok: false, error: "git failed: fatal: bad object" })
                : readers.git(args);
        const { ready } = await prerequisites(repository(), { readers: { ...readers, git } });
        expect(ready).toEqual({
            ok: false,
            reason: `reading openspec/changes/${CHANGE}/tasks.md on origin/${BRANCH}: git failed: fatal: bad object`,
            unreadable: true,
        });
    });
});

describe("What the prerequisites read reaches the question", () => {
    it("Change not archived: the reading says it is not archived and lists its two unchecked tasks", async () => {
        const repository_ = repository();
        commitFile(
            repository_,
            `openspec/changes/${CHANGE}/tasks.md`,
            "# Tasks\n\n- [x] 1.1 Baseline\n- [ ] 9.1 Write the README\n  - [ ] 9.2 Update the glossary\n",
        );
        gitSync(["-C", repository_, "push", "origin", BRANCH]);
        const { ready } = await prerequisites(repository_);
        expect(readOf(ready).change).toEqual({
            name: CHANGE,
            archived: false,
            dir: `openspec/changes/${CHANGE}`,
            unchecked: ["9.1 Write the README", "9.2 Update the glossary"],
        });
    });

    it("an archived change is read from the archive, as archived", async () => {
        const dated = `openspec/changes/archive/2026-11-29-${CHANGE}`;
        const repository_ = repository([`${dated}/proposal.md`]);
        commitFile(repository_, `${dated}/tasks.md`, "- [x] 1.1 Done\n- [ ] 10.2 Dry check\n");
        gitSync(["-C", repository_, "push", "origin", BRANCH]);
        const { ready } = await prerequisites(repository_);
        expect(readOf(ready).change).toEqual({
            name: CHANGE,
            archived: true,
            dir: dated,
            unchecked: ["10.2 Dry check"],
        });
    });

    it("a branch that adds design.md to a change whose tasks.md is on main still lists its unchecked tasks", async () => {
        const origin = directories.make("origin");
        const repository_ = directories.make("repo");
        gitSync(["-C", origin, "init", "--bare", "-b", "main"]);
        gitSync(["-C", repository_, "init", "-b", "main"]);
        gitSync(["-C", repository_, "remote", "add", "origin", origin]);
        commitFile(repository_, "openspec/specs/base/spec.md", "x\n");
        commitFile(repository_, `openspec/changes/${CHANGE}/proposal.md`, "x\n");
        commitFile(repository_, `openspec/changes/${CHANGE}/tasks.md`, "- [ ] 2.1 Implement\n");
        gitSync(["-C", repository_, "push", "-u", "origin", "main"]);
        gitSync(["-C", repository_, "checkout", "-b", BRANCH]);
        commitFile(repository_, `openspec/changes/${CHANGE}/design.md`, "x\n");
        gitSync(["-C", repository_, "push", "-u", "origin", BRANCH]);

        const { ready } = await prerequisites(repository_);
        expect(ready.ok ? readyToMergeOf(ready.context).change : ready).toEqual({
            name: CHANGE,
            archived: false,
            dir: `openspec/changes/${CHANGE}`,
            unchecked: ["2.1 Implement"],
        });
    });

    it("Branch without a change: the reading holds no change", async () => {
        const { ready } = await prerequisites(repository(["src/a.ts"]));
        expect(readOf(ready).change).toBeNull();
    });

    it("fails for a branch that adds more than one change, naming them", async () => {
        const { ready } = await prerequisites(
            repository([...changeFiles("one"), ...changeFiles("two")]),
        );
        expect(ready).toEqual({
            ok: false,
            reason: `${BRANCH} adds more than one OpenSpec change compared with origin/main: one, two`,
        });
    });
});

// origin, a local clone on BRANCH that adds CHANGE (pushed), and a second clone standing for
// GitHub and other machines.
function cloned(tasks: string) {
    const origin = directories.make("origin");
    const repository_ = directories.make("repo");
    gitSync(["-C", origin, "init", "--bare", "-b", "main"]);
    gitSync(["-C", repository_, "init", "-b", "main"]);
    gitSync(["-C", repository_, "remote", "add", "origin", origin]);
    commitFile(repository_, "openspec/specs/base/spec.md", "x\n");
    gitSync(["-C", repository_, "push", "-u", "origin", "main"]);
    gitSync(["-C", repository_, "checkout", "-b", BRANCH]);
    commitFile(repository_, `openspec/changes/${CHANGE}/proposal.md`, "x\n");
    commitFile(repository_, `openspec/changes/${CHANGE}/tasks.md`, tasks);
    gitSync(["-C", repository_, "push", "-u", "origin", BRANCH]);
    const other = join(directories.make("other"), "clone");
    gitSync(["clone", origin, other]);
    return { origin, repo: repository_, other };
}

const sha = (repository: string, ref: string): string =>
    execFileSync("git", ["-C", repository, "rev-parse", ref], {
        env: { PATH: process.env.PATH, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" },
    })
        .toString()
        .trim();

describe("The change is read on origin, fetched", () => {
    it("a branch updated with the default branch (GitHub's Update branch), pulled alone, adds one change", async () => {
        const { repo, other } = cloned("- [x] 1.1 Done\n");
        // Another pull request lands on main, archiving its own change.
        commitFile(other, "openspec/changes/archive/2026-11-30-other/proposal.md", "x\n");
        gitSync(["-C", other, "push", "origin", "main"]);
        // GitHub's "Update branch": main merged into the pull request's branch.
        gitSync(["-C", other, "checkout", BRANCH]);
        gitSync(["-C", other, "merge", "--no-edit", "main"]);
        gitSync(["-C", other, "push", "origin", BRANCH]);
        // The workspace pulls its own branch; origin/main is not refreshed by that.
        gitSync(["-C", repo, "pull", "--ff-only", "origin", BRANCH]);
        expect(sha(repo, BRANCH)).toBe(sha(other, BRANCH));
        expect(sha(repo, "origin/main")).not.toBe(sha(other, "main"));

        const { ready } = await prerequisites(repo);
        // Against GitHub's default branch, the branch adds exactly one change: CHANGE.
        expect(ready.ok ? readyToMergeOf(ready.context).change : ready).toEqual({
            name: CHANGE,
            archived: false,
            dir: `openspec/changes/${CHANGE}`,
            unchecked: [],
        });
    });

    it("the question's change facts come from the head commit the guards read, not from a local branch behind it", async () => {
        const { repo, other } = cloned("- [ ] 9.1 Write the README\n");
        // The pull request's head moves on GitHub: the task is checked there.
        gitSync(["-C", other, "checkout", BRANCH]);
        commitFile(other, `openspec/changes/${CHANGE}/tasks.md`, "- [x] 9.1 Write the README\n");
        gitSync(["-C", other, "push", "origin", BRANCH]);
        const head = sha(other, BRANCH);
        const state = {
            ok: true as const,
            value: {
                state: "OPEN" as const,
                mergeStateStatus: "CLEAN",
                draft: false,
                mergeQueue: false,
                base: "main",
                head: { sha: head, committedAt: "2026-01-01T00:00:00Z" },
                readyAt: null,
            },
        };

        const { ready } = await prerequisites(repo, {
            readers: loggingReaders([], PULL_REQUEST, undefined, { state }),
        });
        const read = ready.ok ? readyToMergeOf(ready.context) : null;
        expect(read?.pullRequest.head).toBe(head);
        // At the head commit the question will name, no task is unchecked.
        expect(read?.change).toEqual({
            name: CHANGE,
            archived: false,
            dir: `openspec/changes/${CHANGE}`,
            unchecked: [],
        });
    });
});

describe("The ready to merge prompt", () => {
    it("names the pull request and its head commit, and requests the transition from ready-to-merge", () => {
        const text = prompt();
        expect(text).toContain(
            '#90 "feat: read GitHub blockers (DOT-121)", https://github.com/demo/repo/pull/90',
        );
        expect(text).toContain("`4f2a9c1e0b7d`");
        expect(text).toContain(
            "`/autonomous:run --apply --transition linear:DOT-121 --from ready-to-merge`",
        );
    });

    it("AFK task: it tells the agent to ask the human, as for a task carrying HITL", () => {
        expect(prompt("AFK")).toBe(prompt("HITL"));
        expect(prompt("AFK")).toContain(
            "with the question tool (AskUserQuestion), exactly as it was handed off, whatever the task's autonomy",
        );
    });

    it("Nobody answers: the agent waits for as long as it takes and writes no marker", () => {
        const text = prompt();
        expect(text).toContain("Wait for the answer for as long as it takes.");
        expect(text).toContain("with no answer, write no result marker and stay");
    });

    it("passes the choice to answer mode unchanged, and writes completed after a merge, deferred after Later, nothing after a failure", () => {
        const text = prompt();
        expect(text).toContain("passes the human's choice to answer mode unchanged");
        expect(text).toContain("`merge@<head commit>` for `Merge` or `later` for `Later`");
        expect(text).toContain("after an applied `merge@…`, with its `outcome` left `completed`");
        expect(text).toContain("after an applied `later`, with its `outcome` set to `deferred`");
        expect(text).toContain(
            "write no result marker: tell the human the reason answer mode reported, and stop",
        );
    });

    it("the prompt does not ask and answer a second time after /autonomous:run --apply --transition", () => {
        const runMd = readFileSync(RUN_MD, "utf8");
        // run.md's own procedure, run by the stage session as step 1: it asks the handed-off
        // question (step 4) and passes the kept answer to answer mode (step 6), then the
        // session goes on to its next step.
        expect(runMd).toContain("Call AskUserQuestion once, with every question in the handoff's");
        expect(runMd).toContain(
            "For the merge question, the kept value is `merge@<head commit>` or `later`, passed as given.",
        );
        expect(runMd).toContain(
            "That ends\n   the command, not the turn of a session that ran it as a step of a stage",
        );
        // The other stages say so in their prompts.
        expect(
            hitlTransition(
                { task: "linear:DOT-121" } as never,
                { left: "verify", reached: "code-review" },
                "x",
            ),
        ).toContain("and applies the answer");
        // The ready to merge prompt does not tell the agent to ask again and answer again.
        const text = prompt();
        expect(text).not.toContain("2. Put the handed-off merge question to the human");
        expect(text).not.toContain("3. Pass the human's choice to answer mode unchanged");
    });
});

describe("The ready to merge briefing", () => {
    const repeated = "This is another attempt at this stage for this task.";

    it.each(["AFK", "HITL"] as const)(
        "%s task: the short version, with what the pull request changes",
        (autonomy) => {
            const text = prompt(autonomy);
            expect(text).toContain("\nBriefing:\n\n");
            expect(text).toContain(
                "In two or three sentences and at most 60 words, say what the task is for, where it stands and what its pull request changes.",
            );
        },
    );

    it("step 1 gives the briefing before it runs the transition", () => {
        expect(prompt()).toContain(
            "1. Give the human the briefing described below, then run `/autonomous:run --apply --transition linear:DOT-121 --from ready-to-merge`.",
        );
    });

    it("a refused transition does not repeat the briefing", () => {
        expect(prompt()).toContain(
            "tell the human the reason it reported, do not repeat the briefing, write no result marker, and stop.",
        );
    });

    it("says what changed only when the stage is repeated", () => {
        const input = promptInput();
        const second = { ...input, attempt: { ...input.attempt, attempt: 2 } };
        expect(prompt()).not.toContain(repeated);
        expect(readyToMergeStage.prompt(second)).toContain(repeated);
    });

    it("leaves the constraints unchanged", () => {
        expect(prompt()).toContain(
            [
                "Constraints:",
                "",
                "- The answer mode invocation made by the command of step 1 is the only command run for the merge. Never merge the pull request any other way: no `gh pr merge`, no `gh api` call, no other tool.",
                "- Never edit, commit or push anything on the task's branch, and change nothing on the pull request: no comment, review, label, or draft or ready change.",
                "- Close no task and change no label yourself: answer mode does it after the merge.",
            ].join("\n"),
        );
    });
});

describe("The stage never merges by hand and never changes the branch", () => {
    it("Merge command: the only command for the merge is the answer mode invocation; edits, commits and pushes are forbidden", () => {
        const text = prompt();
        expect(text).toContain(
            "The answer mode invocation made by the command of step 1 is the only command run for the merge.",
        );
        expect(text).toContain("no `gh pr merge`");
        expect(text).toContain("Never edit, commit or push anything on the task's branch");
    });
});

describe("Ready to merge completion", () => {
    it("Merged and closed: the completion check holds for a closed task", () => {
        expect(readyToMergeStage.completed(task("linear", "DOT-121", [], { closed: true }))).toBe(
            true,
        );
    });

    it("Marker without the merge: the completion check fails while the task is open", () => {
        expect(readyToMergeStage.completed(task("linear", "DOT-121", ["ready-to-merge"]))).toBe(
            false,
        );
    });

    it("the check of a deferred merge holds when the task carries ready-to-merge", () => {
        expect(readyToMergeStage.deferred?.(task("linear", "DOT-121", ["ready-to-merge"]))).toBe(
            true,
        );
        expect(readyToMergeStage.deferred?.(task("linear", "DOT-121", ["wrap-up"]))).toBe(false);
    });
});
