// Three Beads sync primitives, with the checks that make a pull or a push safe to act on. When
// each runs, and in which order, is the caller's.
//
// Every call runs with the Beads directory as its working directory and no `-C` (design D2).

import { existsSync } from "node:fs";

import type { BeadsConfig } from "../../config.ts";
import { CLI_TIMEOUT_MS, execCommand, type Exec } from "../../exec.ts";
import { array, number, object } from "../../validate.ts";
import { parseError, parseJson } from "./cli-json.ts";
import type { TrackerResult } from "./tracker.ts";

// Design D7: the limits that let the worst case of the triage push, two pushes, one pull and
// the checks around them, end within the 600 s a command gives one invocation.
const REMOTE_LIST_TIMEOUT_MS = 30_000;
const CONFLICTS_TIMEOUT_MS = 30_000;
const PUSH_TIMEOUT_MS = 225_000;
export const RETRY_PULL_TIMEOUT_MS = 60_000;

// bd checks the local store before a push and stops that check after 30 s unless told
// otherwise. It reads a Go duration or a number of seconds, and ignores a value it cannot read.
// This leaves 45 s of the push's limit for the transfer itself.
const FSCK_TIMEOUT = "180s";

// bd 1.3.4 words a push that is behind the remote as "Updates were rejected".
const REJECTED = /updates were rejected/i;

// bd 1.3.4 exits 0 when a push finds no remote, saying so on stdout (design A6).
const NO_REMOTE = /no remote is configured/i;

// bd 1.3.4 settles some two-sided edits itself, the last write winning. A collision it declines
// aborts the pull with "merge conflicts in issues require operator resolution" and restores the
// working set, so the conflict list is empty. A conflict left by an earlier merge refuses the pull
// with "the table(s) issues are in conflict".
const MERGE_CONFLICT = /merge conflict|in conflict/i;

// What is left of a deadline, in whole milliseconds, as a child process takes them.
export const timeLeft = (left: (() => number) | undefined): number | undefined =>
    left === undefined ? undefined : Math.floor(left());

// A child process reads a limit of 0 as none, so nothing starts once the time is spent.
export const isSpent = (limit: number | undefined): boolean => limit !== undefined && limit <= 0;

export const ranOutBefore = (call: string): string => `the time ran out before ${call}`;

export type PullResult =
    | { ok: true }
    // `unchecked`: the pull worked, but the check could not rule out a conflict.
    | { ok: false; kind: "pull" | "conflict" | "unchecked"; error: string };

export type PushResult =
    // `noRemote`: bd exited 0 without pushing, because the database has no remote.
    | { ok: true; noRemote?: true }
    // `behind`: the remote has changes the local database lacks, so a pull and a retry can help.
    | { ok: false; behind: boolean; error: string };

export interface BeadsSync {
    // Whether the database has a remote at all. A limit given here only shortens the call's own.
    remotes: (timeoutMs?: number) => Promise<TrackerResult<boolean>>;
    // Pull, then check for unresolved conflicts. The pull's time limit is the CLI's unless given.
    // `left` is what remains of a deadline: it bounds the check, which does not start without time.
    pull: (timeoutMs?: number, left?: () => number) => Promise<PullResult>;
    // Push with no remote adoption; it never pulls and never retries. A limit only shortens.
    push: (timeoutMs?: number) => Promise<PushResult>;
}

// `failOnLateExit` covers the push and the three calls of a pull.
export type BeadsSyncFactory = (
    config: BeadsConfig,
    options?: Pick<SyncExecOptions, "failOnLateExit">,
) => BeadsSync;

export interface SyncExecOptions {
    timeoutMs: number;
    cwd: string;
    env?: Record<string, string>;
    // The push's rejection may be on stdout: its Exec must hand the output over on a non-zero exit.
    keepOutputOnExit?: boolean;
    failOnLateExit?: boolean;
}

export type SyncExecFactory = (options: SyncExecOptions) => Exec;

export function beadsSync(
    execFor: SyncExecFactory,
    config: BeadsConfig,
    { failOnLateExit }: Pick<SyncExecOptions, "failOnLateExit"> = {},
): BeadsSync {
    const cwd = config.directory;
    // An inherited BEADS_DIR would redirect bd away from cwd's database; bd treats an empty one as unset.
    const env = { BEADS_DIR: "" };
    // bd pulls from and pushes to `origin` unless told a remote. When the listing shows one remote
    // with another name, that name goes in `--remote`; with no listing yet, or several remotes and
    // none named `origin`, the commands stay bare.
    let remoteArgs: string[] = [];

    return {
        async remotes(timeoutMs = REMOTE_LIST_TIMEOUT_MS): Promise<TrackerResult<boolean>> {
            remoteArgs = [];
            const command = "bd dolt remote list --json";
            const result = await execFor({
                timeoutMs: Math.min(timeoutMs, REMOTE_LIST_TIMEOUT_MS),
                cwd,
                env,
                failOnLateExit,
            })(["dolt", "remote", "list", "--json"]);
            if (!result.ok) {
                return { ok: false, error: `${command}: ${result.error}` };
            }
            const parsed = parseJson(command, result.stdout);
            if (!parsed.ok) {
                return parsed;
            }
            try {
                const remotes = array(parsed.value, "$");
                const only = remotes.length === 1 ? nameOf(remotes[0]) : undefined;
                remoteArgs = only === undefined || only === "origin" ? [] : ["--remote", only];
                return { ok: true, value: remotes.length > 0 };
            } catch (error) {
                return { ok: false, error: parseError(command, error) };
            }
        },

        async pull(timeoutMs = CLI_TIMEOUT_MS, left?: () => number): Promise<PullResult> {
            const pulled = await execFor({
                timeoutMs,
                cwd,
                env,
                keepOutputOnExit: true,
                failOnLateExit,
            })(["dolt", "pull", ...remoteArgs]);
            if (!pulled.ok) {
                const said = `${pulled.error}\n${pulled.exit?.stdout ?? ""}`;
                return {
                    ok: false,
                    kind: MERGE_CONFLICT.test(said) ? "conflict" : "pull",
                    error: `bd dolt pull: ${pulled.error}`,
                };
            }
            const limit = Math.min(CONFLICTS_TIMEOUT_MS, timeLeft(left) ?? CONFLICTS_TIMEOUT_MS);
            if (isSpent(limit)) {
                return {
                    ok: false,
                    kind: "unchecked",
                    error: `${ranOutBefore("bd conflicts list --json")}; a conflict is treated as unresolved`,
                };
            }
            return unresolvedConflict(execFor({ timeoutMs: limit, cwd, env, failOnLateExit }));
        },

        async push(timeoutMs = PUSH_TIMEOUT_MS): Promise<PushResult> {
            const exec = execFor({
                timeoutMs: Math.min(timeoutMs, PUSH_TIMEOUT_MS),
                cwd,
                env: { ...env, BEADS_FSCK_TIMEOUT: FSCK_TIMEOUT },
                keepOutputOnExit: true,
                failOnLateExit,
            });
            const result = await exec(["dolt", "push", "--no-adopt", ...remoteArgs]);
            if (result.ok) {
                return NO_REMOTE.test(result.stdout) ? { ok: true, noRemote: true } : { ok: true };
            }
            const said = `${result.error}\n${result.exit?.stdout ?? ""}`;
            return {
                ok: false,
                behind: REJECTED.test(said),
                error: `bd dolt push --no-adopt: ${result.error}`,
            };
        },
    };
}

// The name of a listed remote; an entry without a string name leaves the commands bare.
function nameOf(remote: unknown): string | undefined {
    const name = (remote as { name?: unknown } | null)?.name;
    return typeof name === "string" ? name : undefined;
}

// The pull is not safe to build on until the check says there is no conflict.
async function unresolvedConflict(exec: Exec): Promise<PullResult> {
    const command = "bd conflicts list --json";
    const unchecked = (error: string): PullResult => ({ ok: false, kind: "unchecked", error });
    const result = await exec(["conflicts", "list", "--json"]);
    if (!result.ok) {
        return unchecked(`${command}: ${result.error}; a conflict is treated as unresolved`);
    }
    const parsed = parseJson(command, result.stdout);
    if (!parsed.ok) {
        return unchecked(`${parsed.error}; a conflict is treated as unresolved`);
    }
    let conflicts: number;
    try {
        conflicts = number(object(parsed.value, "$"), "conflicts", "$");
    } catch (error) {
        return unchecked(`${parseError(command, error)}; a conflict is treated as unresolved`);
    }
    return conflicts > 0
        ? {
              ok: false,
              kind: "conflict",
              error: `a conflict is unresolved after the pull: ${conflicts} in ${command}`,
          }
        : { ok: true };
}

// A spawn in a working directory that does not exist fails as a missing binary would, so a
// failed call in a missing Beads directory names the directory instead.
export const cliBeadsSync: BeadsSyncFactory = (config, syncOptions) =>
    beadsSync(
        ({ timeoutMs, ...options }) => {
            const exec = execCommand("bd", timeoutMs, options);
            return async (args, input) => {
                const result = await exec(args, input);
                return result.ok || existsSync(options.cwd)
                    ? result
                    : { ok: false, error: `the Beads directory ${options.cwd} does not exist` };
            };
        },
        config,
        syncOptions,
    );
