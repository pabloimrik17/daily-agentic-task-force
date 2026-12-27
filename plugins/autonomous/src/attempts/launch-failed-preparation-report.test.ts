// What the report says of the branch when the preparation of the workspace fails (spec task-branch,
// "The report says how the branch is obtained" and "Preparation ends at the expected commit").

import { afterEach, describe, expect, it } from "vitest";

import { emptyContext } from "../context/shared.ts";
import type { Exec } from "../exec.ts";
import { workTask } from "../select/test-fixtures.ts";
import {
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
    commitFiles,
    copiedClones,
    gitWorktrunk,
    pushFiles,
    takeBranch,
} from "../workspace/clone-fixtures.ts";
import { worktrunkManager } from "../workspace/worktrunk.ts";
import { launchStep } from "./launch.ts";
import { tempState } from "./test-fixtures.ts";

const BRANCH = "feature/DOT-121-read-github-blockers";

const dirs = temporaryDirectories("launch-failed-preparation");

afterEach(() => dirs.removeAll());

const setUp = copiedClones(dirs, { name: "dotfiles", branch: BRANCH, change: "add-x" });

// The launch, with --apply, of a task in `proposal` on this machine's clone. Git is real.
function launching(clones: Clones, wt: Exec, git: Exec = isolatedGit) {
    provideWorkflow(clones.here, { skill: "openspec-propose", command: "propose" }, "skill");
    const readers = loggingReaders([], null);
    const value = { ...emptyContext(), createdAt: "2026-11-20T00:00:00Z" };
    const read = () => Promise.resolve({ ok: true as const, value });
    const base = selectedLaunch({
        calls: [],
        task: workTask("linear", "DOT-121", ["personal", "AFK", "proposal"], {
            title: "Read GitHub blockers",
        }),
        stage: "proposal",
        autonomy: "AFK",
        root: clones.root,
        state: dirs.track(tempState()),
        home: installHandoff(dirs.make("home"), "Write a handoff document."),
        worktree: "/unused/worktree",
        readers: { ...readers, context: { ...readers.context, read } },
        specs: [],
    });
    const io = { ...base.io, git, workspace: () => worktrunkManager(wt, git) };
    return launchStep.run({ ...base, io });
}

const onGitHubOnly = () => setUp();

function behind(): Clones {
    const clones = setUp();
    takeBranch(clones, BRANCH);
    pushFiles(clones, ["docs/adr/0001-more.md"]);
    return clones;
}

function same(): Clones {
    const clones = setUp();
    takeBranch(clones, BRANCH);
    return clones;
}

const timingOut: Exec = () => Promise.resolve({ ok: false, error: "wt timed out after 120 s" });

// A `wt` whose hook commits in the new worktree, so the check after it fails.
function movingOn(): Exec {
    const wt = gitWorktrunk(dirs.make("worktrees"));
    return async (args, input) => {
        const switched = await wt(args, input);
        if (switched.ok) {
            const { path } = JSON.parse(switched.stdout) as { path: string };
            commitFiles(path, ["src/hook.ts"]);
        }
        return switched;
    };
}

const MOVED = /\b(?:created|fast-forwarded)\b/;

describe.each([
    ["created", onGitHubOnly],
    ["fast-forwarded", behind],
] as const)("The local branch was %s, and then the preparation fails", (done, made) => {
    it.each([
        ["wt switch fails", () => timingOut],
        ["the worktree is not at the expected commit", movingOn],
    ])("%s: the report says what was done to the branch, and to which commit", async (_, wt) => {
        const clones = made();
        const commit = tipOf(clones.elsewhere, BRANCH)!;

        const { outcome, reasons } = await launching(clones, wt());

        expect(outcome, reasons.join("\n")).toBe("not-evaluable");
        expect(tipOf(clones.here, BRANCH)).not.toBeNull();
        const report = reasons.join("\n");
        expect(report).toContain(BRANCH);
        expect(report).toContain(commit.slice(0, 7));
        expect(report).toMatch(new RegExp(String.raw`\b${done}\b`));
    });
});

describe("The branch needed nothing, and then wt switch fails", () => {
    it("the report names the branch and the expected commit, and claims no move", async () => {
        const clones = same();
        const commit = tipOf(clones.here, BRANCH)!;

        const { outcome, reasons } = await launching(clones, timingOut);

        expect(outcome, reasons.join("\n")).toBe("not-evaluable");
        const report = reasons.join("\n");
        expect(report).toContain("timed out");
        expect(report).not.toMatch(MOVED);
        expect(report).toContain(BRANCH);
        expect(report).toContain(commit.slice(0, 7));
    });
});

describe("The branch could not be moved", () => {
    it.each([
        ["creation", onGitHubOnly, "--no-track"],
        ["fast-forward", behind, "--no-prune"],
    ] as const)("%s: the report claims no move", async (_, made, failing) => {
        const git: Exec = (args, input) =>
            args.includes(failing)
                ? Promise.resolve({ ok: false, error: "cannot lock ref" })
                : isolatedGit(args, input);
        const clones = made();
        const before = tipOf(clones.here, BRANCH);

        const { outcome, reasons } = await launching(clones, timingOut, git);

        expect(outcome, reasons.join("\n")).toBe("not-evaluable");
        expect(tipOf(clones.here, BRANCH)).toBe(before);
        expect(reasons.join("\n")).toContain("cannot lock ref");
        expect(reasons.join("\n")).not.toMatch(MOVED);
    });
});
