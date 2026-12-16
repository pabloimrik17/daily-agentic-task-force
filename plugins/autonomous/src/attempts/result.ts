// The result marker (spec stage-sessions, "Completion needs two proofs";
// design D7): the file an agent writes to say its stage is done. It counts
// only when it parses, names this attempt and reports an outcome the caller
// accepts: `completed`, `round-ended` for a stage that declares an ended
// round (design D11), or `deferred` for one that declares a deferred merge (design D6); anything
// else counts as absent, with the reason for the report.

import { readFile } from "node:fs/promises";

import { array, object, ParseError, rejectUnknownKeys, string, type Json } from "../validate.ts";

export const RESULT_SCHEMA = "autonomous.result.v1";

export type MarkerOutcome = "completed" | "round-ended" | "deferred";

interface ResultMarker {
    schema: typeof RESULT_SCHEMA;
    attempt: string;
    outcome: MarkerOutcome;
    summary: string;
    artifacts: string[];
    finishedAt: string;
}

export type MarkerRead = { ok: true; marker: ResultMarker } | { ok: false; reason: string };

interface RawMarker {
    attempt: string;
    outcome: string;
    summary: string;
    artifacts: string[];
    finishedAt: string;
}

function parseRaw(input: unknown): RawMarker {
    const root = object(input, "$");
    rejectUnknownKeys(
        root,
        ["schema", "attempt", "outcome", "summary", "artifacts", "finishedAt"],
        "$",
    );
    if (string(root, "schema", "$") !== RESULT_SCHEMA) {
        throw new ParseError(`$.schema must be ${RESULT_SCHEMA}`);
    }
    return {
        attempt: string(root, "attempt", "$"),
        outcome: string(root, "outcome", "$"),
        summary: string(root, "summary", "$"),
        artifacts: strings(root),
        finishedAt: string(root, "finishedAt", "$"),
    };
}

function strings(root: Json): string[] {
    return array(root.artifacts, "$.artifacts").map((value, index) => {
        if (typeof value !== "string") {
            throw new ParseError(`$.artifacts[${index}] must be a string`);
        }
        return value;
    });
}

function absent(reason: string): MarkerRead {
    return { ok: false, reason };
}

function messageOf(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}

async function readText(file: string): Promise<MarkerRead | { text: string }> {
    try {
        return { text: await readFile(file, "utf8") };
    } catch (error) {
        return absent(
            (error as NodeJS.ErrnoException).code === "ENOENT"
                ? "no result marker"
                : `result marker is unreadable: ${messageOf(error)}`,
        );
    }
}

function parseText(text: string): MarkerRead | { raw: RawMarker } {
    let json: unknown;
    try {
        json = JSON.parse(text);
    } catch (error) {
        return absent(`result marker is not valid JSON: ${messageOf(error)}`);
    }
    try {
        return { raw: parseRaw(json) };
    } catch (error) {
        return absent(`result marker does not match ${RESULT_SCHEMA}: ${messageOf(error)}`);
    }
}

function isAccepted(outcome: string, accepted: readonly MarkerOutcome[]): outcome is MarkerOutcome {
    return (accepted as readonly string[]).includes(outcome);
}

export async function readMarker(
    file: string,
    attemptId: string,
    accepted: readonly MarkerOutcome[] = ["completed"],
): Promise<MarkerRead> {
    const read = await readText(file);
    if (!("text" in read)) {
        return read;
    }
    const parsed = parseText(read.text);
    if (!("raw" in parsed)) {
        return parsed;
    }
    const { raw } = parsed;
    if (raw.attempt !== attemptId) {
        return absent(`result marker names attempt ${raw.attempt}, expected ${attemptId}`);
    }
    const { outcome } = raw;
    if (!isAccepted(outcome, accepted)) {
        const expected = accepted.map((each) => `"${each}"`).join(" or ");
        return absent(`result marker outcome is "${outcome}", expected ${expected}`);
    }
    return { ok: true, marker: { schema: RESULT_SCHEMA, ...raw, outcome } };
}
