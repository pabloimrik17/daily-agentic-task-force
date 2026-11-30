// The copy that runs and the install it belongs to (design D1): only a version directory of
// Claude Code's plugin cache that sits beside the user-scope install is ever updated.

import { realpathSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import type { Result } from "../result.ts";
import { object, ParseError, string } from "../validate.ts";

export const OWN_COPY_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");

const ORPHANED_FILE = ".orphaned_at";

export function errorText(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}

export async function readRunningVersion(copyDir: string): Promise<Result<string>> {
    const file = join(copyDir, ".claude-plugin", "plugin.json");
    try {
        const version = string(
            object(JSON.parse(await readFile(file, "utf8")), "$"),
            "version",
            "$",
        );
        if (version.trim() === "") {
            throw new ParseError("$.version is empty");
        }
        return { ok: true, value: version };
    } catch (error) {
        return { ok: false, error: `${file}: ${errorText(error)}` };
    }
}

// The real path when there is one: the runner's own directory arrives with symlinks resolved,
// the recorded install path as written, so a linked ~/.claude must not make them differ.
function parentDir(path: string): string {
    const parent = dirname(resolve(path));
    try {
        return realpathSync(parent);
    } catch {
        return parent;
    }
}

// The parent, not the install path itself: once the install has moved to a newer version, a
// copy of the older one still counts as installed and can restart onto it.
export function isInstalledCopy(copyDir: string, installPath: string): boolean {
    return parentDir(copyDir) === parentDir(installPath);
}

export function isSameCopy(copyDir: string, directory: string): boolean {
    return (
        isInstalledCopy(copyDir, directory) &&
        basename(resolve(copyDir)) === basename(resolve(directory))
    );
}

// Claude Code's replacement mark (design D11), milliseconds since the epoch.
export async function readOrphanedAt(copyDir: string): Promise<Date | null> {
    try {
        const text = (await readFile(join(copyDir, ORPHANED_FILE), "utf8")).trim();
        const ms = Number(text);
        return /^\d+$/.test(text) && Number.isSafeInteger(ms) && ms > 0 ? new Date(ms) : null;
    } catch {
        return null;
    }
}
