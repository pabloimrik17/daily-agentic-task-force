import { mkdir, readFile, rm, writeFile } from "node:fs/promises";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { attemptOfLaunch, type AttemptRecord, type Dispatch, isDispatchedHere } from "./record.ts";
import {
    attemptDir,
    DISPATCH_SCHEMA,
    dispatchPath,
    listRecords,
    parseRecord,
    readRecord,
    recordPath,
    writeRecord,
} from "./state.ts";
import { record, tempState } from "./test-fixtures.ts";

const DISPATCH: Dispatch = {
    launch: "6f1c2f0e-3a52-4a55-9a0c-0f6f4f0b7a11",
    loopMachine: "laptop",
};
const PENDING_AT = record().history[0]!.at;

let state: string;

beforeEach(() => {
    state = tempState();
});

afterEach(async () => {
    await rm(state, { recursive: true, force: true });
});

const write = async (written: AttemptRecord): Promise<string> => {
    await writeRecord(state, written);
    return attemptDir(state, written.id);
};

const json = async (file: string): Promise<Record<string, unknown>> =>
    JSON.parse(await readFile(file, "utf8")) as Record<string, unknown>;

describe("the dispatch file", () => {
    it("keeps the launch and the loop's machine beside the record, bound to its first state", async () => {
        const written = record({ dispatch: DISPATCH });
        const dir = await write(written);

        expect(await json(dispatchPath(dir))).toEqual({
            schema: DISPATCH_SCHEMA,
            ...DISPATCH,
            pendingAt: PENDING_AT,
        });
        expect(await readRecord(recordPath(dir))).toStrictEqual(written);
    });

    it("writes none for an attempt no other machine asked for", async () => {
        const dir = await write(record());

        await expect(readFile(dispatchPath(dir))).rejects.toThrow("ENOENT");
        expect(await readRecord(recordPath(dir))).toStrictEqual(record());
    });

    it("is written before the record", async () => {
        const dir = attemptDir(state, record().id);
        // A directory in the record's place makes its write fail.
        await mkdir(recordPath(dir), { recursive: true });

        await expect(writeRecord(state, record({ dispatch: DISPATCH }))).rejects.toThrow();
        expect(await json(dispatchPath(dir))).toMatchObject(DISPATCH);
    });

    it("stays with the attempt through a later write", async () => {
        await write(record({ dispatch: DISPATCH }));
        const [read] = await listRecords(state);
        const dir = await write({ ...read!, state: "completed" });

        expect((await readRecord(recordPath(dir))).dispatch).toEqual(DISPATCH);
    });

    it("outlives a write that knows nothing of it, as an earlier version's", async () => {
        await write(record({ dispatch: DISPATCH }));
        const dir = await write(record({ state: "completed" }));

        expect(await readRecord(recordPath(dir))).toMatchObject({
            state: "completed",
            dispatch: DISPATCH,
        });
    });

    it("fails the whole listing when it is not JSON, naming the file", async () => {
        const dir = await write(record({ dispatch: DISPATCH }));
        await writeFile(dispatchPath(dir), "{");

        await expect(listRecords(state)).rejects.toThrow(`dispatch file ${dispatchPath(dir)}`);
    });

    it.each([
        ["an unknown key", { by: "x" }, "$.by is not a recognised field"],
        ["another schema", { schema: "autonomous.dispatch.v0" }, "$.schema must be"],
        ["no launch", { launch: null }, "$.launch must be a string"],
        ["no loop machine", { loopMachine: null }, "$.loopMachine must be a string"],
        ["a record time that is not a time", { pendingAt: "yesterday" }, "$.pendingAt"],
    ])("fails the whole listing when it has %s, naming the file", async (_, change, message) => {
        const dir = await write(record({ dispatch: DISPATCH }));
        const file = { schema: DISPATCH_SCHEMA, ...DISPATCH, pendingAt: PENDING_AT, ...change };
        await writeFile(dispatchPath(dir), JSON.stringify(file));

        await expect(listRecords(state)).rejects.toThrow(
            `dispatch file ${dispatchPath(dir)} does not match ${DISPATCH_SCHEMA}: ${message}`,
        );
    });
});

describe("a released version beside a dispatch file", () => {
    // The keys the released parser accepts, spelled out so that they do not follow the current one.
    const RELEASED_KEYS = [
        "agentArgs",
        "attempt",
        "cleanup",
        "history",
        "id",
        "observed",
        "retained",
        "schema",
        "session",
        "stage",
        "state",
        "taken",
        "task",
        "workspace",
    ];

    it("reads the record, which holds only the keys it knows", async () => {
        const dir = await write(record({ dispatch: DISPATCH }));
        const file = await json(recordPath(dir));

        expect(Object.keys(file).sort()).toEqual(RELEASED_KEYS);
        expect(parseRecord(file).id).toBe(record().id);
    });

    it("would reject the dispatch inside the record", async () => {
        const dir = await write(record());
        const file = { ...(await json(recordPath(dir))), dispatch: DISPATCH };

        expect(() => parseRecord(file)).toThrow("$.dispatch is not a recognised field");
    });
});

describe("the attempt of a launch", () => {
    it("Same request twice: the second one finds the attempt of the first", async () => {
        const written = record({ dispatch: DISPATCH });
        await write(record({ id: "linear:DOT-109:test:2", attempt: 2 }));
        await write(written);

        expect(attemptOfLaunch(await listRecords(state), DISPATCH.launch)).toEqual(written);
    });

    it.each(["completed", "aborted", "discarded"] as const)(
        "Same request twice: finds the attempt once it is %s",
        async (ended) => {
            await write(record({ dispatch: DISPATCH, state: ended }));

            const found = attemptOfLaunch(await listRecords(state), DISPATCH.launch);
            expect(found?.id).toBe(record().id);
        },
    );

    it("finds none for a launch that was never carried out", async () => {
        await write(record({ dispatch: DISPATCH }));

        expect(attemptOfLaunch(await listRecords(state), "another launch")).toBeNull();
    });

    // A launch that stopped before its record had made no session, and its number is used again.
    it("finds none when the file is left over from a launch that wrote no record", async () => {
        const dir = await write(record());
        await writeFile(
            dispatchPath(dir),
            JSON.stringify({
                schema: DISPATCH_SCHEMA,
                ...DISPATCH,
                pendingAt: "2026-10-17T11:00:00.000Z",
            }),
        );

        const records = await listRecords(state);
        expect(attemptOfLaunch(records, DISPATCH.launch)).toBeNull();
        expect(records.map(isDispatchedHere)).toEqual([false]);
    });

    it("tells a dispatched attempt from the machine's own", () => {
        expect(isDispatchedHere(record({ dispatch: DISPATCH }))).toBe(true);
        expect(isDispatchedHere(record())).toBe(false);
    });
});
