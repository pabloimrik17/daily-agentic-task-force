// A pull request that closes while the wrap-up prerequisites read: its base is then no longer
// known, and the default branch must not take its place (specs base-branch and wrap-up-stage).

import { afterEach, describe, expect, it } from "vitest";

import {
    developRepository,
    PULL_REQUEST,
    type DevelopRepository,
} from "../../pull-request/base-fixtures.ts";
import type { PullRequestLifecycle, PullRequests } from "../../pull-request/port.ts";
import { ALL_PASSED, CONFIG, prState } from "../../review-bots/test-fixtures.ts";
import { workTask } from "../../select/test-fixtures.ts";
import {
    installHandoff,
    loggingReaders,
    stageEnv,
    temporaryDirectories,
} from "../test-fixtures.ts";
import { wrapUpOf } from "./read.ts";
import { wrapUpStage } from "./stage.ts";

const BRANCH = "feature/work";

const directories = temporaryDirectories("closed-pull-request");

afterEach(async () => {
    await directories.removeAll();
});

// The branch is cut from `main`, so it adds its one change whether compared with `develop` or with
// `main`: a wrong base cannot stop the prerequisites for another reason.
const pushedFromMain = (): DevelopRepository => {
    const repository = developRepository(BRANCH);
    repository.git("reset", "--hard", "origin/main");
    repository.commit({ "openspec/changes/archive/2026-12-03-own/tasks.md": "- [x] 1.1 Done\n" });
    repository.push();
    return repository;
};

// When the pull request stops being open, once the round was read: before the lookup for the base
// to merge, or between that lookup and the read of its state. `never` is the control.
type Closing = "before the lookup" | "after the lookup" | "never";

const prerequisites = async (
    mergeStateStatus: "BEHIND" | "DIRTY",
    closing: Closing,
    lifecycle: PullRequestLifecycle = "CLOSED",
): ReturnType<typeof wrapUpStage.prerequisites> => {
    let current: PullRequestLifecycle = "OPEN";
    let isRoundRead = false;
    const readers = loggingReaders([], PULL_REQUEST);
    const port: Partial<PullRequests> = {
        find: async () => {
            const value = current === "OPEN" ? PULL_REQUEST : null;
            if (isRoundRead && closing === "after the lookup") {
                current = lifecycle;
            }
            return Promise.resolve({ ok: true, value });
        },
        state: async () =>
            Promise.resolve({
                ok: true,
                value: prState({ base: "develop", state: current, mergeStateStatus }),
            }),
        // Only the read of the round asks for the checks.
        checkRuns: async () => {
            isRoundRead = true;
            if (closing === "before the lookup") {
                current = lifecycle;
            }
            return Promise.resolve({ ok: true, value: ALL_PASSED });
        },
        commentRecords: async () => Promise.resolve({ ok: true, value: [] }),
        defaultBranch: async () => Promise.resolve({ ok: true, value: "main" }),
    };
    return wrapUpStage.prerequisites({
        ...stageEnv({
            repository: pushedFromMain().directory,
            branch: BRANCH,
            readers: { ...readers, pullRequests: { ...readers.pullRequests, ...port } },
            externalReview: { config: CONFIG, now: new Date("2026-12-04T12:00:00Z") },
        }),
        home: installHandoff(directories.make("home"), "Hand off."),
        task: workTask("linear", "DOT-121", ["personal", "AFK", "wrap-up"]),
    });
};

// The base the prompt would tell the agent to merge, or why there is no prompt.
const outcome = (ready: Awaited<ReturnType<typeof prerequisites>>): string =>
    ready.ok ? `launched, to merge ${wrapUpOf(ready.context).base}` : ready.reason;

describe("the pull request into develop closes while a wrap-up's prerequisites are read", () => {
    it.each([
        ["BEHIND", "before the lookup", "CLOSED"],
        ["BEHIND", "after the lookup", "CLOSED"],
        ["DIRTY", "before the lookup", "CLOSED"],
        ["DIRTY", "after the lookup", "CLOSED"],
        ["BEHIND", "after the lookup", "MERGED"],
    ] as const)(
        "%s, %s of the base to merge, %s: not launched, and the default branch is not its base",
        async (mergeState, closing, lifecycle) => {
            expect(outcome(await prerequisites(mergeState, closing, lifecycle))).toBe(
                `pull request #${PULL_REQUEST.number} is no longer the open pull request for branch ${BRANCH}`,
            );
        },
    );

    it.each(["BEHIND", "DIRTY"] as const)(
        "%s and still open: launched, to merge develop",
        async (mergeState) => {
            expect(outcome(await prerequisites(mergeState, "never"))).toBe(
                "launched, to merge develop",
            );
        },
    );
});
