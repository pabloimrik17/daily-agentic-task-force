import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { checkForUpdate } from "./check.ts";
import {
    copyPath,
    fakeClaude,
    LIST,
    MARKETPLACE_UPDATE,
    pluginList,
    writeCopy,
} from "./fixtures/fake-cache.ts";
import type { UpdateCheckOptions } from "./types.ts";

// DOT-182 decision 13: if the install fails, the loop starts on the installed version with one
// line about the failure. A failed check that has read the user-scope install, and found there a
// version other than the one that runs, roots at the installed copy; otherwise at the running one.

const APPLY: UpdateCheckOptions = { apply: true, accept: [] };

let home = "";
let state = "";
let running = "";

beforeEach(async () => {
    home = await mkdtemp(join(tmpdir(), "update-failed-root-"));
    state = join(home, "state");
    running = await writeCopy(home, "2.7.0");
});

afterEach(async () => {
    await rm(home, { recursive: true, force: true });
});

async function failedRefresh(installed: string) {
    const claude = fakeClaude({
        [LIST]: { ok: true, stdout: await pluginList(home, installed) },
        [MARKETPLACE_UPDATE]: {
            ok: false,
            error: "claude failed: getaddrinfo ENOTFOUND github.com",
        },
    });
    const check = await checkForUpdate({ claude: claude.exec, copyDir: running, state }, APPLY);
    return { check, calls: claude.calls };
}

describe("The root of a failed check", () => {
    it("is the installed copy when the install holds another version", async () => {
        const installed = await writeCopy(home, "2.8.0");

        const { check, calls } = await failedRefresh("2.8.0");

        expect(calls).toEqual([LIST, MARKETPLACE_UPDATE]);
        expect(check.outcome).toBe("failed");
        expect(check.line).toMatch(/^update check failed: marketplace update: /);
        expect(check.installed).toEqual({ version: "2.8.0", directory: installed });
        expect(check.root).toBe(copyPath(home, "2.8.0"));
    });

    it("reports the holds of the installed copy, not of the running one", async () => {
        const qa = { id: "qa-stage", reason: "the QA stage needs its labels created first" };
        await writeCopy(home, "2.8.0", [qa]);

        const { check } = await failedRefresh("2.8.0");

        expect(check.outcome).toBe("failed");
        expect(check.root).toBe(copyPath(home, "2.8.0"));
        expect(check.holds).toEqual([qa]);
        expect(check.question?.id).toBe("update:2.8.0");
    });

    it("is the running copy when the install holds the version that runs", async () => {
        const { check } = await failedRefresh("2.7.0");

        expect(check.outcome).toBe("failed");
        expect(check.line).toMatch(/^update check failed: marketplace update: /);
        expect(check.root).toBe(running);
    });
});
