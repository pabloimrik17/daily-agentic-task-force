// Fakes for the Codex teammates detection: every read is recorded and answered from the setup, so
// no test reads a real Codex file, Claude Code cache or OpenUsage.

import type { TeammatesConfig } from "../../config.ts";
import { provider, weekly } from "../../quota-gate/test-fixtures.ts";
import type { StageEnv, TeammatesIo } from "../stage.ts";

export const FAKE_HOME = "/fake-home";
export const CODEX_DIR = `${FAKE_HOME}/.codex`;
export const CLAUDE_CATALOGUE = `${FAKE_HOME}/.claude/cache/model-catalog`;
const BIN = "/fake-bin";

export interface TeammatesSetup {
    openusage?: unknown; // the document `openusage codex` prints; absent, it is not installed
    files?: Record<string, string>; // by absolute path
    directories?: Record<string, string[]>;
    executables?: string[]; // absolute paths
    env?: Record<string, string | undefined>;
}

function fakeTeammatesIo(setup: TeammatesSetup, calls: string[]): TeammatesIo {
    const { files = {}, directories = {}, executables = [`${BIN}/codex`] } = setup;
    return {
        openusage: (args) => {
            calls.push(`openusage ${args.join(" ")}`);
            return Promise.resolve(
                setup.openusage === undefined
                    ? { ok: false, error: "openusage CLI not found on PATH" }
                    : { ok: true, stdout: JSON.stringify(setup.openusage) },
            );
        },
        env: { PATH: `/elsewhere:${BIN}`, ...setup.env },
        readFile: (path) => {
            calls.push(`read ${path}`);
            return Promise.resolve(files[path]);
        },
        listDirectory: (path) => {
            calls.push(`list ${path}`);
            return Promise.resolve(directories[path]);
        },
        isExecutable: (path) => {
            calls.push(`executable ${path}`);
            return Promise.resolve(executables.includes(path));
        },
    };
}

export function teammatesEnv(
    setup: TeammatesSetup,
    calls: string[],
    codex: Partial<TeammatesConfig["codex"]> = {},
): NonNullable<StageEnv["teammates"]> {
    return {
        config: { codex: { mode: "auto", minWeeklyRemainingPercent: 20, ...codex } },
        io: fakeTeammatesIo(setup, calls),
    };
}

// An OpenUsage Codex account; `used` is the share of the weekly window used, `null` for none.
export function codexAccount(plan: string | undefined, used: number | null, stale = false) {
    return provider(used === null ? {} : { weekly: weekly(used) }, {
        displayName: "Codex",
        plan,
        stale,
    });
}

// `models_cache.json` with each slug listed, at low and high effort.
export function modelsCache(...slugs: string[]): string {
    return JSON.stringify({
        models: slugs.map((slug) => ({
            slug,
            visibility: "list",
            supported_reasoning_levels: [{ effort: "low" }, { effort: "high" }],
        })),
    });
}

function segment(value: unknown): string {
    return Buffer.from(JSON.stringify(value)).toString("base64url");
}

// An `auth.json` whose ID token carries `plan`, and whose every other field holds `marker`.
export function authFile(plan: string, marker: string): string {
    const payload = {
        sub: marker,
        email: `${marker}@example.invalid`,
        "https://api.openai.com/auth": { chatgpt_plan_type: plan, user_id: marker },
    };
    return JSON.stringify({
        OPENAI_API_KEY: marker,
        tokens: {
            id_token: `${segment({ alg: "none", kid: marker })}.${segment(payload)}.${marker}`,
            access_token: marker,
            refresh_token: marker,
            account_id: marker,
        },
        last_refresh: marker,
    });
}
