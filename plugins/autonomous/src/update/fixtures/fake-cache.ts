// Test helpers for src/update: a temporary directory laid out like Claude Code's plugin directory
// (cache/ and marketplaces/), and a fake `claude` that answers from the captured fixtures with
// their home paths moved into it.

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import type { Exec, ExecResult } from "../../exec.ts";
import type { UpdateHold } from "../types.ts";

const CAPTURED_HOME = "/home/user/.claude/plugins";
const MARKETPLACE = "daily-agentic-task-force";

export function copyPath(home: string, version: string): string {
    return join(home, "cache", MARKETPLACE, "autonomous", version);
}

export async function writeCopy(
    home: string,
    version: string,
    holds: readonly UpdateHold[] = [],
): Promise<string> {
    const copy = copyPath(home, version);
    await mkdir(join(copy, ".claude-plugin"), { recursive: true });
    await writeFile(
        join(copy, ".claude-plugin", "plugin.json"),
        JSON.stringify({ name: "autonomous", version }),
    );
    await writeFile(join(copy, "update-holds.json"), JSON.stringify({ holds }));
    return copy;
}

export async function fixture(name: string, home: string): Promise<string> {
    const text = await readFile(join(dirname(fileURLToPath(import.meta.url)), name), "utf8");
    return text.replaceAll(CAPTURED_HOME, home);
}

// A `claude plugin … --json` result as the CLI prints it, on one line; the formatter spreads the
// fixture over several.
export async function resultLine(name: string, home: string): Promise<string> {
    return JSON.stringify(JSON.parse(await fixture(name, home)));
}

// `claude plugin list --json` with the user-scope autonomous install at `version`.
export async function pluginList(home: string, version: string): Promise<string> {
    const entries = JSON.parse(await fixture("plugin-list.json", home)) as Record<
        string,
        unknown
    >[];
    return JSON.stringify(
        entries.map((entry) =>
            entry.id === `autonomous@${MARKETPLACE}`
                ? { ...entry, version, installPath: copyPath(home, version) }
                : entry,
        ),
    );
}

// The marketplace's manifest in its install location, offering `version` of autonomous.
export async function writeMarketplace(home: string, version: string): Promise<void> {
    const manifest = JSON.parse(await fixture("marketplace-manifest.json", home)) as {
        plugins: { name: string; version: string }[];
    };
    const plugins = manifest.plugins.map((entry) =>
        entry.name === "autonomous" ? { ...entry, version } : entry,
    );
    const dir = join(home, "marketplaces", MARKETPLACE, ".claude-plugin");
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, "marketplace.json"), JSON.stringify({ ...manifest, plugins }));
}

// The last line of `claude plugin update <id> --scope user --json`, in the shape of the other
// `claude plugin` results.
export function updateLine(outcome: "ok" | "failed", extra: Record<string, unknown> = {}): string {
    return JSON.stringify({
        command: "update",
        outcome,
        pluginId: `autonomous@${MARKETPLACE}`,
        message: outcome === "ok" ? "Plugin updated" : "Update failed",
        ...extra,
    });
}

export const LIST = "plugin list --json";
export const MARKETPLACE_UPDATE = `plugin marketplace update ${MARKETPLACE} --json`;
export const PLUGIN_UPDATE = `plugin update autonomous@${MARKETPLACE} --scope user --json`;
export const MARKETPLACE_LIST = "plugin marketplace list --json";

export function stdout(text: string): ExecResult {
    return { ok: true, stdout: text };
}

// The answers of a check with --apply that finds `from` installed and leaves `to` installed.
export async function applyAnswers(
    home: string,
    from: string,
    to: string,
): Promise<Record<string, ExecResult | ExecResult[]>> {
    return {
        [LIST]: [stdout(await pluginList(home, from)), stdout(await pluginList(home, to))],
        [MARKETPLACE_UPDATE]: stdout(await resultLine("marketplace-update.json", home)),
        [PLUGIN_UPDATE]: stdout(
            from === to ? await resultLine("plugin-update.json", home) : updateLine("ok"),
        ),
    };
}

// The answers of a check without --apply that finds `installed`; the offer is the manifest's.
export async function dryAnswers(
    home: string,
    installed: string,
): Promise<Record<string, ExecResult | ExecResult[]>> {
    return {
        [LIST]: stdout(await pluginList(home, installed)),
        [MARKETPLACE_UPDATE]: stdout(await resultLine("marketplace-update.json", home)),
        [MARKETPLACE_LIST]: stdout(await fixture("marketplace-list.json", home)),
    };
}

// Answers keyed on the joined args; a list answers successive calls in order. An unexpected call
// fails, so a test also pins which calls run.
export function fakeClaude(answers: Record<string, ExecResult | ExecResult[]>): {
    exec: Exec;
    calls: string[];
} {
    const calls: string[] = [];
    const queues = new Map(
        Object.entries(answers).map(([key, answer]) => [
            key,
            Array.isArray(answer) ? [...answer] : [answer],
        ]),
    );
    const exec: Exec = (args) => {
        const key = args.join(" ");
        calls.push(key);
        const queue = queues.get(key) ?? [];
        const answer = queue.length > 1 ? queue.shift() : queue[0];
        return Promise.resolve(
            answer ?? { ok: false, error: `claude failed: unexpected call ${key}` },
        );
    };
    return { exec, calls };
}
