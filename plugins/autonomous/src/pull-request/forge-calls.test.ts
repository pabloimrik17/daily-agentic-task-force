import { expect, it, vi, type Mock } from "vitest";

import type { ExecResult } from "../exec.ts";
import { TWG, twgError, type FailedRead } from "./failures.ts";
import { answerIn, forgeCalls, type Answer, type ForgeCalls } from "./forge-calls.ts";
import rateLimit from "./fixtures/bitbucket/error-rate-limit.json";

const LABEL = "twg bitbucket repo get";

const setup = (
    result: ExecResult,
): {
    failed: Mock<(_read: FailedRead, error: string) => Promise<string>>;
    calls: ForgeCalls;
} => {
    const failed = vi.fn(async (_read: FailedRead, error: string) => Promise.resolve(error));
    const exec = async (): Promise<ExecResult> => Promise.resolve(result);
    return {
        failed,
        calls: forgeCalls({ cli: TWG, exec, reads: { failure: () => null, failed } }),
    };
};

it("shows the error that a failed command gave as data, and tells it with its facts", async () => {
    const stdout = JSON.stringify(rateLimit);
    const failure = { kind: "exit" as const, code: 1, stdout, stderr: "" };
    const { failed, calls } = setup({ ok: false, error: "twg failed: Command failed", failure });
    const error = `${LABEL}: twg failed: HTTP 429: rate limit exceeded. (TWG_COMMAND_FAILED)`;
    const read = await calls.read(
        LABEL,
        [],
        answerIn<never>(() => ({ ok: false, error: "unused" })),
    );
    expect(read).toEqual({ ok: false, error });
    expect(failed).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ failure, said: twgError(stdout) }),
        error,
    );
});

it("tells the error of an answer whose command did not fail", async () => {
    const { failed, calls } = setup({ ok: true, stdout: JSON.stringify(rateLimit) });
    const refused = (stdout: string): Answer<never> => ({
        ok: false,
        error: "refused",
        said: twgError(stdout) ?? undefined,
    });
    expect(await calls.read(LABEL, [], refused)).toEqual({ ok: false, error: `${LABEL}: refused` });
    expect(failed).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ said: twgError(JSON.stringify(rateLimit)) }),
        `${LABEL}: refused`,
    );
});
