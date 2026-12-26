import { readFileSync } from "node:fs";

import { afterEach, describe, expect, it } from "vitest";

import type { Exec } from "../exec.ts";
import type { PullRequest } from "../pull-request/port.ts";
import type { RunContext } from "../runner.ts";
import { selectStep } from "../select/step.ts";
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
import { clonesOf, commitAt, gitWorktrunk, pushFiles } from "../workspace/clone-fixtures.ts";
import { worktrunkManager } from "../workspace/worktrunk.ts";
import { launchStep } from "./launch.ts";
import { attemptDir, promptPath } from "./state.ts";
import { tempState } from "./test-fixtures.ts";

const CHANGE = "read-github-blockers";
const BRANCH = "feature/DOT-121-read-github-blockers";

const PULL_REQUEST: PullRequest = {
    number: 90,
    url: "https://github.com/demo/repo/pull/90",
    title: "feat: read GitHub blockers (DOT-121)",
};

const TASK = workTask("linear", "DOT-121", ["personal", "AFK", "verify"], {
    title: "Read GitHub blockers",
});

const dirs = temporaryDirectories("launch-branch-on-github");

afterEach(() => dirs.removeAll());

// A run on this machine's clone for a task whose branch another machine pushed. Git is real, and
// `wt` is the only part of the workspace that is not.
function secondMachine() {
    const clones = clonesOf(dirs.make("clones"), {
        name: "dotfiles",
        branch: BRANCH,
        change: CHANGE,
    });
    for (const workflow of ["verify", "update"]) {
        const skill = `openspec-${workflow}-change`;
        provideWorkflow(clones.here, { skill, command: workflow }, "skill");
    }
    const base = selectedLaunch({
        calls: [],
        task: TASK,
        stage: "verify",
        autonomy: "AFK",
        root: clones.root,
        state: dirs.track(tempState()),
        home: installHandoff(dirs.make("home"), "Write a handoff document."),
        worktree: "/unused/worktree",
        readers: loggingReaders([], PULL_REQUEST),
        specs: [],
    });
    const workspace = worktrunkManager(gitWorktrunk(dirs.make("worktrees")), isolatedGit);
    const io = { ...base.io, git: isolatedGit, workspace: () => workspace };
    const ctx: RunContext = { ...base, results: [], io };
    return { ctx, clones };
}

describe("A branch only on GitHub is continued", () => {
    it.fails("Verify on a second machine: select finds the change, and launch gets the pull request's head", async () => {
        const { ctx, clones } = secondMachine();

        const selected = await selectStep.run(ctx);

        expect(selected.outcome, selected.reasons.join("\n")).toBe("advance");
        expect(selected.data.selected).toMatchObject({ id: "DOT-121", stage: "verify" });

        const launched = await launchStep.run({ ...ctx, results: [selected] });

        expect(launched.outcome, launched.reasons.join("\n")).toBe("advance");
        const { path } = launched.data.workspace!;
        expect(await commitAt(path, "HEAD")).toBe(await commitAt(clones.elsewhere, BRANCH));
        expect(await commitAt(path, BRANCH)).toBe(await commitAt(path, "HEAD"));
        const prompt = promptPath(attemptDir(ctx.io.state, "linear:DOT-121:verify:1"));
        expect(readFileSync(prompt, "utf8")).toContain(`the OpenSpec change \`${CHANGE}\``);
    });

    it("Diff of a branch only on GitHub: a dry run's advice is given the branch's lines and files", async () => {
        const { ctx, clones } = secondMachine();
        pushFiles(clones, ["src/a.ts", "src/b.ts"]);
        const judged: (string | undefined)[] = [];
        const advice: Exec = (_args, input) => {
            judged.push(input);
            return Promise.resolve({ ok: false, error: "no advice in this test" });
        };
        const args = { ...ctx.args, apply: false };
        const dry: RunContext = { ...ctx, args, io: { ...ctx.io, advice } };
        const selected = await selectStep.run(dry);

        const launched = await launchStep.run({ ...dry, results: [selected] });

        expect(launched.outcome, launched.reasons.join("\n")).toBe("advance");
        expect(judged).toEqual([expect.stringMatching(/"lines": 2,\s*"files": 2/)]);
        expect(tipOf(clones.here, BRANCH)).toBeNull();
    });
});
