import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import type { AttemptId } from "../attempts/record.ts";
import { attemptDir, logbookEntryPath, writeRecord } from "../attempts/state.ts";
import { record, tempState as temporaryState } from "../attempts/test-fixtures.ts";
import { toExecResult, type Exec, type ExecFailure, type ExecResult } from "../exec.ts";
import { config, task, trackers } from "../label-triage/test-fixtures.ts";
import { runLog } from "../logbook/logbook.ts";
import type { HeldPullRequest } from "./contract.ts";
import type { ForgeCause } from "./failures.ts";
import authRequired from "./fixtures/bitbucket/error-auth-required.json";
import notFound from "./fixtures/bitbucket/error-not-found.json";
import rateLimit from "./fixtures/bitbucket/error-rate-limit.json";
import server from "./fixtures/bitbucket/error-server.json";
import created from "./fixtures/bitbucket/pr-create.json";
import commentsGet from "./fixtures/bitbucket/pr-get-comments.json";
import draftGet from "./fixtures/bitbucket/pr-get-draft.json";
import declined from "./fixtures/bitbucket/pr-query-declined.json";
import empty from "./fixtures/bitbucket/pr-query-empty.json";
import forkAndSimilar from "./fixtures/bitbucket/pr-query-fork-and-similar.json";
import merged from "./fixtures/bitbucket/pr-query-merged.json";
import openDraft from "./fixtures/bitbucket/pr-query-open-draft.json";
import pageOne from "./fixtures/bitbucket/pr-query-page-1.json";
import pageTwo from "./fixtures/bitbucket/pr-query-page-2.json";
import partialEmpty from "./fixtures/bitbucket/pr-query-partial-empty.json";
import superseded from "./fixtures/bitbucket/pr-query-superseded.json";
import repositoryGet from "./fixtures/bitbucket/repo-get.json";
import { createForges, type Forges } from "./forges.ts";
import { perform, REVIEW_OPERATIONS } from "./operations.ts";
import type { PullRequests } from "./port.ts";
import { fakeForgeExecs, fakeTwg, refusedByTwg } from "./test-fixtures.ts";
import type { LogReport } from "../logbook/report.ts";

const REPOSITORY = "/work/widgets";
const GADGETS = "/work/gadgets";
const ON_GITHUB = "/work/scratch";
const BRANCH = "feature/x-1";

const ORIGINS = {
    [REPOSITORY]: "https://someone@bitbucket.org/acme/widgets.git",
    [GADGETS]: "git@bitbucket.org:acme/gadgets.git",
    [ON_GITHUB]: "git@github.com:acme/scratch.git",
};

const FILES = mkdtempSync(path.join(tmpdir(), "autonomous-bitbucket-"));
afterAll(() => {
    rmSync(FILES, { recursive: true, force: true });
});
const BODY = path.join(FILES, "body.md");
writeFileSync(BODY, "<!-- autonomous:logbook a -->\nThe text.");

const json = (value: unknown): ExecResult => ({ ok: true, stdout: JSON.stringify(value) });

const flag = (args: string[], name: string): string => args[args.indexOf(name) + 1] ?? "";

type Answer = (args: string[]) => unknown;

const isResult = (given: unknown): given is ExecResult =>
    typeof given === "object" && given !== null && ("stdout" in given || "failure" in given);

const VERSION: ExecResult = { ok: true, stdout: "1.6.2\n" };

const idle: Exec = async () => Promise.resolve(json([]));

// `answer` gives what `twg` answers, as JSON or as the result of the command.
const setup = (
    answer: Answer,
    version: ExecResult = VERSION,
): {
    forges: Forges;
    port: PullRequests;
    commands: string[][];
    versions: string[];
    directories: Set<string>;
} => {
    const commands: string[][] = [];
    const versions: string[] = [];
    const directories = new Set<string>();
    const twg =
        (directory: string): Exec =>
        async (args) => {
            directories.add(directory);
            if (args[0] === "--version") {
                versions.push(args.join(" "));
                return Promise.resolve(version);
            }
            commands.push(args);
            const given = answer(args);
            return Promise.resolve(isResult(given) ? given : json(given));
        };
    const forges = createForges(fakeForgeExecs({ origins: ORIGINS, twg, gh: () => idle }));
    return { forges, port: forges.pullRequests(REPOSITORY), commands, versions, directories };
};

const exit = (code: number, value: unknown): ExecResult => ({
    ok: false,
    error: "twg failed: Command failed",
    failure: { kind: "exit", code, stdout: JSON.stringify(value), stderr: "" },
});

const FAILED = { ok: false, error: expect.stringMatching(/^twg bitbucket /) as string };

// A listing of the state asked for, and an empty one for the others.
const only =
    (state: string, listing: unknown): Answer =>
    (args) =>
        flag(args, "--state") === state ? listing : empty;

const [ENTRY] = openDraft.values;
const listing = (values: unknown[], rest?: object): { values: unknown[] } => ({
    values,
    ...(rest ?? { page: 1, pagelen: 50, size: values.length, hasNextPage: false }),
});
const numbered = (...ids: number[]): object[] => ids.map((id) => ({ ...ENTRY, id }));
const DRAFT = {
    number: 7,
    title: "Add the widget export",
    url: "https://bitbucket.org/acme/widgets/pull-requests/7",
};

describe("every command", () => {
    it("names the repository, asks for whole JSON and runs outside the checkout", async () => {
        const { port, commands, directories } = setup(([, topic, command]) => {
            if (topic === "repo") return repositoryGet;
            return command === "query" ? empty : commentsGet;
        });
        await port.defaultBranch();
        await port.findAny(BRANCH);
        await port.summary(7);
        await port.open({ base: "main", branch: BRANCH, title: "T", bodyFile: BODY });
        await port.edit(7, { bodyFile: BODY });
        await port.ready(7);
        await port.comment(7, BODY);
        await port.comments(7);
        expect(commands).toHaveLength(11);
        for (const args of commands) {
            expect(args[0]).toBe("bitbucket");
            expect(args.join(" ")).toContain(
                "--workspace acme --repo widgets -o json --output-summary none",
            );
        }
        expect([...directories]).toEqual([tmpdir()]);
    });
});

describe("the lookups", () => {
    it("ask for each state of the branch, the open one first", async () => {
        const { port, commands, forges } = setup(() => empty);
        expect(await port.find(BRANCH)).toEqual({ ok: true, value: null });
        expect(await port.findAny(BRANCH)).toEqual({ ok: true, value: null });
        expect(forges.failures()).toEqual([]);
        expect(commands.map((args) => flag(args, "--state"))).toEqual([
            "OPEN",
            "OPEN",
            "MERGED",
            "DECLINED",
            "SUPERSEDED",
        ]);
        expect(commands[0]?.slice(0, 11)).toEqual(
            `bitbucket pull-requests query --source ${BRANCH} --state OPEN --limit 100 --page 1`.split(
                " ",
            ),
        );
    });

    it.each([
        ["OPEN", openDraft, 7, "OPEN"],
        ["MERGED", merged, merged.values[0]?.id, "MERGED"],
        ["DECLINED", declined, declined.values[0]?.id, "CLOSED"],
        ["SUPERSEDED", superseded, superseded.values[0]?.id, "CLOSED"],
    ])("find one that is %s", async (state, held, number, lifecycle) => {
        const { port } = setup(only(state, held));
        expect(await port.findAny(BRANCH)).toMatchObject({
            ok: true,
            value: { number, state: lifecycle },
        });
        const open = await port.find(BRANCH);
        expect(open).toEqual({ ok: true, value: state === "OPEN" ? DRAFT : null });
    });

    it("skip a fork and a similar branch, and one whose fork was deleted", async () => {
        // Its commit goes with its repository.
        const source = { ...ENTRY?.source, repository: null, commit: null };
        const values = [...forkAndSimilar.values, { ...ENTRY, id: 8, source }];
        const { port, forges } = setup(only("OPEN", listing(values)));
        expect(await port.find(BRANCH)).toEqual({ ok: true, value: null });
        expect(forges.failures()).toEqual([]);
    });

    it("take the repository whatever the case of its name", async () => {
        const source = { ...ENTRY?.source, repository: { full_name: "Acme/Widgets" } };
        const { port } = setup(() => listing([{ ...ENTRY, source }]));
        expect(await port.find(BRANCH)).toEqual({ ok: true, value: DRAFT });
    });

    it("give the highest number, wherever it is", async () => {
        const { port } = setup(() => listing(numbered(5, 9, 7)));
        expect(await port.find(BRANCH)).toMatchObject({ value: { number: 9 } });
    });

    it("give the later state of one that moves meanwhile", async () => {
        const { port } = setup((args) => {
            const state = flag(args, "--state");
            return ["OPEN", "MERGED"].includes(state) ? listing([{ ...ENTRY, state }]) : empty;
        });
        expect(await port.findAny(BRANCH)).toMatchObject({ value: { number: 7, state: "MERGED" } });
    });

    it("read on after a page shorter than the limit", async () => {
        const { port, commands } = setup((args) =>
            flag(args, "--page") === "1" ? pageOne : pageTwo,
        );
        expect(await port.find(BRANCH)).toEqual({ ok: true, value: DRAFT });
        expect(commands).toHaveLength(2);
    });

    it("read on after a page that names a next one, though the size is reached", async () => {
        const [first, second] = [numbered(7), numbered(9)];
        const pages = [
            listing(first, { page: 1, pagelen: 1, size: 1, hasNextPage: true }),
            listing(second, { page: 2, pagelen: 1, size: 2, hasNextPage: false }),
        ];
        const { port, commands } = setup((args) => pages[Number(flag(args, "--page")) - 1]);
        expect(await port.find(BRANCH)).toMatchObject({ ok: true, value: { number: 9 } });
        expect(commands).toHaveLength(2);
    });

    it("read on until an empty page when nothing tells how many there are", async () => {
        const pages = [numbered(9), numbered(7), []];
        const { port, commands } = setup((args) =>
            listing(pages[Number(flag(args, "--page")) - 1] ?? [], {}),
        );
        expect(await port.find(BRANCH)).toMatchObject({ value: { number: 9 } });
        expect(commands).toHaveLength(3);
    });

    const unsourced: Record<string, unknown> = { ...ENTRY?.source };
    delete unsourced.repository;

    it.each<[string, Answer]>([
        ["a partial answer", (): unknown => partialEmpty],
        [
            "partial data",
            (): unknown => listing([], { size: 0, hasNextPage: false, partial: true }),
        ],
        ["ok: false with exit code 0", (): unknown => ({ ...empty, ok: false })],
        ["a bare list, which twg cuts with no sign of it", (): unknown => []],
        ["no list", (): unknown => ({ page: 1, pagelen: 50, size: 0, hasNextPage: false })],
        ["exit code 3 with a readable answer", (): unknown => exit(3, empty)],
        ["an empty page before the size", (): unknown => listing([], { size: 2 })],
        [
            "an empty page that names a next one",
            (): unknown => listing([], { size: 0, hasNextPage: true }),
        ],
        [
            "a last page before the size",
            (args): unknown =>
                listing(flag(args, "--page") === "1" ? numbered(9) : [], {
                    size: 3,
                    hasNextPage: false,
                }),
        ],
        ["the same page for ever", (): unknown => listing(numbered(9), {})],
        ["the same page before the size", (): unknown => listing(numbered(9), { size: 3 })],
        [
            "pages without end",
            (args): unknown => listing(numbered(Number(flag(args, "--page"))), {}),
        ],
        ["another state than the one asked for", (): unknown => merged],
        ["no source repository", (): unknown => listing([{ ...ENTRY, source: unsourced }])],
    ])("fail with %s, and never answer none", async (_case, answer) => {
        const { port, forges } = setup(answer);
        expect(await port.find(BRANCH)).toEqual(FAILED);
        expect(await port.findAny(BRANCH)).toEqual(FAILED);
        expect(forges.failures()).toEqual([
            expect.objectContaining({
                forge: "bitbucket",
                repository: { owner: "acme", name: "widgets" },
                cause: "repository",
            }),
        ]);
    });

    it("stop at the first state that fails", async () => {
        const { port, commands } = setup(only("OPEN", {}));
        expect(await port.findAny(BRANCH)).toEqual(FAILED);
        expect(commands).toHaveLength(1);
    });
});

it("reads the default branch and the summary of a draft", async () => {
    const { port } = setup(([, topic]) => (topic === "repo" ? repositoryGet : draftGet));
    expect(await port.defaultBranch()).toEqual({ ok: true, value: "main" });
    expect(await port.summary(7)).toEqual({
        ok: true,
        value: { state: "OPEN", draft: true, base: "main", head: "0a1b2c3d4e5f" },
    });
});

// The repository or the pull request that was asked for, with `change` in it.
const answering =
    (change: object): Answer =>
    ([, topic]) => ({ ...(topic === "repo" ? repositoryGet : draftGet), ...change });

describe("an answer about one resource", () => {
    it.each([
        ["that refuses with exit code 0", { ok: false }],
        ["that is partial", { partial: true }],
    ])("%s is a failed read, whatever it holds", async (_case, change) => {
        const { port } = setup(answering(change));
        expect(await port.defaultBranch()).toEqual(FAILED);
        // A new one: the first failure would answer for the second read.
        const { port: another, forges } = setup(answering(change));
        expect(await another.summary(7)).toEqual(FAILED);
        expect(forges.failures()).toEqual([expect.objectContaining({ cause: "repository" })]);
    });

    it("without the commit of its branch, whose repository is gone, gives no summary", async () => {
        const source = { ...draftGet.source, repository: null, commit: null };
        const { port } = setup(answering({ source }));
        expect(await port.summary(7)).toEqual(FAILED);
    });
});

const [GENERAL] = commentsGet._comments;
const dated = (id: number, day: number): object => ({
    ...GENERAL,
    id,
    created_on: `2026-01-0${day}T10:00:00.000000+00:00`,
    content: { raw: String(id) },
});

describe("the comments", () => {
    const many = (count: number): unknown[] =>
        Array.from({ length: count }, (_, index) => ({ ...GENERAL, id: 1000 + index }));
    const removed = { ...GENERAL, id: 1, deleted: true, content: { raw: "" } };
    // The pull request with `change` in it, whose comments are asked for.
    const reading = (change: object): ReturnType<typeof setup> =>
        setup(() => ({ ...commentsGet, ...change }));

    it("are the general ones, oldest first, with their markers", async () => {
        const { port, commands, forges } = setup(() => commentsGet);
        const read = await port.comments(7);
        const [first = "", ...rest] = read.ok ? read.value : [];
        expect(first).toMatch(/^<!-- autonomous:logbook beads:x-12:proposal:1 -->\n## Proposal\n/);
        expect(rest).toEqual(["Looks good after the last change."]);
        expect(forges.failures()).toEqual([]);
        expect(commands.map((args) => args.slice(0, 4).join(" "))).toEqual([
            "bitbucket pull-requests get 7",
        ]);
        expect(commands[0]).toContain("--comments");
    });

    it("go by their date, and those of the same moment by their id", async () => {
        const _comments = [dated(1, 6), dated(4, 5), dated(3, 5)];
        const { port } = reading({ comment_count: 3, _comments });
        expect(await port.comments(7)).toEqual({ ok: true, value: ["3", "4", "1"] });
    });

    it.each([
        ["with none", []],
        ["with only a deleted one", [removed]],
    ])("are none, and no failure, on a pull request %s", async (_case, _comments) => {
        const { port, forges } = reading({ comment_count: 0, _comments });
        expect(await port.comments(7)).toEqual({ ok: true, value: [] });
        expect(forges.failures()).toEqual([]);
    });

    it.each([99, 100, 101, 1000])("are read whole when they are %i", async (count) => {
        const { port } = reading({ comment_count: count, _comments: [removed, ...many(count)] });
        expect(await port.comments(7)).toMatchObject({ ok: true, value: { length: count } });
    });

    const failures = [{ source: "bitbucket", operation: "pull request commits", statusCode: 404 }];

    // Seen for the commits; the count shows that the comments are whole.
    it("are read when another section of the pull request could not be", async () => {
        const { port, forges } = reading({ _failures: failures });
        expect(await port.comments(7)).toMatchObject({ ok: true, value: { length: 2 } });
        expect(forges.failures()).toEqual([]);
    });

    it.each<[string, unknown]>([
        ["fewer than the count", { ...commentsGet, comment_count: 4 }],
        ["more than the count", { ...commentsGet, comment_count: 2 }],
        ["as many as the count only with the deleted ones", { ...commentsGet, comment_count: 5 }],
        ["none, though the count says some", { ...commentsGet, _comments: [] }],
        ["without a count", { ...commentsGet, comment_count: undefined }],
        ["none, without a count", { ...commentsGet, comment_count: undefined, _comments: [] }],
        ["not there", { ...commentsGet, comment_count: 0, _comments: undefined }],
        ["no list", { ...commentsGet, comment_count: 0, _comments: null }],
        [
            "none, beside a section that could not be read",
            { ...commentsGet, comment_count: 0, _comments: [], _failures: failures },
        ],
        ["in a partial answer", { ...commentsGet, partial: true }],
        ["in an answer that refuses", { ...commentsGet, ok: false }],
        ["in a bare list", commentsGet._comments],
    ])("are a failed read when they are %s", async (_case, answer) => {
        const { port, forges } = setup(() => answer);
        expect(await port.comments(7)).toEqual(FAILED);
        expect(forges.failures()).toEqual([expect.objectContaining({ cause: "repository" })]);
    });
});

describe("log mode on Bitbucket", () => {
    const id = "linear:DOT-109:grill-me:1" as AttemptId;
    const state = temporaryState();
    afterAll(() => {
        rmSync(state, { recursive: true, force: true });
    });

    // The runs of log mode for one attempt, on a pull request that holds `count` comments, or on `port`.
    const logging = async (
        count: number,
        port?: PullRequests,
    ): Promise<{ held: HeldPullRequest; run: () => Promise<LogReport> }> => {
        await writeRecord(state, record({ id, stage: "grill-me" }));
        writeFileSync(
            logbookEntryPath(attemptDir(state, id)),
            "### What I did\nIt.\n\n### Decisions\nnone\n\n### Assumptions\nnone\n\n### Next stage\nProposal.\n",
        );
        const { workspace } = record({ id });
        const held: HeldPullRequest = {
            number: 7,
            fork: false,
            title: "T",
            description: "",
            state: "OPEN",
            draft: true,
            branch: workspace.branch,
            base: "main",
            head: "0a1b2c3d4e5f",
            comments: Array.from({ length: count }, () => "A remark."),
        };
        const repository = { defaultBranch: "main", pullRequests: [held] };
        const { twg } = fakeTwg({ "acme/widgets": repository });
        const git: Exec = async () => Promise.resolve({ ok: true, stdout: "" });
        const forges = createForges(fakeForgeExecs({ origins: ORIGINS, twg, git }));
        const run = async (): Promise<LogReport> =>
            runLog(
                id,
                {
                    config: config(),
                    state,
                    trackers: trackers([], { linear: [task("linear", "DOT-109", ["proposal"])] }),
                    pullRequests: () => port ?? forges.pullRequests(REPOSITORY),
                    home: "/Users/someone",
                    wait: async () => Promise.resolve(),
                },
                new Date("2026-11-13T10:40:30.000Z"),
            );
        return { held, run };
    };

    it("publishes an entry once, with its marker hidden", async () => {
        const { held, run } = await logging(1);
        expect(await run()).toMatchObject({ entry: "published", reasons: [] });
        expect(await run()).toMatchObject({ entry: "existing", reasons: [] });
        expect(held.comments).toHaveLength(2);
        expect(held.comments[1]).toMatch(/^\n\[\/\/\]: # \(autonomous:logbook .*\)\n\n/);
    });

    // `twg` cuts a list of comments at its limit, 100 for the adapter, with no sign of it.
    it.each([98, 99, 100, 101])(
        "publishes an entry after %i comments, and finds it again",
        async (count) => {
            const { held, run } = await logging(count);
            expect(await run()).toMatchObject({ entry: "published", reasons: [] });
            expect(await run()).toMatchObject({ entry: "existing", reasons: [] });
            expect(held.comments).toHaveLength(count + 1);
        },
    );

    it("publishes nothing when a comment is missing from those it reads", async () => {
        const { branch } = record({ id }).workspace;
        const own = { ...ENTRY, source: { ...ENTRY?.source, branch: { name: branch } } };
        const { port, commands, forges } = setup((args) =>
            args[2] === "query" ? listing([own]) : { ...commentsGet, comment_count: 4 },
        );
        const { run } = await logging(1, port);
        const { entry, reasons } = await run();
        expect(entry).toBe("none");
        expect(reasons).toEqual([forges.failures()[0]?.reason]);
        expect(commands.map((args) => args[2])).toEqual(["query", "get"]);
    });

    it("says to run twg setup bitbucket when the login is missing", async () => {
        const { port, forges } = setup(() => exit(77, authRequired));
        const { run } = await logging(1, port);
        const { outcome, reasons } = await run();
        expect(outcome).toBe("not-evaluable");
        expect(reasons).toEqual([
            expect.stringMatching(
                /^twg bitbucket pull-requests query .*\(AUTH_REQUIRED\); run `twg setup bitbucket`$/,
            ),
        ]);
        expect(reasons).toEqual([forges.failures()[0]?.reason]);
    });
});

describe("the writes", () => {
    it("open a draft, with no reviewer and nothing said of closing the branch", async () => {
        const { port, commands } = setup(() => created);
        const opened = await port.open({
            base: "main",
            branch: BRANCH,
            title: "T",
            bodyFile: BODY,
        });
        expect(opened).toEqual({ ok: true, value: DRAFT });
        const flags = commands[0]?.filter((arg) => arg.startsWith("-"));
        expect(flags).toEqual([
            "--draft",
            "--source",
            "--dest",
            "--title",
            "--description-file",
            "--workspace",
            "--repo",
            "-o",
            "--output-summary",
        ]);
    });

    it("leave the title out of an edit that gives none", async () => {
        const { port, commands } = setup(() => draftGet);
        await port.edit(7, { bodyFile: BODY });
        await port.edit(7, { title: "New", bodyFile: BODY });
        expect(commands.map((args) => args.includes("--title"))).toEqual([false, true]);
    });

    it("give the path of a file from the directory of the pull request", async () => {
        const { port, commands } = setup(() => draftGet);
        await port.edit(7, { bodyFile: "body.md" });
        expect(flag(commands[0] ?? [], "--description-file")).toBe(
            path.join(REPOSITORY, "body.md"),
        );
    });

    it.each([
        ["posted", (): unknown => draftGet, true],
        ["refused", (): unknown => refusedByTwg("HTTP 503"), false],
    ])("send a comment translated in a private file, gone once it is %s", async (_end, end, ok) => {
        const sent = { file: "", text: "", mode: 0 };
        const { port } = setup((args) => {
            sent.file = flag(args, "--text-file");
            sent.text = readFileSync(sent.file, "utf8");
            // The permission bits, without the type of the file.
            sent.mode = statSync(sent.file).mode % 0o1000;
            return end();
        });
        expect(await port.comment(7, BODY)).toMatchObject({ ok });
        expect(path.isAbsolute(sent.file)).toBe(true);
        expect(sent).toMatchObject({
            text: "\n[//]: # (autonomous:logbook a)\n\nThe text.",
            mode: 0o600,
        });
        expect(() => statSync(path.dirname(sent.file))).toThrow(/ENOENT/);
    });

    it("run no command for a comment whose file cannot be read", async () => {
        const { port, commands } = setup(() => draftGet);
        expect(await port.comment(7, path.join(FILES, "gone.md"))).toEqual({
            ok: false,
            error: expect.stringContaining("gone.md") as string,
        });
        expect(commands).toEqual([]);
    });

    it("fail with an answer that refuses, whatever its exit code, and record nothing", async () => {
        const { port, forges } = setup(() => rateLimit);
        const writes = await Promise.all([
            port.open({ base: "main", branch: BRANCH, title: "T", bodyFile: BODY }),
            port.edit(7, { bodyFile: BODY }),
            port.ready(7),
            port.comment(7, BODY),
        ]);
        expect(writes).toEqual([FAILED, FAILED, FAILED, FAILED]);
        expect(forges.failures()).toEqual([]);
    });
});

describe("a failed read of twg", () => {
    const failing = (failure: ExecFailure): ExecResult => ({
        ok: false,
        error: "twg failed",
        failure,
    });
    const other = (kind: ExecFailure["kind"]): ExecResult =>
        failing({ kind, stdout: "", stderr: "" });

    it.each<[ForgeCause, string, unknown]>([
        ["cli-missing", "no twg", other("missing")],
        ["login", "exit code 77", exit(77, authRequired)],
        ["login", "a refused login with exit code 0", authRequired],
        ["timeout", "a timeout", other("timeout")],
        ["network", "a dropped connection", refusedByTwg("socket hang up", "ECONNRESET")],
        ["rate-limit", "HTTP 429", rateLimit],
        ["server", "HTTP 503", exit(1, server)],
        ["repository", "HTTP 404", exit(1, notFound)],
        ["repository", "an unexpected shape", []],
    ])("is %s for %s", async (cause, _sign, answer) => {
        const { port, forges } = setup(() => answer);
        expect(await port.defaultBranch()).toEqual(FAILED);
        const repository = cause === "repository" ? { owner: "acme", name: "widgets" } : null;
        expect(forges.failures()).toEqual([
            expect.objectContaining({ forge: "bitbucket", repository, cause }),
        ]);
    });

    it("says to run twg setup bitbucket when the login is missing", async () => {
        const { port, forges } = setup(() => exit(77, authRequired));
        await port.defaultBranch();
        expect(forges.failures()[0]?.reason).toBe(
            "twg bitbucket repo get: twg failed: No Bitbucket credentials are configured. (AUTH_REQUIRED); run `twg setup bitbucket`",
        );
    });

    it("alone says what to do: a write that meets the same error keeps its text", async () => {
        const { port, forges } = setup(() => exit(77, authRequired));
        expect(await port.ready(7)).toEqual({
            ok: false,
            error: expect.stringMatching(/\(AUTH_REQUIRED\)$/) as string,
        });
        expect(forges.failures()).toEqual([]);
    });

    it("reads the error that twg gives as data on stderr", async () => {
        const error = { code: "AUTH_INVALID", message: "The Bitbucket token was refused." };
        const stderr = JSON.stringify({ ok: false, error }, null, 2);
        const exited = Object.assign(new Error("Command failed"), { code: 1, cmd: "twg" });
        const { port, forges } = setup(() => toExecResult("twg", 1000, exited, "", stderr));
        await port.defaultBranch();
        expect(forges.failures()).toEqual([
            {
                forge: "bitbucket",
                repository: null,
                cause: "login",
                reason: "twg bitbucket repo get: twg failed: The Bitbucket token was refused. (AUTH_INVALID); run `twg setup bitbucket`",
            },
        ]);
    });

    it("shows no user information of a URL", async () => {
        const { port, forges } = setup(() =>
            refusedByTwg("HTTP 404: https://someone:s3cret@bitbucket.org/acme/widgets"),
        );
        const results = [await port.defaultBranch(), await port.ready(7), forges.failures()];
        expect(JSON.stringify(results)).not.toMatch(/s3cret|someone/);
        expect(JSON.stringify(results)).toContain("https://bitbucket.org/acme/widgets");
    });
});

describe("the version of twg", () => {
    const printing = (stdout: string): ExecResult => ({ ok: true, stdout });
    const failing = (kind: ExecFailure["kind"], error: string): ExecResult => ({
        ok: false,
        error,
        failure: { kind, stdout: "", stderr: "" },
    });

    it.each([
        "twg version 1.6.2\n",
        "1.10.0",
        "twg v2.0.0",
        "A new release of twg is available: 1.6.0 -> 1.7.0\ntwg version 1.6.2\n",
    ])("may be %j", async (stdout) => {
        const { port, forges } = setup(() => repositoryGet, printing(stdout));
        expect(await port.defaultBranch()).toEqual({ ok: true, value: "main" });
        expect(forges.failures()).toEqual([]);
    });

    it.each<[ForgeCause, ExecResult, string]>([
        [
            "cli-version",
            printing("twg version 1.5.0\n"),
            "twg --version: 1.5.0 is too old, 1.6.2 or newer is needed; upgrade `twg`",
        ],
        [
            "cli-version",
            printing("Update available: 1.7.0\ntwg version 1.5.0\n"),
            "twg --version: 1.5.0 is too old, 1.6.2 or newer is needed; upgrade `twg`",
        ],
        [
            "cli-version",
            printing("twg\n"),
            "twg --version: its version cannot be read, 1.6.2 or newer is needed; upgrade `twg`",
        ],
        [
            "cli-version",
            failing("exit", "twg failed: broken"),
            "twg --version: twg failed: broken; 1.6.2 or newer is needed; upgrade `twg`",
        ],
        [
            "cli-missing",
            failing("missing", "twg CLI not found on PATH"),
            "twg --version: twg CLI not found on PATH; install `twg`",
        ],
        [
            "timeout",
            failing("timeout", "twg timed out after 120 s"),
            "twg --version: twg timed out after 120 s",
        ],
    ])("stops every command, and is the forge's failure: %s", async (cause, version, reason) => {
        const { forges, port, commands, versions } = setup(() => repositoryGet, version);
        const refused = { ok: false, error: reason };
        expect(await port.ready(7)).toEqual(refused); // a write is enough to record it
        const failure = { forge: "bitbucket", repository: null, cause, reason };
        expect(forges.failures()).toEqual([failure]);
        expect(await port.defaultBranch()).toEqual(refused);
        expect(await forges.selecting(GADGETS).find(BRANCH)).toEqual(refused);
        expect(await forges.failureOf(GADGETS)).toEqual(failure);
        expect(commands).toEqual([]);
        expect(versions).toHaveLength(1);
    });

    it("is read once, whatever asks at the same time", async () => {
        const { forges, port, versions } = setup(() => empty);
        await Promise.all([port.find(BRANCH), forges.pullRequests(GADGETS).findAny(BRANCH)]);
        expect(versions).toHaveLength(1);
    });

    it("is not read for a repository of GitHub, nor for an unsupported operation", async () => {
        const { forges, port, versions, commands } = setup(() => empty);
        expect(await forges.pullRequests(ON_GITHUB).find(BRANCH)).toEqual({
            ok: true,
            value: null,
        });
        await port.state(7);
        expect([...versions, ...commands, ...forges.failures()]).toEqual([]);
    });
});

it.each(REVIEW_OPERATIONS)("%s fails naming itself, with no command", async (name) => {
    const { forges, port, versions, commands } = setup(() => empty);
    expect(await perform(port, name, [])).toEqual({
        ok: false,
        error: `the operation \`${name}\` is not supported on Bitbucket yet`,
    });
    expect([...versions, ...commands, ...forges.failures()]).toEqual([]);
});

// Read through the port from the `twg` that the other tests share, page by page.
describe("a listing in pages of two", () => {
    const pullRequest = (number: number, isFork: boolean): HeldPullRequest => ({
        number,
        fork: isFork,
        title: "T",
        description: "",
        state: "OPEN",
        draft: true,
        branch: BRANCH,
        base: "main",
        head: "0a1b2c3d4e5f",
        comments: ["a", "b", "c"],
    });
    const pullRequests = [9, 8, 7, 6, 5].map((number) => pullRequest(number, number !== 5));

    it.each([false, true])("is read whole, unmarked: %s", async (unmarked) => {
        const repositories = { "acme/widgets": { defaultBranch: "main", pullRequests } };
        const { twg, commands } = fakeTwg(repositories, { pageLimit: 2, unmarked });
        const forges = createForges(fakeForgeExecs({ origins: ORIGINS, twg }));
        const port = forges.pullRequests(REPOSITORY);
        expect(await port.find(BRANCH)).toMatchObject({ ok: true, value: { number: 5 } });
        expect(commands).toHaveLength(unmarked ? 5 : 4);
        // Its pages hold no comment.
        expect(await port.comments(7)).toEqual({ ok: true, value: ["a", "b", "c"] });
    });
});
