import { existsSync } from "node:fs";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { listRecords } from "../attempts/state.ts";
import { record, tempState as temporaryState } from "../attempts/test-fixtures.ts";
import {
    createPointer,
    openPointers,
    readPointers,
    taskHost,
    updatePointer,
    type Pointer,
} from "./pointers.ts";

const LAUNCH = "0b7f4a1e-2c1d-4f0a-9a57-1f6f0d3c9b10";
const TASK = { source: "linear", id: "DOT-9", title: "Dispatch" } as const;

let state: string;

beforeEach(() => {
    state = temporaryState();
});

afterEach(async () => {
    await rm(state, { recursive: true, force: true });
});

async function create(
    host = "studio",
    at = "2026-10-17T12:00:00.000Z",
    launch = LAUNCH,
    stage: Pointer["stage"] = "implement",
): Promise<Pointer> {
    return createPointer(
        state,
        { host, task: TASK, stage },
        { newId: () => launch, now: () => new Date(at) },
    );
}

async function pointers(): Promise<Pointer[]> {
    const read = await readPointers(state);
    if (!read.ok) {
        throw new Error(read.error);
    }
    return read.value;
}

// A session on the pointer's attempt, as a host's answer gives it.
async function hadSession(
    launch = LAUNCH,
    stage: Pointer["stage"] = "implement",
): Promise<Pointer> {
    return updatePointer(state, launch, {
        attempt: `linear:DOT-9:${stage}:1`,
        session: true,
    });
}

// The local record of the task's `proposal` stage, made at `at`.
function local(at: string, sessionId: string | null) {
    const base = record();
    return record({
        id: "linear:DOT-9:proposal:1",
        task: TASK,
        stage: "proposal",
        state: sessionId === null ? "aborted" : "completed",
        history: [{ state: "pending", at }],
        session: { ...base.session!, id: sessionId },
    });
}

describe("The loop's pointer to a dispatched attempt", () => {
    it("Pointer of a launched attempt", async () => {
        const created = await create();
        expect(created).toEqual({
            launch: LAUNCH,
            host: "studio",
            task: TASK,
            stage: "implement",
            at: "2026-10-17T12:00:00.000Z",
            attempt: null,
            open: true,
            session: false,
            state: null,
        });

        await updatePointer(state, LAUNCH, {
            attempt: "linear:DOT-9:implement:1",
            session: true,
        });

        expect(openPointers(await pointers())).toEqual([
            { ...created, attempt: "linear:DOT-9:implement:1", session: true },
        ]);
        expect(await listRecords(state)).toEqual([]);
    });

    it("Loop restarted", async () => {
        const created = await create();

        expect(openPointers(await pointers())).toEqual([created]);
    });

    it("keeps a closed pointer, which is no longer open", async () => {
        await create();
        await updatePointer(state, LAUNCH, { state: "retained" });
        const closed = await updatePointer(state, LAUNCH, { open: false });

        expect(closed).toMatchObject({ open: false, state: "retained" });
        expect(await pointers()).toEqual([closed]);
        expect(openPointers(await pointers())).toEqual([]);
    });

    it("reads a missing directory as no pointers and does not create it", async () => {
        expect(await pointers()).toEqual([]);
        expect(existsSync(join(state, "dispatched"))).toBe(false);
    });

    it("ignores the temporary file of an interrupted write", async () => {
        const created = await create();
        await writeFile(join(state, "dispatched", `${LAUNCH}.json.1.x.tmp`), "{");

        expect(await pointers()).toEqual([created]);
    });

    it("refuses to save an attempt of another task or stage, and keeps the file", async () => {
        const created = await create();

        await expect(
            updatePointer(state, LAUNCH, { attempt: "linear:DOT-9:verify:1" }),
        ).rejects.toThrow("$.attempt");
        expect(await pointers()).toEqual([created]);
    });

    it("refuses a session without an attempt, and keeps the file", async () => {
        const created = await create();

        await expect(updatePointer(state, LAUNCH, { session: true })).rejects.toThrow("$.session");
        expect(await pointers()).toEqual([created]);
    });

    it.each([
        ["not JSON", "{"],
        ["an unknown field", JSON.stringify({ schema: "autonomous.dispatched.v1", extra: 1 })],
        ["another schema", JSON.stringify({ schema: "autonomous.dispatched.v2" })],
    ])("gives an error naming the file by its base name: %s", async (_, text) => {
        await create();
        await mkdir(join(state, "dispatched"), { recursive: true });
        await writeFile(join(state, "dispatched", "broken.json"), text);

        const read = await readPointers(state);

        expect(read.ok).toBe(false);
        expect(JSON.stringify(read)).toContain("dispatched pointer broken.json");
        expect(JSON.stringify(read)).not.toContain(state);
    });

    it("does not give the state directory when a file cannot be read", async () => {
        await mkdir(join(state, "dispatched", "a.json"), { recursive: true });
        await mkdir(join(state, "dispatched", "b.json"));

        const read = await readPointers(state);

        expect(read).toEqual({
            ok: false,
            error: "cannot read dispatched pointer a.json: EISDIR; 1 more cannot be read",
        });
    });
});

describe("The task's host", () => {
    it("Earlier attempt on another host", async () => {
        await create("studio", "2026-10-17T12:00:00.000Z", LAUNCH, "proposal");
        await hadSession(LAUNCH, "proposal");
        await updatePointer(state, LAUNCH, { state: "completed", open: false });

        expect(taskHost(TASK, [], await pointers())).toEqual({ kind: "host", label: "studio" });
    });

    it("Launch that never created a session", async () => {
        await create();
        await updatePointer(state, LAUNCH, {
            attempt: "linear:DOT-9:implement:1",
            state: "aborted",
            open: false,
        });

        expect(taskHost(TASK, [local("2026-10-18T12:00:00.000Z", null)], await pointers())).toBe(
            null,
        );
    });

    it("is the holder of the latest attempt that had a session, the local one included", async () => {
        await create("studio", "2026-10-17T12:00:00.000Z");
        await hadSession();
        await create("laptop", "2026-10-19T12:00:00.000Z", "later");
        const all = await pointers();

        expect(taskHost(TASK, [local("2026-10-18T12:00:00.000Z", "s1")], all)).toEqual({
            kind: "local",
        });
        expect(taskHost(TASK, [local("2026-10-16T12:00:00.000Z", "s1")], all)).toEqual({
            kind: "host",
            label: "studio",
        });
    });

    it("has none for a task with no attempt", async () => {
        await create();
        await hadSession();

        expect(taskHost({ source: "linear", id: "DOT-10" }, [record()], await pointers())).toBe(
            null,
        );
    });
});
