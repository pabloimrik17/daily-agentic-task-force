import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { checkForUpdate } from "./check.ts";
import type { ExecResult } from "../exec.ts";
import {
    applyAnswers,
    copyPath,
    dryAnswers,
    fakeClaude,
    LIST,
    MARKETPLACE_LIST,
    MARKETPLACE_UPDATE,
    PLUGIN_UPDATE,
    pluginList,
    stdout,
    updateLine,
    writeCopy,
    writeMarketplace,
} from "./fixtures/fake-cache.ts";

const APPLY = { apply: true, accept: [] };

let home = "";
let running = "";

beforeEach(async () => {
    home = await mkdtemp(join(tmpdir(), "update-install-"));
    running = await writeCopy(home, "2.7.0");
    await writeCopy(home, "2.8.0");
});

afterEach(async () => {
    await rm(home, { recursive: true, force: true });
});

function dependencies(claude: ReturnType<typeof fakeClaude>) {
    return { claude: claude.exec, copyDir: running, state: join(home, "state") };
}

describe("Installing the latest version", () => {
    it("New release", async () => {
        const claude = fakeClaude(await applyAnswers(home, "2.7.0", "2.8.0"));

        const check = await checkForUpdate(dependencies(claude), APPLY);

        expect(claude.calls).toEqual([LIST, MARKETPLACE_UPDATE, PLUGIN_UPDATE, LIST]);
        expect(check.outcome).toBe("installed");
        expect(check.installed).toEqual({ version: "2.8.0", directory: copyPath(home, "2.8.0") });
    });

    it("Already the latest", async () => {
        const claude = fakeClaude(await applyAnswers(home, "2.7.0", "2.7.0"));

        const check = await checkForUpdate(dependencies(claude), APPLY);

        expect(claude.calls).toEqual([LIST, MARKETPLACE_UPDATE, PLUGIN_UPDATE, LIST]);
        expect(check.outcome).toBe("current");
        expect(check.installed).toEqual({ version: "2.7.0", directory: running });
    });

    it("Declared command", async () => {
        const answers = await applyAnswers(home, "2.7.0", "2.8.0");
        const declared = updateLine("failed", { shownCommand: "bun install" });
        answers[PLUGIN_UPDATE] = {
            ok: false,
            error: "claude failed: exit 1",
            exit: { code: 1, stdout: `${declared}\n` },
        };
        const claude = fakeClaude(answers);

        const check = await checkForUpdate(dependencies(claude), APPLY);

        expect(claude.calls).toEqual([LIST, MARKETPLACE_UPDATE, PLUGIN_UPDATE]);
        expect(check.outcome).toBe("failed");
        expect(check.line).toBe(
            "update check failed: plugin update: the marketplace declares a command, which the check does not accept",
        );
        expect(check.root).toBe(running);
    });

    it("quotes the message of an update that fails", async () => {
        const answers = await applyAnswers(home, "2.7.0", "2.8.0");
        answers[PLUGIN_UPDATE] = stdout(
            updateLine("failed", { message: "Plugin not found\nin marketplace" }),
        );
        const claude = fakeClaude(answers);

        const check = await checkForUpdate(dependencies(claude), APPLY);

        expect(check.line).toBe(
            "update check failed: plugin update: Plugin not found in marketplace",
        );
    });
});

describe("An install without the time for it", () => {
    it("runs no plugin update when too little time is left before the deadline", async () => {
        const claude = fakeClaude(await applyAnswers(home, "2.7.0", "2.8.0"));

        const check = await checkForUpdate(
            { ...dependencies(claude), timeToInstall: () => false },
            APPLY,
        );

        expect(claude.calls).toEqual([LIST, MARKETPLACE_UPDATE]);
        expect(check.outcome).toBe("failed");
        expect(check.line).toBe(
            "update check failed: plugin update: not run: too little time left before the check's deadline",
        );
        expect(check.root).toBe(running);
    });
});

describe("A check without apply", () => {
    it("Dry check", async () => {
        await writeMarketplace(home, "2.8.0");
        const claude = fakeClaude(await dryAnswers(home, "2.7.0"));

        const check = await checkForUpdate(dependencies(claude), { apply: false, accept: [] });

        expect(claude.calls).toEqual([LIST, MARKETPLACE_UPDATE, MARKETPLACE_LIST]);
        expect(check.outcome).toBe("available");
        expect(check.line).toBe("update available: 2.7.0 → 2.8.0");
        expect(check.offered).toBe("2.8.0");
        expect(check.installed).toEqual({ version: "2.7.0", directory: running });
    });

    it("fails when the manifest cannot be read", async () => {
        const claude = fakeClaude(await dryAnswers(home, "2.7.0"));

        const check = await checkForUpdate(dependencies(claude), { apply: false, accept: [] });

        expect(check.outcome).toBe("failed");
        expect(check.line).toMatch(
            /^update check failed: marketplace manifest: .*marketplace\.json: /,
        );
    });

    it("fails when the manifest has no entry for the plugin", async () => {
        await writeMarketplace(home, "2.8.0");
        const manifest = join(
            home,
            "marketplaces",
            "daily-agentic-task-force",
            ".claude-plugin",
            "marketplace.json",
        );
        await writeFile(
            manifest,
            JSON.stringify({ plugins: [{ name: "other", version: "1.0.0" }] }),
        );
        const claude = fakeClaude(await dryAnswers(home, "2.7.0"));

        const check = await checkForUpdate(dependencies(claude), { apply: false, accept: [] });

        expect(check.outcome).toBe("failed");
        expect(check.line).toBe(
            `update check failed: marketplace manifest: ${manifest}: $.plugins has no entry named autonomous`,
        );
    });

    it("fails when the marketplace is not listed", async () => {
        const answers = await dryAnswers(home, "2.7.0");
        answers[MARKETPLACE_LIST] = stdout(
            JSON.stringify([{ name: "beads-marketplace", installLocation: home }]),
        );
        const claude = fakeClaude(answers);

        const check = await checkForUpdate(dependencies(claude), { apply: false, accept: [] });

        expect(check.outcome).toBe("failed");
        expect(check.line).toBe(
            "update check failed: marketplace list: no marketplace named daily-agentic-task-force",
        );
    });
});

describe("A failed check", () => {
    it("No network", async () => {
        const answers = await applyAnswers(home, "2.7.0", "2.8.0");
        const refused = JSON.stringify({
            command: "marketplace-update",
            outcome: "failed",
            marketplace: "daily-agentic-task-force",
            message:
                "Refreshing marketplace cache (timeout: 120s)…\nFailed to refresh: getaddrinfo ENOTFOUND github.com",
        });
        answers[MARKETPLACE_UPDATE] = {
            ok: false,
            error: "claude failed: exit 1",
            exit: { code: 1, stdout: refused },
        };
        const claude = fakeClaude(answers);

        const check = await checkForUpdate(dependencies(claude), APPLY);

        expect(claude.calls).toEqual([LIST, MARKETPLACE_UPDATE]);
        expect(check.outcome).toBe("failed");
        expect(check.line).toBe(
            "update check failed: marketplace update: Refreshing marketplace cache (timeout: 120s)… Failed to refresh: getaddrinfo ENOTFOUND github.com",
        );
        expect(check.root).toBe(running);
        expect(check.installed).toEqual({ version: "2.7.0", directory: running });
    });

    it("reports a timeout", async () => {
        const answers = await applyAnswers(home, "2.7.0", "2.8.0");
        answers[PLUGIN_UPDATE] = { ok: false, error: "claude timed out after 120 s" };
        const claude = fakeClaude(answers);

        const check = await checkForUpdate(dependencies(claude), APPLY);

        expect(check.line).toBe("update check failed: plugin update: claude timed out after 120 s");
    });

    it("reports no user-scope install after the update", async () => {
        const answers = await applyAnswers(home, "2.7.0", "2.8.0");
        const [before] = answers[LIST] as ExecResult[];
        answers[LIST] = [before!, stdout("[]")];
        const claude = fakeClaude(answers);

        const check = await checkForUpdate(dependencies(claude), APPLY);

        expect(claude.calls).toEqual([LIST, MARKETPLACE_UPDATE, PLUGIN_UPDATE, LIST]);
        expect(check.outcome).toBe("failed");
        expect(check.line).toBe(
            "update check failed: plugin list: no user-scope install after the update",
        );
    });

    it("keeps the exit's error when a failed exit claims ok", async () => {
        const answers = await applyAnswers(home, "2.7.0", "2.8.0");
        answers[MARKETPLACE_UPDATE] = {
            ok: false,
            error: "claude failed: exit 1",
            exit: { code: 1, stdout: '{"outcome":"ok"}\n' },
        };
        const claude = fakeClaude(answers);

        const check = await checkForUpdate(dependencies(claude), APPLY);

        expect(claude.calls).toEqual([LIST, MARKETPLACE_UPDATE]);
        expect(check.outcome).toBe("failed");
        expect(check.line).toBe("update check failed: marketplace update: claude failed: exit 1");
    });

    it("reports a last line that is not JSON", async () => {
        const answers = await applyAnswers(home, "2.7.0", "2.8.0");
        answers[MARKETPLACE_UPDATE] = stdout(
            "Refreshing marketplace cache…\nSuccessfully updated\n",
        );
        const claude = fakeClaude(answers);

        const check = await checkForUpdate(dependencies(claude), APPLY);

        expect(claude.calls).toEqual([LIST, MARKETPLACE_UPDATE]);
        expect(check.outcome).toBe("failed");
        expect(check.line).toMatch(/^update check failed: marketplace update: .*JSON/);
    });

    it("reports a list whose install fails validation", async () => {
        const entries = JSON.parse(await pluginList(home, "2.7.0")) as Record<string, unknown>[];
        const damaged = entries.map((entry, index) =>
            index === 0 ? { ...entry, installPath: 7 } : entry,
        );
        const claude = fakeClaude({ [LIST]: stdout(JSON.stringify(damaged)) });

        const check = await checkForUpdate(dependencies(claude), APPLY);

        expect(claude.calls).toEqual([LIST]);
        expect(check.line).toBe(
            "update check failed: plugin list: $[0].installPath must be a string",
        );
        expect(check.installed).toBeNull();
    });

    it("reads past a built-in plugin listed without a path", async () => {
        const entries = JSON.parse(await pluginList(home, "2.7.0")) as Record<string, unknown>[];
        expect(entries.some((entry) => entry.installPath === undefined)).toBe(true);
        const claude = fakeClaude(await applyAnswers(home, "2.7.0", "2.7.0"));

        const check = await checkForUpdate(dependencies(claude), APPLY);

        expect(check.outcome).toBe("current");
    });

    it("reports a list entry with no id", async () => {
        const entries = JSON.parse(await pluginList(home, "2.7.0")) as Record<string, unknown>[];
        const claude = fakeClaude({
            [LIST]: stdout(JSON.stringify([...entries, { scope: "user" }])),
        });

        const check = await checkForUpdate(dependencies(claude), APPLY);

        expect(check.line).toBe(
            `update check failed: plugin list: $[${entries.length}].id must be a string`,
        );
    });

    it("reports a list that is not an array", async () => {
        const claude = fakeClaude({ [LIST]: stdout('{"installed":[]}') });

        const check = await checkForUpdate(dependencies(claude), APPLY);

        expect(check.line).toBe("update check failed: plugin list: $ must be an array");
    });
});
