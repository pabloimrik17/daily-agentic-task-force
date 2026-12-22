// The `claude plugin` calls of an update check (design D2). Every output is validated strictly:
// a mismatch is a failed check, never a guess.

import { readFile } from "node:fs/promises";
import { join } from "node:path";

import type { Exec, ExecResult } from "../exec.ts";
import type { Result } from "../result.ts";
import { array, object, ParseError, string, type Json } from "../validate.ts";
import { errorText } from "./copy.ts";
import type { CopyVersion } from "./types.ts";

const PLUGIN = "autonomous";

export interface UserInstall {
    id: string; // <plugin>@<marketplace>
    version: string;
    installPath: string;
}

// Reads a file of the machine `claude` runs on: the local disk by default, a host's through the
// host contract.
export type ReadFile = (file: string) => Promise<string>;

const readLocalFile: ReadFile = async (file) => readFile(file, "utf8");

export interface Versions {
    installed: CopyVersion;
    offered: string | null; // without --apply only
}

// Notice and outcome lines are one plain line, whatever a CLI printed.
export function oneLine(text: string): string {
    return text.replaceAll(/[\s\p{Cc}]+/gu, " ").trim();
}

function fail(step: string, detail: string): { ok: false; error: string } {
    return { ok: false, error: `${step}: ${oneLine(detail)}` };
}

function parse<T>(step: string, read: () => T): Result<T> {
    try {
        return { ok: true, value: read() };
    } catch (error) {
        return fail(step, errorText(error));
    }
}

function pluginOf(id: string): string {
    return id.slice(0, id.indexOf("@"));
}

function marketplaceOf(id: string): string {
    return id.slice(id.indexOf("@") + 1);
}

// Without a wanted id, any install of the plugin; after an update, the one that was updated.
function isWanted(id: string, wanted: string | undefined): boolean {
    return wanted === undefined ? id.startsWith(`${PLUGIN}@`) : id === wanted;
}

// Every entry needs its id and scope; only the plugin's user-scope installs need a version and a
// path, since built-in plugins are listed without a path.
function parseUserInstalls(stdout: string, wanted: string | undefined): UserInstall[] {
    const entries = array(JSON.parse(stdout), "$").map((value, index) => {
        const path = `$[${index}]`;
        const entry = object(value, path);
        return { entry, path, id: string(entry, "id", path), scope: string(entry, "scope", path) };
    });
    return entries
        .filter(({ id, scope }) => scope === "user" && isWanted(id, wanted))
        .map(({ entry, path, id }) => ({
            id,
            version: string(entry, "version", path),
            installPath: string(entry, "installPath", path),
        }));
}

// Project-scope installs belong to other projects and are never touched (design D1). Several
// marketplaces can each offer the plugin, so every user-scope install is returned, in list order.
export async function readUserInstalls(
    claude: Exec,
    wanted?: string,
): Promise<Result<UserInstall[]>> {
    const listed = await claude(["plugin", "list", "--json"]);
    return listed.ok
        ? parse("plugin list", () => parseUserInstalls(listed.stdout, wanted))
        : fail("plugin list", listed.error);
}

function lastLine(stdout: string): string | null {
    return (
        stdout
            .split("\n")
            .filter((line) => line.trim() !== "")
            .at(-1) ?? null
    );
}

function outputOf(run: ExecResult): string {
    return run.ok ? run.stdout : (run.exit?.stdout ?? "");
}

// The JSON result on the last line. A non-zero exit keeps its output, whose message says more
// than the exit does; with no result to read there, or one that claims ok, the exit's error stands.
function readResult(step: string, run: ExecResult): Result<Json> {
    const line = lastLine(outputOf(run));
    const parsed =
        line === null
            ? fail(step, "printed no result")
            : parse(step, () => object(JSON.parse(line), "$"));
    if (run.ok) {
        return parsed;
    }
    return parsed.ok && parsed.value.outcome !== "ok" ? parsed : fail(step, run.error);
}

async function runResult(claude: Exec, step: string, args: string[]): Promise<Result<Json>> {
    return readResult(step, await claude(args));
}

function okOutcome(step: string, result: Json): Result<null> {
    if (result.outcome === "ok") {
        return { ok: true, value: null };
    }
    const message =
        typeof result.message === "string"
            ? result.message
            : `outcome ${JSON.stringify(result.outcome)}`;
    return fail(step, message);
}

async function refreshMarketplace(claude: Exec, id: string): Promise<Result<null>> {
    const step = "marketplace update";
    const run = await runResult(claude, step, [
        "plugin",
        "marketplace",
        "update",
        marketplaceOf(id),
        "--json",
    ]);
    return run.ok ? okOutcome(step, run.value) : run;
}

// Never `-y` or `--accept-command`: a command the marketplace declares fails the update.
export async function updatePlugin(claude: Exec, id: string): Promise<Result<null>> {
    const step = "plugin update";
    const run = await runResult(claude, step, [
        "plugin",
        "update",
        id,
        "--scope",
        "user",
        "--json",
    ]);
    if (!run.ok) {
        return run;
    }
    if ("shownCommand" in run.value) {
        return fail(step, "the marketplace declares a command, which the check does not accept");
    }
    return okOutcome(step, run.value);
}

// Design D5: with too little time left before the --update-check deadline, nothing is installed.
async function updateInTime(
    claude: Exec,
    id: string,
    hasTimeToInstall: () => boolean,
): Promise<Result<null>> {
    return hasTimeToInstall()
        ? updatePlugin(claude, id)
        : fail("plugin update", "not run: too little time left before the check's deadline");
}

async function readInstalled(claude: Exec, id: string): Promise<Result<CopyVersion>> {
    const listed = await readUserInstalls(claude, id);
    if (!listed.ok) {
        return listed;
    }
    const [install] = listed.value;
    return install === undefined
        ? fail("plugin list", "no user-scope install after the update")
        : { ok: true, value: { version: install.version, directory: install.installPath } };
}

function installLocation(stdout: string, marketplace: string): string {
    const entries = array(JSON.parse(stdout), "$").map((value, index) =>
        object(value, `$[${index}]`),
    );
    const index = entries.findIndex(
        (entry, at) => string(entry, "name", `$[${at}]`) === marketplace,
    );
    const marketplaceEntry = entries[index];
    if (marketplaceEntry === undefined) {
        throw new ParseError(`no marketplace named ${marketplace}`);
    }
    return string(marketplaceEntry, "installLocation", `$[${index}]`);
}

async function readManifestVersion(
    location: string,
    plugin: string,
    read: ReadFile,
): Promise<Result<string>> {
    const file = join(location, ".claude-plugin", "marketplace.json");
    try {
        const manifest = object(JSON.parse(await read(file)), "$");
        const plugins = array(manifest.plugins, "$.plugins").map((value, index) =>
            object(value, `$.plugins[${index}]`),
        );
        const index = plugins.findIndex((entry) => entry.name === plugin);
        const pluginEntry = plugins[index];
        if (pluginEntry === undefined) {
            throw new ParseError(`$.plugins has no entry named ${plugin}`);
        }
        return {
            ok: true,
            value: string(pluginEntry, "version", `$.plugins[${index}]`),
        };
    } catch (error) {
        return fail("marketplace manifest", `${file}: ${errorText(error)}`);
    }
}

// The offered version, read from the refreshed marketplace without installing anything.
async function readOffered(claude: Exec, id: string, read: ReadFile): Promise<Result<string>> {
    const listed = await claude(["plugin", "marketplace", "list", "--json"]);
    if (!listed.ok) {
        return fail("marketplace list", listed.error);
    }
    const location = parse("marketplace list", () =>
        installLocation(listed.stdout, marketplaceOf(id)),
    );
    return location.ok ? readManifestVersion(location.value, pluginOf(id), read) : location;
}

// With `apply`: refresh, update, list again. Without: refresh, then read what is offered.
export async function readVersions(
    claude: Exec,
    install: UserInstall,
    shouldApply: boolean,
    hasTimeToInstall: () => boolean = () => true,
    read: ReadFile = readLocalFile,
): Promise<Result<Versions>> {
    const refreshed = await refreshMarketplace(claude, install.id);
    if (!refreshed.ok) {
        return refreshed;
    }
    if (!shouldApply) {
        const offered = await readOffered(claude, install.id, read);
        const installed = { version: install.version, directory: install.installPath };
        return offered.ok ? { ok: true, value: { installed, offered: offered.value } } : offered;
    }
    const updated = await updateInTime(claude, install.id, hasTimeToInstall);
    if (!updated.ok) {
        return updated;
    }
    const installed = await readInstalled(claude, install.id);
    return installed.ok
        ? { ok: true, value: { installed: installed.value, offered: null } }
        : installed;
}
