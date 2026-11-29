import { mkdir, mkdtemp, realpath, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { checkForUpdate } from "./check.ts";
import { isInstalledCopy } from "./copy.ts";
import { applyAnswers, copyPath, fakeClaude, writeCopy } from "./fixtures/fake-cache.ts";

// Claude Code records installPath under the configured ~/.claude as written; the runner's own
// directory comes from import.meta.url, which Bun reports with symlinks resolved.
let base = "";
let real = "";
let linked = "";

beforeEach(async () => {
    base = await realpath(await mkdtemp(join(tmpdir(), "update-copy-symlink-")));
    real = join(base, "dotfiles", "plugins");
    linked = join(base, "dot-claude-plugins");
    await mkdir(real, { recursive: true });
    await symlink(real, linked);
    await writeCopy(real, "2.7.0");
    await writeCopy(real, "2.8.0");
});

afterEach(async () => {
    await rm(base, { recursive: true, force: true });
});

describe("An installed copy reached through a symlink", () => {
    it("counts as installed when its plugin path goes through a symlink", () => {
        expect(isInstalledCopy(copyPath(real, "2.7.0"), copyPath(linked, "2.7.0"))).toBe(true);
    });

    it("installs the update instead of skipping the check", async () => {
        const claude = fakeClaude(await applyAnswers(linked, "2.7.0", "2.8.0"));

        const check = await checkForUpdate(
            { claude: claude.exec, copyDir: copyPath(real, "2.7.0"), state: join(base, "state") },
            { apply: true, accept: [] },
        );

        expect(check.line).not.toMatch(/not an installed copy/);
        expect(check.outcome).toBe("installed");
    });
});
