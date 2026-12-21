// The reader accepts the one schema it knows. A valid object with another `schema` is reported
// apart from a malformed answer, since the inventory keeps only the first kind of host out until
// the loop restarts.

import type { Scope } from "../config.ts";
import type { Exec } from "../exec.ts";
import { isScope } from "../label-contract/contract.ts";
import { evaluateAccount } from "../quota-gate/decide.ts";
import { readLogin } from "../quota-gate/login.ts";
import { selectAccount } from "../quota-gate/select.ts";
import type { QuotaAccount, QuotaSource } from "../quota-gate/source.ts";
import type { StepOutcome } from "../runner.ts";
import { readMachineScope } from "../select/machine-scope.ts";
import {
    isFieldTrue,
    choice,
    object,
    ParseError,
    rejectUnknownKeys,
    string,
    type Json,
} from "../validate.ts";

export const HOST_STATUS_SCHEMA = "autonomous.host-status.v1";

const OUTCOMES: readonly StepOutcome[] = ["advance", "wait", "not-evaluable"];

export interface HostStatus {
    schema: typeof HOST_STATUS_SCHEMA;
    version: string;
    login: { ok: true; email: string } | { ok: false; reason: string };
    scope: { ok: true; scope: Scope } | { ok: false; reason: string };
    quota: { outcome: StepOutcome; reason: string };
}

interface HostStatusSources {
    version: string;
    login: Exec;
    chezmoi: Exec;
    quota: QuotaSource;
    now: Date;
}

// In the order the quota gate's step reaches it: the quota source, the login, the account
// selection, then the account's windows.
async function readQuota(
    sources: HostStatusSources,
    login: HostStatus["login"],
): Promise<HostStatus["quota"]> {
    const notEvaluable = (reason: string) => ({ outcome: "not-evaluable" as const, reason });
    const read = await sources.quota.read();
    if (!read.ok) return notEvaluable(read.error);
    if (!login.ok) return notEvaluable(login.reason);
    const selection = selectAccount(read.accounts, login.email);
    if (!selection.ok) return notEvaluable(selection.reason);
    const { account } = selection;
    const evaluation = evaluateAccount(reportOf(account), account, sources.now);
    return { outcome: evaluation.outcome, reason: evaluation.reasons[0] ?? "" };
}

function reportOf(account: QuotaAccount) {
    const { id, email, displayName, plan, fetchedAt, expiresAt, stale } = account;
    return { key: id, email, displayName, plan, fetchedAt, expiresAt, stale };
}

export async function readHostStatus(sources: HostStatusSources): Promise<HostStatus> {
    const read = await readLogin(sources.login);
    const login = read.ok ? { ok: true as const, email: read.email } : failed(read.error);
    const machine = await readMachineScope(sources.chezmoi);
    const scope = machine.ok ? { ok: true as const, scope: machine.scope } : failed(machine.error);
    return {
        schema: HOST_STATUS_SCHEMA,
        version: sources.version,
        login,
        scope,
        quota: await readQuota(sources, login),
    };
}

function failed(reason: string): { ok: false; reason: string } {
    return { ok: false, reason };
}

type HostStatusParse =
    | { kind: "status"; status: HostStatus }
    | { kind: "other-schema"; schema: string }
    | { kind: "invalid"; error: string };

export function parseHostStatus(text: string): HostStatusParse {
    let json: unknown;
    try {
        json = JSON.parse(text);
    } catch (error) {
        return { kind: "invalid", error: `not valid JSON (${(error as Error).message})` };
    }
    try {
        const root = object(json, "$");
        const schema = string(root, "schema", "$");
        return schema === HOST_STATUS_SCHEMA
            ? { kind: "status", status: statusOf(root) }
            : { kind: "other-schema", schema };
    } catch (error) {
        if (error instanceof ParseError) return { kind: "invalid", error: error.message };
        throw error;
    }
}

function statusOf(root: Json): HostStatus {
    rejectUnknownKeys(root, ["schema", "version", "login", "scope", "quota"], "$");
    const version = string(root, "version", "$");
    if (version.trim() === "") throw new ParseError("$.version is empty");
    return {
        schema: HOST_STATUS_SCHEMA,
        version,
        login: loginOf(root),
        scope: scopeOf(root),
        quota: quotaOf(root),
    };
}

function checkOf(root: Json, name: string, value: string): Json {
    const path = `$.${name}`;
    const check = object(root[name], path);
    rejectUnknownKeys(
        check,
        isFieldTrue(check, "ok", path) ? ["ok", value] : ["ok", "reason"],
        path,
    );
    return check;
}

function loginOf(root: Json): HostStatus["login"] {
    const check = checkOf(root, "login", "email");
    if (!check.ok) return { ok: false, reason: string(check, "reason", "$.login") };
    const email = string(check, "email", "$.login");
    if (email.trim() === "") throw new ParseError("$.login.email is empty");
    return { ok: true, email };
}

function scopeOf(root: Json): HostStatus["scope"] {
    const check = checkOf(root, "scope", "scope");
    if (!check.ok) return { ok: false, reason: string(check, "reason", "$.scope") };
    const scope = string(check, "scope", "$.scope");
    if (!isScope(scope)) throw new ParseError(`$.scope.scope "${scope}" is not personal or work`);
    return { ok: true, scope };
}

function quotaOf(root: Json): HostStatus["quota"] {
    const quota = object(root.quota, "$.quota");
    rejectUnknownKeys(quota, ["outcome", "reason"], "$.quota");
    return {
        outcome: choice(quota, "outcome", "$.quota", OUTCOMES),
        reason: string(quota, "reason", "$.quota"),
    };
}
