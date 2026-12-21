// One update check (spec update-check): the copy that runs, what the install holds or the
// marketplace offers, and the holds still pending on this machine. It never throws: anything
// unexpected is a failed check, and the runner goes on with the version it runs.

import { errorText, isInstalledCopy, isSameCopy, readRunningVersion } from "./copy.ts";
import {
    acceptHolds,
    holdQuestion,
    pendingHolds,
    readAcceptedHolds,
    readDeclaredHolds,
} from "./holds.ts";
import {
    oneLine,
    readUserInstalls,
    readVersions,
    type UserInstall,
    type Versions,
} from "./install.ts";
import {
    UPDATE_SCHEMA,
    type CopyVersion,
    type UpdateCheck,
    type UpdateCheckDeps as UpdateCheckDependencies,
    type UpdateCheckOptions,
    type UpdateHold,
    type UpdateOutcome,
} from "./types.ts";

// Off and skipped checks keep the copy that runs: root is its directory. A failed check's root
// is set by failedCheck. Their holds are read afterwards, by withRootHolds.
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

// DOT-182 decision 13: a failed check that read another installed version starts it, with the
// failure's line; otherwise the copy that runs.
function failedRoot(
    copyDir: string,
    running: string | null,
    installed: CopyVersion | null,
): string {
    return installed === null || installed.version === running ? copyDir : installed.directory;
}

function failedCheck(
    copyDir: string,
    running: string | null,
    installed: CopyVersion | null,
    reason: string,
): UpdateCheck {
    const line = `update check failed: ${reason}`;
    const check = plainCheck("failed", copyDir, running, installed, line);
    return { ...check, root: failedRoot(copyDir, running, installed) };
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

interface PendingHolds {
    holds: UpdateHold[];
    // Why the accepted ids could not be recorded; they stay pending.
    unrecorded: string | null;
}

// Holds are read from the installed copy and compared with this machine's acceptances
// (design D8), whatever version runs. An accepted id is recorded only by --apply.
async function pendingOf(
    state: string,
    directory: string,
    options: UpdateCheckOptions,
): Promise<PendingHolds> {
    const declared = await readDeclaredHolds(directory);
    const pending = pendingHolds(declared, await readAcceptedHolds(state));
    if (!options.apply || options.accept.length === 0) {
        return { holds: pending, unrecorded: null };
    }
    try {
        await acceptHolds(state, options.accept, pending);
    } catch (error) {
        return { holds: pending, unrecorded: errorText(error) };
    }
    return { holds: pendingHolds(declared, await readAcceptedHolds(state)), unrecorded: null };
}

// A Use answer that cannot be recorded asks again, so the line says why.
function withUnrecorded(check: UpdateCheck, unrecorded: string | null): UpdateCheck {
    if (unrecorded === null) {
        return check;
    }
    const line = `${check.line} · the accepted hold could not be recorded: ${unrecorded}`;
    return { ...check, line: oneLine(line) };
}

// Any difference of version strings counts, a lower one included.
function outcomeOf(
    running: string,
    { installed, offered }: Versions,
    holds: readonly UpdateHold[],
    shouldApply: boolean,
): UpdateOutcome {
    if (holds.length > 0) {
        return "held";
    }
    if (shouldApply) {
        return installed.version === running ? "current" : "installed";
    }
    return offered === running ? "current" : "available";
}

const UNSETTLED: ReadonlySet<UpdateOutcome> = new Set(["off", "skipped", "failed"]);

// The version of the copy at a check's root: the installed one when the root is its directory.
function rootVersion(check: UpdateCheck): string {
    const installed = check.installed?.directory === check.root ? check.installed.version : null;
    return installed ?? check.running.version ?? "unknown";
}

// Off, skipped and failed checks keep a copy that will start, so they report the pending holds
// of the copy at their root, and the question (design D8): a file read, never a CLI call. A
// hold that cannot be recorded stays pending, and the line says why.
export async function withRootHolds(
    check: UpdateCheck,
    state: string,
    options: UpdateCheckOptions,
): Promise<UpdateCheck> {
    if (!UNSETTLED.has(check.outcome)) {
        return check;
    }
    const { holds, unrecorded } = await pendingOf(state, check.root, options);
    if (holds.length === 0) {
        return check;
    }
    const question = holdQuestion(rootVersion(check), holds);
    return withUnrecorded({ ...check, holds, question }, unrecorded);
}

function heldLine(running: string, installed: string, holds: readonly UpdateHold[]): string {
    const reasons = holds.map((hold) => hold.reason).join("; ");
    const update =
        running === installed ? `autonomous ${installed}` : `update ${running} → ${installed}`;
    return `${update} waits for you: ${reasons}`;
}

// The held text of an off, skipped or failed check that carries pending holds.
export function rootHeldLine(check: UpdateCheck): string {
    const version = rootVersion(check);
    return oneLine(heldLine(version, version, check.holds));
}

function lineOf(
    outcome: UpdateOutcome,
    running: string,
    { installed, offered }: Versions,
    holds: readonly UpdateHold[],
): string {
    switch (outcome) {
        case "held": {
            return heldLine(running, installed.version, holds);
        }
        case "installed": {
            return `autonomous ${installed.version} installed (this session runs ${running}) · /reload-plugins to load it here`;
        }
        case "available": {
            return `update available: ${running} → ${String(offered)}`;
        }
        default: {
            return `autonomous ${running} is current`;
        }
    }
}

function settledCheck(
    copyDir: string,
    running: string,
    versions: Versions,
    holds: UpdateHold[],
    shouldApply: boolean,
): UpdateCheck {
    const { installed, offered } = versions;
    const outcome = outcomeOf(running, versions, holds, shouldApply);
    return {
        schema: UPDATE_SCHEMA,
        outcome,
        running: { version: running, directory: copyDir },
        installed,
        offered,
        holds,
        line: oneLine(lineOf(outcome, running, versions, holds)),
        root: installed.version === running ? copyDir : installed.directory,
        ...(holds.length > 0 && { question: holdQuestion(installed.version, holds) }),
    };
}

// With the plugin installed from several marketplaces, the install the running copy belongs to,
// else the first, which the copy then does not belong to.
function ownInstall(copyDir: string, installs: readonly UserInstall[]): UserInstall | undefined {
    return installs.find((install) => isInstalledCopy(copyDir, install.installPath)) ?? installs[0];
}

// An install listed in the directory that runs is that copy, whatever version the CLI lists for
// it: the copy's own plugin.json gives its version, so it never counts as another one.
function ownVersion(copyDir: string, running: string, versions: Versions): Versions {
    const { installed } = versions;
    return isSameCopy(copyDir, installed.directory)
        ? { ...versions, installed: { ...installed, version: running } }
        : versions;
}

// Design D1 and D2, in order; a skip runs no further CLI call.
async function runCheck(
    dependencies: UpdateCheckDependencies,
    options: UpdateCheckOptions,
): Promise<UpdateCheck> {
    const { copyDir } = dependencies;
    const running = await readRunningVersion(copyDir);
    if (!running.ok) {
        return failedCheck(copyDir, null, null, running.error);
    }
    const listed = await readUserInstalls(dependencies.claude);
    if (!listed.ok) {
        return failedCheck(copyDir, running.value, null, listed.error);
    }
    const install = ownInstall(copyDir, listed.value);
    if (install === undefined) {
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
    const versions = await readVersions(
        dependencies.claude,
        install,
        options.apply,
        dependencies.timeToInstall,
    );
    if (!versions.ok) {
        const installed = { version: install.version, directory: install.installPath };
        return failedCheck(copyDir, running.value, installed, versions.error);
    }
    const read = ownVersion(copyDir, running.value, versions.value);
    const pending = await pendingOf(dependencies.state, read.installed.directory, options);
    const check = settledCheck(copyDir, running.value, read, pending.holds, options.apply);
    return withUnrecorded(check, pending.unrecorded);
}

async function guardedCheck(
    dependencies: UpdateCheckDependencies,
    options: UpdateCheckOptions,
): Promise<UpdateCheck> {
    try {
        return await runCheck(dependencies, options);
    } catch (error) {
        return failedCheck(
            dependencies.copyDir,
            await runningVersion(dependencies.copyDir),
            null,
            errorText(error),
        );
    }
}

export async function checkForUpdate(
    dependencies: UpdateCheckDependencies,
    options: UpdateCheckOptions,
): Promise<UpdateCheck> {
    return withRootHolds(await guardedCheck(dependencies, options), dependencies.state, options);
}
