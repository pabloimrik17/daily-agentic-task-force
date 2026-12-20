import { describe, expect, it, vi } from "vitest";

import { execCommand } from "./exec.ts";
import { adviceExec } from "./run.ts";
import { ADVICE_TIMEOUT_MS } from "./sessions/advice.ts";

vi.mock("./exec.ts", async (importOriginal) => ({
    ...(await importOriginal<typeof import("./exec.ts")>()),
    execCommand: vi.fn(() => vi.fn()),
}));

describe("adviceExec", () => {
    it("runs claude within the advice's own time limit", () => {
        adviceExec();

        expect(execCommand).toHaveBeenCalledWith("claude", ADVICE_TIMEOUT_MS);
    });
});
