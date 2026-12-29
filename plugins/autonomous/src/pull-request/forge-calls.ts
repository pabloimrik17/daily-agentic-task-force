// How an adapter reaches its forge: one command and the reading of its answer. A failed read is
// recorded here, where the facts of the failure still are; an adapter passes only text on.

import type { Exec, ExecResult } from "../exec.ts";
import type { Result } from "../result.ts";
import { ParseError } from "../validate.ts";
import { wordsOf, type FailedRead, type ForgeCli, type ForgeError } from "./failures.ts";
import { withoutUserInfo } from "./redact.ts";

/** What an adapter made of an answer; `said` is the error that the forge gave instead of data. */
export type Answer<T> = { ok: true; value: T } | { ok: false; error: string; said?: ForgeError };

/** Every error of the command starts with `label`, which names it. */
export type ForgeCall = <T>(
    label: string,
    args: string[],
    read: (stdout: string) => Answer<T>,
) => Promise<Result<T>>;

export interface ForgeCalls {
    read: ForgeCall; // a failure is one of the forge's reads
    run: ForgeCall; // a write, or a command whose failure says nothing of the forge
}

/** What a read asks before it runs, and tells when it fails. */
export interface ReadLog {
    failure: () => string | null; // a reason to fail at once, with no command
    failed: (read: FailedRead, error: string) => string | Promise<string>; // `error` with what to do, when known
}

/** An answer in JSON; one that is not, or that `read` refuses with a ParseError, is unparseable. */
export const answerIn =
    <T>(read: (json: unknown) => Answer<T>): ((stdout: string) => Answer<T>) =>
    (stdout) => {
        try {
            return read(JSON.parse(stdout));
        } catch (error) {
            const reason = error instanceof ParseError ? error.message : (error as Error).message;
            return { ok: false, error: `unparseable output: ${reason}` };
        }
    };

export const valueIn = <T>(read: (json: unknown) => T): ((stdout: string) => Answer<T>) =>
    answerIn((json) => ({ ok: true, value: read(json) }));

/** For a command whose output says nothing. */
export const nothing = (): Answer<void> => ({ ok: true, value: undefined });

export const printed = (stdout: string): Answer<string> => ({ ok: true, value: stdout });

type Failed = FailedRead & { error: string };

const failedCommand = (cli: ForgeCli, result: ExecResult & { ok: false }): Failed => {
    const { error, failure } = result;
    const said = failure === undefined ? null : cli.said(failure);
    // Only an error given as data has a code, and the text of the exec does not show it.
    return said?.code === undefined
        ? { error, failure, said }
        : { error: `${cli.command} failed: ${wordsOf(said)}`, failure, said };
};

const ask = async <T>(
    { cli, exec }: ForgeAccess,
    args: string[],
    read: (stdout: string) => Answer<T>,
): Promise<{ ok: true; value: T } | ({ ok: false } & Failed)> => {
    const result = await exec(args);
    if (!result.ok) {
        return { ok: false, ...failedCommand(cli, result) };
    }
    const answer = read(result.stdout);
    return answer.ok ? answer : { ok: false, error: answer.error, said: answer.said ?? null };
};

interface ForgeAccess {
    cli: ForgeCli;
    exec: Exec;
    reads?: ReadLog; // absent, no failure is recorded
    unusable?: () => Promise<string | null>; // asked before each command: a reason to run none at all
}

export const forgeCalls = (access: ForgeAccess): ForgeCalls => {
    const { reads } = access;
    const call =
        (failed?: ReadLog["failed"]): ForgeCall =>
        async (label, args, read) => {
            const unusable = (await access.unusable?.()) ?? null;
            if (unusable !== null) {
                return { ok: false, error: unusable };
            }
            const asked = await ask(access, args, read);
            if (asked.ok) {
                return asked;
            }
            const error = `${label}: ${withoutUserInfo(asked.error)}`;
            return { ok: false, error: (await failed?.(asked, error)) ?? error };
        };
    const recorded = call(reads?.failed);
    const unlessFailed: ForgeCall = async (label, args, read) => {
        const known = reads?.failure() ?? null;
        return known === null
            ? recorded(label, args, read)
            : Promise.resolve({ ok: false, error: known });
    };
    return { read: unlessFailed, run: call() };
};
