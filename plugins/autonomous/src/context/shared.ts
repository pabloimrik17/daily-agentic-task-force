import { string, type Json } from "../validate.ts";
import type { TaskContext } from "./types.ts";

export function emptyContext(): TaskContext {
    return {
        createdAt: "",
        comments: [],
        parent: null,
        children: [],
        blockedBy: [],
        blocks: [],
        related: [],
        duplicates: [],
        project: null,
        attachments: [],
        pullRequests: [],
        notes: [],
        areTitlesQuoted: false,
    };
}

export function isAbsent(value: unknown): boolean {
    return value === undefined || value === null;
}

// A string field that may be absent or null.
export function nullableString(entry: Json, key: string, path: string): string | null {
    return isAbsent(entry[key]) ? null : string(entry, key, path);
}
