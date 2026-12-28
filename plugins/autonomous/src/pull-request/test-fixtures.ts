import { readFileSync } from "node:fs";
import nodePath from "node:path";

import type { Exec, ExecResult } from "../exec.ts";
import type { Wait } from "../read-back.ts";
import type { RunContext } from "../runner.ts";
import type { HeldPullRequest, HeldRepository } from "./contract.ts";
import { GH } from "./failures.ts";
import { forgeCalls } from "./forge-calls.ts";
import type { ForgeResolution } from "./forge.ts";
import { createForges, type Forges } from "./forges.ts";
import { gitOperations } from "./git-operations.ts";
import { gitHubPullRequests } from "./github.ts";
import type { PullRequests, PullRequestsFactory } from "./port.ts";

const refused: Exec = async () => Promise.resolve({ ok: false, error: "no command was expected" });

/** The execs of `createForges`: `git` answers the origin of each directory, and nothing else runs. */
export const fakeForgeExecs = (given: {
    origins?: Record<string, string>; // the URL by directory
    gh?: (directory: string) => Exec;
    twg?: (directory: string) => Exec;
    git?: Exec; // the commands that do not read the remotes
}): {
    git: Exec;
    hooked: Exec;
    ssh: Exec;
    gh: (directory: string) => Exec;
    twg: (directory: string) => Exec;
} => {
    const {
        origins = {},
        gh = (): Exec => refused,
        twg = (): Exec => refused,
        git = refused,
    } = given;
    const reading: Exec = async (args) => {
        const [, directory = "", command] = args;
        if (command !== "remote") {
            return git(args);
        }
        const url = origins[directory];
        const stdout = args.includes("get-url") ? `${url}\n` : "origin\n";
        return Promise.resolve(
            url === undefined
                ? { ok: false, error: "git failed: fatal: not a git repository" }
                : { ok: true, stdout },
        );
    };
    return { git: reading, hooked: git, ssh: refused, gh, twg };
};

const flag = (args: string[], name: string): string | undefined => {
    const at = args.indexOf(name);
    return at === -1 ? undefined : args[at + 1];
};

const required = (args: string[], name: string): string => {
    const value = flag(args, name);
    if (value === undefined) throw new Error(`missing ${name}`);
    return value;
};

const textIn = (args: string[], name: string): string => {
    const path = required(args, name);
    if (!nodePath.isAbsolute(path)) throw new Error(`${name} is relative`);
    return readFileSync(path, "utf8");
};

const pullRequestIn = (held: HeldRepository, id: string | undefined): HeldPullRequest => {
    const found = held.pullRequests.find(({ number }) => String(number) === id);
    if (found === undefined) throw new Error(`HTTP 404: no pull request ${id}`);
    return found;
};

interface FakeTwgOptions {
    version?: string; // what `--version` prints
    pageLimit?: number; // the most a page holds, whatever `--limit` asks for
    unmarked?: boolean; // its listings give no size and no next page
}

interface TwgCall {
    held: HeldRepository;
    fullName: string;
    args: string[];
    operand: string | undefined; // the id that a read takes with no flag
    options: FakeTwgOptions;
}

const listingOf = (values: unknown[], { args, options }: TwgCall, page = 1): object => {
    const length = Math.min(Number(required(args, "--limit")), options.pageLimit ?? 100);
    const shown = { values: values.slice((page - 1) * length, page * length), page };
    if (options.unmarked === true) return shown;
    const next = "https://api.bitbucket.org/2.0/next";
    const isMore = page * length < values.length;
    return { ...shown, pagelen: length, size: values.length, ...(isMore && { next }) };
};

// The fixtures of `fixtures/bitbucket` have the same shape.
const pullRequestJson = (
    pullRequest: HeldPullRequest,
    fullName: string,
): Record<string, unknown> => {
    const { number, title, state, draft, branch, fork, base, head } = pullRequest;
    const from = fork ? `someone/${nodePath.basename(fullName)}` : fullName;
    const href = `https://bitbucket.org/${fullName}/pull-requests/${number}`;
    return {
        id: number,
        title,
        state: state === "CLOSED" ? "DECLINED" : state,
        draft,
        source: {
            branch: { name: branch },
            repository: { full_name: from },
            commit: { hash: head },
        },
        destination: { branch: { name: base }, repository: { full_name: fullName } },
        links: { html: { href } },
        reviewers: [],
    };
};

// The newest first, unlike what the port gives.
const commentsJson = ({ comments }: HeldPullRequest): object[] =>
    comments
        .map((raw, index) => ({
            id: 101 + index,
            content: { raw },
            deleted: false,
            created_on: new Date(Date.UTC(2026, 0, 5, 10, index)).toISOString(),
        }))
        .toReversed();

const TWG_COMMANDS: Record<string, (call: TwgCall) => unknown> = {
    "repo get": ({ held, fullName }) => ({
        full_name: fullName,
        mainbranch: { name: held.defaultBranch },
    }),
    "pull-requests query"(call) {
        const { held, fullName, args } = call;
        const listed = held.pullRequests
            .filter(({ branch }) => branch === required(args, "--source"))
            .map((pullRequest) => pullRequestJson(pullRequest, fullName))
            .filter(({ state }) => state === (flag(args, "--state") ?? "OPEN"));
        return listingOf(listed, call, Number(flag(args, "--page") ?? 1));
    },
    "pull-requests get": ({ held, fullName, operand }) =>
        pullRequestJson(pullRequestIn(held, operand), fullName),
    "pull-requests create"({ held, fullName, args }) {
        const created: HeldPullRequest = {
            number: Math.max(0, ...held.pullRequests.map(({ number }) => number)) + 1,
            title: required(args, "--title"),
            description: textIn(args, "--description-file"),
            state: "OPEN",
            draft: args.includes("--draft"),
            branch: required(args, "--source"),
            fork: false,
            base: required(args, "--dest"),
            head: "0a1b2c3d4e5f",
            comments: [],
        };
        held.pullRequests.unshift(created);
        return pullRequestJson(created, fullName);
    },
    "pull-requests update"({ held, fullName, args }) {
        const updated = pullRequestIn(held, flag(args, "--pull-request"));
        updated.title = flag(args, "--title") ?? updated.title;
        if (args.includes("--description-file")) {
            updated.description = textIn(args, "--description-file");
        }
        updated.draft &&= !args.includes("--ready");
        return pullRequestJson(updated, fullName);
    },
    "pull-requests comment create"({ held, args }) {
        const pullRequest = pullRequestIn(held, flag(args, "--pull-request"));
        pullRequest.comments.push(textIn(args, "--text-file"));
        return commentsJson(pullRequest)[0];
    },
    "pull-requests comment query"(call) {
        if (call.args.includes("--page")) throw new Error("unknown flag --page");
        return listingOf(commentsJson(pullRequestIn(call.held, call.operand)), call);
    },
};

const answerOfTwg = (
    repositories: Record<string, HeldRepository>,
    args: string[],
    options: FakeTwgOptions,
): unknown => {
    const words = args.slice(
        1,
        args.findIndex((arg) => arg.startsWith("-")),
    );
    const operand = words.find((word) => /^\d+$/.test(word));
    const command = TWG_COMMANDS[words.filter((word) => word !== operand).join(" ")];
    if (command === undefined) throw new Error("unknown command");
    if (!args.join(" ").includes("-o json --output-summary none")) throw new Error("not in JSON");
    const fullName = `${required(args, "--workspace")}/${required(args, "--repo")}`;
    const held = repositories[fullName];
    if (held === undefined) throw new Error(`HTTP 404: no repository ${fullName}`);
    return command({ held, fullName, args, operand, options });
};

/** A failed `twg` that gives its error as data. */
export const refusedByTwg = (
    message: string,
    code = "TWG_COMMAND_FAILED",
    exit = 1,
): ExecResult => {
    const stdout = JSON.stringify({ ok: false, error: { code, message } });
    const failure = { kind: "exit" as const, code: exit, stdout, stderr: "" };
    return { ok: false, error: "twg failed: Command failed", failure };
};

/**
 * A `twg` over `repositories`, by `workspace/repository`: its writes change what they hold, and a
 * comment is kept as it was sent. Every command that ran is in `commands`.
 */
export const fakeTwg = (
    repositories: Record<string, HeldRepository>,
    options: FakeTwgOptions = {},
): { twg: () => Exec; commands: string[][] } => {
    const commands: string[][] = [];
    const exec: Exec = async (args) => {
        commands.push(args);
        if (args[0] === "--version") {
            const stdout = options.version ?? "twg version 1.6.2\n";
            return Promise.resolve({ ok: true, stdout });
        }
        try {
            const data = answerOfTwg(repositories, args, options);
            return await Promise.resolve({ ok: true, stdout: JSON.stringify({ ok: true, data }) });
        } catch (error) {
            return Promise.resolve(refusedByTwg((error as Error).message));
        }
    };
    return { twg: () => exec, commands };
};

/** `pullRequests` for every directory, each one a GitHub repository of acme with no failed read. */
export const fakeForges = (pullRequests: PullRequestsFactory): Forges => {
    const { traits } = createForges(fakeForgeExecs({}));
    return {
        pullRequests,
        selecting: pullRequests,
        resolve: async (directory): Promise<ForgeResolution> =>
            Promise.resolve({
                kind: "known",
                repository: { forge: "github", owner: "acme", name: nodePath.basename(directory) },
            }),
        failureOf: async () => Promise.resolve(null),
        failures: () => [],
        traits,
    };
};

/** The two entries of a run's context that reach pull requests, on one factory. */
export const forgeIo = (
    pullRequests: PullRequestsFactory,
): Pick<RunContext["io"], "pullRequests" | "forges"> => ({
    pullRequests,
    forges: fakeForges(pullRequests),
});

/** The GitHub adapter and the Git operations on fake execs, with no failure recorded. */
export const gitHubPort = (
    execs: { gh: Exec; git: Exec; hooked: Exec; wait?: Wait },
    directory: string,
): PullRequests => ({
    ...gitOperations(execs, directory),
    ...gitHubPullRequests(forgeCalls({ cli: GH, exec: execs.gh }), execs.wait),
});
