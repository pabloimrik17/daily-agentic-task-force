// The loop's side of a host request. Every failure is a value, so the calls to several hosts can
// run side by side. No reason holds a path of the person's machines.

import { randomUUID } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { Result } from "../result.ts";
import { errorText } from "../update/copy.ts";
import { oneLine } from "../update/install.ts";
import type {
    CopyResult,
    HostContract,
    HostFailure,
    HostRunResult,
    NotStarted,
} from "./contract.ts";
import { underHome, type HostState } from "./inventory.ts";
import {
    HOST_REQUEST_SCHEMA,
    parseHostAnswer,
    type AnswerTo,
    type HostRequest,
} from "./request.ts";

const LIMIT_MS: Record<HostRequest["op"], number> = {
    status: 120_000,
    launch: 600_000,
    compare: 330_000,
    discard: 180_000,
    transition: 300_000,
    push: 300_000,
};

// From this size a request is copied to the host as a file instead of going in the command line.
const LARGE_BYTES = 64 * 1024;

const REMOVE_MS = 10_000;

const DETAIL_CHARS = 200;

export interface HostAsker {
    contract: HostContract;
    runner: string | null; // AUTONOMOUS_HOST_RUNNER, which wins over the other two
    inventory: readonly HostState[] | null; // the last one of this process
    // What the host's install is picked by, when no inventory gives the runner's path: the
    // marketplace of the loop's own install or, with none, the version of the copy that runs.
    marketplace: () => Promise<Result<string | null>>;
    version: string | null;
}

// Each reason names the host. With no answer, `started` says whether it may have done the request.
export type HostReply<R extends HostRequest> =
    | { kind: "answered"; answer: AnswerTo<R> } // the host's own `ok: false` included
    | ({ kind: "unreachable"; reason: string } & NotStarted) // no connection, or no answer within the limit
    | ({ kind: "other-schema"; schema: string; reason: string } & NotStarted) // out until the loop's process ends
    // The runner failed, or what it printed is no answer. It may have done its work all the same.
    | ({ kind: "failed"; reason: string } & NotStarted);

// `limitMs` only shortens the request's own limit.
export type AskHost = <R extends HostRequest>(
    label: string,
    request: R,
    limitMs?: number,
) => Promise<HostReply<R>>;

// Where the runner is: words for the host's shell, and the line there that sets `run` from them.
interface Locator {
    line: string;
    words: string[];
    missing: string; // the reason when the line finds no install
}

const CLAUDE_FAILED = 90;
const NOT_INSTALLED = 91;

// All that a host with no `bun` prints: the line of its shell, which exits with this code.
const NOT_FOUND = 127;
const NO_BUN = /^sh: (?:(?:line )?\d+: )?bun: (?:command )?not found$/;

const KNOWN = 'case "$1" in /*) run="$1" ;; *) run="$HOME/$1" ;; esac';

// The install the inventory would pick, without updating it. `$1` is its id and `$2` its version;
// `-` for the one that does not count.
const PICK = `const [id, version] = process.argv.slice(-2);
const installs = JSON.parse(await Bun.stdin.text());
const found = installs.find((entry) => entry.scope === "user" && entry.id.startsWith("autonomous@") && (id === "-" ? entry.version === version : entry.id === id));
if (found === undefined) process.exit(${NOT_INSTALLED});
console.log(found.installPath);`;

const FIND = `list=$(claude plugin list --json </dev/null) || exit ${CLAUDE_FAILED}
dir=$(printf '%s' "$list" | bun -e '${PICK}' "$1" "$2") || exit $?
run="$dir/src/run.ts"`;

// `$3` is the request or, for a large one, the name of its copy in the host's home.
const INLINE = 'request="$3"';
const COPIED = `request="$HOME/$3"; trap 'rm -f "$request"' EXIT`;

function script(take: string, locate: string): string {
    return `${take}\n${locate}\nbun "$run" --host-request "$request"`;
}

function known(path: string): Locator {
    return { line: KNOWN, words: [underHome(path), "-"], missing: "" };
}

async function locator(asker: HostAsker, label: string): Promise<Result<Locator>> {
    const wanted = label.toLowerCase();
    const path =
        asker.runner ??
        asker.inventory?.find((host) => host.label.toLowerCase() === wanted)?.runner;
    if (path !== undefined) {
        return { ok: true, value: known(path) };
    }
    const own = await asker.marketplace();
    if (!own.ok) {
        return { ok: false, error: withDetail("the loop's own install cannot be read", own.error) };
    }
    if (own.value !== null) {
        const missing = `autonomous is not installed from the marketplace ${own.value} there`;
        return {
            ok: true,
            value: { line: FIND, words: [`autonomous@${own.value}`, "-"], missing },
        };
    }
    const { version } = asker;
    return version === null
        ? { ok: false, error: "the version of the copy the loop runs cannot be read" }
        : {
              ok: true,
              value: {
                  line: FIND,
                  words: ["-", version],
                  missing: `autonomous ${version} is not installed there`,
              },
          };
}

// A detail with a slash can hold a path, and a path with a space has no end to cut it at, so the
// whole detail goes.
function withDetail(what: string, detail: string): string {
    const line = oneLine(detail);
    return line === "" || /[/\\]/.test(line) ? what : `${what}: ${line.slice(0, DETAIL_CHARS)}`;
}

function failed(label: string, what: string): { kind: "failed"; reason: string } {
    return { kind: "failed", reason: `${label}: ${what}` };
}

function notStarted(label: string, what: string) {
    return { ...failed(label, what), started: false } as const;
}

// The contract's reasons already name the host.
function withoutHost(label: string, reason: string): string {
    return reason.startsWith(label) ? reason.slice(label.length).replace(/^:?\s+/, "") : reason;
}

function noAnswer(label: string, failure: HostFailure, limitMs: number) {
    const detail = withoutHost(label, failure.reason);
    const known: NotStarted = failure.started === false ? { started: false } : {};
    if (failure.kind === "error") {
        return { ...failed(label, withDetail("the request got no answer", detail)), ...known };
    }
    const what =
        failure.kind === "timed-out"
            ? `no answer within ${limitMs / 1000} s`
            : withDetail("no connection", detail);
    return { kind: "unreachable", reason: `${label}: ${what}`, ...known } as const;
}

function firstLine(text: string): string {
    return text.trim().split("\n", 1)[0] ?? "";
}

function runnerFailed(
    label: string,
    result: Extract<HostRunResult, { kind: "failed" }>,
    located: Locator,
) {
    if (located.line === FIND && result.code === NOT_INSTALLED) {
        return notStarted(label, located.missing);
    }
    if (located.line === FIND && result.code === CLAUDE_FAILED) {
        return notStarted(label, withDetail("claude plugin list failed", firstLine(result.stderr)));
    }
    const printed = firstLine(result.stderr) || firstLine(result.stdout);
    const what = withDetail(`the runner failed with exit code ${result.code}`, printed);
    const isNoBun =
        result.code === NOT_FOUND && result.stdout === "" && NO_BUN.test(result.stderr.trim());
    return isNoBun ? notStarted(label, what) : failed(label, what);
}

function readAnswer<R extends HostRequest>(
    label: string,
    stdout: string,
    request: R,
): HostReply<R> {
    const parsed = parseHostAnswer(stdout, request);
    if (parsed.kind === "answer") {
        return { kind: "answered", answer: parsed.answer };
    }
    if (parsed.kind === "invalid") {
        return failed(label, withDetail("its answer cannot be read", parsed.error));
    }
    const { schema } = parsed;
    if (schema === HOST_REQUEST_SCHEMA) {
        const reason = `${label} does not read ${schema}, which this loop asks with`;
        return { kind: "other-schema", schema, reason, started: false };
    }
    const reason = `${label} answers with ${schema}, which this loop does not read`;
    return { kind: "other-schema", schema, reason };
}

async function copyRequest(
    contract: HostContract,
    label: string,
    json: string,
    remote: string,
    limitMs: number,
): Promise<CopyResult> {
    const dir = await mkdtemp(join(tmpdir(), "autonomous-host-request-"));
    try {
        const local = join(dir, "request.json");
        await writeFile(local, json);
        return await contract.copyTo(label, local, remote, limitMs);
    } finally {
        await rm(dir, { recursive: true, force: true });
    }
}

// The line on the host removes the copy when it ends. With no answer nothing says that it did, so
// the copy is removed again, unless the host cannot be reached. True when that removal did not
// succeed.
async function didFailToRemoveCopy(
    contract: HostContract,
    label: string,
    remote: string,
    result: HostRunResult | CopyResult,
): Promise<boolean> {
    if (result.kind !== "timed-out" && result.kind !== "error") {
        return false;
    }
    const argv = ["sh", "-c", 'rm -f "$HOME/$1"', "sh", remote];
    const removed = await contract.run(label, argv, REMOVE_MS).catch(() => undefined);
    return removed?.kind !== "succeeded";
}

function sending(take: string, located: Locator, word: string): string[] {
    return ["sh", "-c", script(take, located.line), "sh", ...located.words, word];
}

async function sendCopied(
    contract: HostContract,
    label: string,
    json: string,
    located: Locator,
    deadline: number,
): Promise<{ result: HostRunResult; mayRemain: boolean }> {
    // In the home itself, since `rex cp` does not say that it creates a missing folder.
    const remote = `.autonomous-request-${randomUUID()}.json`;
    const copied = await copyRequest(contract, label, json, remote, deadline - Date.now());
    const result: HostRunResult =
        copied.kind === "succeeded"
            ? await sendBefore(contract, label, sending(COPIED, located, remote), deadline)
            : copied;
    return { result, mayRemain: await didFailToRemoveCopy(contract, label, remote, result) };
}

async function sendBefore(
    contract: HostContract,
    label: string,
    argv: string[],
    deadline: number,
): Promise<HostRunResult> {
    const left = deadline - Date.now();
    return left <= 0
        ? { kind: "timed-out", reason: `${label}: no time left for the request`, started: false }
        : contract.run(label, argv, left);
}

// A large request goes as a copy.
async function send(
    contract: HostContract,
    label: string,
    json: string,
    located: Locator,
    deadline: number,
): Promise<{ result: HostRunResult; mayRemain: boolean }> {
    if (Buffer.byteLength(json) >= LARGE_BYTES) {
        return sendCopied(contract, label, json, located, deadline);
    }
    const argv = sending(INLINE, located, json);
    return { result: await sendBefore(contract, label, argv, deadline), mayRemain: false };
}

async function ask<R extends HostRequest>(
    asker: HostAsker,
    label: string,
    request: R,
    shorterMs: number | undefined,
): Promise<HostReply<R>> {
    const { contract } = asker;
    const ownMs = LIMIT_MS[request.op];
    const limitMs = shorterMs === undefined ? ownMs : Math.min(ownMs, shorterMs);
    const deadline = Date.now() + limitMs;
    const located = await locator(asker, label);
    if (!located.ok) {
        return notStarted(label, located.error);
    }
    const json = JSON.stringify(request);
    const { result, mayRemain } = await send(contract, label, json, located.value, deadline);
    if (result.kind === "succeeded") {
        return readAnswer(label, result.stdout, request);
    }
    if (result.kind === "failed") {
        return runnerFailed(label, result, located.value);
    }
    const none = noAnswer(label, result, limitMs);
    return mayRemain
        ? { ...none, reason: `${none.reason}; its copy of the request may remain there` }
        : none;
}

// One contract call for the request, besides the copy of a large one. It never rejects.
export async function askHost<R extends HostRequest>(
    asker: HostAsker,
    label: string,
    request: R,
    limitMs?: number,
): Promise<HostReply<R>> {
    try {
        return await ask(asker, label, request, limitMs);
    } catch (error) {
        return failed(label, withDetail("the request could not be made", errorText(error)));
    }
}
