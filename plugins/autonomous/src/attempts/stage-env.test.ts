import { afterEach, describe, expect, it } from "vitest";

import type { Exec } from "../exec.ts";
import { config } from "../label-triage/test-fixtures.ts";
import { laggingLabel } from "../obsolescence/lagging.ts";
import type { PullRequest, PullRequests } from "../pull-request/port.ts";
import { prState } from "../review-bots/test-fixtures.ts";
import { selectContext, workTask } from "../select/test-fixtures.ts";
import { CHANGE_KEY, changeCheck, checkAll } from "../stages/openspec-stage.ts";
import { STAGES } from "../stages/registry.ts";
import type { Stage, StageEnv, StageId, StagePrerequisites } from "../stages/stage.ts";
import {
    gitSync,
    isolatedGit,
    loggingReaders,
    temporaryDirectories,
    tipOf,
} from "../stages/test-fixtures.ts";
import { testStage } from "../stages/test.ts";
import { missingBranch } from "../workspace/branch.ts";
import { type Clones, copiedClones, pushFiles } from "../workspace/clone-fixtures.ts";
import type { AttemptRecord } from "./record.ts";
import { type LaunchCheck, launchPrerequisites } from "./stage-env.ts";
import { record } from "./test-fixtures.ts";

const CHANGE = "add-x";
const BRANCH = "feature/DOT-9-old-title";
const TASK = workTask("linear", "DOT-9", ["personal", "AFK", "implement"], { title: "Old title" });

const dirs = temporaryDirectories("stage-env");

afterEach(() => dirs.removeAll());

const setUp = copiedClones(dirs, { name: "repo", branch: BRANCH, change: CHANGE });

const deleteOnGitHub = ({ elsewhere }: Clones) =>
    gitSync(["-C", elsewhere, "push", "origin", `:refs/heads/${BRANCH}`]);

interface Options extends Partial<Pick<LaunchCheck, "task" | "records" | "fetch">> {
    git?: Exec;
    pullRequests?: PullRequests;
}

function check({ here }: Clones, options: Options = {}): LaunchCheck {
    const { git = isolatedGit, pullRequests, ...given } = options;
    const base = selectContext({ calls: [], readers: [] });
    const readers = loggingReaders([], null);
    const { context } = readers;
    const io = {
        ...base.io,
        git,
        context: () => ({ beads: context, github: context, linear: context }),
        pullRequests: () => pullRequests ?? readers.pullRequests,
    };
    const run = { io, now: base.now };
    return { run, config: config(), task: TASK, repository: here, records: [], ...given };
}

// A stage that answers `answer`, and what it was given.
function stageOf(id: StageId, answer: StagePrerequisites = { ok: true, context: { read: "yes" } }) {
    const given: StageEnv[] = [];
    const stage: Stage = {
        ...testStage,
        id,
        prerequisites: (env) => {
            given.push(env);
            return Promise.resolve(answer);
        },
    };
    return { stage, given };
}

const LATER = [
    "implement",
    "verify",
    "code-review",
    "qa",
    "external-review",
    "wrap-up",
    "ready-to-merge",
] as const;

describe("The branch is read before the stage's own prerequisites", () => {
    it.each(["test", "grill-me", "proposal", ...LATER] as const)(
        "%s is given the branch's name and GitHub's commit",
        async (id) => {
            const clones = setUp();
            const { stage, given } = stageOf(id);

            const ready = await launchPrerequisites(stage, check(clones));

            const commit = tipOf(clones.elsewhere, BRANCH);
            expect(given).toMatchObject([{ branch: BRANCH, commit, repository: clones.here }]);
            expect(ready).toEqual({
                ok: true,
                context: { read: "yes" },
                branch: BRANCH,
                plan: { action: "track", commit },
            });
        },
    );

    it("Title edited since the first attempt: the stage is given the branch that the id finds", async () => {
        const { stage, given } = stageOf("verify");
        const task = { ...TASK, title: "New title" };

        const ready = await launchPrerequisites(stage, check(setUp(), { task }));

        expect(given).toMatchObject([{ branch: BRANCH }]);
        expect(ready).toMatchObject({ ok: true, branch: BRANCH });
    });

    it("Record on this machine: the latest one of the task names the branch, though an earlier stage had more attempts", async () => {
        const { stage, given } = stageOf("grill-me");
        const recorded = (
            id: string,
            made: Pick<AttemptRecord, "stage" | "attempt">,
            day: number,
            branch: string,
        ) =>
            record({
                ...made,
                id: `linear:${id}:${made.stage}:${made.attempt}`,
                task: { source: "linear", id, title: "Another title" },
                history: [{ state: "pending", at: `2026-01-0${day}T00:00:00.000Z` }],
                workspace: { ...record().workspace, branch },
            });
        const records = [
            recorded("DOT-9", { stage: "proposal", attempt: 2 }, 1, "feature/DOT-9-first"),
            recorded("DOT-9", { stage: "implement", attempt: 1 }, 2, "feature/DOT-9-latest"),
            recorded("DOT-8", { stage: "qa", attempt: 3 }, 3, "feature/DOT-8-another-task"),
        ];

        await launchPrerequisites(stage, check(setUp(), { records }));

        expect(given).toMatchObject([{ branch: "feature/DOT-9-latest", commit: null }]);
    });

    it("GitHub cannot be reached: unreadable with the fetch's error, and the stage is not asked", async () => {
        const clones = setUp();
        gitSync(["-C", clones.here, "remote", "set-url", "origin", "/nowhere"]);
        const { stage, given } = stageOf("proposal");

        const ready = await launchPrerequisites(stage, check(clones));

        expect(ready).toEqual({
            ok: false,
            reason: expect.stringContaining("fetching the branches of") as string,
            unreadable: true,
        });
        expect(given).toEqual([]);
        expect(tipOf(clones.here, BRANCH)).toBeNull();
    });

    it("reads with the fetch it is given", async () => {
        const { stage } = stageOf("verify");
        const fetch = () => Promise.resolve({ ok: false as const, error: "the shared fetch" });

        expect(await launchPrerequisites(stage, check(setUp(), { fetch }))).toEqual({
            ok: false,
            reason: "the shared fetch",
            unreadable: true,
        });
    });
});

describe("A branch that exists nowhere", () => {
    it.each(["test", "grill-me", "proposal"] as const)(
        "%s may start it: the stage is given no commit",
        async (id) => {
            const clones = setUp();
            deleteOnGitHub(clones);
            const { stage, given } = stageOf(id);

            const ready = await launchPrerequisites(stage, check(clones));

            expect(given).toMatchObject([{ branch: BRANCH, commit: null }]);
            expect(ready).toMatchObject({ ok: true, branch: BRANCH, plan: { action: "create" } });
        },
    );

    it.each(LATER.filter((id) => id !== "ready-to-merge"))(
        "%s is refused before its own prerequisites, and no branch is created",
        async (id) => {
            const clones = setUp();
            deleteOnGitHub(clones);
            const { stage, given } = stageOf(id);

            expect(await launchPrerequisites(stage, check(clones))).toEqual(missingBranch(BRANCH));
            expect(given).toEqual([]);
            expect(tipOf(clones.here, BRANCH)).toBeNull();
        },
    );
});

const PULL_REQUEST: PullRequest = {
    number: 90,
    url: "https://github.com/demo/repo/pull/90",
    title: "feat: old title (DOT-9)",
};

describe("A missing branch and the registered stages", () => {
    // The merge guards hold on the pull request of these readers.
    const { pullRequests } = loggingReaders([], PULL_REQUEST);

    it.each(LATER)("%s is refused for the missing branch, not as unreadable", async (id) => {
        const clones = setUp();
        deleteOnGitHub(clones);

        expect(await launchPrerequisites(STAGES.get(id)!, check(clones, { pullRequests }))).toEqual(
            missingBranch(BRANCH),
        );
        expect(tipOf(clones.here, BRANCH)).toBeNull();
    });
});

describe("A missing branch in ready-to-merge", () => {
    it("Branch deleted after a merge: refused, saying that its pull request is already merged", async () => {
        const clones = setUp();
        deleteOnGitHub(clones);
        const state = { ok: true as const, value: prState({ state: "MERGED" }) };
        const { pullRequests } = loggingReaders([], PULL_REQUEST, undefined, { state });
        const stage = STAGES.get("ready-to-merge")!;

        expect(await launchPrerequisites(stage, check(clones, { pullRequests }))).toEqual({
            ok: false,
            reason: `pull request #90 of ${BRANCH} is already merged; close the task in its tracker`,
        });
    });

    it.each<[string, StagePrerequisites, StagePrerequisites]>([
        [
            "that fail give their reason",
            { ok: false, reason: "the pull request is closed" },
            { ok: false, reason: "the pull request is closed" },
        ],
        [
            "that cannot be read are unreadable",
            { ok: false, reason: "gh failed: HTTP 502", unreadable: true },
            { ok: false, reason: "gh failed: HTTP 502", unreadable: true },
        ],
    ])("merge guards %s", async (_, answer, expected) => {
        const clones = setUp();
        deleteOnGitHub(clones);
        const { stage } = stageOf("ready-to-merge", answer);

        expect(await launchPrerequisites(stage, check(clones))).toEqual(expected);
    });
});

describe("What a launch reads of the branch", () => {
    const reading = (id: StageId, prerequisites: Stage["prerequisites"]): Stage => ({
        ...testStage,
        id,
        prerequisites,
    });
    const change = reading("verify", checkAll([changeCheck]));
    const lagging = reading("proposal", checkAll([(env) => laggingLabel(env, "proposal")]));

    it("Old copy of the default branch: the branch adds one change, its own", async () => {
        const clones = setUp();

        expect(await launchPrerequisites(change, check(clones))).toMatchObject({
            ok: true,
            context: { [CHANGE_KEY]: CHANGE },
        });
    });

    it("Change pushed from another machine: it is found while the local branch is still behind", async () => {
        const clones = setUp();
        gitSync(["-C", clones.here, "branch", BRANCH, "main"]);
        const behind = tipOf(clones.here, BRANCH);

        expect(await launchPrerequisites(change, check(clones))).toMatchObject({
            ok: true,
            context: { [CHANGE_KEY]: CHANGE },
            plan: { action: "fast-forward", commit: tipOf(clones.elsewhere, BRANCH) },
        });
        expect(tipOf(clones.here, BRANCH)).toBe(behind);
    });

    it("a change that cannot be told is refused naming the branch, not the commit", async () => {
        const clones = setUp();
        pushFiles(clones, ["openspec/changes/add-y/proposal.md"]);

        expect(await launchPrerequisites(change, check(clones))).toEqual({
            ok: false,
            reason: `${BRANCH} adds more than one OpenSpec change compared with origin/main: add-x, add-y`,
        });
    });

    it("Code pushed under a lagging label: the stage label lags", async () => {
        const clones = setUp();
        pushFiles(clones, ["src/index.ts"]);

        expect(await launchPrerequisites(lagging, check(clones))).toEqual({
            ok: false,
            reason: `the stage label proposal lags: the branch ${BRANCH} changes src/index.ts, outside glossaries, ADRs and OpenSpec files`,
        });
    });
});
