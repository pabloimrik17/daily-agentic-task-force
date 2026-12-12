// Saves one scope's mapping into the configuration file (spec state-mapping, "Saving a
// mapping keeps the rest of the file"; design D7). The file is edited as raw JSON, so
// defaults and `~` stay as the person wrote them, and replaced only once it validates.

import { randomBytes } from "node:crypto";
import { readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";

import { parseConfig, type StageMapping } from "../config.ts";
import type { TrackerResult } from "../label-triage/trackers/tracker.ts";
import { type Json, object } from "../validate.ts";
import type { MappedSource } from "./scope.ts";

export function saveMapping(
    path: string,
    target: { source: MappedSource; scope: string },
    mapping: StageMapping,
    home: string,
): TrackerResult<void> {
    try {
        const raw: unknown = JSON.parse(readFileSync(path, "utf8"));
        setMapping(raw, target, mapping);
        const parsed = parseConfig(raw, undefined, home);
        if (!parsed.ok) {
            return { ok: false, error: `${path}: ${parsed.error}` };
        }
        replaceFile(path, `${JSON.stringify(raw, null, 4)}\n`);
        return { ok: true, value: undefined };
    } catch (error) {
        return { ok: false, error: `${path}: ${(error as Error).message}` };
    }
}

// In place, so every other key keeps its position; a new key goes last.
function setMapping(
    raw: unknown,
    target: { source: MappedSource; scope: string },
    mapping: StageMapping,
): void {
    const sources = object(object(raw, "$").sources, "$.sources");
    const path = `$.sources.${target.source}`;
    const entry = object(sources[target.source], path);
    if (target.source === "beads") {
        entry.states = mapping;
        return;
    }
    const teams: Json = "states" in entry ? object(entry.states, `${path}.states`) : {};
    teams[target.scope] = mapping;
    entry.states = teams;
}

// A rename within one directory replaces the file whole, so a reader never sees half of it.
function replaceFile(path: string, text: string): void {
    const temporary = join(
        dirname(path),
        `.${basename(path)}.${randomBytes(6).toString("hex")}.tmp`,
    );
    try {
        writeFileSync(temporary, text, { mode: statSync(path).mode & 0o777 });
        renameSync(temporary, path);
    } catch (error) {
        rmSync(temporary, { force: true });
        throw error;
    }
}
