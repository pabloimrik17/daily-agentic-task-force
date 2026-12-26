// Spec stage-sessions, "Repository prerequisites of a stage", as selection checks them.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { config } from "../label-triage/test-fixtures.ts";
import { selectCandidates, repositoryChecks } from "./candidates.ts";
import {
    forgeWorkspace,
    type ForgeWorkspace,
    NO_ORIGIN,
    ORIGINS,
    taskIn,
} from "./forge-fixtures.ts";
import type { WorkTask } from "./types.ts";

const LATER_STAGES = ["code-review", "qa", "external-review", "wrap-up", "ready-to-merge"];

let workspace: ForgeWorkspace;

beforeEach(() => {
    workspace = forgeWorkspace({
        ...ORIGINS,
        broken: "https://github.com/broken",
        missing: NO_ORIGIN,
        unreadable: null,
    });
});

afterEach(() => workspace.remove());

function evaluate(tasks: WorkTask[]) {
    const { forges, gh, twg } = workspace.forges();
    const repositories = [...Object.keys(ORIGINS), "broken", "missing", "unreadable"].map(
        workspace.path,
    );
    const resolve = vi.spyOn(forges, "resolve");
    const read = vi.fn(() => Promise.reject(new Error("the forge must not be read")));
    const found = selectCandidates(tasks, {
        config: config(),
        details: (listed) => Promise.resolve({ ok: true, value: [...listed] }),
        workspace: repositoryChecks(repositories, forges),
        wait: read,
        wrapUp: read,
        merge: read,
    });
    return found.then((result) => ({ result, commands: [...gh, ...twg], read, resolve }));
}

describe("selectCandidates: the forge of the task's repository", () => {
    it.each([
        [
            "elsewhere",
            "the `origin` remote of the repository elsewhere is git.example.com/acme/elsewhere, and only github.com and bitbucket.org are supported",
        ],
        ["broken", "the URL of the `origin` remote of the repository broken cannot be read"],
        ["missing", "the repository missing has no remote named `origin`"],
    ])(
        "Forge not known (%s): only its tasks are excluded, stuck, checked once",
        async (name, detail) => {
            const tasks = [taskIn(name, "U-1"), taskIn("widgets", "G-1"), taskIn(name, "U-2")];
            const { result, commands, resolve } = await evaluate(tasks);

            expect(result).toMatchObject({
                ok: true,
                value: {
                    candidates: [{ task: { id: "G-1" } }],
                    excluded: [
                        { id: "U-1", reason: "repository-prerequisites", detail, stuck: true },
                        { id: "U-2", reason: "repository-prerequisites", detail, stuck: true },
                    ],
                },
            });
            expect(resolve.mock.calls).toEqual([
                [workspace.path(name)],
                [workspace.path("widgets")],
            ]);
            expect(commands).toEqual([]);
        },
    );

    it.each(LATER_STAGES)(
        "Stage not supported on the forge: %s is refused on Bitbucket before any forge read",
        async (stage) => {
            const { result, commands, read } = await evaluate([
                taskIn("scratch", "B-1", ["personal", "AFK", stage]),
            ]);

            expect(result).toMatchObject({
                ok: true,
                value: {
                    candidates: [],
                    excluded: [
                        {
                            reason: "repository-prerequisites",
                            detail: `${stage} is not supported on Bitbucket yet`,
                            stuck: true,
                        },
                    ],
                },
            });
            expect(read).not.toHaveBeenCalled();
            expect(commands).toEqual([]);
        },
    );

    it.each(["grill-me", "proposal", "implement", "verify"])(
        "%s is supported on Bitbucket",
        async (stage) => {
            const labels = ["personal", "AFK", stage];
            const { result } = await evaluate([taskIn("scratch", "B-1", labels)]);

            expect(result).toMatchObject({
                ok: true,
                value: { candidates: [{ stage }], excluded: [] },
            });
        },
    );

    it("Git fails: the read is left to the stage's own prerequisites, and no task is excluded", async () => {
        const { result } = await evaluate([taskIn("unreadable", "U-1"), taskIn("widgets", "G-1")]);

        expect(result).toMatchObject({
            ok: true,
            value: { candidates: [{ task: { id: "U-1" } }, { task: { id: "G-1" } }], excluded: [] },
        });
    });
});
