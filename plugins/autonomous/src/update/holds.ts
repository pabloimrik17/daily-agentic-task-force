// Update holds (design D8): a release declares them, a machine accepts them.

import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";

import type { HandoffQuestion } from "../runner.ts";
import type { UpdateHold } from "./types.ts";

export const HOLDS_FILE = "update-holds.json";
export const ACCEPTED_FILE = "update-holds.accepted.json";
export const UNREADABLE_HOLD_ID = "unreadable-holds";

const KEBAB_CASE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function isPlainLine(text: string): boolean {
    return (
        text.trim() !== "" &&
        [...text].every((char) => {
            const code = char.charCodeAt(0);
            return code >= 0x20 && code !== 0x7f;
        })
    );
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseHold(entry: unknown, index: number, seen: Set<string>): UpdateHold {
    if (
        !isRecord(entry) ||
        typeof entry["id"] !== "string" ||
        typeof entry["reason"] !== "string"
    ) {
        throw new Error(`holds[${index}] needs a string id and a string reason`);
    }
    const { id, reason } = entry as { id: string; reason: string };
    if (!KEBAB_CASE.test(id) || id === UNREADABLE_HOLD_ID) {
        throw new Error(`holds[${index}] has an id that is not allowed: ${JSON.stringify(id)}`);
    }
    if (seen.has(id)) {
        throw new Error(`the id ${id} is declared twice`);
    }
    if (!isPlainLine(reason)) {
        throw new Error(`the reason of ${id} is not one plain line`);
    }
    seen.add(id);
    return { id, reason };
}

function parseHolds(text: string): UpdateHold[] {
    const parsed: unknown = JSON.parse(text);
    if (!isRecord(parsed) || !Array.isArray(parsed["holds"])) {
        throw new Error('expected {"holds": [...]}');
    }
    const seen = new Set<string>();
    return (parsed["holds"] as unknown[]).map((entry, index) => parseHold(entry, index, seen));
}

function isMissing(error: unknown): boolean {
    return error instanceof Error && "code" in error && error.code === "ENOENT";
}

function unreadable(copyDir: string, detail: string): UpdateHold[] {
    return [
        {
            id: UNREADABLE_HOLD_ID,
            reason: `the update holds of the copy at ${copyDir} cannot be read: ${detail}`,
        },
    ];
}

// A missing file declares no hold (a release from before holds); any other failure is one hold
// that cannot be accepted: an unreadable declaration is never taken as permission.
export async function readDeclaredHolds(copyDir: string): Promise<UpdateHold[]> {
    try {
        return parseHolds(await readFile(join(copyDir, HOLDS_FILE), "utf8"));
    } catch (error) {
        if (isMissing(error)) {
            return [];
        }
        return unreadable(copyDir, error instanceof Error ? error.message : String(error));
    }
}

// A missing or damaged file counts as no acceptance: asking again is the safe direction.
export async function readAcceptedHolds(state: string): Promise<string[]> {
    try {
        const parsed: unknown = JSON.parse(await readFile(join(state, ACCEPTED_FILE), "utf8"));
        if (!isRecord(parsed) || !Array.isArray(parsed["accepted"])) {
            return [];
        }
        return (parsed["accepted"] as unknown[]).filter(
            (id): id is string => typeof id === "string",
        );
    } catch {
        return [];
    }
}

export function pendingHolds(
    declared: readonly UpdateHold[],
    accepted: readonly string[],
): UpdateHold[] {
    return declared.filter((hold) => hold.id === UNREADABLE_HOLD_ID || !accepted.includes(hold.id));
}

// Records the ids that are pending and acceptable, and returns them. The file is replaced, never
// edited in place.
export async function acceptHolds(
    state: string,
    ids: readonly string[],
    pending: readonly UpdateHold[],
): Promise<string[]> {
    const recorded = [...new Set(ids)].filter(
        (id) => id !== UNREADABLE_HOLD_ID && pending.some((hold) => hold.id === id),
    );
    if (recorded.length === 0) {
        return [];
    }
    const accepted = [...new Set([...(await readAcceptedHolds(state)), ...recorded])];
    const file = join(state, ACCEPTED_FILE);
    await mkdir(state, { recursive: true });
    await writeFile(`${file}.tmp`, `${JSON.stringify({ accepted })}\n`);
    await rename(`${file}.tmp`, file);
    return recorded;
}

export function holdQuestion(installed: string, pending: readonly UpdateHold[]): HandoffQuestion {
    const reasons = pending.map((hold) => hold.reason).join("; ");
    return {
        id: `update:${installed}`,
        step: "update",
        header: "Update",
        question: `autonomous ${installed} waits for you: ${reasons}. Use it now?`,
        options: [
            {
                label: `Use ${installed}`,
                value: pending.map((hold) => hold.id).join(","),
                description: `Accept the hold and move the loop to autonomous ${installed}`,
            },
            {
                label: "Later",
                value: null,
                description: "Stay on the current version and ask again at the next check",
            },
        ],
        multiSelect: false,
    };
}
