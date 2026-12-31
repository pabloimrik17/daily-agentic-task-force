// What a stage change leaves on the open pull request (spec pull-request-labels).

import { rmSync, writeFileSync } from "node:fs";

import { afterEach, describe, expect, it, vi } from "vitest";

import { attemptId, type TaskRef } from "../attempts/record.ts";
import { attemptDir, receiptPath, recordPath, writeJsonAtomic } from "../attempts/state.ts";
import { tempState as temporaryState } from "../attempts/test-fixtures.ts";
import type { AutonomousConfig } from "../config.ts";
import type { Exec } from "../exec.ts";
import { config, task, trackers } from "../label-triage/test-fixtures.ts";
import type { ReadTask, Trackers } from "../label-triage/trackers/tracker.ts";
import { gitHubPullRequests } from "../pull-request/github.ts";
import type { PullRequestsFactory } from "../pull-request/port.ts";
import { exitCodeFor } from "../report.ts";
import type { AnswerRecord } from "../runner.ts";
import { transitionHandler } from "./answer.ts";
import { applyTransition } from "./apply.ts";
import type { GuardTools } from "./guards.ts";
import { runTransition, transitionQuestionId, type TransitionReport } from "./mode.ts";
import { runReturn, type ReturnReport } from "./return.ts";
import { transitionRow } from "./table.ts";
import { readTransitioned } from "./transitioned.ts";
import {
    BRANCH,
    fakeLabels,
    PULL_REQUEST,
    stateWithWorkspace,
    workTools,
    type FakeLabels,
    type Work,
} from "./test-fixtures.ts";

const REF: TaskRef = { source: "linear", id: "DOT-110" };
const STARTED = new Date("2026-12-31T09:00:00.000Z");
const REPOSITORY = "/w/dotfiles"; // the repository of the attempts of stateWithWorkspace
const WARNING = "warning: pull request labels:";

const kept: string[] = [];

afterEach(() => {
    for (const directory of kept.splice(0)) {
        rmSync(directory, { recursive: true, force: true });
    }
});

interface Given {
    ref?: TaskRef;
    labels: string[]; // the task's
    task?: Partial<ReadTask>;
    addLabelError?: string;
    shows?: Partial<FakeLabels>; // the pull request, as seen from the repository
    work?: Work;
    config?: AutonomousConfig;
}

interface Arranged {
    ref: TaskRef;
    state: string;
    workspace: string;
    trackers: Trackers;
    tools: GuardTools;
    shows: FakeLabels;
    config: AutonomousConfig;
}

// The worktree and the repository have a port each, and only the repository's shows the labels the
// tests read, so an update that asks from the worktree is seen.
const arrange = async (given: Given): Promise<Arranged> => {
    const ref = given.ref ?? REF;
    const { state, workspace } = await stateWithWorkspace(ref);
    kept.push(state, workspace);
    const shows = fakeLabels(given.shows);
    const inWorktree = workTools(given.work);
    const inRepository = workTools({ ...given.work, labels: shows });
    const pullRequests: PullRequestsFactory = (directory) =>
        (directory === REPOSITORY ? inRepository : inWorktree).pullRequests(directory);
    const listed = task(ref.source, ref.id, given.labels, given.task);
    const { addLabelError } = given;
    return {
        ref,
        state,
        workspace,
        trackers: trackers([], { [ref.source]: [listed] }, { [ref.source]: { addLabelError } }),
        tools: { ...inWorktree, pullRequests },
        shows,
        config: given.config ?? config(),
    };
};

const transitioning = async ({
    ref,
    state,
    trackers: fakes,
    tools,
    config: settings,
}: Arranged): Promise<TransitionReport> =>
    runTransition(ref, { config: settings, trackers: fakes, state, ...tools }, STARTED);

const answering = async (arranged: Arranged, value: string): Promise<AnswerRecord> => {
    const { ref, state, tools, trackers: fakes, config: settings } = arranged;
    const answers = [{ id: transitionQuestionId(ref), values: [value] }];
    const context = { config: settings, trackers: fakes };
    const [record] = await transitionHandler(state, tools).answer(answers, context);
    if (record === undefined) {
        throw new Error("no record");
    }
    return record;
};

const taskLabels = async ({ ref, trackers: fakes }: Arranged): Promise<string[]> => {
    const read = await fakes[ref.source].readTask(ref.id);
    return read.ok ? read.value.labels : [];
};

const noPort = (): never => {
    throw new Error("no such directory");
};

const warningsIn = (text: string): number => text.split(WARNING).length - 1;

describe("A stage change updates the pull request labels", () => {
    it("AFK transition: the pull request carries verify and no other stage label", async () => {
        const arranged = await arrange({
            labels: ["personal", "AFK", "implement"],
            shows: { carries: ["AFK", "implement", "by-autonomous"] },
        });

        const report = await transitioning(arranged);

        expect(report).toMatchObject({ applied: true, reasons: [] });
        expect(arranged.shows.carries).toEqual(["AFK", "by-autonomous", "verify"]);
    });

    it("Approved transition: the pull request carries verify and no other stage label", async () => {
        const arranged = await arrange({
            labels: ["work", "HITL", "implement"],
            shows: { carries: ["HITL", "implement", "by-autonomous"] },
        });

        const record = await answering(arranged, "verify");

        expect(record.status).toBe("applied");
        expect(warningsIn(record.detail)).toBe(0);
        expect(arranged.shows.carries).toEqual(["HITL", "by-autonomous", "verify"]);
    });

    it("Autonomy changed by a second grill: HITL and proposal, neither AFK nor grill-me", async () => {
        const arranged = await arrange({
            labels: ["personal", "AFK", "grill-me"],
            shows: { carries: ["AFK", "grill-me", "by-autonomous"] },
        });

        await answering(arranged, "HITL");

        expect(arranged.shows.carries).toEqual(["by-autonomous", "HITL", "proposal"]);
    });

    it("Transition not applied, refused: the pull request is not even read", async () => {
        const arranged = await arrange({
            labels: ["personal", "AFK", "implement"],
            work: { completed: 11 },
        });

        const report = await transitioning(arranged);

        expect(report.applied).toBe(false);
        expect(arranged.shows.calls).toEqual([]);
    });

    it("Transition not applied, failed: the pull request is not even read", async () => {
        const arranged = await arrange({
            labels: ["personal", "AFK", "implement"],
            addLabelError: "linear: offline",
        });

        const report = await transitioning(arranged);

        expect(report.applied).toBe(false);
        expect(arranged.shows.calls).toEqual([]);
    });

    it("GitHub issue of type Bug at a stage change: the pull request carries bug", async () => {
        const arranged = await arrange({
            ref: { source: "github", id: "o/r#7" },
            labels: ["personal", "AFK", "implement"],
            task: { bug: true },
        });

        await transitioning(arranged);

        expect(arranged.shows.carries).toEqual(["AFK", "verify", "by-autonomous", "bug"]);
    });

    it("GitHub issue of type Bug, answered: the pull request carries bug", async () => {
        const arranged = await arrange({
            ref: { source: "github", id: "o/r#7" },
            labels: ["personal", "HITL", "implement"],
            task: { bug: true },
        });

        await answering(arranged, "verify");

        expect(arranged.shows.carries).toEqual(["HITL", "verify", "by-autonomous", "bug"]);
    });

    it("a removed worktree gives no warning", async () => {
        const arranged = await arrange({ labels: ["personal", "grill-me"] });
        rmSync(arranged.workspace, { recursive: true });

        const record = await answering(arranged, "AFK");

        expect(record).toMatchObject({
            status: "applied",
            detail: "added AFK, proposal, removed grill-me on linear DOT-110, read back",
        });
        expect(arranged.shows.carries).toEqual(["AFK", "proposal", "by-autonomous"]);
    });
});

describe("Task without an open pull request", () => {
    it("Grill before its pull request: no label is written or created, and nothing is said", async () => {
        const arranged = await arrange({
            labels: ["personal", "grill-me"],
            work: { pullRequest: false },
        });

        const record = await answering(arranged, "AFK");

        expect(record.status).toBe("applied");
        expect(warningsIn(record.detail)).toBe(0);
        expect(arranged.shows.calls).toEqual([]);
    });
});

describe("A label failure is only a warning", () => {
    const changing = `${WARNING} changing the labels of #${PULL_REQUEST}: gh pr edit: HTTP 502`;
    const failures = { changeLabels: "gh pr edit: HTTP 502" };

    it("Transition: the task keeps its new stage, the report gives the warning once, exit 0", async () => {
        const arranged = await arrange({
            labels: ["personal", "AFK", "implement"],
            shows: { failures },
        });

        const report = await transitioning(arranged);

        expect(report).toMatchObject({ outcome: "advance", applied: true, reasons: [changing] });
        expect(exitCodeFor(report.outcome)).toBe(0);
        expect(await taskLabels(arranged)).toEqual(["personal", "AFK", "verify"]);
    });

    it("Transition, answered: applied, with the warning once in the detail", async () => {
        const arranged = await arrange({
            labels: ["personal", "HITL", "implement"],
            shows: { failures },
        });

        const record = await answering(arranged, "verify");

        expect(record).toMatchObject({
            status: "applied",
            detail: `added verify, removed implement on linear DOT-110, read back; ${changing}`,
        });
    });

    it("Task with no attempt here: the report warns that the pull request could not be found", async () => {
        const arranged = await arrange({ labels: ["personal", "AFK", "proposal"] });
        const elsewhere = temporaryState();
        kept.push(elsewhere);

        const report = await transitioning({ ...arranged, state: elsewhere });

        expect(report).toMatchObject({
            outcome: "advance",
            applied: true,
            reasons: [
                `${WARNING} finding the pull request: no attempt record of the task on this machine`,
            ],
        });
        expect(arranged.shows.calls).toEqual([]);
    });

    it("a port that cannot be made is a warning", async () => {
        const arranged = await arrange({ labels: ["personal", "AFK", "proposal"] });

        const report = await transitioning({
            ...arranged,
            tools: { ...arranged.tools, pullRequests: noPort },
        });

        expect(report).toMatchObject({
            applied: true,
            reasons: [`${WARNING} finding the pull request: no such directory`],
        });
    });

    // The mode reads the attempts before it writes, so only the apply step can meet this.
    it("attempts that cannot be read are a warning", async () => {
        const arranged = await arrange({ labels: ["personal", "AFK", "proposal"] });
        writeFileSync(
            recordPath(attemptDir(arranged.state, attemptId(REF, "implement", 1))),
            "not json",
        );

        const settled = await applyTransition({
            tracker: arranged.trackers.linear,
            ref: REF,
            row: transitionRow("proposal"),
            before: ["personal", "AFK", "proposal"],
            bug: false,
            state: arranged.state,
            tools: arranged.tools,
        });

        expect(settled.status).toBe("applied");
        expect(settled.notes).toHaveLength(1);
        expect(settled.notes?.[0]).toContain(
            `${WARNING} finding the pull request: reading the attempts: `,
        );
    });
});

describe("Nothing reads the labels of a pull request", () => {
    // Only a failed change makes the update return the label put by hand.
    it.each([
        ["brought in line", {}],
        ["left as it was", { changeLabels: "gh pr edit: HTTP 502" }],
    ])(
        "the task's stage leads, not a ready-to-merge on its pull request, %s",
        async (_, failures) => {
            const arranged = await arrange({
                labels: ["personal", "AFK", "implement"],
                shows: { carries: ["AFK", "ready-to-merge", "by-autonomous"], failures },
            });

            const report = await transitioning(arranged);

            expect(report).toMatchObject({
                applied: true,
                task: { labels: ["personal", "AFK", "verify"] },
            });
            expect(report).not.toHaveProperty("handoff");
            expect(await taskLabels(arranged)).toEqual(["personal", "AFK", "verify"]);
        },
    );
});

describe("One label that fails does not hold back the others", () => {
    it("Label that cannot be created: implement goes, the others stay, and verify is named", async () => {
        const arranged = await arrange({
            labels: ["personal", "AFK", "implement"],
            shows: {
                carries: ["AFK", "implement", "by-autonomous"],
                repository: ["AFK", "implement", "by-autonomous"],
                failures: { createLabel: "gh label create verify: HTTP 403" },
            },
        });

        const report = await transitioning(arranged);

        expect(arranged.shows.carries).toEqual(["AFK", "by-autonomous"]);
        expect(report).toMatchObject({
            applied: true,
            reasons: [
                `${WARNING} creating verify for #${PULL_REQUEST}: gh label create verify: HTTP 403`,
            ],
        });
    });
});

describe("Pull requests on a forge without labels", () => {
    // What gh 2.106.1 says in a clone whose only remote is bitbucket.org.
    const REFUSAL =
        "gh failed: none of the git remotes configured for this repository point to a known GitHub host. To tell gh about a new GitHub host, please use `gh auth login`";

    it("Bitbucket: no label command runs, the report says why, exit 0", async () => {
        const arranged = await arrange({ labels: ["work", "AFK", "proposal"] });
        const exec = vi.fn<Exec>().mockResolvedValue({ ok: false, error: REFUSAL });
        const pullRequests: PullRequestsFactory = (directory) =>
            gitHubPullRequests({ gh: exec, git: exec, hooked: exec }, directory);

        const report = await transitioning({
            ...arranged,
            tools: { ...arranged.tools, pullRequests },
        });

        expect(report).toMatchObject({
            applied: true,
            reasons: [
                `${WARNING} finding the pull request of ${BRANCH}: gh pr list --head ${BRANCH}: ${REFUSAL}`,
            ],
        });
        expect(exitCodeFor(report.outcome)).toBe(0);
        expect(exec.mock.calls.map(([args]) => args.slice(0, 2))).toEqual([["pr", "list"]]);
    });
});

describe("A return to the grill updates the pull request labels", () => {
    const ATTEMPT = attemptId(REF, "proposal", 1);

    // An open, persisted proposal attempt, as return mode needs.
    const returning = async (given: Given): Promise<Arranged> => {
        const arranged = await arrange(given);
        const ref = arranged.ref;
        const id = attemptId(ref, "proposal", 1);
        const { state, workspace } = await stateWithWorkspace(ref, {
            id,
            stage: "proposal",
            state: "started",
        });
        kept.push(state, workspace);
        await writeJsonAtomic(receiptPath(attemptDir(state, id)), { schema: "x" });
        return { ...arranged, state, workspace };
    };

    const run = async (arranged: Arranged, id = ATTEMPT): Promise<ReturnReport> =>
        runReturn(
            id,
            {
                config: arranged.config,
                trackers: arranged.trackers,
                state: arranged.state,
                pullRequests: arranged.tools.pullRequests,
            },
            STARTED,
        );

    it("Return to the grill: the pull request carries AFK and grill-me, and not proposal", async () => {
        const arranged = await returning({
            labels: ["personal", "AFK", "proposal"],
            shows: { carries: ["AFK", "proposal", "by-autonomous"] },
        });

        const report = await run(arranged);

        expect(report).toMatchObject({ outcome: "advance", reasons: [] });
        expect(arranged.shows.carries).toEqual(["AFK", "by-autonomous", "grill-me"]);
    });

    it("Second run after a cut-short return: the pull request is brought in line", async () => {
        const arranged = await returning({
            labels: ["personal", "AFK", "proposal", "grill-me"],
            task: { bug: true },
            shows: { carries: ["AFK", "proposal", "by-autonomous"] },
        });

        await run(arranged);

        expect(arranged.shows.carries).toEqual(["AFK", "by-autonomous", "grill-me", "bug"]);
    });

    it("Alias of a tracker: the pull request carries HITL and not human", async () => {
        const ref: TaskRef = { source: "beads", id: "repo-1" };
        const given = config();
        const beads = { ...given.sources.beads, aliases: { HITL: ["human"] } };
        const arranged = await returning({
            ref,
            labels: ["work", "human", "proposal"],
            config: { ...given, sources: { ...given.sources, beads } },
        });

        await run(arranged, attemptId(ref, "proposal", 1));

        expect(arranged.shows.carries).toEqual(["HITL", "grill-me", "by-autonomous"]);
    });

    it("a failure leaves the return recorded, with the warning among the reasons", async () => {
        const arranged = await returning({
            labels: ["personal", "AFK", "proposal"],
            shows: { failures: { pullRequestLabels: "gh pr view: HTTP 502" } },
        });

        const report = await run(arranged);

        expect(report).toMatchObject({
            outcome: "advance",
            reasons: [`${WARNING} reading the labels of #${PULL_REQUEST}: gh pr view: HTTP 502`],
        });
        expect(exitCodeFor(report.outcome)).toBe(0);
        expect(await taskLabels(arranged)).toEqual(["personal", "AFK", "grill-me"]);
        expect(await readTransitioned(attemptDir(arranged.state, ATTEMPT))).toMatchObject({
            ok: true,
            value: { answer: ["return"], by: "agent" },
        });
    });

    it("a return that is not applied reads no label", async () => {
        const arranged = await returning({
            labels: ["personal", "AFK", "proposal"],
            addLabelError: "linear: offline",
        });

        const report = await run(arranged);

        expect(report.outcome).toBe("not-evaluable");
        expect(arranged.shows.calls).toEqual([]);
    });
});
