import { rmSync } from "node:fs";
import type * as FsPromises from "node:fs/promises";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { tempState as temporaryState } from "../attempts/test-fixtures.ts";
import { fakeBeadsSync } from "../label-triage/sync-fixtures.ts";
import { pushUnpushed } from "./push.ts";
import { clearUnpushedIf, noteUnpushed, noteWriting, readUnpushed } from "./record.ts";

type Call = (...args: unknown[]) => Promise<unknown>;

const files = vi.hoisted(() => {
    type Hook = () => Promise<void>;
    const hooks = { afterCall: null as Hook | null };
    // The state directory between two calls is what another process reads, and what a kill leaves.
    const stepping =
        (call: Call): Call =>
        async (...args) => {
            try {
                return await call(...args);
            } finally {
                const hook = hooks.afterCall;
                if (hook !== null) {
                    // The hook's own calls are not steps.
                    hooks.afterCall = null;
                    await hook();
                    hooks.afterCall = hook;
                }
            }
        };
    return { hooks, stepping };
});

vi.mock("node:fs/promises", async (original) => {
    const real = await original<typeof FsPromises>();
    return Object.fromEntries(
        Object.entries(real).map(([name, value]) => [
            name,
            typeof value === "function" ? files.stepping(value as Call) : value,
        ]),
    );
});

const WRITTEN_AT = new Date("2026-01-01T10:00:00.000Z");

let state: string;

beforeEach(() => {
    state = temporaryState();
});

afterEach(() => {
    files.hooks.afterCall = null;
    rmSync(state, { recursive: true, force: true });
});

const noted = async (): Promise<string> => {
    await noteUnpushed(state, WRITTEN_AT);
    return (await readUnpushed(state))!;
};

const isNoted = async (): Promise<boolean> => (await readUnpushed(state)) !== null;

// Whether the record was there after each call of a clear; a write is noted after call `writeAt`.
const clearStepwise = async (token: string, writeAt: number): Promise<boolean[]> => {
    const seen: boolean[] = [];
    let step = 0;
    files.hooks.afterCall = async (): Promise<void> => {
        step += 1;
        if (step === writeAt) {
            await noteUnpushed(state, WRITTEN_AT);
        }
        if (step >= writeAt) {
            seen.push(await isNoted());
        }
    };
    await clearUnpushedIf(state, token);
    files.hooks.afterCall = null;
    return [...seen, await isNoted()];
};

// More than the calls that a clear makes.
const STEPS = Array.from({ length: 10 }, (_, index) => index + 1);

describe("The record while a push that did not carry the last write clears it", () => {
    it("is there at every moment when the write was noted during the push", async () => {
        const pushed = await noted();
        await noted();

        expect(await clearStepwise(pushed, 0)).not.toContain(false);
    });

    it("is there from the moment a write is noted during the clear", async () => {
        for (const writeAt of STEPS) {
            const seen = await clearStepwise(await noted(), writeAt);

            // A clear with fewer calls ends before this write.
            if (seen.length > 1) {
                expect(seen, `a write after call ${writeAt}`).not.toContain(false);
            }
        }
    });
});

// Whether the record is there after a push that reads a note with no mark, when a write is announced
// after call `writeAt` and has not been made by the end of the push.
const isNotedAfterPush = async (writeAt: number): Promise<boolean> => {
    await noteUnpushed(state, WRITTEN_AT);
    let step = 0;
    files.hooks.afterCall = async (): Promise<void> => {
        step += 1;
        if (step === writeAt) {
            await noteWriting(state, WRITTEN_AT);
        }
    };
    const sync = fakeBeadsSync([]);
    await pushUnpushed(
        state,
        sync,
        () => 60_000,
        () => WRITTEN_AT,
    );
    files.hooks.afterCall = null;
    return step < writeAt || isNoted();
};

describe("The record while a write is announced during a push", () => {
    it.each(STEPS)("is still there when that comes after call %i", async (writeAt) => {
        expect(await isNotedAfterPush(writeAt)).toBe(true);
    });
});
