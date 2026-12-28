import { describe, expect, it } from "vitest";

import type { ExecFailure } from "../exec.ts";
import {
    causeOf,
    createForgeFailures,
    GH,
    reasonOf,
    TWG,
    twgError,
    wordsOf,
    type ForgeCause,
    type ForgeCli,
} from "./failures.ts";
import authRequired from "./fixtures/bitbucket/error-auth-required.json";
import notFound from "./fixtures/bitbucket/error-not-found.json";
import rateLimit from "./fixtures/bitbucket/error-rate-limit.json";
import server from "./fixtures/bitbucket/error-server.json";
import type { ForgeRepository } from "./forge.ts";

const exit = (code: number, stderr: string, stdout = ""): ExecFailure => ({
    kind: "exit",
    code,
    stdout,
    stderr,
});

const causeOfCommand = (cli: ForgeCli, failure: ExecFailure): ForgeCause =>
    causeOf(cli, { failure, said: cli.said(failure) });

describe("the cause of a failed gh command", () => {
    it.each<[ForgeCause, string, ExecFailure]>([
        ["cli-missing", "no gh on PATH", { kind: "missing", stdout: "", stderr: "" }],
        [
            "login",
            "exit code 4",
            exit(4, "To get started with GitHub CLI, please run: gh auth login"),
        ],
        ["login", "a refused token", exit(1, "gh: Bad credentials (HTTP 401)")],
        ["login", "a refused token of gh pr", exit(1, "HTTP 401: Bad credentials (https://x)")],
        ["timeout", "a timeout", { kind: "timeout", stdout: "", stderr: "" }],
        [
            "network",
            "no connection",
            exit(1, "error connecting to api.github.com\ncheck your internet connection"),
        ],
        [
            "network",
            "no name resolution",
            exit(1, 'Post "https://api.github.com/graphql": dial tcp: lookup api.github.com'),
        ],
        ["network", "a dropped connection", exit(1, 'Post "https://api.github.com/graphql": EOF')],
        ["rate-limit", "HTTP 429", exit(1, "gh: Too Many (HTTP 429)")],
        [
            "rate-limit",
            "a rate limit told with a 403",
            exit(1, "gh: API rate limit exceeded for user ID 1. (HTTP 403)"),
        ],
        ["server", "HTTP 502", exit(1, "HTTP 502: Bad Gateway (https://api.github.com/graphql)")],
        ["server", "a status with no HTTP", exit(1, "non-200 OK status code: 503 Unavailable")],
        ["repository", "HTTP 403", exit(1, "gh: Must have admin rights (HTTP 403)")],
        ["repository", "HTTP 404", exit(1, "gh: Not Found (HTTP 404)")],
        [
            "repository",
            "a repository that is not visible",
            exit(1, "GraphQL: Could not resolve to a Repository with the name 'acme/widgets'."),
        ],
        ["repository", "output past the buffer", { kind: "other", stdout: "", stderr: "" }],
    ])("is %s for %s", (cause, _sign, failure) => {
        expect(causeOfCommand(GH, failure)).toBe(cause);
    });

    it("is the repository's when the answer could not be read", () => {
        expect(causeOf(GH, { said: null })).toBe("repository");
    });

    it("is read from an error that came in the place of the data", () => {
        const said = { message: "API rate limit exceeded for user ID 1." };
        expect(causeOf(GH, { said })).toBe("rate-limit");
    });

    it.each(["acme/rate-limit", "acme/http-502", "acme/eof", "acme/rate_limit"])(
        "is not read from the name of the repository %s",
        (name) => {
            const stderr = `GraphQL: Could not resolve to a Repository with the name '${name}'.`;
            expect(causeOfCommand(GH, exit(1, stderr))).toBe("repository");
        },
    );
});

describe("the cause of a failed twg command", () => {
    const answer = (value: unknown): ExecFailure => exit(1, "", JSON.stringify(value));

    it.each<[ForgeCause, string, ExecFailure]>([
        ["cli-missing", "no twg on PATH", { kind: "missing", stdout: "", stderr: "" }],
        ["login", "exit code 77", exit(77, "")],
        ["login", "AUTH_REQUIRED", answer(authRequired)],
        ["login", "AUTH_INVALID", answer({ ok: false, error: { code: "AUTH_INVALID" } })],
        ["timeout", "a timeout", { kind: "timeout", stdout: "", stderr: "" }],
        ["network", "a network code", answer({ ok: false, error: { code: "ECONNRESET" } })],
        ["rate-limit", "HTTP 429", answer(rateLimit)],
        ["server", "HTTP 503", answer(server)],
        ["repository", "HTTP 404", answer(notFound)],
        [
            "rate-limit",
            "a status beside the message",
            answer({ ok: false, error: { message: "Bitbucket API error: 429", statusCode: 429 } }),
        ],
        [
            "rate-limit",
            "a status in a message in plain text",
            exit(1, "Error: Bitbucket API error: 429\n"),
        ],
        [
            "server",
            "a status that the message does not give",
            answer({ ok: false, error: { message: "Try again later.", statusCode: 503 } }),
        ],
        [
            "repository",
            "a status of one repository",
            answer({ ok: false, error: { message: "Resource not found.", statusCode: 404 } }),
        ],
        ["repository", "exit code 3", exit(3, "", '{"values":[],"partial":true}')],
        ["repository", "a flag it does not know", exit(1, "error: unknown option '--bogus'\n")],
        ["repository", "exit code 4, the login one of gh", exit(4, "")],
    ])("is %s for %s", (cause, _sign, failure) => {
        expect(causeOfCommand(TWG, failure)).toBe(cause);
    });

    it("reads no error from an answer that holds none", () => {
        expect(twgError('{"values":[]}')).toBeNull();
        expect(twgError("null")).toBeNull();
        expect(twgError("<html>")).toBeNull();
    });
});

it("shows an error given as data, whatever it leaves out", () => {
    expect(wordsOf({ code: "AUTH_REQUIRED", message: "No login." })).toBe(
        "No login. (AUTH_REQUIRED)",
    );
    expect(wordsOf(twgError('{"ok":false}') ?? { message: "" })).toBe("it gives no reason");
});

describe("the reason", () => {
    it.each<[ForgeCli, ForgeCause, string]>([
        [GH, "login", "gh repo view: refused; run `gh auth login`"],
        [GH, "cli-missing", "gh repo view: refused; install `gh`"],
        [GH, "cli-version", "gh repo view: refused; upgrade `gh`"],
        [TWG, "login", "gh repo view: refused; run `twg setup bitbucket`"],
        [TWG, "cli-missing", "gh repo view: refused; install `twg`"],
        [GH, "network", "gh repo view: refused"],
    ])("says what to do when it is known: $command, %s", (cli, cause, reason) => {
        expect(reasonOf(cli, cause, "gh repo view: refused\n".trimEnd())).toBe(reason);
    });
});

describe("the registry", () => {
    const WIDGETS: ForgeRepository = { forge: "github", owner: "acme", name: "widgets" };
    const GADGETS: ForgeRepository = { ...WIDGETS, name: "gadgets" };
    const ON_BITBUCKET: ForgeRepository = { ...WIDGETS, forge: "bitbucket" };

    it("keeps a failure of one repository to it, whatever the case of its name", () => {
        const failures = createForgeFailures();
        failures.record(WIDGETS, { cause: "repository", reason: "gone" });
        const kept = {
            forge: "github",
            repository: { owner: "acme", name: "widgets" },
            cause: "repository",
            reason: "gone",
        };
        expect(failures.of({ ...WIDGETS, owner: "Acme", name: "Widgets" })).toEqual(kept);
        expect(failures.of(GADGETS)).toBeNull();
        expect(failures.of(ON_BITBUCKET)).toBeNull();
        expect(failures.all()).toEqual([kept]);
    });

    it("gives a failure of the whole forge for each of its repositories, before their own", () => {
        const failures = createForgeFailures();
        failures.record(WIDGETS, { cause: "repository", reason: "gone" });
        failures.record(GADGETS, { cause: "login", reason: "no login" });
        const wide = { forge: "github", repository: null, cause: "login", reason: "no login" };
        expect(failures.of(WIDGETS)).toEqual(wide);
        expect(failures.of(GADGETS)).toEqual(wide);
        expect(failures.of(ON_BITBUCKET)).toBeNull();
        expect(failures.all()).toHaveLength(2);
    });

    it("keeps the first failure of a reach, on one line", () => {
        const failures = createForgeFailures();
        failures.record(WIDGETS, { cause: "network", reason: "no\n  connection\n" });
        failures.record(GADGETS, { cause: "server", reason: "later" });
        expect(failures.all()).toEqual([
            { forge: "github", repository: null, cause: "network", reason: "no connection" },
        ]);
    });
});
