import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
    ACCEPTED_FILE,
    HOLDS_FILE,
    UNREADABLE_HOLD_ID,
    acceptHolds,
    holdQuestion,
    pendingHolds,
    readAcceptedHolds,
    readDeclaredHolds,
} from "./holds.ts";

const QA = { id: "qa-stage", reason: "the QA stage needs a person to switch it on" };
const PLUGIN_ROOT = fileURLToPath(new URL("../..", import.meta.url));

describe("update holds", () => {
    let copy = "";
    let state = "";

    beforeEach(async () => {
        copy = await mkdtemp(join(tmpdir(), "holds-copy-"));
        state = await mkdtemp(join(tmpdir(), "holds-state-"));
    });

    afterEach(async () => {
        await rm(copy, { recursive: true, force: true });
        await rm(state, { recursive: true, force: true });
    });

    async function declare(content: unknown): Promise<void> {
        await writeFile(
            join(copy, HOLDS_FILE),
            typeof content === "string" ? content : JSON.stringify(content),
        );
    }

    async function pending(): Promise<string[]> {
        const holds = pendingHolds(await readDeclaredHolds(copy), await readAcceptedHolds(state));
        return holds.map((hold) => hold.id);
    }

    async function unreadableReason(): Promise<string> {
        const [hold] = await readDeclaredHolds(copy);
        expect(hold?.id).toBe(UNREADABLE_HOLD_ID);
        return hold?.reason ?? "";
    }

    it("reports a declared hold with its reason when nothing is accepted", async () => {
        await declare({ holds: [QA] });
        expect(pendingHolds(await readDeclaredHolds(copy), await readAcceptedHolds(state))).toEqual(
            [QA],
        );
    });

    it("reports the hold of the installed copy whichever version runs", async () => {
        // The declaration comes from the installed copy's directory and is compared with the
        // machine's state: the running version takes no part.
        await declare({ holds: [QA] });
        expect(await pending()).toEqual(["qa-stage"]);
    });

    it("reports no hold that the state directory records as accepted", async () => {
        await declare({ holds: [QA] });
        await writeFile(join(state, ACCEPTED_FILE), JSON.stringify({ accepted: ["qa-stage"] }));
        expect(await pending()).toEqual([]);
    });

    it("reports no hold that a later release no longer declares", async () => {
        await declare({ holds: [] });
        expect(await pending()).toEqual([]);
    });

    it("declares no hold for a release from before holds", async () => {
        expect(await readDeclaredHolds(copy)).toEqual([]);
        expect(await pending()).toEqual([]);
    });

    it("reports one hold when the declaration cannot be read", async () => {
        await declare("{ nope");
        expect(await unreadableReason()).toMatch(
            new RegExp(`^the update holds of the copy at ${copy} cannot be read: .+`),
        );
        expect(await pending()).toEqual([UNREADABLE_HOLD_ID]);
    });

    it.each([
        ["bad JSON", "{ nope"],
        ["no holds list", { holds: "qa-stage" }],
        ["an entry that is not an object", { holds: ["qa-stage"] }],
        ["an id that is not kebab-case", { holds: [{ id: "QA_stage", reason: "x" }] }],
        ["a duplicate id", { holds: [QA, QA] }],
        ["the reserved id", { holds: [{ id: UNREADABLE_HOLD_ID, reason: "x" }] }],
        ["an empty reason", { holds: [{ id: "qa-stage", reason: "  " }] }],
        ["a multi-line reason", { holds: [{ id: "qa-stage", reason: "one\ntwo" }] }],
        ["an escape character", { holds: [{ id: "qa-stage", reason: "one\x1b[0m" }] }],
    ])("treats %s as unreadable", async (_name, content) => {
        await declare(content);
        expect(await unreadableReason()).toMatch(/cannot be read: .+/);
    });

    it("validates the shipped file", async () => {
        const holds = pendingHolds(await readDeclaredHolds(PLUGIN_ROOT), []);
        expect(holds).toEqual([]);
    });

    it("keeps the unreadable hold pending even when the accepted file lists it", async () => {
        await declare("{ nope");
        await writeFile(
            join(state, ACCEPTED_FILE),
            JSON.stringify({ accepted: [UNREADABLE_HOLD_ID] }),
        );
        expect(await pending()).toEqual([UNREADABLE_HOLD_ID]);
    });

    it("reads a missing or damaged accepted file as no acceptance", async () => {
        expect(await readAcceptedHolds(state)).toEqual([]);
        await writeFile(join(state, ACCEPTED_FILE), "{ nope");
        expect(await readAcceptedHolds(state)).toEqual([]);
        await writeFile(join(state, ACCEPTED_FILE), JSON.stringify({ accepted: "qa-stage" }));
        expect(await readAcceptedHolds(state)).toEqual([]);
    });
});

describe("accepting a hold", () => {
    let state = "";

    beforeEach(async () => {
        state = await mkdtemp(join(tmpdir(), "holds-accept-"));
    });

    afterEach(async () => {
        await rm(state, { recursive: true, force: true });
    });

    it("records a pending hold and no longer reports it", async () => {
        expect(await acceptHolds(state, ["qa-stage"], [QA])).toEqual(["qa-stage"]);
        expect(JSON.parse(await readFile(join(state, ACCEPTED_FILE), "utf8"))).toEqual({
            accepted: ["qa-stage"],
        });
        expect(pendingHolds([QA], await readAcceptedHolds(state))).toEqual([]);
        expect(await readdir(state)).toEqual([ACCEPTED_FILE]);
    });

    it("keeps the ids already accepted and creates the state directory", async () => {
        const nested = join(state, "deeper");
        await mkdir(nested);
        await writeFile(join(nested, ACCEPTED_FILE), JSON.stringify({ accepted: ["older"] }));
        await acceptHolds(nested, ["qa-stage"], [QA]);
        expect(await readAcceptedHolds(nested)).toEqual(["older", "qa-stage"]);

        const fresh = join(state, "fresh", "state");
        await acceptHolds(fresh, ["qa-stage"], [QA]);
        expect(await readAcceptedHolds(fresh)).toEqual(["qa-stage"]);
    });

    it("records nothing for an id that is not pending", async () => {
        expect(await acceptHolds(state, ["qa-stage"], [])).toEqual([]);
        expect(await readdir(state)).toEqual([]);
    });

    it("never records the unreadable hold", async () => {
        const unreadable = { id: UNREADABLE_HOLD_ID, reason: "cannot be read" };
        expect(await acceptHolds(state, [UNREADABLE_HOLD_ID], [unreadable])).toEqual([]);
        expect(await readdir(state)).toEqual([]);
    });
});

describe("the hold question", () => {
    it("names the installed version and every reason, and offers Use and Later", () => {
        const other = { id: "new-token", reason: "a new token must be set" };
        const question = holdQuestion("2.8.0", [QA, other]);
        expect(question).toMatchObject({
            id: "update:2.8.0",
            step: "update",
            header: "Update",
            multiSelect: false,
        });
        expect(question.question).toContain("autonomous 2.8.0");
        expect(question.question).toContain(QA.reason + "; " + other.reason);
        expect(question.options).toHaveLength(2);
        expect(question.options[0]).toMatchObject({
            label: "Use 2.8.0",
            value: "qa-stage,new-token",
        });
        expect(question.options[1]).toMatchObject({ label: "Later", value: null });
        expect(question.header.length).toBeLessThanOrEqual(12);
    });
});
