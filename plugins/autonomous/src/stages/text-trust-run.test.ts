// A stranger's GitHub issue through `select` and `launch`, with the reader that judges GitHub's own
// answer.

import { mkdirSync, readdirSync } from "node:fs";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { RunArgs } from "../args.ts";
import { launchStep } from "../attempts/launch.ts";
import {
    fakeSessions,
    fakeWorkspace,
    resolverOf,
    tempState as temporaryState,
} from "../attempts/test-fixtures.ts";
import {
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
import { config, trackers } from "../label-triage/test-fixtures.ts";
import type { RunContext } from "../runner.ts";
import { selectStep } from "../select/step.ts";
import { fakeReader, selectContext, workTask } from "../select/test-fixtures.ts";
import {
    changeFiles,
    installHandoff,
    loggingReaders,
    provideWorkflows,
    repositoryAdding,
    temporaryDirectories,
} from "./test-fixtures.ts";

const ID = "demo/one#10";
const URL = "https://github.com/demo/one/issues/10";
const AUTHOR =
    "its author wrote it last and is not the repository's owner, a member or a collaborator";
const CLEAR = `See ${URL} to clear it: review the text and edit the description, or grill the task again`;
const NEITHER = `neither the description nor the title is trusted: ${AUTHOR}. ${CLEAR}`;

const GRILLED = issueNode({
    body: "## Definition\n\nDo the thing.\n\n---\n\n## Original description\n\nDo it all.",
    ...edited(OWNER),
});

const directories = temporaryDirectories("text-trust-run");
let root: string;

beforeEach(() => {
    root = directories.make("root");
    const directory = path.join(root, "one");
    mkdirSync(directory);
    repositoryAdding(
        { directory, origin: directories.make("origin"), branch: "feature/other" },
        changeFiles("other"),
    );
    provideWorkflows(directory);
});

afterEach(async () => {
    await directories.removeAll();
});

const contextReader: ContextReader = {
    source: "github",
    read: async () =>
        Promise.resolve({
            ok: true,
            value: { ...emptyContext(), createdAt: "2026-12-30T00:00:00Z" },
        }),
};

interface Run {
    ctx: RunContext;
    calls: string[]; // of the source's reader and its tracker
    state: string;
    sessions: ReturnType<typeof fakeSessions>;
    workspace: ReturnType<typeof fakeWorkspace>;
}

// A run over one issue, whose listing holds the text GitHub answers with.
const runOn = (issue: IssueNode, labels: string[], args: Partial<RunArgs> = {}): Run => {
    const calls: string[] = [];
    const task = workTask("github", ID, ["personal", ...labels], {
        title: issue.title,
        description: issue.body,
        repository: "demo/one",
        url: URL,
    });
    const readers = loggingReaders([], null);
    const state = directories.track(temporaryState());
    const sessions = fakeSessions({
        placement: async () => Promise.resolve({ ok: true, value: "one" }),
        create: async () => Promise.resolve({ ok: true, value: { id: "5f0c1d2e", group: "one" } }),
        start: async () => Promise.resolve({ ok: true, value: undefined }),
    });
    const worktree = directories.make("worktree");
    const workspace = fakeWorkspace({
        prepare: async () =>
            Promise.resolve({ ok: true, value: { path: worktree, created: true } }),
    });
    const textTrust = textTrustReaders(async () =>
        Promise.resolve({ ok: true, stdout: JSON.stringify(issueAnswer(issue)) }),
    );
    const base = selectContext({
        calls,
        readers: [fakeReader("github", [task], calls)],
        config: { ...config(), workspace: { root } },
        trackers: trackers(calls, { github: [task] }),
        state,
        args: { apply: true, ...args },
        pullRequests: () => readers.pullRequests,
        git: readers.git,
        textTrust: () => textTrust,
    });
    const ctx: RunContext = {
        ...base,
        io: {
            ...base.io,
            home: installHandoff(directories.make("home"), "Write a handoff document."),
            context: () => ({ beads: contextReader, github: contextReader, linear: contextReader }),
            openspec: readers.openspec,
            sessions: () => resolverOf(sessions),
            workspace: () => workspace,
            naming: async () => Promise.resolve({ ok: false, error: "no naming in this test" }),
            advice: async () => Promise.resolve({ ok: false, error: "no advice in this test" }),
        },
    };
    return { ctx, calls, state, sessions, workspace };
};

const NAMED = { task: { source: "github", id: ID } } as const;

describe("select: an issue whose text is not trusted", () => {
    it.each([
        ["AFK", "proposal", issueNode(), NEITHER],
        [
            "HITL",
            "implement",
            issueNode({ ...edited(OWNER), ...renamed(STRANGER, LATE) }),
            `the title is not trusted: ${AUTHOR}. ${CLEAR}`,
        ],
    ])(
        "%s in %s: excluded as prerequisites and stuck, with the reason",
        async (autonomy, stage, issue, detail) => {
            const { ctx, state } = runOn(issue, [autonomy, stage]);

            const { outcome, data } = await selectStep.run(ctx);

            expect(outcome).toBe("wait");
            expect(data).toMatchObject({
                selected: null,
                excluded: [{ id: ID, reason: "prerequisites", stuck: true, detail }],
            });
            expect(readdirSync(state)).toEqual([]);
        },
    );

    it("Cleared by an edit: selected, and launched", async () => {
        const { ctx } = runOn(issueNode(edited(OWNER)), ["AFK", "proposal"]);

        const selected = await selectStep.run(ctx);

        expect(selected).toMatchObject({ outcome: "advance", data: { selected: { id: ID } } });
        expect(await launchStep.run({ ...ctx, results: [selected] })).toMatchObject({
            outcome: "advance",
            data: { attempt: { id: `github:${ID}:proposal:1`, state: "started" } },
        });
    });
});

describe("launch: an issue named with --task", () => {
    it.each(["AFK", "HITL"])(
        "%s in verify, not trusted: waits with the reason and writes nothing",
        async (autonomy) => {
            const { ctx, calls, state, sessions, workspace } = runOn(
                issueNode(),
                [autonomy, "verify"],
                NAMED,
            );

            expect(await launchStep.run(ctx)).toMatchObject({
                outcome: "wait",
                reasons: [NEITHER],
                data: { waited: "prerequisites", attempt: null, workspace: null },
            });
            expect(readdirSync(state)).toEqual([]);
            expect(calls.filter((call) => /Label|Comment|close|update/u.test(call))).toEqual([]);
            expect(sessions.calls).toEqual([]);
            expect(workspace.calls).toEqual([]);
        },
    );

    it("Grilled issue of a stranger: proposal launches", async () => {
        const { ctx } = runOn(GRILLED, ["AFK", "proposal"], NAMED);

        expect(await launchStep.run(ctx)).toMatchObject({
            outcome: "advance",
            data: { attempt: { id: `github:${ID}:proposal:1`, state: "started" } },
        });
    });
});
