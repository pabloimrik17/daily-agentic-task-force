import path from "node:path";

import { describe, expect, it, vi, type Mock } from "vitest";

import type { Exec, ExecResult } from "../exec.ts";
import { READ_BACK_DELAYS_MS } from "../read-back.ts";
import { createForges, type Forges } from "./forges.ts";
import unknownState from "./fixtures/pr-state-unknown.json";
import { CORE_OPERATIONS, perform, REVIEW_OPERATIONS } from "./operations.ts";
import { fakeForgeExecs } from "./test-fixtures.ts";
import type { PullRequests } from "./port.ts";

const REPOSITORY = "/work/widgets";
const WORKTREE = "/work/widgets-feature-x";
const OTHER = "/work/gadgets";
const BITBUCKET = "/work/scratch";
const ELSEWHERE = "/work/elsewhere";
const NOWHERE = "/work/nowhere"; // the fake Git cannot read it

const ORIGINS = {
    [REPOSITORY]: "git@github.com:acme/widgets.git",
    [WORKTREE]: "https://someone:s3cret@github.com/Acme/widgets",
    [OTHER]: "git@github.com:acme/gadgets.git",
    [BITBUCKET]: "git@bitbucket.org:acme/scratch.git",
    [ELSEWHERE]: "https://git.example.com/acme/widgets.git",
};

const failed = (stderr: string, code = 1): ExecResult => ({
    ok: false,
    error: `gh failed: ${stderr}`,
    failure: { kind: "exit", code, stdout: "", stderr },
});

const NOT_FOUND = failed("HTTP 404: Not Found");
const OFFLINE = failed("error connecting to api.github.com");
const EMPTY: ExecResult = { ok: true, stdout: "[]" };

const FORGE_OPERATIONS = [...CORE_OPERATIONS, ...REVIEW_OPERATIONS];

// `answer` gives what `gh` answers in a directory. Every command that ran is in `gh` and `git`.
const setup = (
    answer: (directory: string, args: string[]) => ExecResult,
    options: { version?: string; git?: ExecResult } = {},
): {
    forges: Forges;
    gh: string[];
    git: Mock<Exec>;
    remotes: Mock<Exec>;
    versions: string[];
    wait: Mock<() => Promise<void>>;
} => {
    const { version = "gh version 2.99.0 (2026-12-01)", git: fetched = EMPTY } = options;
    const gh: string[] = [];
    const versions: string[] = [];
    const git = vi.fn<Exec>().mockResolvedValue(fetched);
    const wait = vi.fn(async () => Promise.resolve());
    const execs = fakeForgeExecs({
        origins: ORIGINS,
        git,
        gh:
            (directory) =>
            async (args): Promise<ExecResult> => {
                if (args[0] === "--version") {
                    versions.push(directory);
                    return Promise.resolve({ ok: true, stdout: version });
                }
                gh.push(`${path.basename(directory)}: ${args.slice(0, 2).join(" ")}`);
                return Promise.resolve(answer(directory, args));
            },
    });
    const remotes = vi.fn(execs.git);
    return {
        forges: createForges({ ...execs, git: remotes, wait }),
        gh,
        git,
        remotes,
        versions,
        wait,
    };
};

// A lookup whose answer the test does not read.
const lookUp = async (port: PullRequests): Promise<unknown> => port.find("feature/x");

describe("a failed read", () => {
    it("is recorded for the repository, with the command in its reason", async () => {
        const { forges } = setup(() => NOT_FOUND);
        const found = await forges.pullRequests(REPOSITORY).find("feature/x");
        const reason = "gh pr list --head feature/x: gh failed: HTTP 404: Not Found";
        expect(found).toEqual({ ok: false, error: reason });
        const failure = {
            forge: "github",
            repository: { owner: "acme", name: "widgets" },
            cause: "repository",
            reason,
        };
        expect(forges.failures()).toEqual([failure]);
        expect(await forges.failureOf(REPOSITORY)).toEqual(failure);
        expect(await forges.failureOf(WORKTREE)).toEqual(failure);
        expect(await forges.failureOf(OTHER)).toBeNull();
    });

    it("of the whole forge is that of each of its repositories, and of no other forge's", async () => {
        const { forges } = setup(() => failed("run gh auth login", 4));
        await forges.pullRequests(REPOSITORY).defaultBranch();
        const failure = await forges.failureOf(OTHER);
        expect(failure).toMatchObject({ forge: "github", repository: null, cause: "login" });
        expect(failure?.reason).toMatch(/^gh repo view: .*run `gh auth login`$/);
        expect(await forges.failureOf(BITBUCKET)).toBeNull();
    });

    it("tells what to do in its error too, and once in a selection", async () => {
        const { forges } = setup(() => ({
            ok: false,
            error: "gh CLI not found on PATH",
            failure: { kind: "missing", stdout: "", stderr: "" },
        }));
        const error = "gh pr list --head feature/x: gh CLI not found on PATH; install `gh`";
        const refused = { ok: false, error };
        expect(await forges.pullRequests(REPOSITORY).find("feature/x")).toEqual(refused);
        expect(await forges.selecting(OTHER).defaultBranch()).toEqual(refused);
        expect(forges.failures()).toEqual([
            expect.objectContaining({ cause: "cli-missing", reason: error }),
        ]);
    });

    it("is one of the review stages too", async () => {
        const reads = ["threads", "state", "checkRuns", "reviews", "commentRecords"] as const;
        for (const name of reads) {
            const { forges } = setup(() => OFFLINE);
            const result = await perform(forges.pullRequests(REPOSITORY), name, [7]);
            expect(result.ok, name).toBe(false);
            expect(forges.failures(), name).toEqual([
                expect.objectContaining({ cause: "network" }),
            ]);
        }
    });

    it("is a GraphQL error in an answer of gh that did not fail", async () => {
        const errors = [{ message: "API rate limit exceeded" }];
        const { forges } = setup(() => ({ ok: true, stdout: JSON.stringify({ errors }) }));
        expect(await forges.pullRequests(REPOSITORY).reviews(7)).toMatchObject({ ok: false });
        expect(forges.failures()).toEqual([expect.objectContaining({ cause: "rate-limit" })]);
    });

    it("shows no user information of a URL", async () => {
        const { forges } = setup(() => failed("cannot use https://someone:s3cret@github.com/a/b"));
        const read = await forges.pullRequests(REPOSITORY).defaultBranch();
        const write = await forges.pullRequests(REPOSITORY).ready(7);
        expect(read).toEqual({
            ok: false,
            error: "gh repo view: gh failed: cannot use https://github.com/a/b",
        });
        expect(JSON.stringify([write, forges.failures()])).not.toMatch(/s3cret|someone/);
    });
});

describe("what is no failed read", () => {
    it("a failed write", async () => {
        const { forges } = setup(() => OFFLINE);
        const port = forges.pullRequests(REPOSITORY);
        const writes = await Promise.all([
            port.open({ base: "main", branch: "feature/x", title: "T", bodyFile: "/b.md" }),
            port.edit(7, { bodyFile: "/b.md" }),
            port.ready(7),
            port.comment(7, "/b.md"),
            port.addLabels(7, ["bug"]),
            port.commentAttached(7, "/b.md", []),
            port.review(7, "body", []),
            port.reply("T_1", "body"),
            port.resolve("T_1"),
            port.unresolve("T_1"),
            port.merge(7, { method: "squash", head: "0ddba11" }),
            port.dismiss(7, "R_1", "done"),
        ]);
        expect(writes.some(({ ok }) => ok)).toBe(false);
        expect(forges.failures()).toEqual([]);
    });

    it("a merge state that stays UNKNOWN", async () => {
        const { forges, wait } = setup(() => ({ ok: true, stdout: JSON.stringify(unknownState) }));
        const state = await forges.pullRequests(REPOSITORY).state(42, { settleMergeState: true });
        expect(state).toMatchObject({ ok: false });
        expect(wait).toHaveBeenCalledTimes(READ_BACK_DELAYS_MS.length);
        expect(forges.failures()).toEqual([]);
    });

    it("an operation that the forge does not support", async () => {
        const { forges } = setup(() => EMPTY);
        await forges.pullRequests(BITBUCKET).state(7);
        expect(forges.failures()).toEqual([]);
    });

    it("an account whose plan GitHub does not show", async () => {
        const owner = JSON.stringify({ owner: { login: "acme", type: "Organization" } });
        const { forges } = setup((_directory, [, endpoint]) =>
            endpoint === "orgs/acme" ? NOT_FOUND : { ok: true, stdout: owner },
        );
        expect(await forges.pullRequests(REPOSITORY).ownerPlan()).toMatchObject({ ok: true });
        expect(forges.failures()).toEqual([]);
    });
});

describe("the version of gh", () => {
    const OLD = { version: "gh version 2.40.1 (2023-12-13)" };

    it("is not read without a failure", async () => {
        const { forges, versions } = setup(() => EMPTY);
        await lookUp(forges.pullRequests(REPOSITORY));
        expect(versions).toEqual([]);
    });

    it("is not read for a failure that another sign explains", async () => {
        const { forges, versions } = setup(() => OFFLINE, OLD);
        await lookUp(forges.pullRequests(REPOSITORY));
        expect(versions).toEqual([]);
        expect(forges.failures()).toEqual([expect.objectContaining({ cause: "network" })]);
    });

    it("is read once for all the failures that nothing explains", async () => {
        const { forges, versions } = setup(() => NOT_FOUND);
        await Promise.all([
            forges.pullRequests(REPOSITORY).find("feature/x"),
            forges.selecting(OTHER).defaultBranch(),
        ]);
        await forges.pullRequests(OTHER).findAny("feature/x");
        expect(versions).toHaveLength(1);
        expect(forges.failures().map(({ cause }) => cause)).toEqual(["repository", "repository"]);
    });

    it("explains a failure when it is too old, for the whole forge", async () => {
        const { forges } = setup(() => failed('Unknown JSON field: "isDraft"'), OLD);
        await forges.pullRequests(REPOSITORY).summary(7);
        expect(forges.failures()).toEqual([
            {
                forge: "github",
                repository: null,
                cause: "cli-version",
                reason: expect.stringMatching(
                    /^gh pr view 7: gh failed: Unknown JSON field: "isDraft"; gh 2\.40\.1 is older than 2\.99\.0(?!.*oldest supported).*; upgrade `gh`$/,
                ) as string,
            },
        ]);
    });

    it("is told in the error of the read when it is too old", async () => {
        const { forges } = setup(() => failed('Unknown JSON field: "isDraft"'), OLD);
        const read = await forges.pullRequests(REPOSITORY).summary(7);
        expect(read).toEqual({ ok: false, error: forges.failures()[0]?.reason });
    });

    it("explains nothing when it cannot be read", async () => {
        const { forges } = setup(() => NOT_FOUND, { version: "unknown" });
        await forges.pullRequests(REPOSITORY).summary(7);
        expect(forges.failures()).toEqual([expect.objectContaining({ cause: "repository" })]);
    });
});

describe("a selection", () => {
    it("does not read again a repository that failed through one of its worktrees", async () => {
        const { forges, gh, git } = setup(() => NOT_FOUND);
        const first = await forges.selecting(WORKTREE).find("feature/x");
        const port = forges.selecting(REPOSITORY);
        expect(await port.defaultBranch()).toEqual(first);
        expect(await port.checkRuns("0ddba11")).toEqual(first);
        expect(await port.fetchBase("main")).toEqual(first);
        expect(await port.ahead("main")).toEqual(first);
        expect(gh).toEqual(["widgets-feature-x: pr list"]);
        expect(git).not.toHaveBeenCalled();
    });

    it("goes on reading the other repositories of the forge", async () => {
        const { forges } = setup((directory) => (directory === OTHER ? EMPTY : NOT_FOUND));
        await lookUp(forges.selecting(REPOSITORY));
        expect(await forges.selecting(OTHER).find("feature/x")).toEqual({ ok: true, value: null });
    });

    it("reads no repository of a forge that failed whole", async () => {
        const { forges, gh } = setup(() => OFFLINE);
        const first = await forges.selecting(REPOSITORY).find("feature/x");
        expect(await forges.selecting(OTHER).find("feature/x")).toEqual(first);
        expect(gh).toHaveLength(1);
    });

    it("still writes, and runs the local Git commands", async () => {
        const { forges, gh, git } = setup(() => OFFLINE);
        const port = forges.selecting(REPOSITORY);
        await lookUp(port);
        await port.comment(7, "/b.md");
        await port.push("feature/x");
        await port.commitsSince("main", "2026-01-01T00:00:00Z");
        expect(gh).toEqual(["widgets: pr list", "widgets: pr comment"]);
        expect(git).toHaveBeenCalledTimes(2);
    });

    it("alone is cut short: elsewhere every read runs", async () => {
        const { forges, gh, git } = setup(() => OFFLINE);
        await lookUp(forges.selecting(REPOSITORY));
        await lookUp(forges.pullRequests(REPOSITORY));
        await forges.pullRequests(REPOSITORY).fetchBase("main");
        expect(gh).toHaveLength(2);
        expect(git).toHaveBeenCalledOnce();
    });
});

describe("a fetch from origin", () => {
    const REFUSED: ExecResult = {
        ok: false,
        error: "git failed: git@github.com:acme/widgets.git: HTTP 503",
        failure: { kind: "timeout", stdout: "", stderr: "" },
    };

    it.each(["fetchBase", "ahead"] as const)(
        "that fails in %s is a failure of the repository alone, with no gh command",
        async (name) => {
            const { forges, gh, versions } = setup(() => EMPTY, { git: REFUSED });
            const reason =
                "git fetch origin main: git failed: github.com:acme/widgets.git: HTTP 503";
            expect(await forges.pullRequests(REPOSITORY)[name]("main")).toEqual({
                ok: false,
                error: reason,
            });
            expect(forges.failures()).toEqual([
                {
                    forge: "github",
                    repository: { owner: "acme", name: "widgets" },
                    cause: "repository",
                    reason,
                },
            ]);
            expect([...gh, ...versions]).toEqual([]);
        },
    );

    it("is recorded for a Bitbucket repository too", async () => {
        const { forges } = setup(() => EMPTY, { git: REFUSED });
        await forges.pullRequests(BITBUCKET).fetchBase("main");
        expect(forges.failures()).toEqual([expect.objectContaining({ forge: "bitbucket" })]);
    });

    it("leaves a failure of a local Git command out", async () => {
        const { forges } = setup(() => EMPTY, { git: REFUSED });
        await forges.pullRequests(REPOSITORY).commitsSince("main", "2026-01-01T00:00:00Z");
        await forges.pullRequests(REPOSITORY).push("feature/x");
        expect(forges.failures()).toEqual([]);
    });
});

describe("a directory with no known forge", () => {
    it.each([
        [ELSEWHERE, "only github.com and bitbucket.org are supported"],
        [NOWHERE, "not a git repository"],
    ])("fails every forge operation of %s with the reason, and no command", async (at, reason) => {
        const { forges, gh, versions } = setup(() => EMPTY);
        for (const name of FORGE_OPERATIONS) {
            const result = await perform(forges.pullRequests(at), name, []);
            expect(result, name).toEqual({
                ok: false,
                error: expect.stringContaining(reason) as string,
            });
        }
        expect([...gh, ...versions, ...forges.failures()]).toEqual([]);
        expect(await forges.failureOf(at)).toBeNull();
    });

    it("runs the Git operations", async () => {
        const { forges, git } = setup(() => EMPTY, { git: { ok: true, stdout: "2\n" } });
        const port = forges.selecting(ELSEWHERE);
        expect(await port.ahead("main")).toEqual({ ok: true, value: 2 });
        expect(await port.push("feature/x")).toEqual({ ok: true, value: undefined });
        expect(git).toHaveBeenCalledTimes(3);
    });
});

it("runs each gh command in the directory of its port", async () => {
    const { forges, gh } = setup(() => EMPTY);
    await lookUp(forges.pullRequests(REPOSITORY));
    await lookUp(forges.pullRequests(WORKTREE));
    expect(gh).toEqual(["widgets: pr list", "widgets-feature-x: pr list"]);
});

it("reads the origin of a directory once, however many reads ask for it", async () => {
    const { forges, remotes } = setup(() => EMPTY);
    await Promise.all([
        forges.pullRequests(REPOSITORY).find("feature/x"),
        forges.selecting(REPOSITORY).findAny("feature/x"),
        forges.failureOf(REPOSITORY),
    ]);
    expect(await forges.resolve(REPOSITORY)).toEqual({
        kind: "known",
        repository: { forge: "github", owner: "acme", name: "widgets" },
    });
    expect(remotes).toHaveBeenCalledTimes(2);
});

it("fails each review and merge operation on Bitbucket, with no command", async () => {
    const { forges, gh, git } = setup(() => EMPTY);
    for (const name of REVIEW_OPERATIONS) {
        const result = await perform(forges.pullRequests(BITBUCKET), name, []);
        expect(result, name).toEqual({
            ok: false,
            error: `the operation \`${name}\` is not supported on Bitbucket yet`,
        });
    }
    expect(gh).toEqual([]);
    expect(git).not.toHaveBeenCalled();
});

it("knows what each forge supports", () => {
    const { traits } = setup(() => EMPTY).forges;
    const stages = ["grill-me", "proposal", "implement", "verify", "code-review", "ready-to-merge"];
    expect(traits("github")).toMatchObject({ label: "GitHub", labels: true });
    expect(stages.filter((stage) => traits("github").supports(stage))).toEqual(stages);
    expect(traits("bitbucket")).toMatchObject({ label: "Bitbucket", labels: false });
    expect(stages.filter((stage) => traits("bitbucket").supports(stage))).toEqual(
        stages.slice(0, 4),
    );
});
