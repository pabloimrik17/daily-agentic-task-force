// Spec implementation-stage, "Codex availability for teammates", "The Codex plan from the auth file"
// and "Low weekly quota withholds Codex" (design D1 to D5 of the change offer-codex-teammates). The
// last prerequisite of the implementation stage: it always holds, and records whether Codex
// teammates are offered, why, and the model catalogue the prompt lists.

import { constants } from "node:fs";
import { access, readdir, readFile, stat } from "node:fs/promises";
import { delimiter, join } from "node:path";

import type { TeammatesConfig } from "../../config.ts";
import type { Exec } from "../../exec.ts";
import { readOpenUsage } from "../../quota-gate/openusage.ts";
import type { OpenUsageProvider } from "../../quota-gate/parse.ts";
import type { Check } from "../openspec-stage.ts";
import type { StageEnv, TeammatesIo } from "../stage.ts";
import { type CatalogueRow, TEAMMATES_CONTEXT_KEY, type Teammates } from "../teammates.ts";
import { codexHome, isFreePlan, isPaidPlan, planFromAuthFile } from "./codex-plan.ts";
import {
    CLAUDE_CATALOGUE_DIR,
    claudeRows,
    codexRowsFromModelsCache,
    isCatalogueFile,
} from "./model-catalogue.ts";

// The reason again, in plain text, in the stage context for the prerequisites and tests to read
// without parsing (D1). The attempt record does not keep it.
export const TEAMMATES_REASON_KEY = "teammatesReason";

type Offer =
    | { offered: true; reason: string; rows: CatalogueRow[] }
    | { offered: false; reason: string };

// Every reason is fixed text or a number the detection computed: no value read from a file, and
// no error message of OpenUsage, the file system or the JSON parser, which can quote their input.
const notOffered = (why: string): Offer => ({ offered: false, reason: `not offered: ${why}` });

type Plan = { ok: true; source: string } | { ok: false; why: string };

const FREE_PLAN: Plan = { ok: false, why: "the Codex plan is free" };
const UNKNOWN_PLAN: Plan = { ok: false, why: "the Codex plan is unknown, so it is not paid" };

// D2: each directory of PATH is checked for an executable `codex`, in code; no process is run.
async function codexOnPath(io: TeammatesIo): Promise<boolean> {
    const directories = (io.env["PATH"] ?? "").split(delimiter).filter((dir) => dir !== "");
    for (const directory of directories) {
        if (await io.isExecutable(join(directory, "codex"))) return true;
    }
    return false;
}

const isCodexKey = (key: string) => key === "codex" || key.startsWith("codex@");

// The Codex accounts OpenUsage lists; `undefined` when it is missing, fails, prints what does not
// parse, or lists none, which is when the auth file is read instead (D3).
async function openUsageAccounts(io: TeammatesIo): Promise<OpenUsageProvider[] | undefined> {
    const read = await readOpenUsage(io.openusage, "codex");
    if (!read.ok) return undefined;
    const accounts = Object.entries(read.limits.providers)
        .filter(([key]) => isCodexKey(key))
        .map(([, account]) => account);
    return accounts.length === 0 ? undefined : accounts;
}

// The share of the weekly window left, as a percentage of its limit: `remaining` when present,
// else `limit - used`. A `percent` window with no limit has a limit of 100. `undefined` without a
// weekly window, or with one that gives no share, and then the quota rule does not withhold Codex
// (D3).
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

// A named plan that is not paid is `free` or `unknown` (D5).
const hasPlan = ({ plan }: OpenUsageProvider) => plan !== undefined && plan.trim() !== "";

// Offered when any one account is paid and has enough weekly quota: the account Codex is logged
// in with cannot be told apart without reading its email. A stale account is used as is, and a
// share exactly at the configured one does not withhold Codex (D3, assumptions A3 and A4).
function planFromOpenUsage(accounts: readonly OpenUsageProvider[], minimum: number): Plan {
    const paid = accounts.filter((account) => hasPlan(account) && isPaidPlan(account.plan ?? ""));
    if (paid.length === 0) {
        if (accounts.some((account) => isFreePlan(account.plan ?? ""))) return FREE_PLAN;
        return accounts.some(hasPlan)
            ? UNKNOWN_PLAN
            : { ok: false, why: "no Codex plan was found in OpenUsage" };
    }
    const shares = paid.map(weeklyShareLeft);
    // A share equal to the minimum up to float error (limit 100, used 79.9 leaves 20.099999999999994)
    // is not under it.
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

// D4: only the plan leaves the auth file, and an error names the step that failed. A plan read
// this way carries no quota data, so the quota rule does not apply.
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

// D2: the mode, `codex` on PATH, the plan and quota, then the model cache; the first that fails
// is the reason, and `off` reads nothing.
async function codexOffer(
    { codex }: TeammatesConfig,
    io: TeammatesIo,
    homeDir: string,
): Promise<Offer> {
    if (codex.mode === "off") return notOffered("teammates.codex.mode is off");
    if (!(await codexOnPath(io))) return notOffered("the codex binary is not on PATH");
    const home = codexHome(io.env, homeDir);
    const plan = await codexPlan(io, home, codex.minWeeklyRemainingPercent);
    if (!plan.ok) return notOffered(plan.why);
    const models = codexRowsFromModelsCache(await io.readFile(join(home, "models_cache.json")));
    if ("error" in models) return notOffered(`Codex ${models.error}`);
    return { offered: true, reason: `offered: a paid plan from ${plan.source}`, rows: models.rows };
}

// D7: only the `*-cc.json` files are read; a file that cannot be read is left out.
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

// The detection never fails the prerequisites: anything thrown is a fixed reason or the fallback.
async function settled<T>(read: () => Promise<T>, fallback: T): Promise<T> {
    try {
        return await read();
    } catch {
        return fallback;
    }
}

// D2: the Claude rows are read whatever the outcome, because the table is shown either way.
async function detectTeammates({ teammates, home }: StageEnv): Promise<Teammates> {
    if (teammates === undefined) {
        const offer = notOffered("detection not configured");
        return { codex: offer, catalogue: { claude: claudeRows(undefined), codex: [] } };
    }
    const { config, io } = teammates;
    const offer = await settled(() => codexOffer(config, io, home), notOffered("detection failed"));
    const claude = await settled(() => claudeCatalogue(io, home), claudeRows(undefined));
    const { offered, reason } = offer;
    return {
        codex: { offered, reason },
        catalogue: { claude, codex: offer.offered ? offer.rows : [] },
    };
}

// D1: appended after every other check, so a launch that waits for something else reads neither
// OpenUsage nor any Codex file. It always holds.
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

// The detection's reads on this machine. `openusage` is the run's binding, and `env` the run's
// environment, for PATH and CODEX_HOME.
export function localTeammatesIo(
    openusage: Exec,
    env: Readonly<Record<string, string | undefined>>,
): TeammatesIo {
    return {
        openusage,
        env,
        readFile: (path) => readFile(path, "utf8").catch(() => undefined),
        listDirectory: (path) => readdir(path).catch(() => undefined),
        isExecutable: isExecutableFile,
    };
}
