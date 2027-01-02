// The change the stage prerequisites read with a pull request into `develop`, in a real repository
// whose default branch is `main` (spec base-branch).

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
    developRepository,
    PULL_REQUEST,
    type DevelopRepository,
} from "../pull-request/base-fixtures.ts";
import type { PullRequests } from "../pull-request/port.ts";
import { ALL_PASSED, CONFIG, prState } from "../review-bots/test-fixtures.ts";
import { workTask } from "../select/test-fixtures.ts";
import { ATTEMPT_SCHEMA } from "../attempts/record.ts";
import { attemptDir, resultPath } from "../attempts/state.ts";
import { record } from "../attempts/test-fixtures.ts";
import { emptyContext } from "../context/shared.ts";
import {
    CHANGE_KEY,
    changeCheck,
    CONTEXT_KEY,
    PULL_REQUEST_KEY,
    wrapUpChangeCheck,
} from "./openspec-stage.ts";
import { readyToMergeOf } from "./ready-to-merge/read.ts";
import { readyToMergeStage } from "./ready-to-merge/stage.ts";
import type { StageContext, StageEnv, StagePrerequisites } from "./stage.ts";
import {
    changeFiles,
    installHandoff,
    loggingReaders,
    promptSection,
    provideWorkflow,
    stageEnv,
    temporaryDirectories,
} from "./test-fixtures.ts";
import { verifyStage } from "./verify/stage.ts";
import { wrapUpCheck, wrapUpOf } from "./wrap-up/read.ts";
import { wrapUpStage } from "./wrap-up/stage.ts";

const BRANCH = "feature/work";
const CHANGE = "own";
const TASKS = "- [x] 1.1 Done\n";
const ARCHIVE_DIR = `openspec/changes/archive/2026-12-03-${CHANGE}`;

const active = (name: string): Record<string, string> =>
    Object.fromEntries(changeFiles(name).map((file) => [file, TASKS]));
const ARCHIVED = { [`${ARCHIVE_DIR}/tasks.md`]: TASKS };
const ARCHIVED_CHANGE = { name: CHANGE, archived: true, dir: ARCHIVE_DIR, unchecked: [] };

const directories = temporaryDirectories("base-branch");

let calls: string[];

beforeEach(() => {
    calls = [];
});

afterEach(async () => {
    await directories.removeAll();
});

// A repository whose pushed task branch, cut from `develop`, adds `files`.
const pushed = (files: Record<string, string>): DevelopRepository => {
    const repository = developRepository(BRANCH);
    repository.commit(files);
    repository.push();
    return repository;
};

const noComments: PullRequests["commentRecords"] = async () =>
    Promise.resolve({ ok: true, value: [] });

const environment = (
    { directory }: DevelopRepository,
    { base = "develop", port = {} }: { base?: string; port?: Partial<PullRequests> } = {},
): StageEnv => {
    const readers = loggingReaders(calls, PULL_REQUEST, undefined, {
        state: { ok: true, value: prState({ base }) },
        checkRuns: { ok: true, value: ALL_PASSED },
    });
    return stageEnv({
        repository: directory,
        branch: BRANCH,
        readers: {
            ...readers,
            pullRequests: { ...readers.pullRequests, commentRecords: noComments, ...port },
        },
        externalReview: { config: CONFIG, now: new Date("2026-12-04T12:00:00Z") },
    });
};

const contextOf = (ready: StagePrerequisites): StageContext => {
    expect(ready.ok ? "" : ready.reason).toBe("");
    return ready.ok ? ready.context : {};
};

describe("a pull request into another branch than the default one", () => {
    it("Verify: the prerequisites find the one change the branch adds compared with develop", async () => {
        const repository = pushed(active(CHANGE));
        for (const command of ["verify", "update"]) {
            const skill = `openspec-${command}-change`;
            provideWorkflow(repository.directory, { skill, command }, "skill");
        }

        const ready = await verifyStage.prerequisites({
            ...environment(repository),
            home: installHandoff(directories.make("home"), "Hand off."),
            task: workTask("linear", "DOT-121", ["personal", "AFK", "verify"]),
        });

        expect(contextOf(ready)[CHANGE_KEY]).toBe(CHANGE);
        expect(calls).not.toContain("defaultBranch");
    });

    it("Wrap-up: an archived change of develop is not the branch's", async () => {
        const ready = await wrapUpStage.prerequisites({
            ...environment(pushed(ARCHIVED)),
            home: installHandoff(directories.make("home"), "Hand off."),
            task: workTask("linear", "DOT-121", ["personal", "AFK", "wrap-up"]),
        });

        const context = contextOf(ready);
        expect(context[CHANGE_KEY]).toBe(CHANGE);
        expect(wrapUpOf(context).change).toEqual(ARCHIVED_CHANGE);
        expect(calls).not.toContain("defaultBranch");
    });

    it("Ready to merge: the stage can be launched, and its change is the branch's", async () => {
        const ready = await readyToMergeStage.prerequisites(environment(pushed(ARCHIVED)));

        expect(readyToMergeOf(contextOf(ready)).change).toEqual(ARCHIVED_CHANGE);
        expect(calls).not.toContain("defaultBranch");
    });

    it("Base missing locally: it is fetched, and the comparison is made with it", async () => {
        const repository = pushed(active(CHANGE));
        repository.git("update-ref", "-d", "refs/remotes/origin/develop");

        expect(await changeCheck(environment(repository), {})).toEqual({
            ok: true,
            value: { [CHANGE_KEY]: CHANGE },
        });
    });

    it.each([
        ["the change check", changeCheck],
        ["wrap-up's change check", wrapUpChangeCheck],
    ] as const)(
        "Base outdated locally, %s: what the branch merged from develop does not count as its own",
        async (_, check) => {
            const repository = pushed(active(CHANGE));
            repository.advanceDevelop(active("later"));
            // By path, so `origin/develop` stays as it was.
            repository.git("pull", "--no-rebase", "--no-edit", repository.origin, "develop");
            repository.push();

            expect(await check(environment(repository), {})).toEqual({
                ok: true,
                value: { [CHANGE_KEY]: CHANGE },
            });
        },
    );
});

const failedFind: PullRequests["find"] = async () =>
    Promise.resolve({ ok: false, error: "gh failed: HTTP 502" });

// Checks name their failure `error`, and a stage's prerequisites `reason`.
const unreadable = (reader: string, failure: unknown): unknown => ({
    ok: false,
    [reader === "ready to merge" ? "reason" : "error"]: failure,
    unreadable: true,
});

// Each reader of the change on its own: in a stage's whole prerequisites, the lookup of its pull
// request or an earlier reader of the change stops at the same failure first.
describe("a base branch that cannot be read is never guessed", () => {
    const READERS = [
        ["the change check", changeCheck],
        ["wrap-up's change check", wrapUpChangeCheck],
        ["wrap-up's read", wrapUpCheck],
        [
            "ready to merge",
            async (env: StageEnv): Promise<unknown> => readyToMergeStage.prerequisites(env),
        ],
    ] as const;
    const CONTEXT = { [PULL_REQUEST_KEY]: JSON.stringify(PULL_REQUEST) };

    it.each(READERS)(
        "%s, the pull request cannot be looked up: unreadable, and the default branch is not used",
        async (reader, read) => {
            const env = environment(pushed(ARCHIVED), { port: { find: failedFind } });

            expect(await read(env, CONTEXT)).toEqual(
                unreadable(reader, `cannot read the base branch of ${BRANCH}: gh failed: HTTP 502`),
            );
            expect(calls).not.toContain("defaultBranch");
        },
    );

    it.each(READERS)(
        "%s, the base cannot be fetched: unreadable, naming the fetch",
        async (reader, read) => {
            const env = environment(pushed(ARCHIVED), { base: "gone" });

            expect(await read(env, CONTEXT)).toEqual(
                unreadable(reader, expect.stringMatching(/^cannot fetch gone from origin: /)),
            );
        },
    );
});

describe("the branch a wrap-up is told to merge", () => {
    it("Pull request into another branch: the merge step names the base, `develop`", async () => {
        const env = environment(pushed(ARCHIVED), {
            port: {
                state: async () =>
                    Promise.resolve({
                        ok: true,
                        value: prState({ base: "develop", mergeStateStatus: "BEHIND" }),
                    }),
            },
        });
        const ready = await wrapUpStage.prerequisites({
            ...env,
            home: installHandoff(directories.make("home"), "Hand off."),
            task: workTask("linear", "DOT-121", ["personal", "AFK", "wrap-up"]),
        });
        const id = "linear:DOT-121:wrap-up:1";

        const text = wrapUpStage.prompt({
            attempt: { ...record({ id, stage: "wrap-up" }), schema: ATTEMPT_SCHEMA },
            task: workTask("linear", "DOT-121", ["personal", "AFK", "wrap-up"]),
            resultPath: resultPath(attemptDir("/state", id)),
            context: { ...contextOf(ready), [CONTEXT_KEY]: JSON.stringify(emptyContext()) },
        });

        expect(promptSection(text, "The report")).toContain("the merge state `BEHIND`");
        expect(promptSection(text, "Wrap-up")).toMatch(/\bdevelop\b/u);
    });
});
