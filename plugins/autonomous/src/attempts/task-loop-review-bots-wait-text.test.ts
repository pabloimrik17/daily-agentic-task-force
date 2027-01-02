// What the text report of a task loop says of a task that waits for the review bots (specs
// review-bots, "The wait is reported", "A draft pull request in external-review is marked ready" and
// "Several branches and no record").

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { RunArgs } from "../args.ts";
import { ALL_PASSED } from "../review-bots/test-fixtures.ts";
import type { RunContext } from "../runner.ts";
import { selectStep } from "../select/step.ts";
import {
    fakePullRequests,
    holdPrerequisites,
    locatedReader,
    type PullRequestFacts,
    selectContext,
    selectWorkspace,
    type SelectWorkspace,
    workTask,
} from "../select/test-fixtures.ts";
import type { ReviewBotsWait } from "../select/types.ts";
import { gitWithBranches } from "../workspace/branch-fixtures.ts";
import { branchFor } from "../workspace/infer.ts";
import { launchStep } from "./launch.ts";
import { fakeSessions, fakeWorkspace, resolverOf } from "./test-fixtures.ts";

const TASK = workTask("linear", "DOT-9", ["personal", "AFK", "external-review"]);
const TWO_BRANCHES = ["feature/DOT-9-one", "feature/DOT-9-two"];
const PULL_REQUEST = /(#|pull\/)12\b/;

let workspace: SelectWorkspace;

beforeEach(() => {
    workspace = selectWorkspace();
    holdPrerequisites();
});

afterEach(async () => {
    vi.restoreAllMocks();
    await workspace.remove();
});

interface Situation {
    facts?: PullRequestFacts;
    branches?: string[];
    args?: Partial<RunArgs>;
}

interface Told {
    wait: ReviewBotsWait | undefined;
    text: string;
}

const refused = () => Promise.resolve({ ok: false as const, error: "refused" });

// `prepare` fails, so a launch that passed every check ends there.
function contextOf({ facts, branches = [branchFor(TASK)], args }: Situation): RunContext {
    const calls: string[] = [];
    const ctx = selectContext({
        workspace,
        calls,
        readers: [locatedReader("linear", [TASK], calls)],
        pullRequests: fakePullRequests(calls, facts),
        args: { apply: true, ...args },
    });
    const sessions = fakeSessions({
        placement: () => Promise.resolve({ ok: true, value: "Repo" }),
    });
    const io = {
        ...ctx.io,
        git: gitWithBranches(() => branches, ctx.io.git),
        sessions: () => resolverOf(sessions),
        workspace: () => fakeWorkspace({ prepare: refused }),
        naming: refused,
        advice: refused,
    };
    return { ...ctx, io };
}

async function toldByTaskLoop({ args, ...situation }: Situation): Promise<Told> {
    const inLoop = { loop: true, task: { source: "linear", id: "DOT-9" }, ...args } as const;
    const result = await launchStep.run(contextOf({ ...situation, args: inLoop }));
    return { wait: result.data.excluded?.wait, text: launchStep.render(result) };
}

async function toldByRun(situation: Situation): Promise<Told> {
    const result = await selectStep.run(contextOf(situation));
    return { wait: result.data.excluded[0]?.wait, text: selectStep.render(result) };
}

describe.each([
    ["a run", toldByRun],
    ["a task loop", toldByTaskLoop],
])("The text report of %s, for a task that waits for the review bots", (_, told) => {
    it("names the pull request it waits for", async () => {
        const { wait, text } = await told({});

        expect(wait).toMatchObject({ pullRequest: { number: 12 }, draft: null });
        expect(text).toMatch(PULL_REQUEST);
    });

    it("names the draft pull request it marked ready, and says so", async () => {
        const { wait, text } = await told({ facts: { draft: true } });

        expect(wait).toMatchObject({ pullRequest: { number: 12 }, draft: "marked-ready" });
        expect(text).toMatch(PULL_REQUEST);
        expect(text).toContain("marked ready");
    });

    it("names the pull request it left a draft, and says that it is one", async () => {
        const { wait, text } = await told({ facts: { draft: true }, args: { apply: false } });

        expect(wait).toMatchObject({ pullRequest: { number: 12 }, draft: "left-draft" });
        expect(text).toMatch(PULL_REQUEST);
        expect(text).toMatch(/\bdraft\b/);
    });

    it("names both branches when two match the task's id and it has no record", async () => {
        const { wait, text } = await told({ branches: TWO_BRANCHES });

        expect(wait).toMatchObject({ pullRequest: null });
        expect(TWO_BRANCHES.filter((branch) => !text.includes(branch))).toEqual([]);
    });

    it("says nothing of a wait once the pull request is settled", async () => {
        const { wait, text } = await told({ facts: { checkRuns: ALL_PASSED } });

        expect(wait).toBeUndefined();
        expect(text).toContain("DOT-9");
        expect(text).not.toContain("waiting for review bots");
    });
});
