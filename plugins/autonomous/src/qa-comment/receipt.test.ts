import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { digestOf } from "../publish/receipt.ts";
import {
    QA_FILE,
    QA_RECEIPT_FILE,
    QA_RECEIPT_SCHEMA,
    type QaReceipt,
    qaCommentState,
    readQaReceipt,
    writeQaReceipt,
} from "./receipt.ts";

const DIRS: string[] = [];
afterAll(() => {
    for (const dir of DIRS) {
        rmSync(dir, { recursive: true, force: true });
    }
});

function attemptDir(): string {
    const dir = mkdtempSync(join(tmpdir(), "autonomous-qa-receipt-"));
    DIRS.push(dir);
    return dir;
}

const RECORD = '{"schema":"autonomous.qa.v1"}';

function receipt(overrides: Partial<QaReceipt> = {}): QaReceipt {
    return {
        schema: QA_RECEIPT_SCHEMA,
        attempt: "linear:DOT-121:qa:1",
        pullRequest: { number: 7, url: "https://github.com/o/r/pull/7" },
        comment: "https://github.com/o/r/pull/7#issuecomment-1",
        recordDigest: digestOf(RECORD),
        publishedAt: "2026-11-29T10:00:00.000Z",
        ...overrides,
    };
}

describe("The QA comment receipt", () => {
    it("is written in qa-published.json and read back as written", async () => {
        const dir = attemptDir();
        expect(await writeQaReceipt(dir, receipt())).toEqual({
            ok: true,
            value: join(dir, QA_RECEIPT_FILE),
        });
        expect(await readQaReceipt(dir)).toEqual({ ok: true, value: receipt() });
    });

    it("reads null from a directory with no receipt", async () => {
        expect(await readQaReceipt(attemptDir())).toEqual({ ok: true, value: null });
    });

    it("refuses a receipt with a field the schema does not know", async () => {
        const dir = attemptDir();
        writeFileSync(join(dir, QA_RECEIPT_FILE), JSON.stringify({ ...receipt(), extra: 1 }));
        const read = await readQaReceipt(dir);
        expect(read.ok).toBe(false);
    });

    it("refuses a receipt of another schema", async () => {
        const dir = attemptDir();
        const other = { ...receipt(), schema: "autonomous.published.v1" };
        writeFileSync(join(dir, QA_RECEIPT_FILE), JSON.stringify(other));
        expect((await readQaReceipt(dir)).ok).toBe(false);
    });

    it("reports a receipt it cannot write, naming the file", async () => {
        const file = join(attemptDir(), "not-a-directory");
        writeFileSync(file, "");
        const written = await writeQaReceipt(file, receipt());
        expect(written.ok ? "" : written.error).toContain(
            `cannot write ${join(file, QA_RECEIPT_FILE)}`,
        );
    });
});

describe("The state of an attempt's QA comment", () => {
    it("is unpublished with no receipt", async () => {
        const dir = attemptDir();
        writeFileSync(join(dir, QA_FILE), RECORD);
        expect(await qaCommentState(dir)).toEqual({ ok: true, value: { state: "unpublished" } });
    });

    it("is current when the receipt names the digest of the exact qa.json bytes", async () => {
        const dir = attemptDir();
        writeFileSync(join(dir, QA_FILE), RECORD);
        await writeQaReceipt(dir, receipt());
        expect(await qaCommentState(dir)).toEqual({
            ok: true,
            value: { state: "current", record: Buffer.from(RECORD) },
        });
    });

    it("is stale once qa.json changed after the comment was published", async () => {
        const dir = attemptDir();
        writeFileSync(join(dir, QA_FILE), `${RECORD}\n`);
        await writeQaReceipt(dir, receipt());
        expect(await qaCommentState(dir)).toEqual({ ok: true, value: { state: "stale" } });
    });

    it("is stale when qa.json is gone", async () => {
        const dir = attemptDir();
        await writeQaReceipt(dir, receipt());
        expect(await qaCommentState(dir)).toEqual({ ok: true, value: { state: "stale" } });
    });
});
