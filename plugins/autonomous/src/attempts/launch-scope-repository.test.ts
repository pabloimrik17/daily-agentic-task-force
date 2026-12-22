import { mkdirSync, mkdtempSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { ContextReader } from "../context/types.ts";
import { config } from "../label-triage/test-fixtures.ts";
import { taskLoopEnd } from "../loop/task-loop-end.ts";
import { reconciled, report } from "../loop/test-fixtures.ts";
import type { PullRequests } from "../pull-request/port.ts";
import type { RunContext } from "../runner.ts";
import { fakeChezmoi, fakeReader, selectContext, workTask } from "../select/test-fixtures.ts";
import { launchStep } from "./launch.ts";
import type { TaskRef } from "./record.ts";
import { tempState } from "./test-fixtures.ts";

// Spec work-selection, "Scope not accepted on this machine": another exclusion of the candidate
// list that applies is reported instead, also for a task supplied with --task. The repository and
// the repository prerequisites are launch's own checks there, and they end a task loop (spec
// task-loop, "No repository").

const REF: TaskRef = { source: "linear", id: "DOT-109" };

let state: string;
let root: string;

beforeEach(() => {
    state = tempState();
    root = mkdtempSync(join(tmpdir(), "launch-root-"));
    mkdirSync(join(root, "dotfiles", ".git"), { recursive: true });
});

afterEach(async () => {
    await Promise.all([state, root].map((dir) => rm(dir, { recursive: true, force: true })));
});

// An iteration of `--loop --apply --task linear:DOT-109` on a personal machine, for a task with
// `labels` in the Linear project `project`.
function iteration(labels: string[], project: string): RunContext {
    const calls: string[] = [];
    const base = selectContext({
        calls,
        readers: [
            fakeReader("linear", [workTask("linear", REF.id, labels)], calls, {
                details: { [REF.id]: { project } },
            }),
        ],
        chezmoi: fakeChezmoi({ machineType: "personal" }, calls),
        config: { ...config(), workspace: { root } },
        args: { apply: true, loop: true, task: REF },
        state,
    });
    const context: ContextReader = {
        source: "linear",
        read: () => Promise.resolve({ ok: false, error: "unused" }),
    };
    return {
        ...base,
        io: {
            ...base.io,
            context: () => ({ beads: context, github: context, linear: context }),
            pullRequests: () => ({}) as PullRequests,
        },
    };
}

// What launch says of the task, and the stop reason of the task loop after that iteration: null
// keeps it iterating.
async function launchedIn(ctx: RunContext) {
    const launch = await launchStep.run(ctx);
    return {
        outcome: launch.outcome,
        reason: launch.reasons[0],
        end: taskLoopEnd(report("wait", [reconciled([]), launch]), REF, { unreadable: false }),
    };
}

describe("launch: a supplied work task on a personal machine that its repository also stops", () => {
    it("No repository: launch waits with the inference's reason and the task loop ends with it", async () => {
        const reason = "no repository under the workspace root matches linear signals [Elsewhere]";

        expect(await launchedIn(iteration(["work", "grill-me"], "Elsewhere"))).toEqual({
            outcome: "wait",
            reason,
            end: `linear:DOT-109 needs you: ${reason}`,
        });
    });

    it("Repository prerequisites: launch waits naming the missing OpenSpec root and the task loop ends with it", async () => {
        const repository = join(root, "dotfiles");
        const reason = `the repository ${repository} has no OpenSpec root: ${join(repository, "openspec")} is not a directory`;

        expect(await launchedIn(iteration(["work", "AFK", "proposal"], "Dotfiles"))).toEqual({
            outcome: "wait",
            reason,
            end: `linear:DOT-109 needs you: ${reason}`,
        });
    });
});
