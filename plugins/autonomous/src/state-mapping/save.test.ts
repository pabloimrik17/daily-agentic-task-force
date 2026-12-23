import { chmodSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, expect, it, vi } from "vitest";

import { CONFIG_SCHEMA } from "../config.ts";
import { saveMapping } from "./save.ts";

const rename = vi.hoisted(() => ({ fails: false }));

vi.mock("node:fs", async (importOriginal) => {
    const actual = await importOriginal<typeof import("node:fs")>();
    return {
        ...actual,
        renameSync: (...args: Parameters<typeof actual.renameSync>) => {
            if (rename.fails) {
                throw new Error("rename refused");
            }
            actual.renameSync(...args);
        },
    };
});

const CONFIG = `${JSON.stringify(
    {
        schema: CONFIG_SCHEMA,
        sources: {
            linear: { enabled: true },
            beads: { enabled: false, directory: "~/repo" },
            github: { enabled: false, repos: [] },
        },
        judgement: {
            model: "claude-sonnet-5",
            effort: "medium",
            threshold: 0.95,
            cap: 25,
            batch: 20,
        },
        selection: { model: "sonnet", effort: "high" },
    },
    null,
    4,
)}\n`;

const dir = mkdtempSync(join(tmpdir(), "autonomous-save-"));
afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
});

it("fails a save whose rename throws and leaves the file and no temporary file", () => {
    const path = join(dir, "config.json");
    const before = CONFIG;
    writeFileSync(path, before);
    rename.fails = true;
    const saved = saveMapping(
        path,
        { source: "linear", scope: "DOT" },
        { implement: "Doing" },
        dir,
    );
    rename.fails = false;
    expect(saved).toEqual({ ok: false, error: `${path}: rename refused` });
    expect(readFileSync(path, "utf8")).toBe(before);
    expect(readdirSync(dir)).toEqual(["config.json"]);
});

it.skipIf(process.getuid?.() === 0)(
    "fails a save of a read-only file and leaves it and the directory as they were",
    () => {
        const readOnly = mkdtempSync(join(dir, "read-only-"));
        const path = join(readOnly, "config.json");
        const before = CONFIG;
        writeFileSync(path, before, { mode: 0o400 });
        const saved = saveMapping(
            path,
            { source: "linear", scope: "DOT" },
            { implement: "Doing" },
            readOnly,
        );
        expect(saved).toEqual({
            ok: false,
            error: expect.stringContaining(`${path}: EACCES`) as string,
        });
        expect(readFileSync(path, "utf8")).toBe(before);
        expect(readdirSync(readOnly)).toEqual(["config.json"]);
        chmodSync(path, 0o600);
    },
);
