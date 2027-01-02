import { join } from "node:path";

import { afterEach, expect, it } from "vitest";

import type { Exec } from "../exec.ts";
import { temporaryDirectories } from "../stages/test-fixtures.ts";
import { branchFor } from "../workspace/infer.ts";
import { sharedFetch, taskLocator } from "./task-branch.ts";
import { workTask } from "./test-fixtures.ts";

const dirs = temporaryDirectories("task-branch");

afterEach(() => dirs.removeAll());

it("finds a branch that is only on GitHub, from the shared fetch", async () => {
    const repository = join(dirs.make("root"), "repo");
    const task = workTask("linear", "DOT-9", [], { title: "Old title", project: "repo" });
    const commit = "a1".repeat(20);
    const fetched = `= ${commit} ${commit} refs/remotes/origin/${branchFor(task)}\n`;
    const git: Exec = ([, , command]) =>
        Promise.resolve({ ok: true, stdout: command === "fetch" ? fetched : "" });
    const locate = taskLocator({
        git,
        records: [],
        repositories: () => Promise.resolve([repository]),
        fetch: sharedFetch(git),
    });

    expect(await locate(task)).toEqual({
        ok: true,
        value: { repository, branch: branchFor(task) },
    });
});
