// The version of a forge's CLI, read from what it prints and compared with the oldest supported one.

import type { Exec } from "../exec.ts";
import { reasonOf, type ForgeCause, type ForgeCli, type ForgeFailure } from "./failures.ts";
import { withoutUserInfo } from "./redact.ts";

/** The version `pattern` finds in `stdout`, or null; its three groups are the numbers. */
export const versionIn = (stdout: string, pattern: RegExp): string | null => {
    const match = pattern.exec(stdout);
    return match === null ? null : match.slice(1).join(".");
};

const parts = (version: string): number[] => version.split(".").map(Number);

export const isOlder = (version: string, minimum: string): boolean => {
    const [found, needed] = [parts(version), parts(minimum)];
    const differing = found.findIndex((part, index) => part !== needed[index]);
    return differing !== -1 && (found[differing] ?? 0) < (needed[differing] ?? 0);
};

/** Why no command of `cli` can run, or null: it is missing, too old, or tells no version. */
export const versionFailure = async (
    cli: ForgeCli,
    exec: Exec,
): Promise<Pick<ForgeFailure, "cause" | "reason"> | null> => {
    const printed = await exec(["--version"]);
    const found = printed.ok ? versionIn(printed.stdout, cli.version) : null;
    if (found !== null && !isOlder(found, cli.oldest)) {
        return null;
    }
    const failed = (cause: ForgeCause, error: string): { cause: ForgeCause; reason: string } => ({
        cause,
        reason: reasonOf(cli, cause, withoutUserInfo(`${cli.command} --version: ${error}`)),
    });
    if (printed.ok) {
        const shown = found === null ? "its version cannot be read" : `${found} is too old`;
        return failed("cli-version", `${shown}, ${cli.oldest} or newer is needed`);
    }
    const kind = printed.failure?.kind;
    if (kind === "missing" || kind === "timeout") {
        return failed(kind === "missing" ? "cli-missing" : kind, printed.error);
    }
    return failed("cli-version", `${printed.error}; ${cli.oldest} or newer is needed`);
};
