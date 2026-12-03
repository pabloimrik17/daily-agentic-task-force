// Refuter repro for code-review finding f8 (DOT-142): the no-loop line must come after the
// iteration's other detail lines, the update check's detail line included.
import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { tempState } from "../attempts/test-fixtures.ts";
import type { RunReport } from "../report.ts";
import type { SelectData } from "../select/types.ts";
import { type LoopIo, runLoop } from "./loop.ts";
import { NOW, report, RUNNING, selected, updateResult } from "./test-fixtures.ts";

const STATES: string[] = [];
afterAll(() => {
    for (const dir of STATES) {
        rmSync(dir, { recursive: true, force: true });
    }
});

type NoLoop = NonNullable<SelectData["noLoop"]>;
const DOT_142: NoLoop[number] = { source: "linear", id: "DOT-142", title: "Task DOT-142" };

const withNoLoop = (noLoop: NoLoop): RunReport =>
    report("wait", [selected([], "personal", null, noLoop)]);

// One loop process from a checkout: its first update check is due and is skipped.
async function notices(...reports: RunReport[]): Promise<string[]> {
    const dir = tempState();
    STATES.push(dir);
    const controller = new AbortController();
    let count = 0;
    const io: LoopIo = {
        state: dir,
        json: false,
        now: () => NOW,
        wait: () => {
            if (count >= reports.length) {
                controller.abort("received SIGTERM");
            }
            return Promise.resolve();
        },
        stopSignal: () => controller.signal,
        iterate: () => Promise.resolve(reports[count++] ?? report("wait", [])),
        render: () => "",
        intervalMs: () => 600_000,
        formatTime: (date) => date.toISOString().slice(11, 16),
        stderr: () => undefined,
        args: [],
        version: RUNNING,
        updateMinutes: () => 1,
        updateCheck: () => Promise.resolve({ ran: true, check: updateResult("skipped") }),
        orphanedAt: () => Promise.resolve(null),
    };
    await runLoop(io);
    return readFileSync(join(dir, "loop.notices"), "utf8").split("\n").filter(Boolean);
}

describe("the no-loop line and the update check", () => {
    it("records ⏭ no-loop after its other detail lines, the update check's included (design D5)", async () => {
        const lines = await notices(withNoLoop([DOT_142]));
        const noLoop = lines.indexOf("  ⏭ no-loop 1: linear:DOT-142");
        const skipped = lines.findIndex((line) => line.startsWith("  ↻ update check skipped"));
        expect(noLoop).toBeGreaterThan(0);
        expect(skipped).toBeGreaterThan(0);
        expect(noLoop).toBeGreaterThan(skipped);
    });
});
