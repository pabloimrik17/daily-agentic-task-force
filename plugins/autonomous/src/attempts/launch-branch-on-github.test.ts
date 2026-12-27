import { readFileSync } from "node:fs";

import { afterEach, describe, expect, it } from "vitest";

import { emptyContext } from "../context/shared.ts";
import type { Exec } from "../exec.ts";
import { answerLaunch } from "../hosts/answer-launch.ts";
import { HOST_REQUEST_SCHEMA } from "../hosts/request.ts";
import type { PullRequest } from "../pull-request/port.ts";
import type { RunContext } from "../runner.ts";
import { selectStep } from "../select/step.ts";
import { workTask } from "../select/test-fixtures.ts";
import {
    gitSync,
    installHandoff,
    isolatedGit,
    loggingReaders,
    provideWorkflow,
    selectedLaunch,
    temporaryDirectories,
    tipOf,
} from "../stages/test-fixtures.ts";
import {
    type Clones,
    commitAt,
    commitFiles,
    copiedClones,
    gitWorktrunk,
    pushFiles,
    readGit,
    takeBranch,
} from "../workspace/clone-fixtures.ts";
import { worktrunkManager } from "../workspace/worktrunk.ts";
import { launchStep } from "./launch.ts";
import { attemptDir, listRecords, promptPath } from "./state.ts";
import { tempState } from "./test-fixtures.ts";

const CHANGE = "read-github-blockers";
const BRANCH = "feature/DOT-121-read-github-blockers";

const PULL_REQUEST: PullRequest = {
    number: 90,
    url: "https://github.com/demo/repo/pull/90",
    title: "feat: read GitHub blockers (DOT-121)",
};

const WORKFLOWS = { verify: ["verify", "update"], proposal: ["propose"] } as const;

const dirs = temporaryDirectories("launch-branch-on-github");

afterEach(() => dirs.removeAll());

const setUp = copiedClones(dirs, { name: "dotfiles", branch: BRANCH, change: CHANGE });

// A run on this machine's clone for a task whose branch another machine pushed. Git is real, and
// `wt` is the only part of the workspace that is not.
function secondMachine(stage: "verify" | "proposal" = "verify", clones: Clones = setUp()) {
    for (const command of WORKFLOWS[stage]) {
        const skill = `openspec-${command}${stage === "verify" ? "-change" : ""}`;
        provideWorkflow(clones.here, { skill, command }, "skill");
    }
    const calls: string[] = [];
    const readers = loggingReaders([], stage === "verify" ? PULL_REQUEST : null);
    const value = { ...emptyContext(), createdAt: "2026-11-20T00:00:00Z" };
    const context = {
        ...readers.context,
        read: () => Promise.resolve({ ok: true as const, value }),
    };
    const base = selectedLaunch({
        calls,
        task: workTask("linear", "DOT-121", ["personal", "AFK", stage], {
            title: "Read GitHub blockers",
        }),
        stage,
        autonomy: "AFK",
        root: clones.root,
        state: dirs.track(tempState()),
        home: installHandoff(dirs.make("home"), "Write a handoff document."),
        worktree: "/unused/worktree",
        readers: { ...readers, context },
        specs: [],
    });
    const workspace = worktrunkManager(gitWorktrunk(dirs.make("worktrees")), isolatedGit);
    const io = { ...base.io, git: isolatedGit, workspace: () => workspace };
    const ctx: RunContext = { ...base, results: [], io };
    return { ctx, clones, calls };
}

// Selects the task, then launches it.
async function launched(ctx: RunContext) {
    const selected = await selectStep.run(ctx);
    expect(selected.outcome, selected.reasons.join("\n")).toBe("advance");
    return launchStep.run({ ...ctx, results: [selected] });
}

const dry = (ctx: RunContext): RunContext => ({ ...ctx, args: { ...ctx.args, apply: false } });

const short = (commit: string | null) => commit?.slice(0, 7);

describe("A branch only on GitHub is continued", () => {
    it("Verify on a second machine: select finds the change, and launch gets the pull request's head", async () => {
        const { ctx, clones } = secondMachine();

        const { outcome, reasons, data } = await launched(ctx);

        expect(outcome, reasons.join("\n")).toBe("advance");
        const { path } = data.workspace!;
        expect(await commitAt(path, "HEAD")).toBe(await commitAt(clones.elsewhere, BRANCH));
        expect(await commitAt(path, BRANCH)).toBe(await commitAt(path, "HEAD"));
        const prompt = promptPath(attemptDir(ctx.io.state, "linear:DOT-121:verify:1"));
        expect(readFileSync(prompt, "utf8")).toContain(`the OpenSpec change \`${CHANGE}\``);
    });

    it("Proposal on a second machine: the workspace holds the grill's commits", async () => {
        const { ctx, clones } = secondMachine("proposal");
        pushFiles(clones, ["docs/adr/0001-read-blockers.md"]);

        const { outcome, reasons, data } = await launched(ctx);

        expect(outcome, reasons.join("\n")).toBe("advance");
        const { path } = data.workspace!;
        expect(await commitAt(path, "HEAD")).toBe(await commitAt(clones.elsewhere, BRANCH));
        expect(readFileSync(`${path}/docs/adr/0001-read-blockers.md`, "utf8")).toBe("x\n");
    });

    it("Diff of a branch only on GitHub: a dry run's advice is given the branch's lines and files", async () => {
        const { ctx, clones } = secondMachine();
        pushFiles(clones, ["src/a.ts", "src/b.ts"]);
        const judged: (string | undefined)[] = [];
        const advice: Exec = (_args, input) => {
            judged.push(input);
            return Promise.resolve({ ok: false, error: "no advice in this test" });
        };

        const { outcome, reasons } = await launched(dry({ ...ctx, io: { ...ctx.io, advice } }));

        expect(outcome, reasons.join("\n")).toBe("advance");
        expect(judged).toEqual([expect.stringMatching(/"lines": 2,\s*"files": 2/)]);
        expect(tipOf(clones.here, BRANCH)).toBeNull();
    });
});

// The branch here, three commits behind GitHub.
function behind(): Clones {
    const clones = setUp();
    takeBranch(clones, BRANCH);
    for (const file of ["src/a.ts", "src/b.ts", "src/c.ts"]) {
        pushFiles(clones, [file]);
    }
    return clones;
}

function ahead(): Clones {
    const clones = setUp();
    takeBranch(clones, BRANCH);
    gitSync(["-C", clones.here, "checkout", BRANCH]);
    commitFiles(clones.here, ["src/here.ts"]);
    gitSync(["-C", clones.here, "checkout", "main"]);
    return clones;
}

function nowhere(): Clones {
    const clones = setUp();
    gitSync(["-C", clones.elsewhere, "push", "origin", `:refs/heads/${BRANCH}`]);
    return clones;
}

const localState = async ({ here }: Clones) => [
    await readGit(here, "for-each-ref", "refs/heads"),
    await readGit(here, "worktree", "list", "--porcelain"),
];

const aboutBranch = (reasons: readonly string[]) =>
    reasons.filter((reason) => reason.includes("the local branch"));

describe("The report says how the branch is obtained", () => {
    it("Dry run of a branch behind GitHub: by how many commits and to which one, and nothing changes", async () => {
        const { ctx, clones } = secondMachine("verify", behind());
        const before = await localState(clones);

        const { outcome, reasons } = await launched(dry(ctx));

        expect(outcome, reasons.join("\n")).toBe("advance");
        expect(reasons[1]).toBe(
            `would fast-forward the local branch ${BRANCH} by 3 commits, to GitHub's commit ${short(tipOf(clones.elsewhere, BRANCH))}`,
        );
        expect(await localState(clones)).toEqual(before);
    });

    it("Dry run of a branch only on GitHub: it would be created, and nothing changes", async () => {
        const { ctx, clones } = secondMachine();
        const before = await localState(clones);

        const { reasons } = await launched(dry(ctx));

        expect(reasons[1]).toBe(
            `would create the local branch ${BRANCH} at GitHub's commit ${short(tipOf(clones.elsewhere, BRANCH))}`,
        );
        expect(await localState(clones)).toEqual(before);
    });

    const onGitHub = ({ elsewhere }: Clones) => tipOf(elsewhere, BRANCH);

    it.each([
        ["track", "verify", setUp, onGitHub, "created the local branch %b at GitHub's commit %c"],
        [
            "fast-forward",
            "verify",
            behind,
            onGitHub,
            "fast-forwarded the local branch %b by 3 commits, to GitHub's commit %c",
        ],
        ["use", "verify", ahead, ({ here }: Clones) => tipOf(here, BRANCH), null],
        ["create", "proposal", nowhere, ({ here }: Clones) => tipOf(here, "main"), null],
    ] as const)("Applied launch, %s", async (_, stage, made, expected, line) => {
        const clones = made();
        const commit = expected(clones);
        const { ctx } = secondMachine(stage, clones);

        const { outcome, reasons, data } = await launched(ctx);

        expect(outcome, reasons.join("\n")).toBe("advance");
        expect(reasons[0]).toContain(`launched linear:DOT-121:${stage}:1`);
        expect(await commitAt(data.workspace!.path, "HEAD")).toBe(commit);
        expect(await commitAt(data.workspace!.path, BRANCH)).toBe(commit);
        const said = line?.replace("%b", BRANCH).replace("%c", short(commit)!);
        expect(aboutBranch(reasons)).toEqual(said === undefined ? [] : [said]);
    });

    it("says it too when the launch fails after the preparation, after the error", async () => {
        const { ctx } = secondMachine();
        const trackers: RunContext["io"]["trackers"] = (config) => {
            const real = ctx.io.trackers(config);
            const addLabel = () => Promise.resolve({ ok: false as const, error: "linear is down" });
            return { ...real, linear: { ...real.linear, addLabel } };
        };

        const { outcome, reasons } = await launched({ ...ctx, io: { ...ctx.io, trackers } });

        expect(outcome).toBe("not-evaluable");
        expect(reasons).toEqual([
            expect.stringContaining("linear is down"),
            expect.stringContaining("created the local branch"),
        ]);
    });

    it("Launched for another machine's loop: the host's answer carries the line", async () => {
        const { ctx } = secondMachine();
        const request = {
            schema: HOST_REQUEST_SCHEMA,
            op: "launch",
            launch: "launch-1",
            loopMachine: "laptop",
            task: { source: "linear", id: "DOT-121" },
            stage: "verify",
        } as const;

        const answer = await answerLaunch(request, {
            ctx,
            now: () => ctx.now,
            copyDir: "/unused/copy",
            openspecIn: () => ctx.io.openspec,
        });

        expect(answer).toMatchObject({
            outcome: "launched",
            warnings: [expect.stringContaining(`created the local branch ${BRANCH}`)],
        });
    });
});

describe("Preparation ends at the expected commit", () => {
    it("Branch moved after the reading: the launch fails with both commits, before the record and taken", async () => {
        const { ctx, clones, calls } = secondMachine("verify", ahead());
        const read = tipOf(clones.here, BRANCH);
        // The naming runs between the reading and the preparation.
        const naming: Exec = () => {
            gitSync(["-C", clones.here, "checkout", BRANCH]);
            commitFiles(clones.here, ["src/later.ts"]);
            gitSync(["-C", clones.here, "checkout", "main"]);
            return Promise.resolve({ ok: false, error: "no naming in this test" });
        };

        const { outcome, reasons, data } = await launched({ ...ctx, io: { ...ctx.io, naming } });

        const added = tipOf(clones.here, BRANCH);
        expect(added).not.toBe(read);
        expect(outcome).toBe("not-evaluable");
        expect(reasons).toEqual([expect.stringContaining(`the branch ${BRANCH} is at ${added}`)]);
        expect(reasons[0]).toContain(`not at the expected ${read}`);
        expect(data).toMatchObject({ workspace: null, attempt: null });
        expect(await listRecords(ctx.io.state)).toEqual([]);
        expect(calls.filter((call) => call.includes("addLabel"))).toEqual([]);
    });
});
