import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { gitSync, isolatedGit } from "./test-fixtures.ts";

describe("the isolated git environment", () => {
    it("keeps git's background auto-maintenance and auto-gc off in a repository it creates", async () => {
        const repository = mkdtempSync(join(tmpdir(), "autonomous-fixture-git-"));
        try {
            gitSync(["init", "-q", "-b", "main", repository]);
            gitSync(["-C", repository, "commit", "-q", "--allow-empty", "-m", "first"]);

            const read = async (key: string) =>
                isolatedGit(["-C", repository, "config", "--get", key]);
            expect(await read("maintenance.auto")).toMatchObject({ ok: true, stdout: "false\n" });
            expect(await read("gc.auto")).toMatchObject({ ok: true, stdout: "0\n" });
        } finally {
            rmSync(repository, { recursive: true, force: true });
        }
    });
});
