// Finding T14 (tests-lens-4): a hold acceptance that cannot be written must not vanish without a
// word, and must not cost a settled check the installed copy it read.

import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { checkForUpdate } from "./check.ts";
import { applyAnswers, fakeClaude, LIST, writeCopy } from "./fixtures/fake-cache.ts";
import type { UpdateCheckOptions } from "./types.ts";

const QA = { id: "qa-stage", reason: "the QA stage needs a person to switch it on" };
const ACCEPT_QA: UpdateCheckOptions = { apply: true, accept: ["qa-stage"] };

let home = "";
let unwritableState = "";

beforeEach(async () => {
    home = await mkdtemp(join(tmpdir(), "update-accept-errors-"));
    // A file where the state directory should be: nothing can be recorded in it.
    unwritableState = join(home, "state");
    await writeFile(unwritableState, "not a directory");
});

afterEach(async () => {
    await rm(home, { recursive: true, force: true });
});

describe("an acceptance that cannot be recorded", () => {
    it("is named in the line of an unsettled check", async () => {
        const running = await writeCopy(home, "2.7.0", [QA]);
        const claude = fakeClaude({ [LIST]: { ok: false, error: "claude failed: offline" } });

        const check = await checkForUpdate(
            { claude: claude.exec, copyDir: running, state: unwritableState },
            ACCEPT_QA,
        );

        expect(check.outcome).toBe("failed");
        expect(check.holds).toEqual([QA]);
        expect(check.line).toMatch(/accept|record/i);
    });

    it("keeps the installed copy of a settled check and names the failure", async () => {
        const running = await writeCopy(home, "2.7.0");
        const installed = await writeCopy(home, "2.8.0", [QA]);
        const claude = fakeClaude(await applyAnswers(home, "2.7.0", "2.8.0"));

        const check = await checkForUpdate(
            { claude: claude.exec, copyDir: running, state: unwritableState },
            ACCEPT_QA,
        );

        expect(check.installed).toEqual({ version: "2.8.0", directory: installed });
        expect(check.line).toMatch(/accept|record/i);
    });
});
