import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import * as fsPromises from "node:fs/promises";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { tempState as temporaryState } from "../attempts/test-fixtures.ts";
import { clearUnpushed, hasUnpushed, setUnpushed } from "../label-triage/unpushed.ts";
import { clearUnpushedIf, noteUnpushed, readUnpushed } from "./record.ts";

vi.mock("node:fs/promises", async (original) => ({ ...(await original<typeof fsPromises>()) }));

const WRITTEN_AT = new Date("2026-01-01T10:00:00.000Z");

let state: string;
let file: string;

beforeEach(() => {
    state = temporaryState();
    file = path.join(state, "beads-unpushed.json");
});

afterEach(() => {
    vi.restoreAllMocks();
    rmSync(state, { recursive: true, force: true });
});

const noted = async (): Promise<string> => {
    await noteUnpushed(state, WRITTEN_AT);
    return (await readUnpushed(state))!;
};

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

    it("is null only when there is none", async () => {
        expect(await readUnpushed(state)).toBeNull();
        expect(await readUnpushed(path.join(state, "absent"))).toBeNull();

        mkdirSync(file);

        await expect(readUnpushed(state)).rejects.toThrow("EISDIR");
    });

    it("is removed by the token it holds, and nothing is left behind", async () => {
        await clearUnpushedIf(state, await noted());

        expect(readdirSync(state)).toEqual([]);
    });

    it("Write during a push: is still there when its token changed", async () => {
        const pushed = await noted();
        const later = await noted();

        await clearUnpushedIf(state, pushed);

        expect(await readUnpushed(state)).toBe(later);
        expect(readdirSync(state)).toEqual(["beads-unpushed.json"]);
    });

    it.each([
        ["the token pushed", true],
        ["another token", false],
    ])("keeps a write noted while a record with %s is compared", async (_, isSameToken) => {
        const held = await noted();
        const { readFile } = await vi.importActual<typeof fsPromises>("node:fs/promises");
        vi.spyOn(fsPromises, "readFile").mockImplementationOnce((async (claimed: string) => {
            await noteUnpushed(state, WRITTEN_AT);
            return readFile(claimed, "utf8");
        }) as unknown as typeof fsPromises.readFile);

        await clearUnpushedIf(state, isSameToken ? held : "another");

        expect(await readUnpushed(state)).not.toBeNull();
        expect(await readUnpushed(state)).not.toBe(held);
        expect(readdirSync(state)).toEqual(["beads-unpushed.json"]);
    });

    it("is put back when the claimed copy cannot be read", async () => {
        const token = await noted();
        vi.spyOn(fsPromises, "readFile").mockRejectedValueOnce(new Error("EIO"));

        await expect(clearUnpushedIf(state, token)).rejects.toThrow("EIO");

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
