// A `bd` that traps its time limit's stop signal and exits 0 must still count as failed.

import { tmpdir } from "node:os";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { config, trackers, triageContext } from "../label-triage/test-fixtures.ts";
import { cliBeadsSync, type PushResult } from "../label-triage/trackers/beads-sync.ts";
import type { StepResult } from "../runner.ts";
import type { BeadsPullData } from "./result.ts";
import { beadsPullStep } from "./step.ts";

const execFileMock = vi.hoisted(() => vi.fn());
vi.mock("node:child_process", async (importOriginal) => ({
    ...(await importOriginal<object>()),
    execFile: execFileMock,
}));

beforeEach(() => {
    vi.useFakeTimers();
});

afterEach(() => {
    vi.useRealTimers();
    execFileMock.mockReset();
});

// Must stay within the 5 s of grace that exec gives a stopped child.
const EXIT_AFTER_SIGNAL_MS = 4900;

const OUTPUTS: Record<string, string> = {
    "dolt remote list --json": '[{"name":"origin"}]',
    "dolt pull": "",
    "conflicts list --json": '{"conflicts":0}',
};

const bdThatIsLate = (isLate: (command: string) => boolean): void => {
    type Report = (error: Error | null, stdout: string, stderr: string) => void;
    execFileMock.mockImplementation(
        (_file: string, args: string[], options: { timeout: number }, reportExit: Report) => {
            const command = args.join(" ");
            const child = { stdin: null, killed: false, kill: vi.fn(() => true) };
            const exit = (): void => {
                reportExit(null, OUTPUTS[command] ?? "", "");
            };
            if (isLate(command)) {
                setTimeout(() => {
                    child.killed = true;
                    setTimeout(exit, EXIT_AFTER_SIGNAL_MS);
                }, options.timeout);
            } else {
                setTimeout(exit, options.timeout - 1);
            }
            return child;
        },
    );
};

interface Ended {
    result: StepResult<BeadsPullData>;
    elapsedMs: number;
}

const run = async (): Promise<Ended> => {
    const base = config();
    // A directory that exists, so that a failed call keeps its own error.
    const beads = { ...base.sources.beads, directory: tmpdir() };
    const context = triageContext({
        config: { ...base, sources: { ...base.sources, beads } },
        trackers: trackers([], {}),
        args: { apply: true },
    });
    const started = Date.now();
    const timed = async (): Promise<Ended> => {
        const result = await beadsPullStep.run({
            ...context,
            io: { ...context.io, beadsSync: cliBeadsSync },
        });
        return { result, elapsedMs: Date.now() - started };
    };
    const ended = timed();
    await vi.advanceTimersByTimeAsync(300_000);
    return ended;
};

describe("beads-pull with a bd that exits 0 after its time limit", () => {
    it("ends within 120 seconds with a failed pull when every call is late", async () => {
        bdThatIsLate(() => true);

        const { result, elapsedMs } = await run();

        expect(elapsedMs).toBeLessThanOrEqual(120_000);
        expect(result.data).toMatchObject({ result: "failed", kind: "pull" });
    });

    it("counts a pull stopped by its time limit as failed", async () => {
        bdThatIsLate((command) => command === "dolt pull");

        const { result } = await run();

        expect(result.data).toMatchObject({ result: "failed", kind: "pull" });
        expect(result.reasons).toEqual([expect.stringContaining("timed out")]);
    });

    it("pulls when every call exits just before its limit", async () => {
        bdThatIsLate(() => false);

        const { result } = await run();

        expect(result.data).toEqual({ result: "pulled" });
    });
});

describe("a push with a bd that exits 0 after its time limit", () => {
    const push = async (options?: { failOnLateExit: boolean }): Promise<PushResult> => {
        bdThatIsLate(() => true);
        const beads = { ...config().sources.beads, directory: tmpdir() };
        const pushed = cliBeadsSync(beads, options).push(1000);
        await vi.advanceTimersByTimeAsync(1000 + EXIT_AFTER_SIGNAL_MS);
        return pushed;
    };

    it("counts the push as failed when asked to fail on a late exit", async () => {
        expect(await push({ failOnLateExit: true })).toEqual({
            ok: false,
            behind: false,
            error: "bd dolt push --no-adopt: bd timed out after 1 s",
        });
    });

    it("takes the exit status when not asked to", async () => {
        expect(await push()).toEqual({ ok: true });
    });
});
