import { constants } from "node:fs";
import { access, readdir, readFile, stat } from "node:fs/promises";
import { delimiter, join } from "node:path";

import type { TeammatesConfig } from "../../config.ts";
import type { Exec } from "../../exec.ts";
import { readOpenUsage } from "../../quota-gate/openusage.ts";
import type { OpenUsageProvider } from "../../quota-gate/parse.ts";
import type { Check } from "../openspec-stage.ts";
import type { StageEnv, TeammatesIo } from "../stage.ts";
import { TEAMMATES_CONTEXT_KEY, type CatalogueRow, type Teammates } from "../teammates.ts";
import { codexHome, isFreePlan, isPaidPlan, planFromAuthFile } from "./codex-plan.ts";
import {
    CLAUDE_CATALOGUE_DIR,
    claudeRows,
    codexRowsFromModelsCache,
    isCatalogueFile,
} from "./model-catalogue.ts";

// Keep the reason in memory so callers can read it without parsing the catalogue.
export const TEAMMATES_REASON_KEY = "teammatesReason";

type Offer =
    | { offered: true; reason: string; rows: CatalogueRow[] }
    | { offered: false; reason: string };

// Reasons must omit file contents and raw errors, which can expose credentials.
const notOffered = (why: string): Offer => ({ offered: false, reason: `not offered: ${why}` });

type Plan = { ok: true; source: string } | { ok: false; why: string };

const FREE_PLAN: Plan = { ok: false, why: "the Codex plan is free" };
const UNKNOWN_PLAN: Plan = { ok: false, why: "the Codex plan is unknown, so it is not paid" };

async function isCodexOnPath(io: TeammatesIo): Promise<boolean> {
    const path = io.env["PATH"];
    const directories = path === undefined ? [] : path.split(delimiter).map((dir) => dir || ".");
    for (const directory of directories) {
        if (await io.isExecutable(join(directory, "codex"))) return true;
    }
    return false;
}

const isCodexKey = (key: string) => key === "codex" || key.startsWith("codex@");

async function openUsageAccounts(io: TeammatesIo): Promise<OpenUsageProvider[] | undefined> {
    const read = await readOpenUsage(io.openusage, "codex");
    if (!read.ok) return undefined;
    const accounts = Object.entries(read.limits.providers)
        .filter(([key]) => isCodexKey(key))
        .map(([, account]) => account);
    return accounts.length === 0 ? undefined : accounts;
}

function weeklyShareLeft({ resources }: OpenUsageProvider): number | undefined {
    const weekly = resources["weekly"];
    if (weekly === undefined) return undefined;
    const limit = weekly.limit ?? (weekly.unit === "percent" ? 100 : undefined);
    if (limit === undefined || limit <= 0) return undefined;
    const left = weekly.remaining ?? (weekly.used === undefined ? undefined : limit - weekly.used);
    return left === undefined ? undefined : (100 * left) / limit;
}

// Just above the largest rounding error of a computed share (bounded by about 7.4e-14).
const SHARE_EPSILON = 1e-13;

const hasPlan = ({ plan }: OpenUsageProvider) => plan !== undefined && plan.trim() !== "";

// Matching the CLI login would require its email. Any eligible account counts, even with stale data.
function planFromOpenUsage(accounts: readonly OpenUsageProvider[], minimum: number): Plan {
    const paid = accounts.filter((account) => hasPlan(account) && isPaidPlan(account.plan ?? ""));
    if (paid.length === 0) {
        if (accounts.some((account) => isFreePlan(account.plan ?? ""))) return FREE_PLAN;
        return accounts.some(hasPlan)
            ? UNKNOWN_PLAN
            : { ok: false, why: "no Codex plan was found in OpenUsage" };
    }
    const shares = paid.map(weeklyShareLeft);
    if (shares.some((share) => share === undefined || share >= minimum - SHARE_EPSILON)) {
        return { ok: true, source: "OpenUsage" };
    }
    // Rounded down for the reason only, so a share just under the minimum never reads as equal.
    const best = Math.floor(Math.max(...(shares as number[])) * 10) / 10;
    return {
        ok: false,
        why: `${best}% of the weekly Codex quota is left, under the configured ${minimum}%`,
    };
}

// The auth file has no quota data, so only the plan matters here.
async function planFromAuth(io: TeammatesIo, home: string): Promise<Plan> {
    const read = planFromAuthFile(await io.readFile(join(home, "auth.json")));
    if ("error" in read) return { ok: false, why: `no Codex plan was found (${read.error})` };
    if (isPaidPlan(read.plan)) return { ok: true, source: "the auth file" };
    return isFreePlan(read.plan) ? FREE_PLAN : UNKNOWN_PLAN;
}

async function codexPlan(io: TeammatesIo, home: string, minimum: number): Promise<Plan> {
    const accounts = await openUsageAccounts(io);
    return accounts === undefined ? planFromAuth(io, home) : planFromOpenUsage(accounts, minimum);
}

async function codexOffer(
    { codex }: TeammatesConfig,
    io: TeammatesIo,
    homeDir: string,
): Promise<Offer> {
    if (codex.mode === "off") return notOffered("teammates.codex.mode is off");
    if (!(await isCodexOnPath(io))) return notOffered("the codex binary is not on PATH");
    const home = codexHome(io.env, homeDir);
    const plan = await codexPlan(io, home, codex.minWeeklyRemainingPercent);
    if (!plan.ok) return notOffered(plan.why);
    const models = codexRowsFromModelsCache(await io.readFile(join(home, "models_cache.json")));
    return "error" in models
        ? notOffered(`Codex ${models.error}`)
        : { offered: true, reason: `offered: a paid plan from ${plan.source}`, rows: models.rows };
}

async function claudeCatalogue(io: TeammatesIo, homeDir: string): Promise<CatalogueRow[]> {
    const directory = join(homeDir, CLAUDE_CATALOGUE_DIR);
    const names = await io.listDirectory(directory);
    if (names === undefined) return claudeRows(undefined);
    const files: { name: string; text: string }[] = [];
    for (const name of names.filter(isCatalogueFile)) {
        const text = await io.readFile(join(directory, name));
        if (text !== undefined) files.push({ name, text });
    }
    return claudeRows(files);
}

async function settled<T>(read: () => Promise<T>, fallback: T): Promise<T> {
    try {
        return await read();
    } catch {
        return fallback;
    }
}

// The prompt lists Claude models even when Codex is unavailable.
async function detectTeammates({ teammates, home }: StageEnv): Promise<Teammates> {
    if (teammates === undefined) {
        const offer = notOffered("detection not configured");
        return { codex: offer, catalogue: { claude: claudeRows(undefined), codex: [] } };
    }
    const { config, io } = teammates;
    const offer = await settled(
        async () => codexOffer(config, io, home),
        notOffered("detection failed"),
    );
    const claude = await settled(async () => claudeCatalogue(io, home), claudeRows(undefined));
    const { offered, reason } = offer;
    return {
        codex: { offered, reason },
        catalogue: { claude, codex: offer.offered ? offer.rows : [] },
    };
}

// Run last so a blocked launch never reads OpenUsage or Codex files.
export const codexTeammatesCheck: Check = async (env) => {
    const teammates = await detectTeammates(env);
    return {
        ok: true,
        value: {
            [TEAMMATES_CONTEXT_KEY]: JSON.stringify(teammates),
            [TEAMMATES_REASON_KEY]: teammates.codex.reason,
        },
    };
};

async function isExecutableFile(path: string): Promise<boolean> {
    try {
        if (!(await stat(path)).isFile()) return false;
        await access(path, constants.X_OK);
        return true;
    } catch {
        return false;
    }
}

export function localTeammatesIo(
    openusage: Exec,
    env: Readonly<Record<string, string | undefined>>,
): TeammatesIo {
    return {
        openusage,
        env,
        readFile: async (path) => readFile(path, "utf8").catch(() => undefined),
        listDirectory: async (path) => readdir(path).catch(() => undefined),
        isExecutable: isExecutableFile,
    };
}
