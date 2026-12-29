import { writeFileSync } from "node:fs";
import { join } from "node:path";

import { afterEach, expect, it } from "vitest";

import type { Exec } from "../exec.ts";
import { temporaryDirectories } from "../stages/test-fixtures.ts";
import { branchFor } from "../workspace/infer.ts";
import { sharedFetch, taskLocator } from "./task-branch.ts";
import { workTask } from "./test-fixtures.ts";

const dirs = temporaryDirectories("task-branch");

afterEach(() => dirs.removeAll());

it("finds a branch that the disk stored under another spelling, from the shared fetch", async () => {
    const repository = join(dirs.make("root"), "repo");
    const task = workTask("linear", "DOT-9", [], { title: "Old title", project: "repo" });
    const commit = "a1".repeat(20);
    const fetchHead = join(dirs.make("git"), "FETCH_HEAD");
    writeFileSync(fetchHead, `${commit}\t\tbranch '${branchFor(task)}' of /origin\n`);
    const answers: Record<string, string> = {
        fetch: "",
        "rev-parse": fetchHead,
        remote: "/origin.git",
        "for-each-ref": `refs/remotes/origin/Feature/DOT-9-old-title ${commit}\n`,
    };
    const git: Exec = ([, , command = ""]) =>
        Promise.resolve({ ok: true, stdout: answers[command] ?? "" });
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
