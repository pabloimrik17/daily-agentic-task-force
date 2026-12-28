import { mkdir, readFile, rm, writeFile } from "node:fs/promises";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
    attemptDir,
    listRecords,
    OUTSIDE_LOOP_SCHEMA,
    outsideLoopPath,
    readRecord,
    recordPath,
    writeRecord,
} from "./state.ts";
import { record, tempState as temporaryState } from "./test-fixtures.ts";

const PENDING_AT = record().history[0]!.at;

let state: string;
let dir: string;

beforeEach(() => {
    state = temporaryState();
    dir = attemptDir(state, record().id);
});

afterEach(async () => {
    await rm(state, { recursive: true, force: true });
});

const json = async (file: string): Promise<unknown> => JSON.parse(await readFile(file, "utf8"));

describe("the outside-loop file", () => {
    it("says beside the record, not in it, that a run outside the loop launched the attempt", async () => {
        const written = record({ outsideLoop: true });
        await writeRecord(state, written);

        expect(await json(outsideLoopPath(dir))).toEqual({
            schema: OUTSIDE_LOOP_SCHEMA,
            pendingAt: PENDING_AT,
        });
        expect(await json(recordPath(dir))).not.toHaveProperty("outsideLoop");
        expect(await readRecord(recordPath(dir))).toStrictEqual(written);
    });

    it("is absent for any other attempt, which reads without the fact", async () => {
        await writeRecord(state, record());

        await expect(readFile(outsideLoopPath(dir))).rejects.toThrow("ENOENT");
        expect(await readRecord(recordPath(dir))).toStrictEqual(record());
    });

    it("is written before the record", async () => {
        // A directory in the record's place makes its write fail.
        await mkdir(recordPath(dir), { recursive: true });

        await expect(writeRecord(state, record({ outsideLoop: true }))).rejects.toThrow();
        expect(await json(outsideLoopPath(dir))).toMatchObject({ pendingAt: PENDING_AT });
    });

    it("says nothing of a later record when a launch that wrote none left it", async () => {
        await writeRecord(state, record());
        const stale = { schema: OUTSIDE_LOOP_SCHEMA, pendingAt: "2026-10-17T11:00:00.000Z" };
        await writeFile(outsideLoopPath(dir), JSON.stringify(stale));

        expect(await listRecords(state)).toStrictEqual([record()]);
    });

    it.each([
        ["an unknown key", { by: "x" }, "$.by is not a recognised field"],
        ["another schema", { schema: "autonomous.outside-loop.v0" }, "$.schema must be"],
        ["a record time that is not a time", { pendingAt: "yesterday" }, "$.pendingAt"],
    ])("fails the listing when it has %s, naming the file", async (_, change, message) => {
        await writeRecord(state, record());
        const file = { schema: OUTSIDE_LOOP_SCHEMA, pendingAt: PENDING_AT, ...change };
        await writeFile(outsideLoopPath(dir), JSON.stringify(file));

        await expect(listRecords(state)).rejects.toThrow(
            `outside-loop file ${outsideLoopPath(dir)} does not match ${OUTSIDE_LOOP_SCHEMA}: ${message}`,
        );
    });
});
