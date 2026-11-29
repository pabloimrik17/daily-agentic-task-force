import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { checkForUpdate } from "./check.ts";
import { isInstalledCopy, readOrphanedAt } from "./copy.ts";
import {
    applyAnswers,
    copyPath,
    fakeClaude,
    fixture,
    LIST,
    stdout,
    writeCopy,
} from "./fixtures/fake-cache.ts";

const APPLY = { apply: true, accept: [] };

describe("Only an installed copy is updated", () => {
    let home = "";

    beforeEach(async () => {
        home = await mkdtemp(join(tmpdir(), "update-copy-"));
    });

    afterEach(async () => {
        await rm(home, { recursive: true, force: true });
    });

    it("Plugin loaded from a directory", async () => {
        await writeCopy(home, "2.7.0");
        const worktree = join(home, "worktree", "plugins", "autonomous");
        await mkdir(join(worktree, ".claude-plugin"), { recursive: true });
        await writeFile(join(worktree, ".claude-plugin", "plugin.json"), '{"version":"2.8.0"}');
        const claude = fakeClaude({ [LIST]: stdout(await fixture("plugin-list.json", home)) });

        const check = await checkForUpdate(
            { claude: claude.exec, copyDir: worktree, state: home },
            APPLY,
        );

        expect(claude.calls).toEqual([LIST]);
        expect(check.outcome).toBe("skipped");
        expect(check.line).toBe(`update check skipped: not an installed copy (${worktree})`);
        expect(check.root).toBe(worktree);
    });

    it("Copy of a replaced version", async () => {
        const running = await writeCopy(home, "2.7.0");
        await writeCopy(home, "2.8.0");
        const claude = fakeClaude(await applyAnswers(home, "2.8.0", "2.8.0"));

        const check = await checkForUpdate(
            { claude: claude.exec, copyDir: running, state: home },
            APPLY,
        );

        expect(isInstalledCopy(running, copyPath(home, "2.8.0"))).toBe(true);
        expect(check.outcome).toBe("installed");
        expect(check.root).toBe(copyPath(home, "2.8.0"));
    });

    it("Project-scope install only", async () => {
        const running = await writeCopy(home, "2.7.0");
        const entries = JSON.parse(await fixture("plugin-list.json", home)) as { scope: string }[];
        const projectOnly = entries.map((entry) => ({ ...entry, scope: "project" }));
        const claude = fakeClaude({ [LIST]: stdout(JSON.stringify(projectOnly)) });

        const check = await checkForUpdate(
            { claude: claude.exec, copyDir: running, state: home },
            APPLY,
        );

        expect(claude.calls).toEqual([LIST]);
        expect(check.outcome).toBe("skipped");
        expect(check.line).toBe("update check skipped: no user-scope install");
    });
});

describe("Comparing versions", () => {
    let home = "";

    beforeEach(async () => {
        home = await mkdtemp(join(tmpdir(), "update-copy-"));
    });

    afterEach(async () => {
        await rm(home, { recursive: true, force: true });
    });

    it("Lower version installed", async () => {
        const running = await writeCopy(home, "2.8.0");
        await writeCopy(home, "2.7.1");
        const claude = fakeClaude(await applyAnswers(home, "2.7.1", "2.7.1"));

        const check = await checkForUpdate(
            { claude: claude.exec, copyDir: running, state: home },
            APPLY,
        );

        expect(check.outcome).toBe("installed");
        expect(check.installed).toEqual({ version: "2.7.1", directory: copyPath(home, "2.7.1") });
    });

    it("Same version", async () => {
        const running = await writeCopy(home, "2.8.0");
        const claude = fakeClaude(await applyAnswers(home, "2.8.0", "2.8.0"));

        const check = await checkForUpdate(
            { claude: claude.exec, copyDir: running, state: home },
            APPLY,
        );

        expect(check.outcome).toBe("current");
        expect(check.line).toBe("autonomous 2.8.0 is current");
        expect(check.root).toBe(running);
    });
});

describe("readOrphanedAt", () => {
    let copy = "";

    beforeEach(async () => {
        copy = await mkdtemp(join(tmpdir(), "update-orphaned-"));
    });

    afterEach(async () => {
        await rm(copy, { recursive: true, force: true });
    });

    it("reads the mark as milliseconds since the epoch", async () => {
        await writeFile(join(copy, ".orphaned_at"), "1795000000000\n");

        expect(await readOrphanedAt(copy)).toEqual(new Date(1_795_000_000_000));
    });

    it("is null when the mark is missing", async () => {
        expect(await readOrphanedAt(copy)).toBeNull();
    });

    it.each(["", "0", "-5", "1.5", "soon", "1e12"])(
        "is null for %j, not a positive integer",
        async (text) => {
            await writeFile(join(copy, ".orphaned_at"), text);

            expect(await readOrphanedAt(copy)).toBeNull();
        },
    );
});
