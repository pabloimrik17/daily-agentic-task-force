import { chmodSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { tempState as temporaryState } from "../attempts/test-fixtures.ts";
import { writeLoopArgs } from "./files.ts";
import { NOW } from "./test-fixtures.ts";
import { liveTaskLoops, taskLoopDir } from "./task-loops.ts";

const STATES: string[] = [];
afterAll(() => {
    for (const dir of STATES) {
        rmSync(dir, { recursive: true, force: true });
    }
});

const DOT = { source: "linear", id: "DOT-120" } as const;
const X12 = { source: "beads", id: "X-12" } as const;

async function liveLoop(state: string): Promise<string> {
    const at = taskLoopDir(state, X12);
    mkdirSync(at, { recursive: true });
    writeFileSync(
        join(at, "loop.lock"),
        JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString() }),
    );
    await writeLoopArgs(at, ["--loop", "--apply", "--task", "beads:X-12"]);
    return at;
}

// A loop.lock that exists but cannot be read: a directory (EISDIR) or a file without
// permissions (EACCES).
const BROKEN: [string, (lock: string) => void][] = [
    [
        "a directory",
        (lock) => {
            mkdirSync(lock);
        },
    ],
    [
        "a file that cannot be read",
        (lock) => {
            writeFileSync(lock, JSON.stringify({ pid: process.pid, startedAt: NOW.toISOString() }));
            chmodSync(lock, 0o000);
        },
    ],
];

describe("liveTaskLoops with a loop lock that cannot be read", () => {
    it.each(BROKEN)("lists the directory whose loop.lock is %s as unreadable", async (_n, make) => {
        const state = temporaryState();
        STATES.push(state);
        const healthy = await liveLoop(state);
        const broken = taskLoopDir(state, DOT);
        mkdirSync(broken, { recursive: true });
        await writeLoopArgs(broken, ["--loop", "--apply", "--task", "linear:DOT-120"]);
        make(join(broken, "loop.lock"));
        const found = await liveTaskLoops(state).catch((error: unknown) => ({
            threw: error instanceof Error ? error.message : String(error),
        }));
        expect(found).not.toHaveProperty("threw");
        expect(found).toMatchObject({
            live: [{ task: "beads:X-12", dir: healthy, pid: process.pid }],
            unreadable: [expect.stringContaining(broken)],
        });
    });
});
