import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, beforeEach, describe, expect, it } from "vitest";

import type { AnswerRecord, AnswerStatus } from "../runner.ts";
import { clearUnpushed, readUnpushed, recordUnpushedAnswers, setUnpushed } from "./unpushed.ts";

const AT = new Date("2026-10-17T09:00:00Z");

const root = mkdtempSync(join(tmpdir(), "autonomous-unpushed-"));
afterAll(() => {
    rmSync(root, { recursive: true, force: true });
});

let state = "";
let counter = 0;
beforeEach(() => {
    counter += 1;
    state = join(root, `state-${counter}`);
});

const record = (id: string, status: AnswerStatus): AnswerRecord => ({
    id,
    labels: ["AFK"],
    status,
    detail: "by the fake",
});

describe("the record of unpushed answers", () => {
    it("is not set in a state directory that does not exist", async () => {
        expect(await readUnpushed(state)).toBe(false);
    });

    it("is set by setUnpushed, creating the state directory, and leaves only the record behind", async () => {
        await setUnpushed(state, AT);
        expect(await readUnpushed(state)).toBe(true);
        expect(readdirSync(state)).toEqual(["triage-unpushed.json"]);
    });

    it("is cleared by clearUnpushed, and clearing an unset record is not an error", async () => {
        await setUnpushed(state, AT);
        await clearUnpushed(state);
        expect(await readUnpushed(state)).toBe(false);
        await expect(clearUnpushed(state)).resolves.toBeUndefined();
    });

    it("stays set when it is set again", async () => {
        await setUnpushed(state, AT);
        await setUnpushed(state, new Date("2026-10-17T10:00:00Z"));
        expect(await readUnpushed(state)).toBe(true);
    });

    it("counts by existence, whatever the file holds", async () => {
        await setUnpushed(state, AT);
        writeFileSync(join(state, "triage-unpushed.json"), "not json");
        expect(await readUnpushed(state)).toBe(true);
    });
});

describe("recordUnpushedAnswers", () => {
    async function recorded(
        records: AnswerRecord[],
    ): Promise<{ set: boolean; warnings: string[] }> {
        const warnings: string[] = [];
        await recordUnpushedAnswers(records, state, AT, (text) => warnings.push(text));
        return { set: await readUnpushed(state), warnings };
    }

    it("Beads answer applied: sets the record", async () => {
        expect(await recorded([record("label-triage:beads:B-1:autonomy", "applied")])).toEqual({
            set: true,
            warnings: [],
        });
    });

    it("one Beads answer applied among others that are not: sets the record", async () => {
        const { set } = await recorded([
            record("label-triage:linear:DOT-1:autonomy", "applied"),
            record("label-triage:beads:B-1:autonomy", "skipped"),
            record("label-triage:beads:B-2:scope", "applied"),
        ]);
        expect(set).toBe(true);
    });

    it("Only Linear and GitHub answers: does not set the record", async () => {
        const { set } = await recorded([
            record("label-triage:linear:DOT-1:autonomy", "applied"),
            record("label-triage:github:owner/repo#1:scope", "applied"),
        ]);
        expect(set).toBe(false);
    });

    it.each<AnswerStatus>(["skipped", "rejected", "failed"])(
        "Beads answer %s: does not set the record",
        async (status) => {
            const { set } = await recorded([record("label-triage:beads:B-1:autonomy", status)]);
            expect(set).toBe(false);
        },
    );

    it("Transition answer on a Beads task: does not set the record", async () => {
        const { set } = await recorded([record("transition:beads:B-1", "applied")]);
        expect(set).toBe(false);
    });

    it("No answers: does not set the record", async () => {
        expect((await recorded([])).set).toBe(false);
    });

    it("leaves a record that is already set when no Beads answer is applied", async () => {
        await setUnpushed(state, AT);
        const { set } = await recorded([record("label-triage:linear:DOT-1:autonomy", "applied")]);
        expect(set).toBe(true);
    });

    it("warns, and does not throw, when the record cannot be written", async () => {
        // The state directory is a file, so the record cannot be created under it.
        writeFileSync(state, "");
        const warnings: string[] = [];
        await expect(
            recordUnpushedAnswers(
                [record("label-triage:beads:B-1:autonomy", "applied")],
                state,
                AT,
                (text) => warnings.push(text),
            ),
        ).resolves.toBeUndefined();
        expect(warnings).toHaveLength(1);
        expect(warnings[0]).toContain("could not record the Beads answers as unpushed");
    });
});
