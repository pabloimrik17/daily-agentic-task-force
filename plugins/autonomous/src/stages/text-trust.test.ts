import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import {
    BOT,
    edited,
    issueAnswer,
    issueNode,
    LATE,
    OWNER,
    renamed,
    STRANGER,
    type IssueNode,
} from "../context/issue-text-fixtures.ts";
import { textTrustReaders } from "../context/issue-text.ts";
import { emptyContext } from "../context/shared.ts";
import type { ContextReader } from "../context/types.ts";
import type { AutonomyLabel } from "../label-contract/contract.ts";
import type { PullRequest } from "../pull-request/port.ts";
import { ALL_PASSED, CONFIG } from "../review-bots/test-fixtures.ts";
import { workTask } from "../select/test-fixtures.ts";
import type { WorkTask } from "../select/types.ts";
import { AUTONOMY_OPTIONS } from "../transition/table.ts";
import { fakeTextTrust } from "../trust-fixtures.ts";
import { TRUSTED_TEXT, type TextTrust, type Verdict } from "../trust.ts";
import { STAGES } from "./registry.ts";
import type { Stage, StageEnv, StagePrerequisites } from "./stage.ts";
import {
    changeFiles,
    gitSync,
    installHandoff,
    loggingReaders,
    provideWorkflows,
    repositoryAdding,
    stageEnv,
    temporaryDirectories,
} from "./test-fixtures.ts";
import { TEXT_TRUST_KEY, trustedText } from "./text-trust.ts";

// The code review's check starts the machine's own Plannotator.
vi.mock(import("../review-team/availability.ts"), async (importOriginal) => ({
    ...(await importOriginal()),
    guideAvailability: async (): Promise<{ available: true }> =>
        Promise.resolve({ available: true }),
}));

const BRANCH = "feature/one-10-synthetic-issue";
const URL = "https://github.com/demo/one/issues/10";
const ISSUE = issueNode();
const AUTHOR =
    "its author wrote it last and is not the repository's owner, a member or a collaborator";
const CLEAR = `See ${URL} to clear it: review the text and edit the description, or grill the task again`;

const PULL_REQUEST: PullRequest = {
    number: 90,
    url: "https://github.com/demo/one/pull/90",
    title: "feat: synthetic",
};

const issueTask = (labels: string[], overrides: Partial<WorkTask> = {}): WorkTask =>
    workTask("github", "demo/one#10", labels, {
        title: ISSUE.title,
        description: ISSUE.body,
        repository: "demo/one",
        url: URL,
        ...overrides,
    });

const untrusted = (reason: string): Verdict => ({ trusted: false, reason });

const check = async (
    answer: TextTrust,
    task = issueTask(["personal"]),
): ReturnType<typeof trustedText> =>
    trustedText(
        stageEnv({
            task,
            readers: { ...stageEnv().readers, textTrust: fakeTextTrust(answer).github },
        }),
    );

describe("the reason of text that is not trusted", () => {
    it("Description: names it, why, the issue and both ways to clear it", async () => {
        expect(
            await check({ ...TRUSTED_TEXT, description: untrusted("a bot edited it last") }),
        ).toEqual({
            ok: false,
            error: `the description is not trusted: a bot edited it last. ${CLEAR}`,
        });
    });

    it("Title: names only the title", async () => {
        expect(await check({ ...TRUSTED_TEXT, title: untrusted("a bot renamed it last") })).toEqual(
            {
                ok: false,
                error: `the title is not trusted: a bot renamed it last. ${CLEAR}`,
            },
        );
    });

    it("Both, for different reasons: names each with its own", async () => {
        const trust = {
            authorTrusted: false,
            description: untrusted("a bot edited it last"),
            title: untrusted(AUTHOR),
        };

        expect(await check(trust)).toEqual({
            ok: false,
            error: `the description is not trusted: a bot edited it last; the title is not trusted: ${AUTHOR}. ${CLEAR}`,
        });
    });

    it.each([undefined, null])(
        "Task with the URL %s: gives the issue's from its id",
        async (url) => {
            const trust = { ...TRUSTED_TEXT, title: untrusted(AUTHOR) };

            expect(await check(trust, issueTask(["personal"], { url }))).toMatchObject({
                error: expect.stringContaining(CLEAR) as string,
            });
        },
    );
});

const directories = temporaryDirectories("text-trust");
let repository: string;
let home: string;

beforeAll(() => {
    const origin = directories.make("origin");
    repository = repositoryAdding(
        { directory: directories.make("one"), origin, branch: BRANCH },
        changeFiles("synthetic"),
    );
    gitSync(["-C", repository, "push", "origin", BRANCH]);
    provideWorkflows(repository);
    home = installHandoff(directories.make("home"), "Write a handoff document.");
});

afterAll(async () => {
    await directories.removeAll();
});

const ON_A_DRAFT = new Set(["proposal", "qa"]);

const readersOf = (
    { id }: Stage,
    calls: string[],
    textTrust: StageEnv["readers"]["textTrust"],
): StageEnv["readers"] => {
    const base = loggingReaders(calls, PULL_REQUEST, undefined, {
        checkRuns: { ok: true, value: ALL_PASSED },
        state: {
            ok: true,
            value: {
                state: "OPEN",
                mergeStateStatus: "CLEAN",
                draft: ON_A_DRAFT.has(id),
                mergeQueue: false,
                base: "main",
                head: { sha: "0ddba11", committedAt: "2026-01-01T00:00:00Z" },
                readyAt: null,
            },
        },
    });
    return {
        ...base,
        textTrust,
        context: {
            source: "github",
            read: async (): ReturnType<ContextReader["read"]> => {
                calls.push("context");
                const value = { ...emptyContext(), createdAt: "2025-12-20T00:00:00Z" };
                return Promise.resolve({ ok: true, value });
            },
        },
        pullRequests: {
            ...base.pullRequests,
            commentRecords: async () => Promise.resolve({ ok: true, value: [] }),
        },
    };
};

// Everything the stage needs holds, so only the issue's text can stop it. The facts come from
// GitHub's answer, or from a read that fails with `issue`.
const prerequisitesOf = async (
    stage: Stage,
    autonomy: AutonomyLabel,
    issue: IssueNode | string,
): Promise<{ ready: StagePrerequisites; calls: string[] }> => {
    const calls: string[] = [];
    const reader = textTrustReaders(async () =>
        Promise.resolve(
            typeof issue === "string"
                ? { ok: false, error: issue }
                : { ok: true, stdout: JSON.stringify(issueAnswer(issue)) },
        ),
    ).github;
    const now = new Date("2026-01-01T01:00:00Z");
    const ready = await stage.prerequisites(
        stageEnv({
            home,
            repository,
            branch: BRANCH,
            task: issueTask(["personal", autonomy, stage.id]),
            readers: readersOf(stage, calls, reader),
            externalReview: { config: CONFIG, now },
            obsolescence: { ...stageEnv().obsolescence!, now },
        }),
    );
    return { ready, calls };
};

const STAGES_AFTER_GRILL = STAGES.values()
    .filter(({ id }) => id !== "test" && id !== "grill-me")
    .toArray();

const AFTER_GRILL = STAGES_AFTER_GRILL.flatMap((stage) =>
    AUTONOMY_OPTIONS.map((autonomy) => ({ id: stage.id, autonomy, stage })),
);

describe("every stage after the grill", () => {
    it.each(AFTER_GRILL)(
        "$id ($autonomy): a stranger's issue fails for both, quoting no text, with no context read",
        async ({ stage, autonomy }) => {
            const { ready, calls } = await prerequisitesOf(stage, autonomy, ISSUE);

            expect(ready).toEqual({
                ok: false,
                reason: `neither the description nor the title is trusted: ${AUTHOR}. ${CLEAR}`,
            });
            expect(calls).not.toContain("context");
        },
    );

    it.each(AFTER_GRILL)(
        "$id ($autonomy): a trusted description under a title its author changed afterwards fails for the title",
        async ({ stage, autonomy }) => {
            const issue = issueNode({ ...edited(OWNER), ...renamed(STRANGER, LATE) });

            const { ready } = await prerequisitesOf(stage, autonomy, issue);

            expect(ready).toEqual({
                ok: false,
                reason: `the title is not trusted: ${AUTHOR}. ${CLEAR}`,
            });
        },
    );

    it.each(AFTER_GRILL)(
        "$id ($autonomy): a failed read is unreadable, naming the command",
        async ({ stage, autonomy }) => {
            const { ready } = await prerequisitesOf(stage, autonomy, "HTTP 502");

            expect(ready).toEqual({
                ok: false,
                reason: "cannot read who wrote the text of github demo/one#10: gh api graphql (issue demo/one#10): HTTP 502",
                unreadable: true,
            });
        },
    );

    it.each(AFTER_GRILL)(
        "$id ($autonomy): text edited since the task was listed is unreadable, and says so",
        async ({ stage, autonomy }) => {
            const issue = issueNode({ ...edited(OWNER), body: "Another text." });

            const { ready } = await prerequisitesOf(stage, autonomy, issue);

            expect(ready).toMatchObject({
                ok: false,
                reason: expect.stringContaining("the text changed while it was read") as string,
                unreadable: true,
            });
        },
    );
});

describe("every stage that reads the task's text", () => {
    it.each(STAGES_AFTER_GRILL)(
        "$id: once its prerequisites hold, the context carries the facts",
        async (stage) => {
            const { ready } = await prerequisitesOf(stage, "AFK", issueNode(edited(OWNER)));

            expect(ready.ok ? "" : ready.reason).toBe("");
            expect(JSON.parse(ready.ok ? (ready.context[TEXT_TRUST_KEY] ?? "") : "null")).toEqual({
                authorTrusted: false,
                description: { trusted: true },
                title: { trusted: true },
            });
        },
    );

    it("test: reads nothing", async () => {
        const { ready } = await prerequisitesOf(STAGES.get("test")!, "AFK", issueNode(edited(BOT)));

        expect(ready).toEqual({ ok: true, context: {} });
    });
});
