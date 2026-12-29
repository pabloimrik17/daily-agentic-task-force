// The failed forge reads of one run of the pipeline, and what each one says of the forge (design D4
// of choose-forge-per-repository). They are kept by the identity of the repository, never by a
// directory: the same repository is read from its checkout and from its worktrees.

import type { ExecFailure } from "../exec.ts";
import type { ForgeName, ForgeRepository } from "./forge.ts";
import { MINIMUM_GH_VERSION } from "./port.ts";

export type ForgeCause =
    | "cli-missing"
    | "cli-version"
    | "login"
    | "timeout"
    | "network"
    | "rate-limit"
    | "server"
    | "repository"; // the only one that says nothing of the forge's other repositories

export interface ForgeFailure {
    forge: ForgeName;
    repository: { owner: string; name: string } | null; // null: the whole forge
    cause: ForgeCause;
    reason: string; // one line: the command, its error and, when known, what to do
}

export interface ForgeFailures {
    // The cause gives the reach. The first failure of a reach is kept, whatever fails later.
    record: (repository: ForgeRepository, failure: Pick<ForgeFailure, "cause" | "reason">) => void;
    of: (repository: ForgeRepository) => ForgeFailure | null; // the one of the whole forge first
    all: () => ForgeFailure[]; // in the order they were met
}

// Both forges read an owner and a repository name without regard to case.
const keyOf = ({ forge, owner, name }: ForgeRepository): string =>
    `${forge}:${owner}/${name}`.toLowerCase();

export const createForgeFailures = (): ForgeFailures => {
    const kept = new Map<string, ForgeFailure>();
    return {
        record(repository, { cause, reason }): void {
            const { forge, owner, name } = repository;
            const reach = cause === "repository" ? { owner, name } : null;
            const key = reach === null ? forge : keyOf(repository);
            if (kept.has(key)) {
                return;
            }
            const line = reason.trim().replaceAll(/\s*\n\s*/g, " ");
            kept.set(key, { forge, repository: reach, cause, reason: line });
        },
        of: (repository) => kept.get(repository.forge) ?? kept.get(keyOf(repository)) ?? null,
        all: () => kept.values().toArray(),
    };
};

/** An error as the forge or its CLI gave it, without the words of the runner around it. */
export interface ForgeError {
    code?: string;
    message: string;
    status?: number; // of HTTP, when it is given beside the message
}

// What a failed read shows. Neither is read from the runner's own text, which holds the command: a
// branch name in it could read as a sign.
export interface FailedRead {
    failure?: ExecFailure; // absent when the command itself succeeded
    said: ForgeError | null; // null when the answer could not be read
}

/** `said` as a reason shows it. */
export const wordsOf = ({ code, message }: ForgeError): string => {
    const words = message.trim() || "it gives no reason";
    return code ? `${words} (${code})` : words;
};

/** Where the CLI of one forge differs from the other's. */
export interface ForgeCli {
    command: string;
    version: RegExp; // finds the three numbers of its version in what `--version` prints
    oldest: string; // the oldest version supported
    login: { exit: number; code?: RegExp };
    remedies: Partial<Record<ForgeCause, string>>;
    said: (failure: ExecFailure) => ForgeError;
}

export const GH: ForgeCli = {
    command: "gh",
    version: /^gh version (\d+)\.(\d+)\.(\d+)/m,
    oldest: MINIMUM_GH_VERSION,
    login: { exit: 4 },
    remedies: {
        "cli-missing": "install `gh`",
        "cli-version": "upgrade `gh`",
        login: "run `gh auth login`",
    },
    said: ({ stderr }) => ({ message: stderr }),
};

const text = (value: unknown): string => (typeof value === "string" ? value : "");
const statusIn = (value: unknown): Pick<ForgeError, "status"> =>
    typeof value === "number" ? { status: value } : {};

/** The error in an answer of `twg` with `ok: false`, or null when `printed` holds none. */
export const twgError = (printed: string): ForgeError | null => {
    try {
        const { ok, error } = JSON.parse(printed) as {
            ok?: unknown;
            error?: { code?: unknown; message?: unknown; statusCode?: unknown } | null;
        };
        if (ok !== false) {
            return null;
        }
        const { code, message, statusCode } = error ?? {};
        return { code: text(code), message: text(message), ...statusIn(statusCode) };
    } catch {
        return null;
    }
};

export const TWG: ForgeCli = {
    command: "twg",
    // The version on the first line that holds nothing else or, with no such line, the first one
    // anywhere: an update notice may name others. What `twg` prints is not known, so no form of it
    // is required.
    version:
        /^(?:[\s\S]*?^(?=(?:twg(?:-cli)?[ /:]+)?(?:version:? +)?v?\d+\.\d+\.\d+(?:[-+][\w.+-]*)? *(?:\(.*\) *)?$))?[\s\S]*?(?<![\d.])(\d+)\.(\d+)\.(\d+)(?!\d)/im,
    oldest: "1.6.2",
    login: { exit: 77, code: /^AUTH_/ },
    remedies: {
        "cli-missing": "install `twg`",
        "cli-version": "upgrade `twg`",
        login: "run `twg setup bitbucket`",
    },
    said: ({ stdout, stderr }) => twgError(stdout) ?? twgError(stderr) ?? { message: stderr },
};

interface Signs {
    kind?: ExecFailure["kind"];
    exit?: number;
    status: number | null; // of HTTP
    code: string;
    message: string;
}

const HTTP_STATUS = /\b(?:HTTP|status code:?|API error:) (\d{3})\b/i;

// Every phrase holds a space or a mark that no name of a repository can have: "Could not resolve to a
// Repository with the name 'acme/widgets'" is one repository's failure.
const NETWORK =
    /error connecting to|dial tcp|no such host|could not resolve host|connection (?:refused|reset|timed out)|network is (?:down|unreachable)|no route to host|i\/o timeout|handshake timeout|deadline exceeded|socket hang up|: (?:unexpected )?EOF\b|x509: /i;
const NETWORK_CODE =
    /\bE(?:CONN(?:REFUSED|RESET|ABORTED)|NOTFOUND|TIMEDOUT|AI_AGAIN|(?:HOST|NET)UNREACH)\b/;

const RATE_LIMIT = /rate limit|too many requests/i;

const UNAUTHORIZED = 401;
const TOO_MANY_REQUESTS = 429;
const SERVER_ERROR = 500; // the first one of them

// The first row that matches. A version that is too old has none: `twg` is asked for it before any
// other command, and `gh` only once no row explains a failure.
const CAUSES: readonly [ForgeCause, (signs: Signs, cli: ForgeCli) => boolean][] = [
    ["cli-missing", ({ kind }): boolean => kind === "missing"],
    [
        "login",
        ({ exit, status, code }, { login }): boolean =>
            exit === login.exit || status === UNAUTHORIZED || login.code?.test(code) === true,
    ],
    ["timeout", ({ kind }): boolean => kind === "timeout"],
    [
        "network",
        ({ code, message }): boolean =>
            NETWORK.test(message) || NETWORK_CODE.test(`${code} ${message}`),
    ],
    [
        "rate-limit",
        ({ status, code, message }): boolean =>
            status === TOO_MANY_REQUESTS || RATE_LIMIT.test(message) || code.includes("RATE_LIMIT"),
    ],
    ["server", ({ status }): boolean => status !== null && status >= SERVER_ERROR],
];

const statusOf = ({ status, message }: ForgeError): number | null => {
    const told = HTTP_STATUS.exec(message)?.[1];
    return status ?? (told === undefined ? null : Number(told));
};

const signsOf = ({ failure, said }: FailedRead): Signs => ({
    kind: failure?.kind,
    exit: failure?.code,
    status: said && statusOf(said),
    code: said?.code ?? "",
    message: said?.message ?? "",
});

/** The cause of a failed read; "repository", the narrow reach, for whatever no sign explains. */
export const causeOf = (cli: ForgeCli, failed: FailedRead): ForgeCause => {
    const signs = signsOf(failed);
    return CAUSES.find(([, matches]) => matches(signs, cli))?.[0] ?? "repository";
};

/** `error` with what to do about `cause`, when the runner knows it. */
export const reasonOf = (cli: ForgeCli, cause: ForgeCause, error: string): string => {
    const remedy = cli.remedies[cause];
    return remedy === undefined ? error : `${error.trimEnd()}; ${remedy}`;
};
