// The guards on leaving a stage and the merge question with a pull request into `develop`, in a real
// repository whose default branch is `main` (spec base-branch).

import { rm } from "node:fs/promises";

import { describe, expect, it, onTestFinished } from "vitest";

import type { TaskRef } from "../attempts/record.ts";
import { config, task, trackers } from "../label-triage/test-fixtures.ts";
import { developRepository } from "../pull-request/base-fixtures.ts";
import { changeFiles, isolatedGit } from "../stages/test-fixtures.ts";
import { runTransition, type TransitionReport } from "./mode.ts";
import {
    BRANCH,
    CHANGE,
    stateInReview,
    stateWithWorkspace,
    workTools,
    type Work,
} from "./test-fixtures.ts";

const REF: TaskRef = { source: "linear", id: "DOT-121" };
const TASKS = "- [x] 1.1 Done\n";

const ACTIVE = Object.fromEntries(changeFiles(CHANGE).map((file) => [file, TASKS]));
const ARCHIVED = { [`openspec/changes/archive/2026-12-03-${CHANGE}/tasks.md`]: TASKS };

type Leaving = "implement" | "wrap-up" | "ready-to-merge";

// The latest attempt's state directory. Wrap-up's guards read the quiet round its attempt published.
const stateOf = async (stage: Leaving, workspace: string): Promise<string> => {
    const { state } =
        stage === "wrap-up"
            ? await stateInReview(REF, { stage, quiet: true, workspace })
            : await stateWithWorkspace(REF, {}, workspace);
    onTestFinished(async () => rm(state, { recursive: true, force: true }));
    return state;
};

interface Left {
    report: TransitionReport;
    writes: string[]; // the tracker's label writes
    calls: string[]; // of the pull request port
}

// Transition mode on an AFK task in `stage`, whose finished work is pushed on a branch of `develop`.
const leave = async (stage: Leaving, work: Work = {}): Promise<Left> => {
    const repository = developRepository(BRANCH);
    repository.commit(stage === "implement" ? ACTIVE : ARCHIVED);
    repository.push();
    const calls: string[] = [];
    const tracked: string[] = [];
    const labels = (["verify", "ready-to-merge"] as const).map((name) => ({
        scope: "workspace" as const,
        name,
        colour: null,
    }));
    const report = await runTransition(
        REF,
        {
            ...workTools({ base: "develop", ...work }, calls),
            git: isolatedGit,
            config: config(),
            trackers: trackers(
                tracked,
                { linear: [task("linear", REF.id, ["personal", "AFK", stage])] },
                { linear: { createsLabels: true, labels } },
            ),
            state: await stateOf(stage, repository.directory),
        },
        new Date("2026-12-04T09:00:00Z"),
    );
    return { report, writes: tracked.filter((call) => /:(?:add|remove)Label:/.test(call)), calls };
};

describe("a pull request into another branch than the default one", () => {
    it.each([
        ["implement", "verify"],
        ["wrap-up", "ready-to-merge"],
    ] as const)("Leaving %s: the task's own change is read alone", async (stage, next) => {
        const { report, calls } = await leave(stage);

        expect(report.reasons).toEqual([]);
        expect(report).toMatchObject({ outcome: "advance", applied: true });
        expect(report.task?.labels).toEqual(["personal", "AFK", next]);
        expect(calls).not.toContain("pr defaultBranch");
    });

    it("Merge question: it is asked and names the task's change", async () => {
        const { report, writes, calls } = await leave("ready-to-merge");

        expect(report.reasons).toEqual([]);
        expect(report.handoff?.questions[0]?.question).toContain(
            `OpenSpec change ${CHANGE}: archived`,
        );
        expect(writes).toEqual([]);
        expect(calls).not.toContain("pr defaultBranch");
    });
});

describe("a base branch that cannot be read is never guessed", () => {
    const STAGES = ["implement", "wrap-up", "ready-to-merge"] as const;

    it.each(STAGES)(
        "%s, the pull request cannot be looked up: the failed read is the reason, and nothing is asked or written",
        async (stage) => {
            const { report, writes, calls } = await leave(stage, {
                findError: "gh failed: HTTP 502",
            });

            expect(report.reasons).toEqual([
                `cannot read the base branch of ${BRANCH}: gh failed: HTTP 502`,
            ]);
            expect(report).toMatchObject({ outcome: "not-evaluable", applied: false });
            expect(report).not.toHaveProperty("handoff");
            expect(writes).toEqual([]);
            expect(calls).not.toContain("pr defaultBranch");
        },
    );

    it.each(STAGES)(
        "%s, the base cannot be fetched: the failed fetch is the reason, and nothing is asked or written",
        async (stage) => {
            const { report, writes } = await leave(stage, { base: "gone" });

            expect(report.reasons).toEqual([
                expect.stringMatching(/^cannot fetch gone from origin: /),
            ]);
            expect(report).toMatchObject({ outcome: "not-evaluable", applied: false });
            expect(report).not.toHaveProperty("handoff");
            expect(writes).toEqual([]);
        },
    );
});
