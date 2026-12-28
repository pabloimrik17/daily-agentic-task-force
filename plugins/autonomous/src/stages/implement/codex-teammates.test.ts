import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import type { TeammatesConfig } from "../../config.ts";
import { limits, provider, weekly } from "../../quota-gate/test-fixtures.ts";
import { ADVICE_EFFORTS, ADVICE_MODELS } from "../../sessions/advice.ts";
import type { TeammatesIo } from "../stage.ts";
import { TEAMMATES_CONTEXT_KEY, type Teammates } from "../teammates.ts";
import { stageEnv } from "../test-fixtures.ts";
import { codexTeammatesCheck, localTeammatesIo, TEAMMATES_REASON_KEY } from "./codex-teammates.ts";
import {
    authFile,
    CLAUDE_CATALOGUE,
    CODEX_DIR,
    codexAccount,
    FAKE_HOME,
    modelsCache,
    teammatesEnv,
    type TeammatesSetup,
} from "./teammates-fixtures.ts";

const MARKER = "MARKER-teammates-5d1e";
const MODELS = `${CODEX_DIR}/models_cache.json`;
const AUTH = `${CODEX_DIR}/auth.json`;
const FALLBACK = ADVICE_MODELS.map((model) => ({ model, efforts: [...ADVICE_EFFORTS] }));
const TWO_ROWS = [
    { model: "gpt-a", efforts: ["low", "high"] },
    { model: "gpt-b", efforts: ["low", "high"] },
];

function everything(overrides: TeammatesSetup = {}): TeammatesSetup {
    return {
        openusage: limits({ "codex@0a0b0c0d": codexAccount("Business Premium", 2) }),
        ...overrides,
        files: { [MODELS]: modelsCache("gpt-a", "gpt-b"), ...overrides.files },
    };
}

async function detect(setup: TeammatesSetup, codex: Partial<TeammatesConfig["codex"]> = {}) {
    const calls: string[] = [];
    const teammates = teammatesEnv(setup, calls, codex);
    const result = await codexTeammatesCheck(stageEnv({ home: FAKE_HOME, teammates }), {});
    if (!result.ok) throw new Error(result.error);
    const value = result.value;
    const found = JSON.parse(value[TEAMMATES_CONTEXT_KEY] ?? "null") as Teammates;
    expect(value[TEAMMATES_REASON_KEY]).toBe(found.codex.reason);
    return { found, reason: found.codex.reason, calls, value };
}

const codexReads = (calls: readonly string[]) =>
    calls.filter((call) => !call.includes(CLAUDE_CATALOGUE));

describe("Codex availability for teammates", () => {
    it("Everything present: offered, with the two listed models", async () => {
        const { found, calls } = await detect(everything());

        expect(found).toEqual({
            codex: { offered: true, reason: "offered: a paid plan from OpenUsage" },
            catalogue: { claude: FALLBACK, codex: TWO_ROWS },
        });
        expect(calls).toContain("executable /fake-bin/codex");
        expect(calls).toContain("openusage codex");
        expect(calls).not.toContain(`read ${AUTH}`);
    });

    it("Switched off: not offered naming the setting, and nothing of Codex is read", async () => {
        const { found, calls } = await detect(everything(), { mode: "off" });

        expect(found.codex).toEqual({
            offered: false,
            reason: "not offered: teammates.codex.mode is off",
        });
        expect(found.catalogue).toEqual({ claude: FALLBACK, codex: [] });
        expect(codexReads(calls)).toEqual([]);
    });

    it("Codex not detected: not offered naming the binary, before OpenUsage or any Codex file", async () => {
        const { found, calls } = await detect(everything({ executables: [] }));

        expect(found.codex.reason).toBe("not offered: the codex binary is not on PATH");
        expect(codexReads(calls)).toEqual([
            "executable /elsewhere/codex",
            "executable /fake-bin/codex",
        ]);
    });

    it("Free plan: not offered, naming the free plan, whatever its case", async () => {
        const openusage = limits({ "codex@0a0b0c0d": codexAccount("FREE", 2) });

        const { found, calls } = await detect(everything({ openusage }));

        expect(found.codex).toEqual({
            offered: false,
            reason: "not offered: the Codex plan is free",
        });
        expect(found.catalogue.codex).toEqual([]);
        expect(calls).not.toContain(`read ${MODELS}`);
    });

    it("an OpenUsage account with no plan is no paid plan, and the auth file is not read", async () => {
        const openusage = limits({ "codex@0a0b0c0d": codexAccount(undefined, 2) });

        const { reason, calls } = await detect(everything({ openusage }));

        expect(reason).toBe("not offered: no Codex plan was found in OpenUsage");
        expect(calls).not.toContain(`read ${AUTH}`);
    });
});

describe("The Codex plan from the auth file", () => {
    it("No Codex account in OpenUsage: the auth file's paid plan, with no quota rule", async () => {
        const openusage = limits({ "claude@1a2b3c4d": provider({ weekly: weekly(30) }) });
        const files = { [AUTH]: authFile("pro", MARKER) };

        const { found, calls } = await detect(everything({ openusage, files }), {
            minWeeklyRemainingPercent: 100,
        });

        expect(found.codex).toEqual({
            offered: true,
            reason: "offered: a paid plan from the auth file",
        });
        expect(calls).toContain(`read ${AUTH}`);
    });

    it("OpenUsage failing: falls back to the auth file, under CODEX_HOME", async () => {
        const home = "/other-codex";
        const files = {
            [`${home}/auth.json`]: authFile("plus", MARKER),
            [`${home}/models_cache.json`]: modelsCache("gpt-c"),
        };

        const { found, calls } = await detect({ files, env: { CODEX_HOME: home } });

        expect(calls).toContain("openusage codex");
        expect(found.codex.offered).toBe(true);
        expect(found.catalogue.codex).toEqual([{ model: "gpt-c", efforts: ["low", "high"] }]);
    });

    it("OpenUsage printing what does not parse: falls back to the auth file", async () => {
        const files = { [AUTH]: authFile("pro", MARKER) };
        const openusage = { schema: "openusage.limits.v1" };

        const { found, calls } = await detect(everything({ openusage, files }));

        expect(found.codex.reason).toBe("offered: a paid plan from the auth file");
        expect(calls).toContain(`read ${AUTH}`);
    });

    it("Plan unreadable: no plan found, naming only the step that failed", async () => {
        expect((await detect(everything({ openusage: undefined }))).reason).toBe(
            "not offered: no Codex plan was found (auth file missing)",
        );
        const apiKeyOnly = { [AUTH]: JSON.stringify({ OPENAI_API_KEY: MARKER }) };
        expect((await detect(everything({ openusage: undefined, files: apiKeyOnly }))).reason).toBe(
            "not offered: no Codex plan was found (no ID token)",
        );
    });

    it("a free plan in the auth file is not offered", async () => {
        const files = { [AUTH]: authFile("free", MARKER) };

        expect((await detect(everything({ openusage: undefined, files }))).reason).toBe(
            "not offered: the Codex plan is free",
        );
    });

    it("an empty plan claim in the auth file gives no plan, not the free plan", async () => {
        const files = { [AUTH]: authFile("", MARKER) };

        expect((await detect(everything({ openusage: undefined, files }))).reason).toMatch(
            /^not offered: no Codex plan was found/,
        );
    });

    it("No token leaks: the marker is in neither the context nor the reason", async () => {
        const files = { [AUTH]: authFile(`pro-${MARKER}`, MARKER) };

        const { value } = await detect(everything({ openusage: undefined, files }));

        expect(JSON.stringify(value)).not.toContain(MARKER);
    });
});

describe("Low weekly quota withholds Codex", () => {
    it("Quota low: 15% left under 20% is withheld, naming both shares", async () => {
        const openusage = limits({ "codex@0a0b0c0d": codexAccount("Pro", 85) });

        const { found, calls } = await detect(everything({ openusage }));

        expect(found.codex).toEqual({
            offered: false,
            reason: "not offered: 15% of the weekly Codex quota is left, under the configured 20%",
        });
        expect(calls).not.toContain(`read ${MODELS}`);
    });

    it("Exactly at the share: 20% left is offered", async () => {
        const openusage = limits({ "codex@0a0b0c0d": codexAccount("Pro", 80) });

        expect((await detect(everything({ openusage }))).found.codex.offered).toBe(true);
    });

    it("No weekly window: offered", async () => {
        const openusage = limits({ "codex@0a0b0c0d": codexAccount("Pro", null) });

        expect((await detect(everything({ openusage }))).found.codex.offered).toBe(true);
    });

    it("computes the share from limit and used when remaining is absent", async () => {
        const { remaining: _remaining, ...noRemaining } = weekly(81);
        const account = { ...codexAccount("Pro", null), resources: { weekly: noRemaining } };

        const { reason } = await detect(everything({ openusage: limits({ codex: account }) }));

        expect(reason).toBe(
            "not offered: 19% of the weekly Codex quota is left, under the configured 20%",
        );
    });

    it("limit 100, used 79.9, no remaining, minimum 20.1: offered", async () => {
        const { remaining: _remaining, ...noRemaining } = weekly(79.9);
        const account = { ...codexAccount("Pro", null), resources: { weekly: noRemaining } };

        const { found } = await detect(everything({ openusage: limits({ codex: account }) }), {
            minWeeklyRemainingPercent: 20.1,
        });

        expect(found.codex).toEqual({
            offered: true,
            reason: "offered: a paid plan from OpenUsage",
        });
    });

    it("a share under the minimum in its tenth decimal is withheld", async () => {
        const window = { ...weekly(80), remaining: 19.9999999999 };
        const account = { ...codexAccount("Pro", null), resources: { weekly: window } };

        const { found } = await detect(everything({ openusage: limits({ codex: account }) }));

        expect(found.codex.offered).toBe(false);
    });

    describe("a weekly window with a field missing", () => {
        const OFFERED = "offered: a paid plan from OpenUsage";
        const LOW = "not offered: 5% of the weekly Codex quota is left, under the configured 20%";
        const nearlyUsedUp = weekly(95);
        const withWindow = (window: Record<string, unknown>) =>
            everything({
                openusage: limits({
                    "codex@0a0b0c0d": {
                        ...codexAccount("Pro", null),
                        resources: { weekly: window },
                    },
                }),
            });

        it("in percent with no limit: the limit is 100", async () => {
            const { limit: _limit, ...window } = nearlyUsedUp;
            const { remaining: _remaining, ...usedOnly } = window;

            expect((await detect(withWindow(window))).reason).toBe(LOW);
            expect((await detect(withWindow(usedOnly))).reason).toBe(LOW);
        });

        it("in a unit other than percent with no limit: offered", async () => {
            const { limit: _limit, ...rest } = nearlyUsedUp;

            expect((await detect(withWindow({ ...rest, unit: "requests" }))).reason).toBe(OFFERED);
        });

        it("with a limit of 0: offered", async () => {
            const window = { ...nearlyUsedUp, limit: 0 };

            expect((await detect(withWindow(window))).reason).toBe(OFFERED);
        });

        it("in a unit other than percent and without remaining: the share comes from used", async () => {
            const { remaining: _remaining, ...rest } = nearlyUsedUp;
            const window = { ...rest, unit: "tokens", limit: 1000, used: 950 };

            expect((await detect(withWindow(window))).reason).toBe(LOW);
        });

        it("with neither remaining nor used: offered", async () => {
            const { remaining: _remaining, used: _used, ...window } = nearlyUsedUp;

            expect((await detect(withWindow(window))).reason).toBe(OFFERED);
        });

        it("in a unit other than percent but with remaining: the share comes from remaining", async () => {
            const window = { ...nearlyUsedUp, unit: "requests", limit: 200, remaining: 20 };

            expect((await detect(withWindow(window))).reason).toBe(
                "not offered: 10% of the weekly Codex quota is left, under the configured 20%",
            );
        });
    });

    it("Two accounts: offered when one, even stale, is paid with enough quota", async () => {
        const openusage = limits({
            "codex@0a0b0c0d": codexAccount("free", 2),
            "codex@1a1b1c1d": codexAccount("Pro", 90),
            "codex@2a2b2c2d": codexAccount("Business", 50, true),
        });

        expect((await detect(everything({ openusage }))).found.codex.offered).toBe(true);
    });

    it("Free account with quota, paid account under the share: withheld", async () => {
        const openusage = limits({
            "codex@0a0b0c0d": codexAccount("free", 2),
            "codex@1a1b1c1d": codexAccount("Pro", 85),
        });

        expect((await detect(everything({ openusage }))).found.codex).toEqual({
            offered: false,
            reason: "not offered: 15% of the weekly Codex quota is left, under the configured 20%",
        });
    });

    it("Several paid accounts under the share: withheld, naming the best, rounded down", async () => {
        const openusage = limits({
            "codex@0a0b0c0d": codexAccount("Pro", 95),
            "codex@1a1b1c1d": codexAccount("Business", 88.22),
            "codex@2a2b2c2d": codexAccount("Plus", 90),
        });

        expect((await detect(everything({ openusage }))).found.codex).toEqual({
            offered: false,
            reason: "not offered: 11.7% of the weekly Codex quota is left, under the configured 20%",
        });
    });
});

describe("The model catalogue in the detection", () => {
    it("Model cache unreadable: not offered, naming the model cache", async () => {
        expect((await detect(everything({ files: { [MODELS]: "{" } }))).reason).toBe(
            "not offered: Codex models cache unreadable",
        );
        const { found } = await detect({
            openusage: limits({ "codex@0a0b0c0d": codexAccount("Pro", 2) }),
        });
        expect(found.codex.reason).toBe("not offered: Codex models cache missing");
        expect(found.catalogue.codex).toEqual([]);
    });

    it("reads the Claude rows whatever the outcome, from the -cc.json files only", async () => {
        const catalogue = JSON.stringify({
            fetchedAt: 1,
            catalog: {
                config: {
                    models: [
                        { section: "main", runtime: { family: "opus", effort_levels: ["max"] } },
                    ],
                },
            },
        });
        const setup = everything({
            executables: [],
            directories: { [CLAUDE_CATALOGUE]: ["a-cc.json", "a-cc.badges.json"] },
            files: { [`${CLAUDE_CATALOGUE}/a-cc.json`]: catalogue },
        });

        const { found, calls } = await detect(setup);

        expect(found.catalogue.claude).toEqual([{ model: "opus", efforts: ["max"] }]);
        expect(calls).not.toContain(`read ${CLAUDE_CATALOGUE}/a-cc.badges.json`);
    });

    it("never fails: a read that throws is not offered, with the Claude fallback", async () => {
        const calls: string[] = [];
        const teammates = teammatesEnv(everything(), calls);
        const throwing: TeammatesIo = {
            ...teammates.io,
            readFile: async () => Promise.reject(new Error(MARKER)),
            listDirectory: async () => Promise.reject(new Error(MARKER)),
        };
        const env = stageEnv({ home: FAKE_HOME, teammates: { ...teammates, io: throwing } });

        const result = await codexTeammatesCheck(env, {});

        expect(result.ok).toBe(true);
        expect(JSON.stringify(result)).not.toContain(MARKER);
        expect(result.ok && result.value[TEAMMATES_REASON_KEY]).toBe(
            "not offered: detection failed",
        );
        const found = JSON.parse(
            (result.ok && result.value[TEAMMATES_CONTEXT_KEY]) || "null",
        ) as Teammates;
        expect(found.catalogue.claude).toEqual(FALLBACK);
    });

    it("without the teammates environment, records that the detection is not configured", async () => {
        const result = await codexTeammatesCheck(stageEnv({ home: FAKE_HOME }), {});

        expect(result).toEqual({
            ok: true,
            value: {
                [TEAMMATES_CONTEXT_KEY]: JSON.stringify({
                    codex: { offered: false, reason: "not offered: detection not configured" },
                    catalogue: { claude: FALLBACK, codex: [] },
                }),
                [TEAMMATES_REASON_KEY]: "not offered: detection not configured",
            },
        });
    });
});

describe("The detection's reads on this machine", () => {
    let made: string | undefined;

    afterEach(async () => {
        if (made !== undefined) await rm(made, { recursive: true, force: true });
        made = undefined;
    });

    it.each([":/fake-bin", "/fake-bin:", "/fake-bin::/elsewhere"])(
        "reads an empty component of PATH %j as the current directory",
        async (path) => {
            const { found } = await detect(
                everything({ executables: ["codex"], env: { PATH: path } }),
            );

            expect(found.codex.reason).not.toBe("not offered: the codex binary is not on PATH");
        },
    );

    it("does not look in the current directory when PATH is unset", async () => {
        const { found, calls } = await detect(
            everything({ executables: ["codex"], env: { PATH: undefined } }),
        );

        expect(found.codex.reason).toBe("not offered: the codex binary is not on PATH");
        expect(codexReads(calls)).toEqual([]);
    });

    it("counts an executable file as on PATH, and neither a plain file nor a directory", async () => {
        made = mkdtempSync(join(tmpdir(), "codex-teammates-"));
        const io = localTeammatesIo(async () => Promise.resolve({ ok: true, stdout: "" }), {});
        for (const [name, mode] of [
            ["runs", 0o755],
            ["plain", 0o644],
        ] as const) {
            mkdirSync(join(made, name));
            writeFileSync(join(made, name, "codex"), "", { mode });
        }
        mkdirSync(join(made, "folder", "codex"), { recursive: true });

        expect(await io.isExecutable(join(made, "runs", "codex"))).toBe(true);
        expect(await io.isExecutable(join(made, "plain", "codex"))).toBe(false);
        expect(await io.isExecutable(join(made, "folder", "codex"))).toBe(false);
        expect(await io.isExecutable(join(made, "missing", "codex"))).toBe(false);
        expect(await io.readFile(join(made, "missing.json"))).toBeUndefined();
        expect(await io.listDirectory(join(made, "missing"))).toBeUndefined();
    });
});
