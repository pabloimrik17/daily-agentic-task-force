// The QA comment receipt (spec qa-evidence, "The QA comment is read back and leaves a receipt";
// design D6): `qa-published.json` in a `qa` attempt's directory names the digest of the `qa.json`
// bytes the QA comment was written from, so the guard on leaving `qa` and log mode can tell a
// published record from one that changed afterwards.

import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { writeJsonAtomic } from "../attempts/state.ts";
import { digestOf, readReceiptFile } from "../publish/receipt.ts";
import type { Result } from "../result.ts";
import { number, object, ParseError, rejectUnknownKeys, string, type Json } from "../validate.ts";

export const QA_FILE = "qa.json";

export const QA_EVIDENCE_DIR = "evidence";

export const QA_RECEIPT_FILE = "qa-published.json";

export const QA_RECEIPT_SCHEMA = "autonomous.qa-published.v1";

export interface QaReceipt {
    schema: typeof QA_RECEIPT_SCHEMA;
    attempt: string;
    pullRequest: { number: number; url: string };
    comment: string; // the QA comment's URL
    recordDigest: string; // sha256 hex of the exact qa.json bytes published
    publishedAt: string; // ISO 8601
}

const messageOf = (error: unknown) => (Error.isError(error) ? error.message : String(error));

function parseReceipt(input: unknown): QaReceipt {
    const root = object(input, "$");
    rejectUnknownKeys(
        root,
        ["schema", "attempt", "pullRequest", "comment", "recordDigest", "publishedAt"],
        "$",
    );
    if (root.schema !== QA_RECEIPT_SCHEMA) {
        throw new ParseError(`$.schema must be ${QA_RECEIPT_SCHEMA}`);
    }
    const pullRequest: Json = object(root.pullRequest, "$.pullRequest");
    rejectUnknownKeys(pullRequest, ["number", "url"], "$.pullRequest");
    return {
        schema: QA_RECEIPT_SCHEMA,
        attempt: string(root, "attempt", "$"),
        pullRequest: {
            number: number(pullRequest, "number", "$.pullRequest"),
            url: string(pullRequest, "url", "$.pullRequest"),
        },
        comment: string(root, "comment", "$"),
        recordDigest: string(root, "recordDigest", "$"),
        publishedAt: string(root, "publishedAt", "$"),
    };
}

// Null when the directory holds no receipt: the attempt's QA comment was never published.
export async function readQaReceipt(dir: string): Promise<Result<QaReceipt | null>> {
    return readReceiptFile(join(dir, QA_RECEIPT_FILE), QA_RECEIPT_SCHEMA, parseReceipt);
}

export async function writeQaReceipt(dir: string, receipt: QaReceipt): Promise<Result<string>> {
    const file = join(dir, QA_RECEIPT_FILE);
    try {
        await writeJsonAtomic(file, receipt);
        return { ok: true, value: file };
    } catch (error) {
        return { ok: false, error: `cannot write ${file}: ${messageOf(error)}` };
    }
}

// Whether the attempt's QA comment shows its current record: `unpublished` with no receipt,
// `stale` when `qa.json` is gone or its bytes are no longer the ones the receipt names.
export type QaCommentState = "current" | "unpublished" | "stale";

// A current comment comes with the `qa.json` bytes whose digest was checked, so a reader judges
// those bytes and not a record written since.
export type QaComment = { state: "current"; record: Buffer } | { state: "unpublished" | "stale" };

export async function qaCommentState(dir: string): Promise<Result<QaComment>> {
    const receipt = await readQaReceipt(dir);
    if (!receipt.ok) {
        return receipt;
    }
    if (receipt.value === null) {
        return { ok: true, value: { state: "unpublished" } };
    }
    const file = join(dir, QA_FILE);
    try {
        const record = await readFile(file);
        return {
            ok: true,
            value:
                digestOf(record) === receipt.value.recordDigest
                    ? { state: "current", record }
                    : { state: "stale" },
        };
    } catch (error) {
        return (error as NodeJS.ErrnoException).code === "ENOENT"
            ? { ok: true, value: { state: "stale" } }
            : { ok: false, error: `cannot read ${file}: ${messageOf(error)}` };
    }
}
