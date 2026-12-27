// The waits of a task whose latest record names a repository folder that is no longer there (spec
// review-bots, "The pull request of a task in external-review or wrap-up": the reason says what
// cannot be told).

import { existsSync } from "node:fs";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { writeRecord } from "../attempts/state.ts";
import { record } from "../attempts/test-fixtures.ts";
import { ghPullRequests } from "../pull-request/github.ts";
import type { PullRequestsFactory } from "../pull-request/port.ts";
import { ALL_PASSED } from "../review-bots/test-fixtures.ts";
import { selectStep } from "./step.ts";
import {
    fakePullRequests,
    fakeReader,
    holdPrerequisites,
    REPOSITORY,
    selectContext,
    selectWorkspace,
    type SelectWorkspace,
    workTask,
} from "./test-fixtures.ts";

let workspace: SelectWorkspace;

beforeEach(() => {
    workspace = selectWorkspace();
    holdPrerequisites();
});

afterEach(async () => {
    vi.restoreAllMocks();
    await workspace.remove();
});

// What selection says of a task in `stage` whose record names `repository`: its id when it is
// selected, or why it waits. The real `gh` port answers for a folder that is gone, where no
// process can start.
async function told(stage: string, repository: string, project = REPOSITORY): Promise<string> {
    await writeRecord(
        workspace.state,
        record({
            id: "linear:DOT-9:qa:1",
            task: { source: "linear", id: "DOT-9", title: "Task DOT-9" },
            stage: "qa",
            state: "completed",
            workspace: { ...record().workspace, repository, branch: "feature/DOT-9-task-dot-9" },
        }),
    );
    const calls: string[] = [];
    const found = fakePullRequests(calls, { checkRuns: ALL_PASSED });
    const pullRequests: PullRequestsFactory = (directory) =>
        (existsSync(directory) ? found : ghPullRequests)(directory);
    const task = workTask("linear", "DOT-9", ["personal", "AFK", stage], { project });
    const readers = [fakeReader("linear", [task], calls)];
    const { data } = await selectStep.run(
        selectContext({ workspace, calls, readers, pullRequests }),
    );
    const [excluded] = data.excluded;
    return data.selected?.id ?? [excluded?.detail, ...(excluded?.wait?.reasons ?? [])].join("\n");
}

describe.each(["external-review", "wrap-up"])("A task in %s with an attempt record", (stage) => {
    it("whose repository was moved: found again, or the reason names the missing folder and not gh", async () => {
        const said = await told(stage, join("/moved-away", REPOSITORY));

        expect(said).not.toContain("not found on PATH");
        expect(said).toMatch(/^DOT-9$|\/moved-away/);
    });

    it("whose repository is there, with its worktree gone: its pull request is read", async () => {
        expect(await told(stage, join(workspace.root, REPOSITORY))).toBe("DOT-9");
    });

    it("whose project matches no folder since the move: excluded for its repository, as before", async () => {
        const said = await told(stage, "/moved-away/agentic-approach", "Agentic approach");

        expect(said).toContain("no repository under the workspace root matches");
    });
});
