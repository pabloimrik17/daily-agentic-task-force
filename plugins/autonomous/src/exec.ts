// One child-process helper shared by every CLI this plugin reaches. Each
// caller supplies its own command name and gets back an `Exec` that names that
// command in every error message.

import { type ExecFileException, execFile } from "node:child_process";
import { existsSync } from "node:fs";

export type ExecResult =
    | { ok: true; stdout: string }
    | { ok: false; error: string; exit?: { code: number; stdout: string } };

interface ExecOptions {
    keepOutputOnExit?: boolean;
    cwd?: string; // for a CLI that reads its repository from the working directory (gh)
    env?: Record<string, string>; // set over the inherited environment, for a CLI that reads a setting from it
}

export type Exec = (args: string[], input?: string) => Promise<ExecResult>;

export const CLI_TIMEOUT_MS = 120_000;

// How long after its own timeout execFile gets to report the kill before the watchdog
// settles the call without it.
const WATCHDOG_GRACE_MS = 5_000;

const MAX_BUFFER = 64 * 1024 * 1024;

// A working directory that is gone fails with the same ENOENT as a program that is not installed.
function notStarted(command: string, cwd: string | undefined): string {
    return cwd === undefined || existsSync(cwd)
        ? `${command} CLI not found on PATH`
        : `${command} cannot run in ${cwd}: the folder does not exist`;
}

export function toExecResult(
    command: string,
    timeoutMs: number,
    error: ExecFileException | null,
    stdout: string,
    stderr: string,
    options: ExecOptions = {},
): ExecResult {
    if (!error) {
        return { ok: true, stdout };
    }
    // Only the timeout sets `killed` (a maxBuffer overflow kills the child too, but its error
    // carries its own code and message); the timeout's message is just "Command failed".
    if (error.killed === true) {
        return { ok: false, error: `${command} timed out after ${timeoutMs / 1000} s` };
    }
    if (error.code === "ENOENT") {
        return { ok: false, error: notStarted(command, options.cwd) };
    }
    const detail = stderr.trim() || error.message;
    const failed = { ok: false as const, error: `${command} failed: ${detail}` };
    // Only a numeric `code` is a real exit status; a maxBuffer overflow has a string code and a
    // kill by signal has none, and neither leaves stdout worth reading.
    if (options.keepOutputOnExit === true && typeof error.code === "number") {
        return { ...failed, exit: { code: error.code, stdout } };
    }
    return failed;
}

export function execCommand(
    command: string,
    timeoutMs = CLI_TIMEOUT_MS,
    options: ExecOptions = {},
): Exec {
    return (args, input) =>
        new Promise((resolve) => {
            // Bun can lose a child's exit notification (oven-sh/bun#41024, #34069). execFile then
            // never calls back, and its own timeout cannot help: it only signals the child and
            // still waits for that same notification. The watchdog settles the call regardless.
            const watchdog = setTimeout(() => {
                try {
                    child.kill("SIGKILL");
                } catch {
                    // The child is already gone, or execFile threw before creating it; the call
                    // is settled below either way.
                }
                resolve({
                    ok: false,
                    error: `${command} timed out after ${timeoutMs / 1000} s (exit never reported)`,
                });
            }, timeoutMs + WATCHDOG_GRACE_MS);
            const child = execFile(
                command,
                args,
                {
                    timeout: timeoutMs,
                    maxBuffer: MAX_BUFFER,
                    cwd: options.cwd,
                    env: { ...process.env, ...options.env },
                },
                (error, stdout, stderr) => {
                    clearTimeout(watchdog);
                    resolve(toExecResult(command, timeoutMs, error, stdout, stderr, options));
                },
            );
            // A child that exits before draining its input raises EPIPE here; the execFile
            // callback already reports that exit, so the stream error is dropped.
            child.stdin?.on("error", () => {});
            // Ended even without input: a child that reads stdin gets end of input instead of
            // waiting on an open pipe until the timeout.
            child.stdin?.end(input);
        });
}
