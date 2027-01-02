import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import * as fsPromises from "node:fs/promises";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { tempState as temporaryState } from "../attempts/test-fixtures.ts";
import { CLI_TIMEOUT_MS, WATCHDOG_GRACE_MS } from "../exec.ts";
import { clearUnpushed, hasUnpushed, setUnpushed } from "../label-triage/unpushed.ts";
import {
    clearUnpushedIf,
    noteUnpushed,
    noteWriting,
    readUnpushed,
    readUnpushedNote,
} from "./record.ts";

vi.mock("node:fs/promises", async (original) => ({ ...(await original<typeof fsPromises>()) }));

const WRITTEN_AT = new Date("2026-01-01T10:00:00.000Z");
const LONGEST_WRITE_MS = CLI_TIMEOUT_MS + WATCHDOG_GRACE_MS;

let state: string;
let file: string;
let pushedFile: string;

beforeEach(() => {
    state = temporaryState();
    file = path.join(state, "beads-unpushed.json");
    pushedFile = path.join(state, "beads-pushed.json");
});

afterEach(() => {
    vi.restoreAllMocks();
    rmSync(state, { recursive: true, force: true });
});

const noted = async (): Promise<string> => {
    await noteUnpushed(state, WRITTEN_AT);
    return (await readUnpushed(state))!;
};

const isWritingAfter = async (ms: number): Promise<boolean | undefined> => {
    const note = await readUnpushedNote(state, () => new Date(WRITTEN_AT.getTime() + ms));
    return note?.isWriting;
};

describe("The mark of a note made before its write", () => {
    it("is beside the token and the time of the note, and the note after the write has none", async () => {
        await noteWriting(state, WRITTEN_AT);

        expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({
            schema: "autonomous.beads-unpushed.v1",
            token: await readUnpushed(state),
            at: WRITTEN_AT.toISOString(),
            writing: true,
        });
        expect(await isWritingAfter(0)).toBe(true);

        await noteUnpushed(state, WRITTEN_AT);

        expect(await isWritingAfter(0)).toBe(false);
    });

    it.each([
        ["counts for as long as a write can take", LONGEST_WRITE_MS, true],
        ["does not count once a write has ended for sure", LONGEST_WRITE_MS + 1, false],
        ["does not count when the note is dated in the future", -1, false],
    ])("%s", async (_, ms, isWriting) => {
        await noteWriting(state, WRITTEN_AT);

        expect(await isWritingAfter(ms)).toBe(isWriting);
        expect(await readUnpushed(state)).not.toBeNull();
    });

    it.each([
        ["no date", { writing: true }],
        ["a date that cannot be read", { writing: true, at: "today" }],
        ["a date that is not a text", { writing: true, at: WRITTEN_AT.getTime() }],
        ["a mark that is not true", { writing: "yes", at: WRITTEN_AT.toISOString() }],
    ])("does not count in a note with %s", async (_, note) => {
        writeFileSync(file, JSON.stringify({ token: "token-1", ...note }));

        expect(await readUnpushedNote(state, () => WRITTEN_AT)).toEqual({
            token: "token-1",
            isWriting: false,
        });
    });

    it("is read against a time taken after the note, which is then never in its future", async () => {
        await noteWriting(state, WRITTEN_AT);
        const { readFile } = await vi.importActual<typeof fsPromises>("node:fs/promises");
        // The two reads bring the clock to the time of the note.
        let time = WRITTEN_AT.getTime() - 2;
        vi.spyOn(fsPromises, "readFile").mockImplementation((async (from: string) => {
            time += 1;
            return readFile(from, "utf8");
        }) as unknown as typeof fsPromises.readFile);

        expect(await readUnpushedNote(state, () => new Date(time))).toMatchObject({
            isWriting: true,
        });
    });
});

describe("The record of what a host has to push", () => {
    it("holds its schema, a token and the time of the write", async () => {
        const token = await noted();

        expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({
            schema: "autonomous.beads-unpushed.v1",
            token,
            at: WRITTEN_AT.toISOString(),
        });
        expect(readdirSync(state)).toEqual(["beads-unpushed.json"]);
    });

    it("gets another token with each write", async () => {
        expect(await noted()).not.toBe(await noted());
    });

    it("is null when there is none, and fails when it cannot be read", async () => {
        expect(await readUnpushed(state)).toBeNull();
        expect(await readUnpushed(path.join(state, "absent"))).toBeNull();

        mkdirSync(file);

        await expect(readUnpushed(state)).rejects.toThrow("EISDIR");
    });

    it("is cleared by the token it holds, which is left beside it", async () => {
        const token = await noted();

        await clearUnpushedIf(state, token);

        expect(await readUnpushed(state)).toBeNull();
        expect(JSON.parse(readFileSync(pushedFile, "utf8"))).toEqual({
            schema: "autonomous.beads-pushed.v1",
            token,
        });
        expect(readdirSync(state).toSorted()).toEqual(["beads-pushed.json", "beads-unpushed.json"]);
    });

    it("Write during a push: is still there when its token changed", async () => {
        const pushed = await noted();
        const later = await noted();

        await clearUnpushedIf(state, pushed);

        expect(await readUnpushed(state)).toBe(later);
        expect(readdirSync(state).toSorted()).toEqual(["beads-pushed.json", "beads-unpushed.json"]);
    });

    it("sees a write noted between the two reads", async () => {
        const pushed = await noted();
        await clearUnpushedIf(state, pushed);
        const { readFile } = await vi.importActual<typeof fsPromises>("node:fs/promises");
        vi.spyOn(fsPromises, "readFile").mockImplementationOnce((async (first: string) => {
            const text = await readFile(first, "utf8");
            await noteUnpushed(state, WRITTEN_AT);
            return text;
        }) as unknown as typeof fsPromises.readFile);

        expect(await readUnpushed(state)).toEqual(expect.any(String));
    });

    it.each(["", "{", "null", '{"token":7}'])(
        "still counts when the token pushed cannot be read from %j",
        async (text) => {
            const token = await noted();
            writeFileSync(pushedFile, text);

            expect(await readUnpushed(state)).toBe(token);
        },
    );

    it("still counts when the token pushed cannot be written", async () => {
        const token = await noted();
        mkdirSync(pushedFile);

        await expect(clearUnpushedIf(state, token)).rejects.toThrow();

        expect(await readUnpushed(state)).toBe(token);
    });

    it("is cleared by another push without an error", async () => {
        await expect(clearUnpushedIf(state, "gone")).resolves.toBeUndefined();
    });

    it.each(["", "{", "null", '{"token":7}'])(
        "counts as something to push, and can be cleared, when it holds %j",
        async (text) => {
            writeFileSync(file, text);

            const token = await readUnpushed(state);
            expect(token).not.toBeNull();
            await clearUnpushedIf(state, token!);

            expect(await readUnpushed(state)).toBeNull();
        },
    );

    it("is apart from the record of unpushed triage answers, in both directions", async () => {
        const token = await noted();
        expect(await hasUnpushed(state)).toBe(false);

        await setUnpushed(state, WRITTEN_AT);
        expect(await readUnpushed(state)).toBe(token);
        await clearUnpushed(state);
        expect(await readUnpushed(state)).toBe(token);

        await setUnpushed(state, WRITTEN_AT);
        await clearUnpushedIf(state, token);
        expect(await hasUnpushed(state)).toBe(true);
        expect(await readUnpushed(state)).toBeNull();
    });
});
