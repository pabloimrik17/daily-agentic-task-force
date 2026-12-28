import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import type { Exec, ExecResult } from "../exec.ts";
import { rexHostContract } from "./rex.ts";

// A fake Rex server in the shape of rex.test.ts: the command's block closes at once (its wait
// answers not found), `rex cp` copies all three files, and the removal block's wait answers
// with the reply the test gives.
const LABEL = "host-a";
const GLOBAL_LENGTH = ["--autostart=false", "--color", "never", "-S", LABEL].length;
const SESSION = "session:01a2f1c0-77aa-7a44-b7be-491d6c209cfc";
const BLOCK = "block:01a2f1c1-1a2b-77cc-a0b4-d98242775d10";
const RM_BLOCK = "block:01a2f1c1-9f8e-77cc-a0b4-d98242775d10";
const ID = "0b9c3e3a-6f1d-4c2e-9a57-2d8e4f1b7c60";
const OK: ExecResult = { ok: true, stdout: "" };

function words(args: string[]): string[] {
    return args
        .slice(GLOBAL_LENGTH)
        .filter((word, index, all) => word !== "-s" && all[index - 1] !== "-s");
}

function server(removalWait: ExecResult) {
    const blocks = [BLOCK, RM_BLOCK];
    let next = 0;
    async function answer(args: string[]): Promise<ExecResult> {
        const used = words(args);
        if (used[0] === "cp") {
            const local = args.at(-1)!;
            await mkdir(local, { recursive: true });
            await writeFile(join(local, "out"), "ok\n");
            await writeFile(join(local, "err"), "");
            await writeFile(join(local, "code"), "0\n");
            return OK;
        }
        if (used[0] === "wait") {
            return args.at(-3) === RM_BLOCK
                ? removalWait
                : {
                      ok: false,
                      error: `rex failed: Error: block or window target "${BLOCK}" not found`,
                  };
        }
        if (used[2] === "session.create") {
            return { ok: true, stdout: JSON.stringify({ session_id: SESSION }) };
        }
        if (used[2] === "session.new_block") {
            const block = blocks[next % blocks.length]!;
            next += 1;
            return { ok: true, stdout: JSON.stringify({ block_id: block }) };
        }
        return OK;
    }
    const exec = (): Exec => async (args) => answer(args);
    return exec;
}

describe("cr-T5: removal of the work directory", () => {
    it("does not report success when the removal block's wait times out", async () => {
        const exec = server({ ok: false, error: "rex failed: Error: timed out" });

        const result = await rexHostContract(exec, { now: () => 0 }, () => ID, "loop-box").run(
            LABEL,
            ["claude", "plugin", "list", "--json"],
            60_000,
        );

        // The work directory may still be on the host: the run must not look clean.
        expect(result.kind).not.toBe("succeeded");
    });

    it("does not report success when the removal block's wait fails", async () => {
        const exec = server({ ok: false, error: "rex failed: Error: 500 internal" });

        const result = await rexHostContract(exec, { now: () => 0 }, () => ID, "loop-box").run(
            LABEL,
            ["claude", "plugin", "list", "--json"],
            60_000,
        );

        expect(result.kind).not.toBe("succeeded");
    });
});
