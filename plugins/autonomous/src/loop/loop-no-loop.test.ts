import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";

import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";

import { tempState as temporaryState } from "../attempts/test-fixtures.ts";
import type { BeadsPullData } from "../beads-pull/result.ts";
import { beadsPull } from "../beads-pull/test-fixtures.ts";
import type { RunReport } from "../report.ts";
import { selectStep } from "../select/step.ts";
import { excludedTask } from "../select/excluded.ts";
import {
    locatedReader,
    selectContext,
    selectWorkspace,
    workTask,
    type SelectWorkspace,
} from "../select/test-fixtures.ts";
import type { SelectData } from "../select/types.ts";
import { runLoop, type LoopIo } from "./loop.ts";
import { iterationNotices, noLoopNotice } from "./notices.ts";
import { afterStart, NOW, report, RUNNING, selected, stuckTask } from "./test-fixtures.ts";

const STATES: string[] = [];
let workspace: SelectWorkspace;
beforeEach(() => {
    workspace = selectWorkspace();
});
afterEach(async () => {
    await workspace.remove();
});
afterAll(() => {
    for (const dir of STATES) {
        rmSync(dir, { recursive: true, force: true });
    }
});

type NoLoop = NonNullable<SelectData["noLoop"]>;
const task = (source: "linear" | "beads", id: string): NoLoop[number] => ({
    source,
    id,
    title: `Task ${id}`,
});
const DOT_142 = task("linear", "DOT-142");
const X_3 = task("beads", "X-3");

const withNoLoop = (noLoop: NoLoop, ...excluded: Parameters<typeof selected>[0]): RunReport =>
    report("wait", [selected(excluded, "personal", null, noLoop)]);

const unread = async (): Promise<RunReport> => {
    const config = { ok: false as const, path: "/home/me/config.json", error: "no config" };
    const step = await selectStep.run(selectContext({ workspace, calls: [], readers: [], config }));
    return report("not-evaluable", [step]);
};
// The select step's own output on a personal machine whose only task is a no-loop task of the
// work scope.
const otherScope = async (): Promise<RunReport> => {
    const calls: string[] = [];
    const tasks = [workTask("linear", "W-1", ["work", "AFK", "implement", "no-loop"])];
    const readers = [locatedReader("linear", tasks, calls)];
    const step = await selectStep.run(selectContext({ workspace, calls, readers }));
    return report("wait", [step]);
};
const capacity = (): RunReport => report("wait", []);
// The select step's own output after `pull`, with one no-loop task in each of two sources.
const afterPull = async (pull: BeadsPullData): Promise<RunReport> => {
    const calls: string[] = [];
    const readers = [DOT_142, X_3].map(({ source, id }) =>
        locatedReader(
            source,
            [workTask(source, id, ["personal", "AFK", "implement", "no-loop"])],
            calls,
        ),
    );
    const results = [beadsPull(pull)];
    const step = await selectStep.run(selectContext({ workspace, calls, readers, results }));
    return report("wait", [beadsPull(pull), step]);
};

async function notices(...reports: RunReport[]): Promise<string[]> {
    const dir = temporaryState();
    STATES.push(dir);
    const controller = new AbortController();
    let count = 0;
    const io: LoopIo = {
        state: dir,
        json: false,
        now: () => NOW,
        wait: async () => {
            if (count >= reports.length) {
                controller.abort("received SIGTERM");
            }
            return Promise.resolve();
        },
        stopSignal: () => controller.signal,
        iterate: async () => Promise.resolve(reports[count++] ?? report("wait", [])),
        render: () => "",
        intervalMs: () => 600_000,
        formatTime: (date) => date.toISOString().slice(11, 16),
        stdout: () => undefined,
        stderr: () => undefined,
        args: [],
        version: RUNNING,
        updateMinutes: () => 0,
        updateCheck: async () => Promise.reject(new Error("no update check is expected")),
        orphanedAt: async () => Promise.resolve(null),
    };
    await runLoop(io);
    return afterStart(readFileSync(join(dir, "loop.notices"), "utf8").split("\n").filter(Boolean));
}

const noLoopLines = (lines: string[]) => lines.filter((line) => line.includes("⏭"));

describe("the no-loop line", () => {
    it("is recorded by the first iteration (first iteration)", async () => {
        const lines = await notices(withNoLoop([DOT_142, X_3]));
        expect(lines[1]).toBe("  ⏭ no-loop 2: linear:DOT-142, beads:X-3");
    });

    it("goes after the other detail lines", async () => {
        const lines = await notices(withNoLoop([DOT_142], stuckTask("X-12")));
        expect(lines[1]).toMatch(/^ {2}⚠ stuck beads:X-12/);
        expect(lines[2]).toBe("  ⏭ no-loop 1: linear:DOT-142");
    });

    it("is not recorded again by a later iteration (later iteration)", async () => {
        const lines = await notices(withNoLoop([DOT_142, X_3]), withNoLoop([DOT_142, X_3]));
        expect(noLoopLines(lines)).toHaveLength(1);
    });

    it("waits for the first selection that runs (first selection in a later iteration)", async () => {
        const lines = await notices(capacity(), withNoLoop([DOT_142]), withNoLoop([DOT_142]));
        expect(noLoopLines(lines)).toEqual(["  ⏭ no-loop 1: linear:DOT-142"]);
        expect(lines.indexOf("  ⏭ no-loop 1: linear:DOT-142")).toBe(2);
    });

    it("waits when the select step could not read the tasks (selection not evaluable)", async () => {
        const lines = await notices(await unread(), withNoLoop([DOT_142]));
        expect(noLoopLines(lines)).toEqual(["  ⏭ no-loop 1: linear:DOT-142"]);
    });

    it("waits while the Beads tasks are skipped (Beads left out of the first iteration)", async () => {
        const down = await afterPull({ result: "failed", kind: "pull", error: "unreachable" });
        const lines = await notices(down, await afterPull({ result: "pulled" }));
        expect(noLoopLines(lines)).toEqual(["  ⏭ no-loop 2: linear:DOT-142, beads:X-3"]);
        // After the second summary line, and before the pull's line that follows it.
        expect(lines.indexOf("  ⏭ no-loop 2: linear:DOT-142, beads:X-3")).toBe(3);
    });

    it("names a task of the other scope (other scope)", async () => {
        const lines = await notices(await otherScope());
        expect(noLoopLines(lines)).toEqual(["  ⏭ no-loop 1: linear:W-1"]);
    });

    it("names five tasks and ends with an ellipsis (many tasks)", async () => {
        const many = ["a", "b", "c", "d", "e", "f", "g", "h"].map((id) => task("beads", id));
        const lines = await notices(withNoLoop(many));
        expect(noLoopLines(lines)).toEqual([
            "  ⏭ no-loop 8: beads:a, beads:b, beads:c, beads:d, beads:e, …",
        ]);
    });

    it("is not recorded, in that loop, when no task carries the label (no task)", async () => {
        const lines = await notices(withNoLoop([]), withNoLoop([DOT_142]));
        expect(noLoopLines(lines)).toEqual([]);
    });

    it("is recorded again by a new loop (new loop)", async () => {
        const first = await notices(withNoLoop([DOT_142]));
        const second = await notices(withNoLoop([DOT_142]));
        expect(noLoopLines(first)).toEqual(noLoopLines(second));
        expect(noLoopLines(second)).toHaveLength(1);
    });

    it("is not counted as needing the person (not counted)", () => {
        const tasks = [DOT_142, X_3, task("beads", "X-4")];
        const excluded = tasks.map(({ source, id }) =>
            excludedTask(workTask(source, id, ["personal", "grill-me", "no-loop"]), {
                reason: "no-loop",
            }),
        );
        const iteration = withNoLoop(tasks, ...excluded);
        const lines = iterationNotices(iteration, [], { ended: "10:40", next: "10:50" }, [
            ...(noLoopNotice(iteration) ?? []),
        ]);
        expect(lines).toContain("  ⏭ no-loop 3: linear:DOT-142, beads:X-3, beads:X-4");
        expect(lines[0]).not.toContain("need you");
    });
});
