// The fetch knows a time-out by the words of `Exec`, so these results come from `Exec` itself.

import { describe, expect, it } from "vitest";

import { CLI_TIMEOUT_MS, type Exec, execCommand, toExecResult } from "../exec.ts";
import { fetchBranches } from "./branch.ts";

const failing = (fields: { killed: boolean }) =>
    toExecResult(
        "git",
        CLI_TIMEOUT_MS,
        Object.assign(new Error("Command failed: git fetch"), { cmd: "git fetch", ...fields }),
        "",
        "",
    );

async function triesOf(git: Exec): Promise<number> {
    let tries = 0;
    const fetched = await fetchBranches((args, input) => {
        tries += 1;
        return git(args, input);
    }, "/r");
    expect(fetched.ok).toBe(false);
    return tries;
}

describe("A fetch that failed", () => {
    it("is not tried again after the time limit of Exec", async () => {
        expect(await triesOf(() => Promise.resolve(failing({ killed: true })))).toBe(1);
    });

    it("is not tried again after a real process ran out of time", async () => {
        const sleeping: Exec = (_, input) => {
            // Named git, as the one that fetches is.
            const run = execCommand("git", 200);
            return run(["-c", "alias.wait=!sleep 5", "wait"], input);
        };

        expect(await triesOf(sleeping)).toBe(1);
    });

    it("is tried once more after any other failure", async () => {
        expect(await triesOf(() => Promise.resolve(failing({ killed: false })))).toBe(2);
    });
});
