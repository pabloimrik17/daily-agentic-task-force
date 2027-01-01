import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { attemptId, type TaskRef } from "../attempts/record.ts";
import { attemptDir, writeRecord } from "../attempts/state.ts";
import { record, tempState as temporaryState } from "../attempts/test-fixtures.ts";
import { guardsOnLeaving, uncheckedOnLeaving } from "./guards.ts";
import { unpublishedReasons } from "./receipt.ts";
import { comment, run, thread } from "../review-bots/test-fixtures.ts";
import { digestOf } from "../publish/receipt.ts";
import { QA_RECEIPT_SCHEMA, writeQaReceipt } from "../qa-comment/receipt.ts";
import { replayRecord, replayScenario } from "../qa-comment/test-fixtures.ts";
import {
    BRANCH,
    CHANGE,
    QA_RECORD,
    QA_SKIP_RECORD,
    qaScenario,
    stateInReview,
    stateWithWorkspace,
    workTools,
    type Reviewed,
    type Work,
} from "./test-fixtures.ts";

const TASK: TaskRef = { source: "linear", id: "DOT-121" };

const kept: string[] = [];

afterEach(() => {
    for (const directory of kept.splice(0)) {
        rmSync(directory, { recursive: true, force: true });
    }
});

async function leaving(
    work: Work = {},
    calls: string[] = [],
    stage: "implement" | "verify" | "code-review" = "implement",
): Promise<string[]> {
    const { state, workspace } = await stateWithWorkspace(TASK);
    kept.push(state, workspace);
    return guardsOnLeaving(stage, TASK, state, workTools(work, calls));
}

describe("guards: Leaving implement needs the work finished", () => {
    it("Unchecked task: the change and the count unchecked are named", async () => {
        expect(await leaving({ completed: 11, total: 12 })).toEqual([
            `the change ${CHANGE} has 1 of 12 tasks unchecked`,
        ]);
    });

    it("Uncommitted changes: the working tree is named", async () => {
        expect(await leaving({ status: " M src/a.ts\n?? src/b.ts\n" })).toEqual([
            "the working tree has 2 uncommitted changes",
        ]);
    });

    it("Unpushed commits: the count is named", async () => {
        expect(await leaving({ ahead: 2 })).toEqual([
            `the branch ${BRANCH} has 2 commits origin/${BRANCH} lacks`,
        ]);
    });

    it("No workspace: a task with no attempt has none to check", async () => {
        const state = temporaryState();
        kept.push(state);
        const calls: string[] = [];

        const reasons = await guardsOnLeaving("implement", TASK, state, workTools({}, calls));

        expect(reasons).toEqual(["there is no workspace to check: the task has no attempt"]);
        expect(calls).toEqual([]);
    });

    it("Work finished: every task checked, a clean working tree and a pushed branch pass", async () => {
        const calls: string[] = [];

        expect(await leaving({}, calls)).toEqual([]);
        expect(calls).toEqual([
            "git fetch --prune origin",
            `pr find ${BRANCH}`,
            "pr state 7",
            "git fetch origin +refs/heads/main:refs/remotes/origin/main",
            `git merge-base origin/main HEAD`,
            "git diff --name-only --no-renames --diff-filter=A 5ca1ab1e HEAD -- openspec/changes/",
            "openspec list --json",
            "git status --porcelain --untracked-files=normal",
            `git rev-parse --verify --quiet origin/${BRANCH}`,
            `git rev-list --count origin/${BRANCH}..HEAD`,
        ]);
    });

    it("a released workspace has none to check: its path is gone", async () => {
        const { state, workspace } = await stateWithWorkspace(TASK);
        kept.push(state);
        rmSync(workspace, { recursive: true });
        const calls: string[] = [];

        const reasons = await guardsOnLeaving("implement", TASK, state, workTools({}, calls));

        expect(reasons).toEqual([`there is no workspace to check: ${workspace} no longer exists`]);
        expect(calls).toEqual([]);
    });

    it("a branch with no remote branch counts as unpushed", async () => {
        expect(await leaving({ remote: false })).toEqual([
            `the branch ${BRANCH} has no remote branch origin/${BRANCH}, so its commits are unpushed`,
        ]);
    });

    it("every reason that holds is reported, in the order of the spec", async () => {
        const reasons = await leaving({ completed: 3, total: 12, status: "?? a.ts\n", ahead: 1 });

        expect(reasons).toEqual([
            `the change ${CHANGE} has 9 of 12 tasks unchecked`,
            "the working tree has 1 uncommitted change",
            `the branch ${BRANCH} has 1 commit origin/${BRANCH} lacks`,
        ]);
    });

    it("a failed fetch is a reason, and the other checks still run", async () => {
        expect(await leaving({ fetchError: "git fetch: no network", status: "?? a.ts\n" })).toEqual(
            [
                "fetching origin in the workspace: git fetch: no network",
                "cannot fetch main from origin: git fetch: no network",
                "the working tree has 1 uncommitted change",
            ],
        );
    });

    // `attempt` counts per stage, so the proposal's 9 says nothing of which attempt is latest.
    it("the latest attempt of any stage holds the workspace, by creation time", async () => {
        const { state, workspace } = await stateWithWorkspace(TASK);
        kept.push(state, workspace);
        const { workspace: stale } = record();
        await writeRecord(
            state,
            record({
                id: "linear:DOT-121:proposal:9",
                task: { ...TASK, title: "Implementation stage" },
                stage: "proposal",
                attempt: 9,
                history: [{ state: "completed", at: "2026-01-01T00:00:00.000Z" }],
                workspace: { ...stale, path: join(state, "gone") },
            }),
        );

        expect(await guardsOnLeaving("implement", TASK, state, workTools())).toEqual([]);
    });

    it("the stages that have no guards pass without running a command", async () => {
        const state = temporaryState();
        kept.push(state);
        const calls: string[] = [];

        expect(await guardsOnLeaving("proposal", TASK, state, workTools({}, calls))).toEqual([]);
        expect(calls).toEqual([]);
    });
});

describe("guards: Leaving verify needs the work finished", () => {
    it("Uncommitted fix: the working tree is named", async () => {
        expect(await leaving({ status: " M src/a.ts\n" }, [], "verify")).toEqual([
            "the working tree has 1 uncommitted change",
        ]);
    });

    it("Unpushed fix: the count is named", async () => {
        expect(await leaving({ ahead: 1 }, [], "verify")).toEqual([
            `the branch ${BRANCH} has 1 commit origin/${BRANCH} lacks`,
        ]);
    });

    it("Work finished: every task checked, a clean working tree and a pushed branch pass", async () => {
        const calls: string[] = [];
        const reasons = await leaving({}, calls, "verify");
        const implementCalls: string[] = [];
        await leaving({}, implementCalls);

        expect(reasons).toEqual([]);
        expect(calls).toEqual(implementCalls);
        expect(calls).toContain("openspec list --json");
    });

    it("an unchecked task of the change is named, as for implement", async () => {
        expect(await leaving({ completed: 3, total: 4 }, [], "verify")).toEqual([
            `the change ${CHANGE} has 1 of 4 tasks unchecked`,
        ]);
    });
});

describe("guards: Leaving code-review needs the work finished", () => {
    it("Uncommitted fix: the working tree is named", async () => {
        expect(await leaving({ status: " M src/a.ts\n" }, [], "code-review")).toEqual([
            "the working tree has 1 uncommitted change",
        ]);
    });

    it("Unpushed fix: the commit the remote branch lacks is named", async () => {
        expect(await leaving({ ahead: 1 }, [], "code-review")).toEqual([
            `the branch ${BRANCH} has 1 commit origin/${BRANCH} lacks`,
        ]);
    });

    it("Unchecked task: every reason that holds comes back", async () => {
        expect(
            await leaving(
                { completed: 11, total: 12, status: " M a.ts\n", ahead: 2 },
                [],
                "code-review",
            ),
        ).toEqual([
            `the change ${CHANGE} has 1 of 12 tasks unchecked`,
            "the working tree has 1 uncommitted change",
            `the branch ${BRANCH} has 2 commits origin/${BRANCH} lacks`,
        ]);
    });

    it("Work finished: the three checks of verify run and pass", async () => {
        const calls: string[] = [];

        expect(await leaving({}, calls, "code-review")).toEqual([]);
        expect(calls).toHaveLength(10);
    });
});

describe("guards: Leaving qa needs the work finished and a current QA comment", () => {
    async function assuring(reviewed: Reviewed = {}, work: Work = {}, calls: string[] = []) {
        const made = await stateInReview(TASK, { stage: "qa", ...reviewed });
        kept.push(made.state, made.workspace);
        const reasons = await guardsOnLeaving("qa", TASK, made.state, workTools(work, calls));
        return { ...made, reasons };
    }

    const publishIt = (attempt: string) =>
        `publish it with --apply --qa-comment ${attempt}, or discard the attempt`;

    it("Uncommitted fix: the working tree is named", async () => {
        const { reasons } = await assuring({}, { status: " M src/a.ts\n" });

        expect(reasons).toEqual(["the working tree has 1 uncommitted change"]);
    });

    it("QA comment never published: the attempt and the missing QA comment receipt are named", async () => {
        const { reasons, attempt, dir } = await assuring({ commented: null });

        expect(reasons).toEqual([
            `qa attempt ${attempt} has no QA comment receipt at ${join(dir, "qa-published.json")}, ` +
                `so its QA comment is not published; ${publishIt(attempt)}`,
        ]);
    });

    it("QA comment out of date: a qa.json changed after its QA comment was published is named", async () => {
        const changed = await assuring({ qa: `${QA_RECORD.trim()}\n\n` });
        const removed = await assuring({ qa: null });
        const stale = (attempt: string) =>
            `qa attempt ${attempt} has a qa.json that differs from the one its QA comment shows, ` +
            `so its QA comment is not current; ${publishIt(attempt)}`;

        expect(changed.reasons).toEqual([stale(changed.attempt)]);
        expect(removed.reasons).toEqual([stale(removed.attempt)]);
    });

    it("QA skip: a current receipt of the short QA comment passes", async () => {
        const skip = QA_SKIP_RECORD;

        const { reasons } = await assuring({ qa: skip, commented: digestOf(skip) });

        expect(reasons).toEqual([]);
    });

    it("Everything in place: the work guards of a code review run and pass, and the pull request is read for its base branch alone", async () => {
        const calls: string[] = [];

        const { reasons } = await assuring({}, {}, calls);

        expect(reasons).toEqual([]);
        expect(calls).toHaveLength(10);
        expect(calls.filter((call) => call.startsWith("pr "))).toEqual([
            `pr find ${BRANCH}`,
            "pr state 7",
        ]);
    });

    it("every reason that holds comes back: the work and the QA comment", async () => {
        const { reasons, attempt } = await assuring({ commented: null }, { ahead: 1 });

        expect(reasons).toHaveLength(2);
        expect(reasons[0]).toBe(`the branch ${BRANCH} has 1 commit origin/${BRANCH} lacks`);
        expect(reasons[1]).toContain(`qa attempt ${attempt} has no QA comment receipt`);
    });

    it("a QA comment receipt that cannot be read is a reason, not a crash", async () => {
        const made = await stateInReview(TASK, { stage: "qa" });
        kept.push(made.state, made.workspace);
        writeFileSync(join(made.dir, "qa-published.json"), "not json");

        const reasons = await guardsOnLeaving("qa", TASK, made.state, workTools());

        expect(reasons).toHaveLength(1);
        expect(reasons[0]).toContain("is not valid JSON");
    });

    it("a task with no open attempt of the stage is checked for its work only", async () => {
        const { state, workspace } = await stateWithWorkspace(TASK);
        kept.push(state, workspace);

        expect(await guardsOnLeaving("qa", TASK, state, workTools())).toEqual([]);
    });
});

describe("guards: Leaving qa needs no failed scenario", () => {
    async function leavingQa(qa: string) {
        const made = await stateInReview(TASK, { stage: "qa", qa, commented: digestOf(qa) });
        kept.push(made.state, made.workspace);
        const reasons = await guardsOnLeaving("qa", TASK, made.state, workTools());
        return { ...made, reasons };
    }

    const withScenarios = (...scenarios: unknown[]) =>
        JSON.stringify({ ...JSON.parse(QA_RECORD), scenarios });

    it("Failed scenario: the attempt and each failed scenario are named in one reason", async () => {
        const { reasons, attempt } = await leavingQa(
            withScenarios(
                qaScenario("failed", "s6"),
                qaScenario("passed", "s1"),
                qaScenario("failed", "s7"),
            ),
        );

        expect(reasons).toEqual([
            `qa attempt ${attempt} has the failed scenarios s6, s7 in its qa.json, so the QA is not finished: ` +
                "a failed scenario is fixed, flaky when no repeat of its reproduction fails, pre-existing, or the attempt is blocked",
        ]);
    });

    it("Flaky scenario: a current qa.json whose scenario s4 is flaky is no reason", async () => {
        const { reasons } = await leavingQa(
            withScenarios(qaScenario("flaky", "s4"), qaScenario("passed", "s1")),
        );

        expect(reasons).toEqual([]);
    });

    it("a record whose scenarios all passed is no reason", async () => {
        const { reasons } = await leavingQa(withScenarios(qaScenario("passed", "s1")));

        expect(reasons).toEqual([]);
    });

    it("Record that cannot be read: a current qa.json that is not a valid record is refused", async () => {
        const { reasons, attempt } = await leavingQa('{"schema":"autonomous.qa.v1"}');

        expect(reasons).toHaveLength(1);
        expect(reasons[0]).toContain(
            `qa attempt ${attempt} has a qa.json that cannot be read, so its verdicts are unknown: `,
        );
        expect(reasons[0]).toContain("is invalid: $.commit must be a string");
    });
});

describe("guards: Leaving external-review needs a quiet round", () => {
    async function rounding(reviewed: Reviewed = {}, work: Work = {}, calls: string[] = []) {
        const made = await stateInReview(TASK, {
            stage: "external-review",
            attempt: 2,
            quiet: true,
            ...reviewed,
        });
        kept.push(made.state, made.workspace);
        const reasons = await guardsOnLeaving(
            "external-review",
            TASK,
            made.state,
            workTools(work, calls),
        );
        return { ...made, reasons };
    }

    const notQuiet = (attempt: string, dir: string) =>
        `external-review attempt ${attempt} has a publish receipt at ${join(dir, "published.json")} ` +
        "that is not a quiet round's, so the external review is not over; leave the task to its next round, or discard the attempt";

    it("Round not quiet: the publish receipt is named", async () => {
        const { reasons, attempt, dir } = await rounding({ quiet: false });

        expect(reasons).toEqual([notQuiet(attempt, dir)]);
    });

    it("Check running: the check that has not ended is named", async () => {
        const { reasons } = await rounding(
            {},
            { checkRuns: [run("audit", { status: "in_progress", conclusion: null })] },
        );

        expect(reasons).toEqual(["the check audit has not ended on 0ddba11"]);
    });

    it("Quiet and green: a current quiet receipt, finished work and passed checks pass", async () => {
        const calls: string[] = [];
        const { reasons } = await rounding(
            {},
            { checkRuns: [run("main"), run("CodeRabbit", { status: "in_progress" })] },
            calls,
        );

        expect(reasons).toEqual([]);
        expect(calls.slice(-3)).toEqual([
            `pr find ${BRANCH}`,
            "pr state 7",
            "pr checkRuns 0ddba11",
        ]);
    });

    it("a failed check is named with its conclusion", async () => {
        const { reasons } = await rounding(
            {},
            { checkRuns: [run("main", { conclusion: "timed_out" })] },
        );

        expect(reasons).toEqual(["the check main concluded timed_out on 0ddba11"]);
    });

    it("no publish receipt, and a record changed after publishing, are named as for a code review", async () => {
        const missing = await rounding({ published: null });
        const changed = await rounding({ findings: "{}\n" });

        expect(missing.reasons).toEqual([
            `external-review attempt ${missing.attempt} has no publish receipt at ${join(missing.dir, "published.json")}, ` +
                `so its record is not published; publish it with --apply --publish ${missing.attempt}, or discard the attempt`,
        ]);
        expect(changed.reasons).toEqual([
            `external-review attempt ${changed.attempt} has a findings.json that differs from the one published, ` +
                `so its record is not published; publish it with --apply --publish ${changed.attempt}, or discard the attempt`,
        ]);
    });

    it("every reason that holds comes back: the work, the receipt and the checks", async () => {
        const { reasons, attempt, dir } = await rounding(
            { quiet: false },
            {
                ahead: 1,
                checkRuns: [
                    run("main", { conclusion: "failure" }),
                    run("audit", { status: "queued", conclusion: null }),
                ],
            },
        );

        expect(reasons).toEqual([
            `the branch ${BRANCH} has 1 commit origin/${BRANCH} lacks`,
            notQuiet(attempt, dir),
            "the check main concluded failure on 0ddba11",
            "the check audit has not ended on 0ddba11",
        ]);
    });

    it("a publish receipt that cannot be read and check runs that cannot be read are reasons", async () => {
        const made = await stateInReview(TASK, { stage: "external-review", quiet: true });
        kept.push(made.state, made.workspace);
        writeFileSync(join(made.dir, "published.json"), "not json");

        const reasons = await guardsOnLeaving(
            "external-review",
            TASK,
            made.state,
            workTools({ checkRunsError: "HTTP 500" }),
        );

        expect(reasons).toHaveLength(2);
        expect(reasons[0]).toContain("is not valid JSON");
        expect(reasons[1]).toBe("cannot read the check runs of pull request #7: HTTP 500");
    });

    it("a task with no open attempt of the stage is checked for its work and its checks only", async () => {
        const { reasons } = await (async () => {
            const { state, workspace } = await stateWithWorkspace(TASK);
            kept.push(state, workspace);
            return { reasons: await guardsOnLeaving("external-review", TASK, state, workTools()) };
        })();

        expect(reasons).toEqual([]);
    });
});

describe("guards: the quiet-round check is keyed by the round's stage", () => {
    it("names a wrap-up attempt's receipt that is not a quiet round's, so the wrap-up is not over", async () => {
        const made = await stateInReview(TASK, { stage: "wrap-up", quiet: false });
        kept.push(made.state, made.workspace);

        const reasons = await unpublishedReasons(made.state, TASK, "wrap-up", true);

        expect(reasons).toEqual({
            ok: true,
            value: [
                `wrap-up attempt ${made.attempt} has a publish receipt at ${join(made.dir, "published.json")} ` +
                    "that is not a quiet round's, so the wrap-up is not over; leave the task to its next round, or discard the attempt",
            ],
        });
    });
});

describe("guards: An unchecked task does not refuse an HITL task", () => {
    async function held(
        autonomy: "AFK" | "HITL",
        work: Work,
        stage: "implement" | "external-review",
    ) {
        const made =
            stage === "implement"
                ? await stateWithWorkspace(TASK)
                : await stateInReview(TASK, { stage, attempt: 2, quiet: true });
        kept.push(made.state, made.workspace);
        return guardsOnLeaving(stage, TASK, made.state, workTools(work), autonomy);
    }

    it("HITL task with an unchecked task: no reason, the other guards holding", async () => {
        expect(await held("HITL", { completed: 11, total: 12 }, "implement")).toEqual([]);
    });

    it("AFK task with an unchecked task: external-review still refuses it, naming the change and the count", async () => {
        expect(await held("AFK", { completed: 11, total: 12 }, "external-review")).toEqual([
            `the change ${CHANGE} has 1 of 12 tasks unchecked`,
        ]);
    });

    it("HITL task with an unchecked task and a guard that fails: only the unpushed commit is named", async () => {
        const reasons = await held("HITL", { completed: 11, total: 12, ahead: 1 }, "implement");

        expect(reasons).toEqual([`the branch ${BRANCH} has 1 commit origin/${BRANCH} lacks`]);
    });

    it("HITL task whose branch adds no change is still refused", async () => {
        const made = await stateWithWorkspace(TASK);
        kept.push(made.state, made.workspace);
        const tools = workTools();
        const git: typeof tools.git = async (args) =>
            args[2] === "diff" ? Promise.resolve({ ok: true, stdout: "" }) : tools.git(args);

        const reasons = await guardsOnLeaving(
            "implement",
            TASK,
            made.state,
            { ...tools, git },
            "HITL",
        );

        expect(reasons).toEqual([
            "HEAD adds no OpenSpec change under openspec/changes/ compared with origin/main",
        ]);
    });

    it("the unchecked tasks come back as the text of each, in order", async () => {
        const { state, workspace } = await stateWithWorkspace(TASK);
        kept.push(state, workspace);
        const work = { unchecked: ["6.3 Guard leaving wrap-up", "7.1 Accept wrap-up attempts"] };

        expect(await uncheckedOnLeaving("implement", TASK, state, workTools(work))).toEqual({
            ok: true,
            value: ["6.3 Guard leaving wrap-up", "7.1 Accept wrap-up attempts"],
        });
    });

    it("Every task checked: none are listed", async () => {
        const { state, workspace } = await stateWithWorkspace(TASK);
        kept.push(state, workspace);

        expect(await uncheckedOnLeaving("verify", TASK, state, workTools())).toEqual({
            ok: true,
            value: [],
        });
    });

    it("a stage the table does not guard lists none and runs nothing", async () => {
        const calls: string[] = [];

        expect(
            await uncheckedOnLeaving("proposal", TASK, temporaryState(), workTools({}, calls)),
        ).toEqual({ ok: true, value: [] });
        expect(calls).toEqual([]);
    });
});

describe("guards: Wrap-up reads the branch's change archived or not", () => {
    const ARCHIVED = `openspec/changes/archive/2026-12-03-${CHANGE}/proposal.md\n`;

    async function leavingWrapUp(work: Work, calls: string[] = [], autonomy?: "AFK" | "HITL") {
        const made = await stateInReview(TASK, { stage: "wrap-up", attempt: 2, quiet: true });
        kept.push(made.state, made.workspace);
        return guardsOnLeaving("wrap-up", TASK, made.state, workTools(work, calls), autonomy);
    }

    it("Change archived by the branch: the archived change does not refuse the task", async () => {
        const calls: string[] = [];

        expect(await leavingWrapUp({ added: ARCHIVED }, calls)).toEqual([]);
        expect(calls).toContain(
            `git diff --name-only --no-renames --diff-filter=A origin/main...origin/${BRANCH} -- openspec/changes/`,
        );
        expect(calls.filter((call) => call.startsWith("openspec "))).toEqual([]);
    });

    it("Branch without a change: refused, saying the branch adds no OpenSpec change", async () => {
        expect(await leavingWrapUp({ added: "docs/notes.md\n" })).toEqual([
            `${BRANCH} adds no OpenSpec change under openspec/changes/, active or archived, compared with origin/main`,
        ]);
    });

    it("Branch adding more than one change: refused, naming both", async () => {
        const added =
            "openspec/changes/archive/2026-12-03-one/proposal.md\nopenspec/changes/two/proposal.md\n";

        expect(await leavingWrapUp({ added })).toEqual([
            `${BRANCH} adds more than one OpenSpec change compared with origin/main: one, two`,
        ]);
    });

    it("AFK task with an unchecked task: not refused for it", async () => {
        const work = { completed: 11, total: 12, unchecked: ["12.1 Release the plugin"] };

        expect(await leavingWrapUp(work, [], "AFK")).toEqual([]);
    });

    it("HITL task: the unchecked tasks of an archived change are listed for the approval question", async () => {
        const made = await stateInReview(TASK, { stage: "wrap-up", attempt: 2, quiet: true });
        kept.push(made.state, made.workspace);
        const work = { added: ARCHIVED, unchecked: ["12.1 Release the plugin"] };

        expect(await uncheckedOnLeaving("wrap-up", TASK, made.state, workTools(work))).toEqual({
            ok: true,
            value: ["12.1 Release the plugin"],
        });
    });
});

describe("guards: Leaving wrap-up needs a quiet round and the merge guards", () => {
    const ARCHIVED = `openspec/changes/archive/2026-12-03-${CHANGE}/proposal.md\n`;

    async function wrapping(
        reviewed: Reviewed = {},
        work: Work = {},
        calls: string[] = [],
        autonomy?: "AFK" | "HITL",
    ) {
        const made = await stateInReview(TASK, {
            stage: "wrap-up",
            attempt: 2,
            quiet: true,
            ...reviewed,
        });
        kept.push(made.state, made.workspace);
        const tools = workTools({ added: ARCHIVED, ...work }, calls);
        const reasons = await guardsOnLeaving("wrap-up", TASK, made.state, tools, autonomy);
        return { ...made, reasons };
    }

    const unresolved = () => thread([comment("pfe", "Rename this")]);

    it("Round not quiet: the publish receipt is named", async () => {
        const { reasons, attempt, dir } = await wrapping({ quiet: false });

        expect(reasons).toEqual([
            `wrap-up attempt ${attempt} has a publish receipt at ${join(dir, "published.json")} ` +
                "that is not a quiet round's, so the wrap-up is not over; leave the task to its next round, or discard the attempt",
        ]);
    });

    it("Thread open: the unresolved review thread is named", async () => {
        const open = unresolved();

        const { reasons } = await wrapping({}, { threads: [open] });

        expect(reasons).toEqual([
            `pull request #7 has 1 unresolved review thread, the first on src/a.ts:12 (${open.comments[0]?.url})`,
        ]);
    });

    it("Conflict with the base branch: the merge state DIRTY is named", async () => {
        const { reasons } = await wrapping({}, { mergeState: "DIRTY" });

        expect(reasons).toEqual(["GitHub reports the merge state DIRTY for pull request #7"]);
    });

    it("Check failed after the archive push: the check main is named", async () => {
        const { reasons } = await wrapping(
            {},
            { checkRuns: [run("main", { conclusion: "failure" })] },
        );

        expect(reasons).toEqual(["the check main concluded failure on 0ddba11"]);
    });

    it("Merge guards unreadable: the reason says they cannot be read, with the error", async () => {
        const { reasons } = await wrapping({}, { findAnyError: "HTTP 502" });

        expect(reasons).toEqual([
            `the merge guards of ready to merge cannot be read: cannot look up the pull request of ${BRANCH}: HTTP 502`,
        ]);
    });

    it("HITL task with a guard that fails: the unresolved thread still refuses it", async () => {
        const { reasons } = await wrapping({}, { threads: [unresolved()] }, [], "HITL");

        expect(reasons).toHaveLength(1);
        expect(reasons[0]).toContain("pull request #7 has 1 unresolved review thread");
    });

    it("Change not archived: every task checked and the change active is a reason", async () => {
        const added = `openspec/changes/${CHANGE}/proposal.md\n`;

        const { reasons } = await wrapping({}, { added });

        expect(reasons).toEqual([
            `the change ${CHANGE} is not archived, and every task of it is checked; archive it with openspec archive before leaving wrap-up`,
        ]);
    });

    it("Unchecked tasks remain: an active change with two unchecked tasks passes", async () => {
        const work = {
            added: `openspec/changes/${CHANGE}/proposal.md\n`,
            unchecked: ["12.1 Release the plugin", "12.2 Announce it"],
        };

        expect((await wrapping({}, work)).reasons).toEqual([]);
    });

    it("Quiet and archived: the work, the receipt and the merge guards pass", async () => {
        const calls: string[] = [];

        const { reasons } = await wrapping({}, {}, calls);

        expect(reasons).toEqual([]);
        expect(calls.filter((call) => call.startsWith("pr "))).toEqual([
            `pr find ${BRANCH}`,
            "pr state 7",
            "pr state 7",
            `pr findAny ${BRANCH}`,
            "pr state 7",
            "pr checkRuns 0ddba11",
            "pr threads 7",
        ]);
    });

    it("No open attempt: the merge guards and the archive are checked, and no receipt", async () => {
        const { state, workspace } = await stateWithWorkspace(TASK);
        kept.push(state, workspace);
        const calls: string[] = [];

        const reasons = await guardsOnLeaving(
            "wrap-up",
            TASK,
            state,
            workTools({ added: ARCHIVED }, calls),
        );

        expect(reasons).toEqual([]);
        expect(calls).toContain("pr threads 7");
    });
});

describe("guards: Leaving wrap-up needs a current replay QA comment", () => {
    const ARCHIVED = `openspec/changes/archive/2026-12-03-${CHANGE}/proposal.md\n`;
    const REPLAY = `${JSON.stringify(replayRecord())}\n`;

    async function replaying(reviewed: Reviewed) {
        const made = await stateInReview(TASK, {
            stage: "wrap-up",
            attempt: 2,
            quiet: true,
            ...reviewed,
        });
        kept.push(made.state, made.workspace);
        const tools = workTools({ added: ARCHIVED });
        const reasons = await guardsOnLeaving("wrap-up", TASK, made.state, tools);
        return { ...made, reasons };
    }

    const publishIt = (attempt: string) =>
        `publish it with --apply --qa-comment ${attempt}, or discard the attempt`;

    const missingReceipt = (attempt: string, dir: string) =>
        `wrap-up attempt ${attempt} has no QA comment receipt at ${join(dir, "qa-published.json")}, ` +
        `so its QA comment is not published; ${publishIt(attempt)}`;

    async function commentedAttempt(
        { state, workspace }: { state: string; workspace: string },
        stage: "qa" | "wrap-up",
        attempt: number,
    ) {
        const id = attemptId(TASK, stage, attempt);
        const dir = attemptDir(state, id);
        mkdirSync(dir, { recursive: true });
        writeFileSync(join(dir, "qa.json"), REPLAY);
        await writeQaReceipt(dir, {
            schema: QA_RECEIPT_SCHEMA,
            attempt: id,
            pullRequest: { number: 7, url: "https://github.com/o/r/pull/7" },
            comment: "https://github.com/o/r/pull/7#issuecomment-1",
            recordDigest: digestOf(REPLAY),
            publishedAt: "2026-11-01T09:30:00.000Z",
        });
        const { workspace: base } = record();
        await writeRecord(
            state,
            record({
                id,
                task: { ...TASK, title: "Wrap-up stage" },
                stage,
                attempt,
                state: "completed",
                history: [{ state: "completed", at: "2026-01-01T00:00:00.000Z" }],
                workspace: { ...base, branch: BRANCH, path: workspace },
            }),
        );
    }

    it("Replay comment never published: the attempt and the missing QA comment receipt are named", async () => {
        const { reasons, attempt, dir } = await replaying({ qa: REPLAY, commented: null });

        expect(attempt).toBe("linear:DOT-121:wrap-up:2");
        expect(reasons).toEqual([missingReceipt(attempt, dir)]);
    });

    it("Replay comment out of date: a qa.json changed after its QA comment is named", async () => {
        const { reasons, attempt } = await replaying({
            qa: REPLAY,
            commented: digestOf(`${REPLAY}\n`),
        });

        expect(reasons).toEqual([
            `wrap-up attempt ${attempt} has a qa.json that differs from the one its QA comment shows, ` +
                `so its QA comment is not current; ${publishIt(attempt)}`,
        ]);
    });

    it("Failed replayed scenario: the attempt and s3 are named", async () => {
        const qa = `${JSON.stringify(
            replayRecord({
                scenarios: [replayScenario("s3", { verdict: "failed" }), replayScenario("s5")],
            }),
        )}\n`;

        const { reasons, attempt } = await replaying({ qa });

        expect(reasons).toEqual([
            `wrap-up attempt ${attempt} has the failed scenario s3 in its qa.json, so the QA replay is not finished: ` +
                "a failed scenario is fixed, flaky when no repeat of its reproduction fails, pre-existing, or the attempt is blocked",
        ]);
    });

    it("Replay record that cannot be read: a current qa.json that is not a valid replay is refused", async () => {
        const qa = `${JSON.stringify({ ...replayRecord(), replays: undefined })}\n`;

        const { reasons, attempt } = await replaying({ qa });

        expect(reasons).toHaveLength(1);
        expect(reasons[0]).toContain(
            `wrap-up attempt ${attempt} has a qa.json that cannot be read, so its verdicts are unknown: `,
        );
        expect(reasons[0]).toContain("$.replays is required for a replay");
    });

    it("Replay skipped: an attempt that wrote no qa.json passes", async () => {
        expect((await replaying({})).reasons).toEqual([]);
    });

    it("Receipt of the qa attempt: only the qa attempt's and an earlier replay's receipts do not count", async () => {
        const made = await stateInReview(TASK, {
            stage: "wrap-up",
            attempt: 2,
            quiet: true,
            qa: REPLAY,
            commented: null,
        });
        kept.push(made.state, made.workspace);
        await commentedAttempt(made, "qa", 2);
        await commentedAttempt(made, "wrap-up", 1);

        const reasons = await guardsOnLeaving(
            "wrap-up",
            TASK,
            made.state,
            workTools({ added: ARCHIVED }),
        );

        expect(reasons).toEqual([missingReceipt(made.attempt, made.dir)]);
    });
});
