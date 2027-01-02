// The reason of a task whose latest record names a repository folder that is no longer there (spec
// review-bots, "The pull request of a task in external-review or wrap-up": a task whose repository
// or branch cannot be told cannot be read, and its reason says which).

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

const GONE = join("/moved-away", REPOSITORY);
const BRANCH = "feature/DOT-9-task-dot-9";

let workspace: SelectWorkspace;

beforeEach(() => {
    workspace = selectWorkspace();
    holdPrerequisites();
});

afterEach(async () => {
    vi.restoreAllMocks();
    await workspace.remove();
});

// The id of the task when it is selected, or why it waits.
async function told(
    stage: string,
    repository: string,
    pullRequests: PullRequestsFactory,
): Promise<string> {
    await writeRecord(
        workspace.state,
        record({
            id: "linear:DOT-9:qa:1",
            task: { source: "linear", id: "DOT-9", title: "Task DOT-9" },
            stage: "qa",
            state: "completed",
            workspace: { ...record().workspace, repository, branch: BRANCH },
        }),
    );
    const calls: string[] = [];
    const task = workTask("linear", "DOT-9", ["personal", "AFK", stage], { project: REPOSITORY });
    const readers = [fakeReader("linear", [task], calls)];
    const { data } = await selectStep.run(
        selectContext({ workspace, calls, readers, pullRequests }),
    );
    const [excluded] = data.excluded;
    return data.selected?.id ?? [excluded?.detail, ...(excluded?.wait?.reasons ?? [])].join("\n");
}

describe.each(["external-review", "wrap-up"])("A task in %s with an attempt record", (stage) => {
    it("whose repository folder is gone: the reason says that the repository cannot be found, not its pull request or gh", async () => {
        const reason = await told(stage, GONE, ghPullRequests); // no process can start in that folder

        expect(reason).toContain(GONE);
        expect(reason.replaceAll(GONE, "")).toMatch(/\brepository\b/i);
        expect(reason).not.toContain("cannot find the pull request");
        expect(reason).not.toMatch(/\bgh\b/);
    });

    it("whose repository is there and gh fails: the reason is still about the pull request", async () => {
        const failing = fakePullRequests([], { found: "gh failed: not logged in" });

        const reason = await told(stage, join(workspace.root, REPOSITORY), failing);

        expect(reason).toContain(`cannot find the pull request of the branch ${BRANCH}`);
        expect(reason).toContain("gh failed: not logged in");
    });

    it("whose repository is there, with its pull request settled: it is selected", async () => {
        const settled = fakePullRequests([], { checkRuns: ALL_PASSED });

        expect(await told(stage, join(workspace.root, REPOSITORY), settled)).toBe("DOT-9");
    });
});
