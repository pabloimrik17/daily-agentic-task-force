import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import type { Exec, ExecResult } from "../exec.ts";
import { rexHostContract } from "./rex.ts";

// A fake Rex server in the shape of rex.test.ts, except that `rex cp` copies the exit code file
// and then fails before the output file arrives.
const LABEL = "host-a";
const GLOBAL_LENGTH = ["--autostart=false", "--color", "never", "-S", LABEL].length;
const SESSION = "session:01a2f1c0-77aa-7a44-b7be-491d6c209cfc";
const BLOCK = "block:01a2f1c1-1a2b-77cc-a0b4-d98242775d10";
const RM_BLOCK = "block:01a2f1c1-9f8e-77cc-a0b4-d98242775d10";
const ID = "0b9c3e3a-6f1d-4c2e-9a57-2d8e4f1b7c60";
const DIR = `.cache/autonomous-hosts/${ID}`;
const OK: ExecResult = { ok: true, stdout: "" };

function words(args: string[]): string[] {
    return args
        .slice(GLOBAL_LENGTH)
        .filter((word, index, all) => word !== "-s" && all[index - 1] !== "-s");
}

function server() {
    const blocks = [BLOCK, RM_BLOCK];
    let next = 0;
    async function answer(args: string[]): Promise<ExecResult> {
        const used = words(args);
        if (used[0] === "cp") {
            const local = args.at(-1)!;
            await mkdir(local, { recursive: true });
            await writeFile(join(local, "code"), "0\n");
            return { ok: false, error: `rex failed: Error: :${DIR}/out: connection reset by peer` };
        }
        if (used[0] === "wait") {
            return {
                ok: false,
                error: `rex failed: Error: block or window target "${args.at(-3)!}" not found`,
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

describe("cr-T6: a failed copy of the answer", () => {
    it("does not report success with an empty stdout when rex cp failed after the exit code file arrived", async () => {
        const result = await rexHostContract(server(), { now: () => 0 }, () => ID, "loop-box").run(
            LABEL,
            ["claude", "plugin", "list", "--json"],
            60_000,
        );

        expect(result.kind).toBe("error");
        expect("reason" in result ? result.reason : "").toContain("rex cp");
    });
});
