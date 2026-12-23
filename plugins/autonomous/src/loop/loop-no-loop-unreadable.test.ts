import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";

import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { tempState as temporaryState } from "../attempts/test-fixtures.ts";
import type { RunReport } from "../report.ts";
import { selectStep } from "../select/step.ts";
import {
    fakeChezmoi,
    locatedReader,
    selectContext,
    selectWorkspace,
    workTask,
    type SelectWorkspace,
} from "../select/test-fixtures.ts";
import type { SelectData } from "../select/types.ts";
import { runLoop, type LoopIo } from "./loop.ts";
import { noLoopNotice } from "./notices.ts";
import { afterStart, NOW, report, RUNNING, selected } from "./test-fixtures.ts";

const STATES: string[] = [];
let workspace: SelectWorkspace;

beforeEach(() => {
    workspace = selectWorkspace();
});

afterEach(async () => {
    vi.restoreAllMocks();
    await workspace.remove();
});

afterAll(() => {
    for (const dir of STATES) {
        rmSync(dir, { recursive: true, force: true });
    }
});

async function unreadable(way: "config" | "scope" | "listing"): Promise<RunReport> {
    const calls: string[] = [];
    const context = selectContext({
        workspace,
        calls,
        ...(way === "config" && {
            config: { ok: false as const, path: "/home/me/config.json", error: "no config" },
        }),
        ...(way === "scope" && { chezmoi: fakeChezmoi("chezmoi CLI not found", calls) }),
        readers: [
            locatedReader(
                "linear",
                way === "listing" ? "linear issue list: boom" : [workTask("linear", "DOT-1")],
                calls,
            ),
        ],
    });
    const step = await selectStep.run(context);
    expect(step.outcome).toBe("not-evaluable");
    return report("not-evaluable", [step]);
}

const DOT_142 = { source: "linear", id: "DOT-142", title: "Task DOT-142" } as const;
const readable = (): RunReport => {
    const noLoop: SelectData["noLoop"] = [DOT_142];
    return report("wait", [selected([], "personal", null, noLoop)]);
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

describe("the no-loop line when the select step cannot read the tasks", () => {
    it.each(["config", "scope", "listing"] as const)(
        "stays unsettled for the real not-evaluable output (%s)",
        async (way) => {
            expect(noLoopNotice(await unreadable(way))).toBeNull();
        },
    );

    it.each(["config", "scope", "listing"] as const)(
        "is recorded by the second iteration (%s)",
        async (way) => {
            const lines = await notices(await unreadable(way), readable());
            expect(lines.filter((line) => line.includes("⏭"))).toEqual([
                "  ⏭ no-loop 1: linear:DOT-142",
            ]);
        },
    );
});
