// One update check (spec update-check): the copy that runs, what the install holds or the
// marketplace offers, and the holds still pending on this machine. It never throws: anything
// unexpected is a failed check, and the runner goes on with the version it runs.

import { errorText, isInstalledCopy, readRunningVersion } from "./copy.ts";
import {
    acceptHolds,
    holdQuestion,
    pendingHolds,
    readAcceptedHolds,
    readDeclaredHolds,
} from "./holds.ts";
import { oneLine, readUserInstall, readVersions, type Versions } from "./install.ts";
import {
    type CopyVersion,
    UPDATE_SCHEMA,
    type UpdateCheck,
    type UpdateCheckDeps,
    type UpdateCheckOptions,
    type UpdateHold,
    type UpdateOutcome,
} from "./types.ts";

// Off, skipped and failed checks keep the copy that runs: root is always its directory.
function plainCheck(
    outcome: Extract<UpdateOutcome, "off" | "skipped" | "failed">,
    copyDir: string,
    running: string | null,
    installed: CopyVersion | null,
    line: string,
): UpdateCheck {
    return {
        schema: UPDATE_SCHEMA,
        outcome,
        running: { version: running, directory: copyDir },
        installed,
        offered: null,
        holds: [],
        line: oneLine(line),
        root: copyDir,
    };
}

function failedCheck(
    copyDir: string,
    running: string | null,
    installed: CopyVersion | null,
    reason: string,
): UpdateCheck {
    return plainCheck("failed", copyDir, running, installed, `update check failed: ${reason}`);
}

async function runningVersion(copyDir: string): Promise<string | null> {
    const read = await readRunningVersion(copyDir);
    return read.ok ? read.value : null;
}

export async function offCheck(copyDir: string): Promise<UpdateCheck> {
    return plainCheck("off", copyDir, await runningVersion(copyDir), null, "update check off");
}

export async function skippedCheck(copyDir: string, reason: string): Promise<UpdateCheck> {
    const running = await runningVersion(copyDir);
    return plainCheck("skipped", copyDir, running, null, `update check skipped: ${reason}`);
}

// Holds are read from the installed copy and compared with this machine's acceptances
// (design D8), whatever version runs. An accepted id is recorded only by --apply.
async function pendingOf(
    state: string,
    directory: string,
    options: UpdateCheckOptions,
): Promise<UpdateHold[]> {
    const declared = await readDeclaredHolds(directory);
    const pending = pendingHolds(declared, await readAcceptedHolds(state));
    if (!options.apply || options.accept.length === 0) {
        return pending;
    }
    await acceptHolds(state, options.accept, pending);
    return pendingHolds(declared, await readAcceptedHolds(state));
}

// Any difference of version strings counts, a lower one included.
function outcomeOf(
    running: string,
    { installed, offered }: Versions,
    holds: readonly UpdateHold[],
    apply: boolean,
): UpdateOutcome {
    if (holds.length > 0) {
        return "held";
    }
    if (apply) {
        return installed.version === running ? "current" : "installed";
    }
    return offered === running ? "current" : "available";
}

function heldLine(running: string, installed: string, holds: readonly UpdateHold[]): string {
    const reasons = holds.map((hold) => hold.reason).join("; ");
    const update =
        running === installed ? `autonomous ${installed}` : `update ${running} → ${installed}`;
    return `${update} waits for you: ${reasons}`;
}

function lineOf(
    outcome: UpdateOutcome,
    running: string,
    { installed, offered }: Versions,
    holds: readonly UpdateHold[],
): string {
    switch (outcome) {
        case "held":
            return heldLine(running, installed.version, holds);
        case "installed":
            return `autonomous ${installed.version} installed (this session runs ${running}) · /reload-plugins to load it here`;
        case "available":
            return `update available: ${running} → ${String(offered)}`;
        default:
            return `autonomous ${running} is current`;
    }
}

function settledCheck(
    copyDir: string,
    running: string,
    versions: Versions,
    holds: UpdateHold[],
    apply: boolean,
): UpdateCheck {
    const { installed, offered } = versions;
    const outcome = outcomeOf(running, versions, holds, apply);
    return {
        schema: UPDATE_SCHEMA,
        outcome,
        running: { version: running, directory: copyDir },
        installed,
        offered,
        holds,
        line: oneLine(lineOf(outcome, running, versions, holds)),
        root: installed.version === running ? copyDir : installed.directory,
        ...(holds.length > 0 ? { question: holdQuestion(installed.version, holds) } : {}),
    };
}

// Design D1 and D2, in order; a skip runs no further CLI call.
async function runCheck(deps: UpdateCheckDeps, options: UpdateCheckOptions): Promise<UpdateCheck> {
    const { copyDir } = deps;
    const running = await readRunningVersion(copyDir);
    if (!running.ok) {
        return failedCheck(copyDir, null, null, running.error);
    }
    const listed = await readUserInstall(deps.claude);
    if (!listed.ok) {
        return failedCheck(copyDir, running.value, null, listed.error);
    }
    const install = listed.value;
    if (install === null) {
        return plainCheck(
            "skipped",
            copyDir,
            running.value,
            null,
            "update check skipped: no user-scope install",
        );
    }
    if (!isInstalledCopy(copyDir, install.installPath)) {
        const line = `update check skipped: not an installed copy (${copyDir})`;
        return plainCheck("skipped", copyDir, running.value, null, line);
    }
    const versions = await readVersions(deps.claude, install, options.apply);
    if (!versions.ok) {
        const installed = { version: install.version, directory: install.installPath };
        return failedCheck(copyDir, running.value, installed, versions.error);
    }
    const holds = await pendingOf(deps.state, versions.value.installed.directory, options);
    return settledCheck(copyDir, running.value, versions.value, holds, options.apply);
}

export async function checkForUpdate(
    deps: UpdateCheckDeps,
    options: UpdateCheckOptions,
): Promise<UpdateCheck> {
    try {
        return await runCheck(deps, options);
    } catch (error) {
        return failedCheck(
            deps.copyDir,
            await runningVersion(deps.copyDir),
            null,
            errorText(error),
        );
    }
}
