import { rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Dispatch } from "./attempts/record.ts";
import { readRecord, recordPath, writeRecord } from "./attempts/state.ts";
import { tempState as temporaryState } from "./attempts/test-fixtures.ts";
import { config, task, trackers } from "./label-triage/test-fixtures.ts";
import { cliBeadsSync } from "./label-triage/trackers/beads-sync.ts";
import { startAttempt } from "./persist/test-fixtures.ts";
import { main, type MainDeps as MainDependencies } from "./run.ts";
import type { Step, StepResult } from "./runner.ts";

const execFileMock = vi.hoisted(() => vi.fn());
vi.mock("node:child_process", async (importOriginal) => ({
    ...(await importOriginal<object>()),
    execFile: execFileMock,
}));

const DISPATCH: Dispatch = { launch: "launch-1", loopMachine: "laptop" };
const LIMIT_MS = 9 * 60_000;

let state: string;

beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    state = temporaryState();
});

afterEach(() => {
    vi.useRealTimers();
    execFileMock.mockReset();
    rmSync(state, { recursive: true, force: true });
});

// Each of these calls ignores the signal of its time limit and never reports its exit.
const bdThatHangsOn = (hangs: string): void => {
    type Report = (error: Error | null, stdout: string, stderr: string) => void;
    execFileMock.mockImplementation(
        (_file: string, args: string[], _options: object, reportExit: Report) => {
            if (!args.join(" ").startsWith(hangs)) {
                setTimeout(() => {
                    reportExit(null, '[{"name":"origin"}]', "");
                }, 1);
            }
            return { stdin: null, killed: false, kill: vi.fn(() => true) };
        },
    );
};

// A step that writes to the dispatched task and ends that long after the command's start.
const writingFor = (ms: number): Step => ({
    id: "writing",
    run: async (ctx): Promise<StepResult> => {
        if (ctx.config.ok) {
            await ctx.io.trackers(ctx.config.config).beads.removeLabel("X-12", "taken");
        }
        vi.setSystemTime(Date.now() + ms);
        return { step: "writing", tier: "code", outcome: "advance", reasons: [], data: null };
    },
    render: () => "[writing] advance",
});

interface Ended {
    elapsedMs: number;
    err: string[];
}

const runFor = async (ms: number): Promise<Ended> => {
    const { dir: directory } = await startAttempt(state, {
        source: "beads",
        taskId: "X-12",
        stage: "implement",
    });
    await writeRecord(state, {
        ...(await readRecord(recordPath(directory))),
        dispatch: DISPATCH,
    });
    const settings = config();
    const beads = { ...settings.sources.beads, directory: tmpdir() };
    const configFile = path.join(state, "config.json");
    writeFileSync(
        configFile,
        JSON.stringify({ ...settings, sources: { ...settings.sources, beads } }),
    );
    const err: string[] = [];
    const started = Date.now();
    const ended = { isOver: false };
    const running = async (): Promise<number> => {
        await main(["--apply"], {
            now: () => new Date(),
            env: { AUTONOMOUS_CONFIG: configFile, AUTONOMOUS_STATE: state, HOME: state },
            trackers: () =>
                trackers([], {
                    beads: [task("beads", "X-12", ["work", "AFK", "implement", "taken"])],
                }),
            beadsSync: cliBeadsSync,
            copyDir: state,
            steps: [writingFor(ms)],
            stdout: vi.fn(),
            stderr: (text: string) => {
                err.push(text);
            },
        } as unknown as MainDependencies);
        ended.isOver = true;
        return Date.now() - started;
    };
    const elapsed = running();
    while (!ended.isOver) {
        // The command's file calls are real, and run between the steps of the fake clock.
        await new Promise((resolve) => {
            setImmediate(resolve);
        });
        await vi.advanceTimersByTimeAsync(execFileMock.mock.calls.length > 0 ? 100 : 0);
    }
    return { elapsedMs: await elapsed, err };
};

describe("The push at the end of a command, with a bd that does not stop at its time limit", () => {
    it.each(["dolt remote list", "dolt push"])(
        "ends within 9 minutes when %s hangs",
        async (hangs) => {
            bdThatHangsOn(hangs);

            const { elapsedMs, err } = await runFor(8.9 * 60_000);

            expect(err).toEqual([expect.stringContaining("timed out")]);
            expect(elapsedMs).toBeLessThanOrEqual(LIMIT_MS);
        },
    );
});
