// What a host answers when it cannot read the forge of a task, or when that forge does not support the
// task's stage. The forges are the real ones, over fake commands.

import { rmSync } from "node:fs";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AttemptId } from "../attempts/record.ts";
import { writeRecord } from "../attempts/state.ts";
import { record, tempState as temporaryState } from "../attempts/test-fixtures.ts";
import { config } from "../label-triage/test-fixtures.ts";
import { openUsageSource } from "../quota-gate/openusage.ts";
import {
    ANA,
    fakeExec,
    fakeLogin,
    limits,
    provider,
    session,
    weekly,
} from "../quota-gate/test-fixtures.ts";
import {
    forgeWorkspace,
    lostOnceReady,
    OFFLINE,
    onForges,
    readsForge,
    type ForgeAnswers,
    type ForgeWorkspace,
} from "../select/forge-fixtures.ts";
import { fakeReader, holdPrerequisites, selectContext, workTask } from "../select/test-fixtures.ts";
import type { WorkTask } from "../select/types.ts";
import { grillMeStage } from "../stages/grill-me/stage.ts";
import { writeCopy } from "../update/fixtures/fake-cache.ts";
import { answerHostRequest } from "./answer.ts";
import { LAUNCH, STATUS } from "./request-fixtures.ts";
import { parseHostAnswer, type AnswerTo, type HostRequest, type LaunchRequest } from "./request.ts";

let workspace: ForgeWorkspace;
let state: string;
let copyDir: string;

beforeEach(async () => {
    workspace = forgeWorkspace();
    state = temporaryState();
    copyDir = await writeCopy(state, "3.9.0");
    holdPrerequisites();
    vi.spyOn(grillMeStage, "prerequisites").mockImplementation(readsForge);
});

afterEach(async () => {
    vi.restoreAllMocks();
    rmSync(state, { recursive: true, force: true });
    await workspace.remove();
});

const inStage = (id: string, stage: string, project: string, isClosed = false): WorkTask =>
    workTask("linear", id, ["personal", "AFK", stage], { project, closed: isClosed });

// The host's answer, as the loop reads it, with its attempt of each task ended.
const ask = async <R extends HostRequest>(
    request: R,
    tasks: WorkTask[],
    answers?: ForgeAnswers,
): Promise<{ answer: AnswerTo<R>; gh: string[]; twg: string[] }> => {
    const { forges, gh, twg } = workspace.forges(answers);
    for (const { source, id, title, project } of tasks) {
        const path = workspace.path(project!);
        const made = record();
        await writeRecord(state, {
            ...made,
            id: `${source}:${id}:verify:1` as AttemptId,
            task: { source, id, title },
            stage: "verify",
            state: "completed",
            workspace: { ...made.workspace, repository: path, path, branch: "feature/x" },
        });
    }
    const base = selectContext({
        calls: [],
        readers: [fakeReader("linear", tasks, [])],
        config: { ...config(), workspace: { root: workspace.root } },
        state,
        args: { apply: true },
        git: async () => Promise.resolve({ ok: true, stdout: "" }),
    });
    const onHost = onForges(base, forges);
    const capacity = limits({ claude: provider({ session: session(20), weekly: weekly(30) }) });
    const quota = openUsageSource(fakeExec(capacity));
    const ctx = { ...onHost, io: { ...onHost.io, login: fakeLogin(ANA), quota } };
    const answer = await answerHostRequest(JSON.stringify(request), {
        ctx,
        now: () => ctx.now,
        copyDir,
        openspecIn: () => async (): Promise<{ ok: false; error: string }> =>
            Promise.resolve({ ok: false, error: "unused" }),
    });
    expect(parseHostAnswer(JSON.stringify(answer), request)).toEqual({ kind: "answer", answer });
    return { answer: answer as AnswerTo<R>, gh, twg };
};

const checks = async (
    tasks: WorkTask[],
    answers?: ForgeAnswers,
): Promise<{ told: unknown[]; gh: string[]; twg: string[] }> => {
    const { answer, gh, twg } = await ask(STATUS, tasks, answers);
    const told = answer.ok ? (answer.tasks ?? []) : [];
    return { told: told.map(({ task, check }) => [task.id, check]), gh, twg };
};

const NETWORK = /^gh pr list .*error connecting to api\.github\.com$/;
const UNREAD = { kind: "unreadable", error: expect.stringMatching(NETWORK) as string };

describe("status: a forge failure on the host", () => {
    it("tells every task that it reaches as unreadable, with its reason, and the others as they are", async () => {
        const { told } = await checks(
            [
                inStage("DOT-1", "external-review", "widgets"),
                inStage("DOT-2", "implement", "gadgets"),
                inStage("DOT-3", "implement", "scratch"),
            ],
            { gh: () => OFFLINE },
        );

        expect(told).toEqual([
            ["DOT-1", UNREAD],
            ["DOT-2", UNREAD],
            ["DOT-3", { kind: "clear" }],
        ]);
    });

    it("still tells a draft that it marked ready before the forge failed", async () => {
        const task = inStage("DOT-1", "external-review", "widgets");
        const { told, gh } = await checks([task], lostOnceReady());

        expect(gh.filter((call) => call === "widgets: pr ready")).toHaveLength(1);
        expect(told).toMatchObject([
            [
                "DOT-1",
                {
                    exclusion: {
                        reason: "waiting-for-review-bots",
                        wait: {
                            pullRequest: { number: 7 },
                            draft: "marked-ready",
                            reasons: [expect.stringContaining("HTTP 502: Bad Gateway") as string],
                        },
                    },
                },
            ],
        ]);
    });

    it("tells a closed task whose merge it cannot look up as unreadable", async () => {
        const task = inStage("DOT-1", "ready-to-merge", "widgets", true);

        expect((await checks([task], { gh: () => OFFLINE })).told).toEqual([["DOT-1", UNREAD]]);
    });
});

it("status: does not read a forge again once it failed, within one answer", async () => {
    // More than are judged at once: only the reads already under way at the first failure run.
    const ids = Array.from({ length: 8 }, (_, index) => `DOT-${index + 1}`);
    const tasks = ids.map((id) => inStage(id, "external-review", "widgets"));
    const { told, gh } = await checks(tasks, { gh: () => OFFLINE });

    expect(told).toEqual(ids.map((id) => [id, UNREAD]));
    expect(gh.length).toBeLessThanOrEqual(4);
});

it("status: excludes a stage that Bitbucket does not support, and runs no command", async () => {
    const { told, gh, twg } = await checks([inStage("DOT-1", "external-review", "scratch")]);
    const detail = "external-review is not supported on Bitbucket yet";

    expect(told).toEqual([
        ["DOT-1", { kind: "excluded", exclusion: { reason: "repository-prerequisites", detail } }],
    ]);
    expect([...gh, ...twg]).toEqual([]);
});

describe("launch asked of a host", () => {
    const launch = async (
        stage: "grill-me" | "code-review",
        project: string,
        answers?: ForgeAnswers,
    ): Promise<{ answer: AnswerTo<LaunchRequest>; gh: string[]; twg: string[] }> =>
        ask({ ...LAUNCH, stage }, [inStage("DOT-9", stage, project)], answers);

    it("waits as forge failure when the host cannot read the forge", async () => {
        const { answer } = await launch("grill-me", "widgets", { gh: () => OFFLINE });

        expect(answer).toMatchObject({ outcome: "waits", waited: "forge-failure" });
        expect(answer).toHaveProperty("reason", expect.stringMatching(NETWORK));
    });

    it("waits as prerequisites when the forge does not support the stage", async () => {
        const { answer, gh, twg } = await launch("code-review", "scratch");

        expect(answer).toMatchObject({
            outcome: "waits",
            waited: "prerequisites",
            reason: "code-review is not supported on Bitbucket yet",
        });
        expect([...gh, ...twg]).toEqual([]);
    });

    it("answers the scope first when the forge does not support the stage either", async () => {
        const labels = ["work", "AFK", "code-review"];
        const task = workTask("linear", "DOT-9", labels, { project: "scratch" });
        const { answer, gh, twg } = await ask({ ...LAUNCH, stage: "code-review" }, [task]);

        expect(answer).toMatchObject({
            outcome: "waits",
            waited: "excluded",
            reason: "linear:DOT-9 is excluded: scope not accepted on this machine",
        });
        expect([...gh, ...twg]).toEqual([]);
    });
});
