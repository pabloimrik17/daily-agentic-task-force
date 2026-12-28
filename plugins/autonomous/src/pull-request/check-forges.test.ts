import { execFileSync } from "node:child_process";

import { afterEach, describe, expect, it, vi, type Mock } from "vitest";

import type { Exec, ExecResult } from "../exec.ts";
import {
    changeFiles,
    isolatedGit,
    repositoryAdding,
    temporaryDirectories,
} from "../stages/test-fixtures.ts";
import { main, type CheckDependencies } from "./check-forges.ts";
import type { HeldRepository } from "./contract.ts";
import { createForges } from "./forges.ts";
import type { PullRequests, PullRequestSummary } from "./port.ts";
import { fakeForgeExecs, fakeTwg, refusedByTwg } from "./test-fixtures.ts";
import type { Result } from "../result.ts";

const WIDGETS = "/work/widgets";
const GADGETS = "/work/gadgets";
const SCRATCH = "/work/scratch";
const ELSEWHERE = "/work/elsewhere";

const ORIGINS = {
    [WIDGETS]: "https://someone:s3cret@github.com/acme/widgets.git",
    [GADGETS]: "git@github.com:acme/gadgets.git",
    [SCRATCH]: "git@bitbucket.org:acme/scratch.git",
    [ELSEWHERE]: "https://someone:s3cret@git.example.com/acme/widgets.git",
};

const NOW = new Date("2026-01-05T10:11:12.345Z");
const BRANCH = "autonomous-forge-check-20260105101112345";

const NO_REPOSITORY = "not run: no repository given";

const failed = (stderr: string, code = 1): ExecResult => ({
    ok: false,
    error: `gh failed: ${stderr}`,
    failure: { kind: "exit", code, stdout: "", stderr },
});

const missing = (command: string): ExecResult => ({
    ok: false,
    error: `${command} CLI not found on PATH`,
    failure: { kind: "missing", stdout: "", stderr: "" },
});

const answering =
    (result: ExecResult): Exec =>
    async () =>
        Promise.resolve(result);

const workingGh: Exec = async ([topic]) =>
    Promise.resolve({
        ok: true,
        stdout: topic === "repo" ? '{"defaultBranchRef":{"name":"main"}}' : "[]",
    });

interface Given {
    origins?: Record<string, string>;
    gh?: (directory: string) => Exec;
    twg?: Exec;
    git?: Exec;
    hooked?: Exec;
    change?: (port: PullRequests) => Partial<PullRequests>;
}

interface Check {
    run: (...argv: string[]) => Promise<number>;
    held: HeldRepository;
    commands: string[][];
    git: Mock<Exec>;
    hooked: Mock<Exec>;
    out: string[];
    errors: string[];
}

const setup = (given: Given = {}): Check => {
    const held: HeldRepository = { defaultBranch: "main", pullRequests: [] };
    const fake = fakeTwg({ "acme/scratch": held });
    const { origins = ORIGINS, gh = (): Exec => workingGh, twg = fake.twg(), change } = given;
    const git = vi.fn<Exec>(given.git ?? isolatedGit);
    const hooked = vi.fn<Exec>(given.hooked ?? given.git ?? isolatedGit);
    const out: string[] = [];
    const errors: string[] = [];
    const dependencies: CheckDependencies = {
        forges() {
            const forges = createForges(fakeForgeExecs({ origins, gh, twg: () => twg, git }));
            const pullRequests = (directory: string): PullRequests => {
                const port = forges.pullRequests(directory);
                return { ...port, ...change?.(port) };
            };
            return { ...forges, pullRequests };
        },
        git,
        hooked,
        now: () => NOW,
        wait: async () => Promise.resolve(),
        stdout: (line) => {
            out.push(line);
        },
        stderr: (line) => {
            errors.push(line);
        },
    };
    return {
        run: async (...argv: string[]): Promise<number> => main(argv, dependencies),
        held,
        commands: fake.commands,
        git,
        hooked,
        out,
        errors,
    };
};

describe("the read-only check", () => {
    it("passes on both forges and writes nothing", async () => {
        const { run, out, held, commands, git, hooked } = setup();
        expect(await run(WIDGETS, SCRATCH)).toBe(0);
        expect(out).toEqual([
            `${WIDGETS} (GitHub, acme/widgets)`,
            "  ok: read the default branch",
            "  ok: look up a branch that does not exist, in any state",
            `${SCRATCH} (Bitbucket, acme/scratch)`,
            "  ok: read the default branch",
            "  ok: look up a branch that does not exist, in any state",
            "GitHub: passed",
            "Bitbucket: passed",
        ]);
        expect(held.pullRequests).toEqual([]);
        expect(commands.map((args) => args.join(" "))).not.toContainEqual(
            expect.stringMatching(/create|update/),
        );
        expect(git).not.toHaveBeenCalled();
        expect(hooked).not.toHaveBeenCalled();
    });

    it("does not run a forge that no directory is on", async () => {
        const { run, out } = setup();
        expect(await run(WIDGETS)).toBe(0);
        expect(out.slice(-2)).toEqual(["GitHub: passed", `Bitbucket: ${NO_REPOSITORY}`]);
    });

    it.each<[string, Exec, RegExp]>([
        ["is missing", answering(missing("twg")), /not found on PATH; install `twg`/],
        [
            "is too old",
            answering({ ok: true, stdout: "twg version 1.0.0" }),
            /1\.0\.0 is too old.*upgrade `twg`/,
        ],
        [
            "has no login",
            async (args): Promise<ExecResult> =>
                Promise.resolve(
                    args[0] === "--version"
                        ? { ok: true, stdout: "twg version 1.6.2" }
                        : refusedByTwg("no login", "AUTH_REQUIRED", 77),
                ),
            /no login.*run `twg setup bitbucket`/,
        ],
    ])("does not run Bitbucket when its CLI %s", async (_case, twg, reason) => {
        const { run, out } = setup({ twg });
        expect(await run(WIDGETS, SCRATCH)).toBe(0);
        expect(out.at(-2)).toBe("GitHub: passed");
        expect(out.at(-1)).toMatch(/^Bitbucket: not run: /);
        expect(out.at(-1)).toMatch(reason);
    });

    it.each([
        ["is missing", missing("gh"), "install `gh`"],
        ["has no login", failed("not logged in", 4), "run `gh auth login`"],
    ])("does not run GitHub when its CLI %s", async (_case, result, remedy) => {
        const { run, out } = setup({ gh: () => answering(result) });
        expect(await run(WIDGETS)).toBe(0);
        expect(out.at(-2)).toMatch(/^GitHub: not run: /);
        expect(out.at(-2)).toContain(remedy);
    });

    it.each([
        ["the network", "error connecting to api.github.com"],
        ["the repository", "HTTP 404: Not Found"],
    ])("fails on a failure of %s", async (_case, stderr) => {
        const { run, out } = setup({ gh: () => answering(failed(stderr)) });
        expect(await run(WIDGETS)).toBe(1);
        expect(out).toContain(
            `  failed: read the default branch: gh repo view: gh failed: ${stderr}`,
        );
        expect(out.at(-2)).toBe("GitHub: failed");
    });

    it("fails when the branch that does not exist has a pull request", async () => {
        const pullRequest = { number: 7, url: "u", title: "t", state: "OPEN" as const };
        const { run, out } = setup({
            change: () => ({
                findAny: async (): Promise<{
                    ok: true;
                    value: { number: number; url: string; title: string; state: "OPEN" };
                }> => Promise.resolve({ ok: true, value: pullRequest }),
            }),
        });
        expect(await run(WIDGETS)).toBe(1);
        expect(out).toContainEqual(expect.stringContaining("it answers pull request #7"));
    });

    it("fails a forge when one of its directories fails, each for its own reason", async () => {
        const gh = (directory: string): Exec =>
            answering(directory === WIDGETS ? failed("not logged in", 4) : failed("x"));
        const { run, out } = setup({ gh });
        expect(await run(WIDGETS, GADGETS)).toBe(1);
        expect(out[1]).toMatch(/^ {2}not run: /);
        expect(out[3]).toMatch(/^ {2}failed: /);
        expect(out.at(-2)).toBe("GitHub: failed");
    });

    it.each([
        ["an unknown forge", ELSEWHERE, "git.example.com/acme/widgets"],
        ["no repository", "/work/nowhere", "not a git repository"],
    ])("fails on a directory with %s, and goes on", async (_case, directory, reason) => {
        const { run, out } = setup();
        expect(await run(directory, WIDGETS)).toBe(1);
        expect(out[1]).toMatch(/^ {2}failed: /);
        expect(out[1]).toContain(reason);
        expect(out.slice(-2)).toEqual(["GitHub: passed", `Bitbucket: ${NO_REPOSITORY}`]);
        expect(out.join("\n")).not.toMatch(/s3cret|someone/);
    });
});

describe("wrong usage", () => {
    it.each([
        ["no directory", []],
        ["an unknown flag", ["--write", WIDGETS]],
        ["--writes with no name", [SCRATCH, "--writes"]],
        ["--writes with half a name", ["--writes", "scratch", SCRATCH]],
        ["--writes given twice", ["--writes", "acme/scratch", "--writes", "acme/scratch", SCRATCH]],
        ["--writes with two directories", ["--writes", "acme/scratch", SCRATCH, WIDGETS]],
    ])("%s runs nothing", async (_case, argv) => {
        const { run, out, errors, commands, git } = setup();
        expect(await run(...argv)).toBe(2);
        expect(errors.join("\n")).toContain("usage:");
        expect(out).toEqual([]);
        expect(commands).toEqual([]);
        expect(git).not.toHaveBeenCalled();
    });
});

describe("the check of the writes", () => {
    const directories = temporaryDirectories("autonomous-check-forges");
    afterEach(async () => directories.removeAll());

    const NAMED = ["--writes", "acme/scratch"];

    // A real clone; the fake Git tells the forge's URL as its origin.
    const clone = (given: Given = {}): Check & { directory: string; origin: string } => {
        const origin = directories.make("origin");
        const directory = repositoryAdding(
            { directory: directories.make("scratch"), origin, branch: "feature/x" },
            changeFiles("add-x"),
        );
        const origins = { [directory]: ORIGINS[SCRATCH] };
        return { directory, origin, ...setup({ origins, ...given }) };
    };

    const reads = async (directory: string, ...args: string[]): Promise<string> => {
        const result = await isolatedGit(["-C", directory, ...args]);
        return result.ok ? result.stdout.trim() : result.error;
    };

    it("runs each write, reads it back and leaves the pull request open", async () => {
        const { run, directory, origin, held, out } = clone();
        const state = async (): Promise<[string, string, string]> =>
            Promise.all([
                reads(directory, "status", "--porcelain", "--branch"),
                reads(directory, "rev-parse", "HEAD"),
                reads(directory, "branch", "--list"),
            ]);
        const before = await state();

        expect(await run(...NAMED, directory)).toBe(0);

        expect(await state()).toEqual(before);
        expect(await reads(origin, "rev-list", "--count", `main..${BRANCH}`)).toBe("1");
        expect(await reads(origin, "diff", "--stat", "main", BRANCH)).toBe("");
        expect(held.pullRequests).toHaveLength(1);
        expect(held.pullRequests[0]).toMatchObject({
            state: "OPEN",
            draft: false,
            branch: BRANCH,
            base: "main",
            title: "chore: check the forge 20260105101112345, edited",
            description: "Opened and edited by the forge check.\n",
        });
        expect(held.pullRequests[0]?.comments).toHaveLength(1);
        expect(out.filter((line) => line.startsWith("  ok: "))).toHaveLength(12);
        expect(out).toContain("  https://bitbucket.org/acme/scratch/pull-requests/1");
        expect(out).toContainEqual(expect.stringMatching(/start with the heading "Forge check"/));
        expect(out).toContainEqual(expect.stringMatching(/are left for you to close/));
        expect(out.slice(-2)).toEqual([`GitHub: ${NO_REPOSITORY}`, "Bitbucket: passed"]);
    });

    it("goes on to the writes when the name differs from origin only in case", async () => {
        const { run, directory, held, out } = clone();

        const code = await run("--writes", "Acme/Scratch", directory);

        expect(out.filter((line) => line.includes("names differ"))).toEqual([]);
        expect(code).toBe(0);
        expect(held.pullRequests).toHaveLength(1);
    });

    it("writes nothing when the name is not the one of origin", async () => {
        const { run, out, commands, git, hooked } = setup();
        expect(await run("--writes", "acme/widgets", SCRATCH)).toBe(1);
        expect(out).toContain(
            "  failed: the names differ: --writes gives acme/widgets and `origin` acme/scratch",
        );
        expect(out).toContain("  nothing was written");
        expect(commands).toEqual([]);
        expect(git).not.toHaveBeenCalled();
        expect(hooked).not.toHaveBeenCalled();
    });

    it("writes nothing when the forge has no login", async () => {
        const twg: Exec = async (args) =>
            Promise.resolve(
                args[0] === "--version"
                    ? { ok: true, stdout: "twg version 1.6.2" }
                    : refusedByTwg("no login", "AUTH_REQUIRED", 77),
            );
        const { run, out, hooked } = setup({ twg });
        expect(await run(...NAMED, SCRATCH)).toBe(0);
        expect(out.at(-1)).toMatch(/^Bitbucket: not run: /);
        expect(hooked).not.toHaveBeenCalled();
    });

    const none = async (): Promise<{ ok: true; value: null }> =>
        Promise.resolve({ ok: true as const, value: null });

    it.each<[string, string, (port: PullRequests) => Partial<PullRequests>]>([
        [
            "the lookup of the open one misses it",
            "the lookup of the open one",
            (): Partial<PullRequests> => ({ find: none }),
        ],
        [
            "the lookup in any state misses it",
            "the lookup in any state",
            (): Partial<PullRequests> => ({ findAny: none }),
        ],
        [
            "it was not opened as a draft",
            "it is not a draft",
            (port): Partial<PullRequests> => ({
                async summary(number): Promise<Result<PullRequestSummary>> {
                    const read = await port.summary(number);
                    return read.ok ? { ok: true, value: { ...read.value, draft: false } } : read;
                },
            }),
        ],
        [
            "the title stays",
            "does not give the new title",
            (): Partial<PullRequests> => ({
                edit: async (): Promise<{ ok: true; value: undefined }> =>
                    Promise.resolve({ ok: true, value: undefined }),
            }),
        ],
        [
            "the marker is lost",
            "no comment starts with the marker",
            (): Partial<PullRequests> => ({
                comments: async (): Promise<{ ok: true; value: string[] }> =>
                    Promise.resolve({ ok: true, value: ["### Forge check"] }),
            }),
        ],
        [
            "it stays a draft",
            "it is still a draft",
            (): Partial<PullRequests> => ({
                ready: async (): Promise<{ ok: true; value: undefined }> =>
                    Promise.resolve({ ok: true, value: undefined }),
            }),
        ],
        [
            "a write fails",
            "comment with a marker: no login",
            (): Partial<PullRequests> => ({
                comment: async (): Promise<{ ok: false; error: string }> =>
                    Promise.resolve({ ok: false, error: "no login" }),
            }),
        ],
    ])("fails when %s, and says what is left", async (_case, reason, change) => {
        const { run, directory, held, out } = clone({ change });
        expect(await run(...NAMED, directory)).toBe(1);
        const at = out.findIndex((line) => line.startsWith("  failed: "));
        expect(out[at]).toContain(reason);
        expect(out[at + 1]).toContain(BRANCH);
        expect(out[at + 1]).toContain("https://bitbucket.org/acme/scratch/pull-requests/1");
        expect(out.at(-1)).toBe("Bitbucket: failed");
        // The missed lookup comes before the pull request is marked ready.
        expect(held.pullRequests[0]?.draft).toBe(true);
    });

    it("fails, and is not called not run, when the login is lost after the push", async () => {
        const held: HeldRepository = { defaultBranch: "main", pullRequests: [] };
        const working = fakeTwg({ "acme/scratch": held }).twg();
        const twg: Exec = async (args) =>
            args.includes("query")
                ? Promise.resolve(refusedByTwg("no login", "AUTH_REQUIRED", 77))
                : working(args);
        const { run, directory, out } = clone({ twg });
        expect(await run(...NAMED, directory)).toBe(1);
        expect(out.at(-1)).toBe("Bitbucket: failed");
        expect(out).toContainEqual(expect.stringMatching(/may have left.*pull-requests\/1/));
    });

    it("opens nothing when the push fails, and shows no user information", async () => {
        const refused =
            "git failed: fatal: unable to access\n'https://someone:s3cret@example.com/x'";
        const { run, directory, held, out } = clone({
            hooked: answering({ ok: false, error: refused }),
        });
        expect(await run(...NAMED, directory)).toBe(1);
        expect(held.pullRequests).toEqual([]);
        expect(out).toContainEqual(expect.stringContaining("https://example.com/x"));
        expect(out.join("\n")).not.toMatch(/s3cret|someone/);
    });
});

it("starts nothing when it is imported", () => {
    const { pathname: script } = new URL("check-forges.ts", import.meta.url);
    const code = `await import(${JSON.stringify(script)}); console.log("imported")`;
    expect(execFileSync("bun", ["-e", code], { encoding: "utf8" })).toBe("imported\n");
});
