// The time limit of the beads-pull step with the real exec, and execFile replaced so that a
// child's exit can be withheld, as in exec.watchdog.test.ts.

import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { trackers, triageContext } from "../label-triage/test-fixtures.ts";
import { cliBeadsSync } from "../label-triage/trackers/beads-sync.ts";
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
});

// The remote list and the pull answer just before their limits; the conflict check's exit is
// never reported.
it("ends within 120 seconds when a call's exit is never reported", async () => {
    type Report = (error: Error | null, stdout: string, stderr: string) => void;
    execFileMock.mockImplementation(
        (_file: string, args: string[], options: { timeout: number }, reportExit: Report) => {
            if (args[0] === "dolt") {
                setTimeout(() => {
                    reportExit(null, '[{"name":"origin"}]', "");
                }, options.timeout - 1);
            }
            return { stdin: null, kill: vi.fn(() => true) };
        },
    );
    const context = triageContext({ trackers: trackers([], {}), args: { apply: true } });
    const started = Date.now();
    const timeToEnd = async (): Promise<{ data: unknown; elapsedMs: number }> => {
        const { data } = await beadsPullStep.run({
            ...context,
            io: { ...context.io, beadsSync: cliBeadsSync },
        });
        return { data, elapsedMs: Date.now() - started };
    };
    const ended = timeToEnd();

    await vi.advanceTimersByTimeAsync(300_000);

    const { data, elapsedMs } = await ended;
    expect(execFileMock).toHaveBeenCalledTimes(3);
    expect(data).toMatchObject({ result: "failed", kind: "unchecked" });
    expect(elapsedMs).toBeLessThanOrEqual(120_000);
});
