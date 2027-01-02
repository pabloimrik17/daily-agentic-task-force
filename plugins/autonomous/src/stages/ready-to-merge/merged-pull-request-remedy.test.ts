// The refusal of a task in ready-to-merge whose pull request a person merged, on a machine with no
// record of it (spec task-branch, "Branch deleted after a merge" and "A refusal excludes only its
// task": the reason names the branch, what is wrong with it and what to do about it). Nothing
// finishes such a task: a person closes it.

import { afterEach, describe, expect, it } from "vitest";

import { launchPrerequisites } from "../../attempts/stage-env.ts";
import { config } from "../../label-triage/test-fixtures.ts";
import type { PullRequest, PullRequestLifecycle } from "../../pull-request/port.ts";
import { prState } from "../../review-bots/test-fixtures.ts";
import { selectContext, workTask } from "../../select/test-fixtures.ts";
import { type Clones, copiedClones } from "../../workspace/clone-fixtures.ts";
import { gitSync, isolatedGit, loggingReaders, temporaryDirectories } from "../test-fixtures.ts";
import { readyToMergeStage } from "./stage.ts";

const BRANCH = "feature/DOT-9-old-title";
const TASK = workTask("linear", "DOT-9", ["personal", "AFK", "ready-to-merge"], {
    title: "Old title",
});

const PULL_REQUEST: PullRequest = {
    number: 90,
    url: "https://github.com/demo/repo/pull/90",
    title: "feat: old title (DOT-9)",
};

const dirs = temporaryDirectories("merged-remedy");

afterEach(() => dirs.removeAll());

const setUp = copiedClones(dirs, { name: "repo", branch: BRANCH, change: "add-x" });

function deleteOnGitHub({ elsewhere }: Clones): void {
    gitSync(["-C", elsewhere, "push", "origin", `:refs/heads/${BRANCH}`]);
}

function prerequisites({ here }: Clones, lifecycle: PullRequestLifecycle) {
    const state = { ok: true as const, value: prState({ state: lifecycle }) };
    const { context, pullRequests } = loggingReaders([], PULL_REQUEST, undefined, { state });
    const base = selectContext({ calls: [], readers: [] });
    const io = {
        ...base.io,
        git: isolatedGit,
        context: () => ({ beads: context, github: context, linear: context }),
        pullRequests: () => pullRequests,
    };
    return launchPrerequisites(readyToMergeStage, {
        run: { io, now: base.now },
        config: config(),
        task: TASK,
        repository: here,
        records: [],
    });
}

async function reasonFor(clones: Clones, lifecycle: PullRequestLifecycle): Promise<string> {
    const ready = await prerequisites(clones, lifecycle);
    expect(ready).toMatchObject({ ok: false });
    return ready.ok ? "" : ready.reason;
}

describe("A task in ready-to-merge with no record here", () => {
    it.each([
        ["and its branch is gone", deleteOnGitHub],
        ["and its branch is still on GitHub", () => undefined],
    ])(
        "whose pull request is merged %s: the reason names the branch, the merge and that the task is to be closed",
        async (_, arrange) => {
            const clones = setUp();
            arrange(clones);

            const reason = await reasonFor(clones, "MERGED");

            expect(reason).toContain(BRANCH);
            expect(reason).toMatch(/\bmerged\b/);
            expect(reason).toMatch(/\bclos(?:e|ing)\b/i);
            expect(reason).toMatch(/\btask\b|\bDOT-9\b/);
        },
    );

    it("whose pull request was closed without a merge: the reason is that one", async () => {
        const clones = setUp();
        deleteOnGitHub(clones);

        const reason = await reasonFor(clones, "CLOSED");

        expect(reason).toContain(BRANCH);
        expect(reason).toContain("closed without being merged");
    });

    it("whose pull request can be merged: the launch goes on", async () => {
        expect(await prerequisites(setUp(), "OPEN")).toMatchObject({
            ok: true,
            branch: BRANCH,
            plan: { action: "track" },
        });
    });
});
