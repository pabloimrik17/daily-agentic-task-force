// Bringing one host to the target version (spec host-inventory, "Bringing a host to the target
// version"; design D4): the update check's own `claude plugin` calls, run on the host through the
// host contract, with the marketplace manifest copied back from the host. The loop never adds a
// marketplace or installs the plugin on a host, and never installs a version other than the target.

import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";

import type { Exec, ExecResult } from "../exec.ts";
import {
    type ReadFile,
    readUserInstalls,
    readVersions,
    type UserInstall,
    updatePlugin,
} from "../update/install.ts";
import type { HostContract, HostFailure, HostRunResult } from "./contract.ts";

const PLUGIN = "autonomous";

// What one call may take, asked at each call so the caller can cap it by what is left of its
// deadline (design D6).
export interface HostLimits {
    read: () => number; // a listing, or a file copied back
    change: () => number; // the marketplace refresh and the update
}

type HostInstall =
    | { kind: "ready"; version: string; installPath: string }
    | { kind: "unreachable"; reason: string } // the first call got no answer from the host
    | { kind: "install-failed"; reason: string };

// `claude` on a host, as an `Exec`. An `Exec` result has no room for why the host gave no
// answer, so the last call's `HostFailure` is kept beside it.
interface HostClaude {
    exec: Exec;
    failure: () => HostFailure | null;
}

// The refresh and the update change the host; every other call only reads.
function limitFor(args: readonly string[], limits: HostLimits): number {
    return args.slice(0, 3).includes("update") ? limits.change() : limits.read();
}

// A non-zero exit keeps its output, as the local `claude` does: its last line holds the result.
const TO_EXEC: {
    [K in HostRunResult["kind"]]: (result: Extract<HostRunResult, { kind: K }>) => ExecResult;
} = {
    succeeded: (result) => ({ ok: true, stdout: result.stdout }),
    failed: (result) => ({
        ok: false,
        error: `claude failed: ${result.stderr.trim() || `exit code ${result.code}`}`,
        exit: { code: result.code, stdout: result.stdout },
    }),
    unreachable: (result) => ({ ok: false, error: result.reason }),
    "timed-out": (result) => ({ ok: false, error: result.reason }),
    error: (result) => ({ ok: false, error: result.reason }),
};

function toExecResult(result: HostRunResult): ExecResult {
    return (TO_EXEC[result.kind] as (result: HostRunResult) => ExecResult)(result);
}

function asFailure(result: HostRunResult): HostFailure | null {
    return result.kind === "succeeded" || result.kind === "failed" ? null : result;
}

// The update check never passes input to `claude`, and the host contract has no standard input.
export function hostClaude(contract: HostContract, label: string, limits: HostLimits): HostClaude {
    let last: HostFailure | null = null;
    const exec: Exec = async (args) => {
        const result = await contract.run(label, ["claude", ...args], limitFor(args, limits));
        last = asFailure(result);
        return toExecResult(result);
    };
    return { exec, failure: () => last };
}

// The manifest port of `readVersions`, served by copying the file back from the host.
function hostFileReader(contract: HostContract, label: string, limits: HostLimits): ReadFile {
    return async (file) => {
        const dir = await mkdtemp(join(tmpdir(), "autonomous-host-file-"));
        try {
            const local = join(dir, basename(file));
            const copied = await contract.copyFrom(label, file, local, limits.read());
            if (copied.kind !== "succeeded") {
                throw new Error(copied.reason);
            }
            return await readFile(local, "utf8");
        } finally {
            await rm(dir, { recursive: true, force: true });
        }
    };
}

function failed(reason: string): HostInstall {
    return { kind: "install-failed", reason };
}

function ready(install: UserInstall): HostInstall {
    return { kind: "ready", version: install.version, installPath: install.installPath };
}

// Design D5: reaching the host is its first call; a connection failure or a time limit there is
// `unreachable`, and anything else the install step's own failure.
function firstCallFailed(failure: HostFailure | null, error: string): HostInstall {
    return failure !== null && failure.kind !== "error"
        ? { kind: "unreachable", reason: failure.reason }
        : failed(error);
}

function marketplaceOf(install: UserInstall): string {
    return install.id.slice(install.id.indexOf("@") + 1);
}

function notInstalled(installs: readonly UserInstall[], marketplace: string): HostInstall {
    const others = installs.map(marketplaceOf);
    return failed(
        others.length === 0
            ? `${PLUGIN} is not installed from the marketplace ${marketplace} there`
            : `${PLUGIN} is installed from ${others.join(", ")}, not from the marketplace ${marketplace}`,
    );
}

// The update, and the install read again: the host passes only when it is then the target.
async function updateAndRead(
    claude: Exec,
    install: UserInstall,
    target: string,
): Promise<HostInstall> {
    const updated = await updatePlugin(claude, install.id);
    if (!updated.ok) {
        return failed(updated.error);
    }
    const listed = await readUserInstalls(claude, install.id);
    if (!listed.ok) {
        return failed(listed.error);
    }
    const [after] = listed.value;
    return after?.version === target
        ? ready(after)
        : failed(
              `plugin list: ${after?.version ?? "no install"} after the update, ${target} wanted`,
          );
}

// Refresh, read the offer, and update only when the offer is the target: `claude plugin update`
// cannot name a version, so any other offer would run the host ahead of the loop.
async function updateToTarget(
    claude: Exec,
    install: UserInstall,
    target: string,
    read: ReadFile,
): Promise<HostInstall> {
    const offer = await readVersions(claude, install, false, undefined, read);
    if (!offer.ok) {
        return failed(offer.error);
    }
    const offered = offer.value.offered;
    return offered === target
        ? updateAndRead(claude, install, target)
        : failed(`the marketplace offers ${offered ?? "nothing"}, ${target} wanted`);
}

function installsFound(installs: readonly UserInstall[]): string {
    return installs.length === 0
        ? `${PLUGIN} is not installed there`
        : `it has ${installs.map((install) => `${install.version} from ${marketplaceOf(install)}`).join(", ")}`;
}

// A loop that does not run from an installed copy has no marketplace to follow (spec
// host-inventory, "A loop that does not run from an installed copy"): it installs nothing, and the
// host passes only when one of its user-scope installs of the plugin, from any marketplace, is
// already the target.
function alreadyAtTarget(installs: readonly UserInstall[], target: string): HostInstall {
    const install = installs.find((entry) => entry.version === target);
    return install !== undefined
        ? ready(install)
        : failed(
              `the loop does not run from an installed copy, so it installs nothing: ${installsFound(installs)}, ${target} wanted`,
          );
}

// The host's user-scope install of the plugin from `marketplace`, the one the loop's own install
// comes from, at `target` once this returns ready. With no marketplace, nothing is installed.
export async function bringHostToTarget(
    contract: HostContract,
    label: string,
    marketplace: string | null,
    target: string,
    limits: HostLimits,
): Promise<HostInstall> {
    const claude = hostClaude(contract, label, limits);
    const listed = await readUserInstalls(claude.exec);
    if (!listed.ok) {
        return firstCallFailed(claude.failure(), listed.error);
    }
    if (marketplace === null) {
        return alreadyAtTarget(listed.value, target);
    }
    const install = listed.value.find((entry) => entry.id === `${PLUGIN}@${marketplace}`);
    if (install === undefined) {
        return notInstalled(listed.value, marketplace);
    }
    if (install.version === target) {
        return ready(install);
    }
    return updateToTarget(claude.exec, install, target, hostFileReader(contract, label, limits));
}
