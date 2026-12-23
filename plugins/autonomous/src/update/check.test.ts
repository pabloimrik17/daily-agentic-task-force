import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { checkForUpdate, offCheck, skippedCheck } from "./check.ts";
import {
    applyAnswers,
    copyPath,
    dryAnswers,
    fakeClaude,
    LIST,
    pluginList,
    stdout,
    writeCopy,
    writeMarketplace,
} from "./fixtures/fake-cache.ts";
import { ACCEPTED_FILE } from "./holds.ts";
import { renderUpdateJson, renderUpdateText } from "./report.ts";
import { UPDATE_SCHEMA, type UpdateCheckOptions, type UpdateHold } from "./types.ts";

const APPLY: UpdateCheckOptions = { apply: true, accept: [] };
const QA: UpdateHold = { id: "qa-stage", reason: "the QA stage needs its labels created first" };

let home = "";
let state = "";
let running = "";

beforeEach(async () => {
    home = await mkdtemp(join(tmpdir(), "update-check-"));
    state = join(home, "state");
    running = await writeCopy(home, "2.7.0");
});

afterEach(async () => {
    await rm(home, { recursive: true, force: true });
});

async function applyCheck(to: string, options: UpdateCheckOptions = APPLY) {
    const claude = fakeClaude(await applyAnswers(home, "2.7.0", to));
    return checkForUpdate({ claude: claude.exec, copyDir: running, state }, options);
}

type ListEntry = Record<string, unknown>;

// The --apply answers from 2.7.0 to 2.7.0, with the plugin list changed by `change`.
async function listedAs(change: (entries: ListEntry[]) => ListEntry[]) {
    const entries = JSON.parse(await pluginList(home, "2.7.0")) as ListEntry[];
    const claude = fakeClaude({
        ...(await applyAnswers(home, "2.7.0", "2.7.0")),
        [LIST]: stdout(JSON.stringify(change(entries))),
    });
    return checkForUpdate({ claude: claude.exec, copyDir: running, state }, APPLY);
}

describe("outcomes and lines", () => {
    it("current: the version that runs is the installed one", async () => {
        const check = await applyCheck("2.7.0");

        expect(check.outcome).toBe("current");
        expect(check.line).toBe("autonomous 2.7.0 is current");
        expect(check.root).toBe(running);
        expect(check.question).toBeUndefined();
    });

    it("installed: another version is installed", async () => {
        await writeCopy(home, "2.8.0");

        const check = await applyCheck("2.8.0");

        expect(check.outcome).toBe("installed");
        expect(check.line).toBe(
            "autonomous 2.8.0 installed (this session runs 2.7.0) · /reload-plugins to load it here",
        );
        expect(check.root).toBe(copyPath(home, "2.8.0"));
    });

    it("current: the install lists another version for the directory that runs", async () => {
        const check = await listedAs((entries) =>
            entries.map((entry) =>
                entry.id === "autonomous@daily-agentic-task-force"
                    ? { ...entry, version: "unknown" }
                    : entry,
            ),
        );

        expect(check.outcome).toBe("current");
        expect(check.line).toBe("autonomous 2.7.0 is current");
        expect(check.root).toBe(running);
    });

    it("current: the install the running copy belongs to, another marketplace's listed first", async () => {
        const other: ListEntry = {
            id: "autonomous@market-b",
            version: "1.0.0",
            scope: "user",
            enabled: true,
            installPath: join(home, "cache", "market-b", "autonomous", "1.0.0"),
        };

        const check = await listedAs((entries) => [other, ...entries]);

        expect(check.outcome).toBe("current");
        expect(check.root).toBe(running);
    });

    it("available: without apply, the marketplace offers another version", async () => {
        await writeMarketplace(home, "2.8.0");
        const claude = fakeClaude(await dryAnswers(home, "2.7.0"));

        const check = await checkForUpdate(
            { claude: claude.exec, copyDir: running, state },
            { apply: false, accept: [] },
        );

        expect(check.outcome).toBe("available");
        expect(check.line).toBe("update available: 2.7.0 → 2.8.0");
        expect(check.root).toBe(running);
    });

    it("current: without apply, the marketplace offers the version that runs", async () => {
        await writeMarketplace(home, "2.7.0");
        const claude = fakeClaude(await dryAnswers(home, "2.7.0"));

        const check = await checkForUpdate(
            { claude: claude.exec, copyDir: running, state },
            { apply: false, accept: [] },
        );

        expect(check.outcome).toBe("current");
        expect(check.offered).toBe("2.7.0");
    });

    it("held: a pending hold of another installed version", async () => {
        await writeCopy(home, "2.8.0", [QA]);

        const check = await applyCheck("2.8.0");

        expect(check.outcome).toBe("held");
        expect(check.holds).toEqual([QA]);
        expect(check.line).toBe(`update 2.7.0 → 2.8.0 waits for you: ${QA.reason}`);
        expect(check.root).toBe(copyPath(home, "2.8.0"));
    });

    it("held: a pending hold of the version that runs", async () => {
        running = await writeCopy(home, "2.7.0", [QA]);

        const check = await applyCheck("2.7.0");

        expect(check.outcome).toBe("held");
        expect(check.line).toBe(`autonomous 2.7.0 waits for you: ${QA.reason}`);
        expect(check.root).toBe(running);
    });

    it("held: unreadable holds of the installed copy", async () => {
        await writeCopy(home, "2.8.0");
        await writeFile(join(copyPath(home, "2.8.0"), "update-holds.json"), "{ nope");

        const check = await applyCheck("2.8.0");

        expect(check.outcome).toBe("held");
        expect(check.holds.map((hold) => hold.id)).toEqual(["unreadable-holds"]);
    });

    it("skipped: the run lock was held", async () => {
        const check = await skippedCheck(running, "the run lock is held by pid 4242");

        expect(check).toEqual({
            schema: UPDATE_SCHEMA,
            outcome: "skipped",
            running: { version: "2.7.0", directory: running },
            installed: null,
            offered: null,
            holds: [],
            line: "update check skipped: the run lock is held by pid 4242",
            root: running,
        });
    });

    it("failed: the running copy's plugin.json cannot be read", async () => {
        const copyDir = join(home, "nowhere");
        const claude = fakeClaude({});

        const check = await checkForUpdate({ claude: claude.exec, copyDir, state }, APPLY);

        expect(claude.calls).toEqual([]);
        expect(check.outcome).toBe("failed");
        expect(check.running).toEqual({ version: null, directory: copyDir });
        expect(check.line).toMatch(/^update check failed: .*plugin\.json: /);
        expect(check.root).toBe(copyDir);
    });

    it("failed: an unexpected error never escapes", async () => {
        const check = await checkForUpdate(
            {
                claude: async () => Promise.reject(new Error("spawn exploded")),
                copyDir: running,
                state,
            },
            APPLY,
        );

        expect(check.outcome).toBe("failed");
        expect(check.line).toBe("update check failed: spawn exploded");
        expect(check.running.version).toBe("2.7.0");
    });

    it("off: no CLI runs", async () => {
        const check = await offCheck(running);

        expect(check.outcome).toBe("off");
        expect(check.line).toBe("update check off");
        expect(check.installed).toBeNull();
        expect(check.root).toBe(running);
    });
});

describe("The hold question", () => {
    it("Question of a held release", async () => {
        await writeCopy(home, "2.8.0", [QA]);

        const check = await applyCheck("2.8.0");

        expect(check.question?.id).toBe("update:2.8.0");
        expect(check.question?.header).toBe("Update");
        expect(check.question?.question).toContain("2.8.0");
        expect(check.question?.question).toContain(QA.reason);
        expect(check.question?.options.map((option) => [option.label, option.value])).toEqual([
            ["Use 2.8.0", "qa-stage"],
            ["Later", null],
        ]);
    });
});

describe("Accepting a hold", () => {
    it("Hold accepted", async () => {
        await writeCopy(home, "2.8.0", [QA]);

        const check = await applyCheck("2.8.0", { apply: true, accept: ["qa-stage"] });

        expect(check.outcome).toBe("installed");
        expect(check.holds).toEqual([]);
        expect(check.question).toBeUndefined();
        expect(JSON.parse(await readFile(join(state, ACCEPTED_FILE), "utf8"))).toEqual({
            accepted: ["qa-stage"],
        });
    });

    it("Hold accepted on this machine: a later check reports no hold", async () => {
        await writeCopy(home, "2.8.0", [QA]);
        await applyCheck("2.8.0", { apply: true, accept: ["qa-stage"] });

        const check = await applyCheck("2.8.0");

        expect(check.outcome).toBe("installed");
    });

    it("records nothing without apply", async () => {
        await writeCopy(home, "2.8.0", [QA]);
        await writeMarketplace(home, "2.8.0");
        const answers = await dryAnswers(home, "2.8.0");
        const claude = fakeClaude(answers);

        const check = await checkForUpdate(
            { claude: claude.exec, copyDir: running, state },
            { apply: false, accept: ["qa-stage"] },
        );

        expect(check.outcome).toBe("held");
        await expect(readFile(join(state, ACCEPTED_FILE), "utf8")).rejects.toThrow();
    });
});

describe("The update check report", () => {
    it("Report of an install", async () => {
        await writeCopy(home, "2.8.0");

        const check = await applyCheck("2.8.0");
        const document = JSON.parse(renderUpdateJson(check)) as typeof check;

        expect(document.schema).toBe("autonomous.update.v1");
        expect(document.outcome).toBe("installed");
        expect(document.running.version).toBe("2.7.0");
        expect(document.installed?.version).toBe("2.8.0");
        expect(renderUpdateJson(check)).toBe(JSON.stringify(check, null, 2));
    });

    it("renders the line, then root", async () => {
        await writeCopy(home, "2.8.0");

        const check = await applyCheck("2.8.0");

        expect(renderUpdateText(check)).toBe(
            `autonomous 2.8.0 installed (this session runs 2.7.0) · /reload-plugins to load it here\nroot: ${copyPath(home, "2.8.0")}`,
        );
    });
});
